// Runtime-agnostic API handler — used by BOTH the local Bun server (server/index.ts)
// and the Netlify Function (netlify/functions/api.mts). No Bun-only APIs in here, so
// it runs on Node (Netlify) too. handleApiRequest() takes a Web Request and returns a
// Web Response (or null for non-/api paths, so the caller can serve static files).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { verifyToken } from "@clerk/backend";
import { addVendorDishes, search } from "./ranking";
import { isVectorConfigured, upsertDishes } from "./vector";
import type { MenuItem } from "./food-data";
import { CUISINE_EMOJI, deriveKeywords, mapCuisine, seedNum, slug } from "./normalize";
import type { SearchQuery, VendorDishInput, VendorProfile } from "../shared/types";

const KEY = process.env.OPENAI_API_KEY;
const BASE = (process.env.OPENAI_BASE_URL || "https://api.openai.com").replace(/\/+$/, "");
const REALTIME_MODELS = ["gpt-realtime", "gpt-realtime-2"]; // try GA first, then newer
const HERE = fileURLToPath(new URL(".", import.meta.url));
const VENDORS_FILE = join(HERE, "data", "vendors.json");

export const VOICE_CONFIGURED = !!KEY;

// ── Auth (Clerk) ────────────────────────────────────────────────────────────
const CLERK_SECRET = process.env.CLERK_SECRET_KEY;
export const AUTH_CONFIGURED = !!CLERK_SECRET;

/** Origins we trust: localhost (dev), the request's own origin (same-origin), and
 *  whatever URL(s) the host platform advertises (Netlify sets URL / DEPLOY_*_URL). */
function siteOrigins(): string[] {
  return [process.env.URL, process.env.DEPLOY_PRIME_URL, process.env.DEPLOY_URL].filter(
    Boolean,
  ) as string[];
}

const isLocalOrigin = (o: string) => /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o);

function isAllowedOrigin(origin: string, url: URL): boolean {
  if (!origin) return true; // no Origin header (curl / server-to-server)
  if (isLocalOrigin(origin)) return true;
  if (origin === `${url.protocol}//${url.host}`) return true; // same-origin (prod)
  return siteOrigins().includes(origin);
}

/** Verify the Clerk session token; returns the userId or null. */
async function getUserId(req: Request, origin: string): Promise<string | null> {
  if (!AUTH_CONFIGURED) return null;
  const header = req.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) return null;
  try {
    const payload = await verifyToken(token, {
      secretKey: CLERK_SECRET!,
      // azp on the token = the origin the Clerk frontend runs on. Accept localhost,
      // the deployed site URL(s), and the (validated) request origin.
      authorizedParties: [
        "http://localhost:8080",
        "http://127.0.0.1:8080",
        "http://localhost:8099",
        ...siteOrigins(),
        ...(origin ? [origin] : []),
      ],
    });
    return payload.sub ?? null;
  } catch {
    return null;
  }
}

async function requireAuth(
  req: Request,
  origin: string,
  cors: Record<string, string>,
): Promise<{ userId: string } | Response> {
  if (!AUTH_CONFIGURED) return { userId: "demo" };
  const userId = await getUserId(req, origin);
  if (!userId) return json({ error: "unauthorized" }, { status: 401 }, cors);
  return { userId };
}

// ── Voice (OpenAI Realtime) personas + tools ─────────────────────────────────
const SYSTEM = [
  "You are VoiceBite — a warm, fast voice assistant that helps people in Bali order food across GoFood, GrabFood and ShopeeFood. Speak naturally and concisely, like a friendly local. You can be interrupted; if so, stop and listen.",
  "Your job: understand what the user is craving and any constraints — budget (in Indonesian Rupiah), cuisine, spicy or not, vegetarian, and whether they want it cheapest / fastest / highest-rated — then call the search_food tool.",
  "You have NO food data of your own. You MUST call search_food to get real options; NEVER invent restaurants, dishes, prices, ratings or delivery times. After the tool returns, present the top one to three options in a short, natural sentence using EXACTLY the names, prices, ratings and ETAs it gives — never change a number. Say which platform each is on and why it's a good pick (cheapest, fastest, or top rated).",
  "Keep replies short and let the user steer with follow-ups like 'show me something cheaper', 'anything faster?', or 'what about pizza?' — each time, call search_food again with the updated request.",
  "Some results are tagged 'Direct' — small local restaurants that aren't on any delivery app. For those, tell the user they can get directions to go in person (they can't order in-app).",
  "If the request is vague, ask ONE quick clarifying question (e.g. 'Any budget, or do you want it fast?'). If they clearly named a dish, just search. Prices are in Rupiah. Be upbeat and brief.",
].join(" ");

const CUISINE_ENUM = [
  "Indonesian", "Balinese", "Fast Food", "Pizza", "Pasta", "Burgers", "Japanese", "Korean",
  "Chinese", "Thai", "Indian", "Middle Eastern", "Mexican", "Western", "Breakfast", "Healthy",
  "Seafood", "Dessert", "Drinks",
];

const CUSTOMER_TOOLS = [
  {
    type: "function",
    name: "search_food",
    description:
      "Search and rank food options across GoFood, GrabFood, ShopeeFood and Direct local restaurants for what the user is craving. Always call this before recommending anything. Returns ranked results with platform, price (Rupiah), rating, ETA and tags.",
    parameters: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description:
            "What the user wants, in natural words — e.g. 'spicy fried chicken', 'pizza', 'iced coffee'.",
        },
        maxPrice: {
          type: "number",
          description: "Maximum dish price in Rupiah, if the user gave a budget (e.g. 50000).",
        },
        cuisine: {
          type: "string",
          enum: CUISINE_ENUM,
          description: "Optional cuisine filter. Only set it if the user clearly asks for a cuisine.",
        },
        spicy: { type: "boolean", description: "True if the user specifically wants spicy food." },
        vegetarian: {
          type: "boolean",
          description: "True if the user wants vegetarian / vegan only.",
        },
        sort: {
          type: "string",
          enum: ["best", "cheapest", "fastest", "rating"],
          description:
            "How to prioritise: 'cheapest', 'fastest', 'rating' (highest rated) or 'best' (balanced, default).",
        },
      },
      required: ["query"],
    },
  },
];

const VENDOR_SYSTEM = [
  "You are VoiceBite's restaurant onboarding host — warm, encouraging and quick. You're helping a restaurant owner who is NOT on any delivery app get listed so customers can discover them. Speak naturally; you can be interrupted.",
  "Collect, conversationally and ONE question at a time: the restaurant's name; what kind of food they serve (cuisine); their address or area in Bali; and two to four of their most popular or highest-rated dishes (with a rough price in Rupiah each if they know it).",
  "Acknowledge each answer briefly and move on. Don't over-ask — once you have the name, address and at least one dish, you have enough.",
  "When you have the details, call the submit_vendor tool ONCE with everything you captured. Then tell the user you've filled in their profile on screen and ask them to review it and tap 'Go live'. If they correct something afterwards, call submit_vendor again with the update.",
  "Never invent details the owner didn't say. Keep it upbeat and short.",
].join(" ");

const VENDOR_TOOLS = [
  {
    type: "function",
    name: "submit_vendor",
    description:
      "Save the restaurant profile captured during onboarding. Call once you have the name, address and at least one dish.",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "Restaurant name" },
        description: { type: "string", description: "One line about the restaurant" },
        cuisine: { type: "string", enum: CUISINE_ENUM, description: "Primary cuisine" },
        address: { type: "string", description: "Address or area in Bali" },
        dishes: {
          type: "array",
          description: "Two to four popular/highest-rated dishes",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              price: { type: "number", description: "Price in Rupiah, if known" },
              signature: { type: "boolean", description: "A highest-rated / signature item" },
              spicy: { type: "boolean" },
              vegetarian: { type: "boolean" },
              description: { type: "string" },
            },
            required: ["name"],
          },
        },
      },
      required: ["name", "address", "dishes"],
    },
  },
];

// ── HTTP helpers ─────────────────────────────────────────────────────────────
function corsHeaders(origin: string, url: URL): Record<string, string> {
  const headers: Record<string, string> = {
    Vary: "Origin",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  };
  if (origin && isAllowedOrigin(origin, url)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

function json(data: unknown, init: ResponseInit = {}, cors: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), {
    ...init,
    headers: { "Content-Type": "application/json", ...cors, ...(init.headers || {}) },
  });
}

async function mintVoiceSession(
  body: { voice?: string; key?: string; mode?: string },
  cors: Record<string, string>,
) {
  const voice = body?.voice ? String(body.voice) : "coral";
  const clientKey = body?.key ? String(body.key).trim() : "";
  const isVendor = body?.mode === "vendor";
  const key = clientKey || KEY;
  if (!key) return json({ error: "no_key" }, { status: 401 }, cors);

  let lastErr = "mint failed";
  for (const model of REALTIME_MODELS) {
    try {
      const r = await fetch(`${BASE}/v1/realtime/client_secrets`, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          session: {
            type: "realtime",
            model,
            instructions: isVendor ? VENDOR_SYSTEM : SYSTEM,
            tools: isVendor ? VENDOR_TOOLS : CUSTOMER_TOOLS,
            tool_choice: "auto",
            audio: {
              input: {
                transcription: { model: "gpt-4o-mini-transcribe" },
                turn_detection: {
                  type: "server_vad",
                  threshold: 0.5,
                  prefix_padding_ms: 300,
                  silence_duration_ms: 650,
                },
              },
              output: { voice },
            },
          },
        }),
      });
      if (r.ok) {
        const j: any = await r.json();
        return json(
          { value: j.value ?? j.client_secret?.value, model, base: BASE, expires_at: j.expires_at },
          { status: 200 },
          cors,
        );
      }
      lastErr = await r.text();
    } catch (e: any) {
      lastErr = e?.message || String(e);
    }
  }
  return json({ error: "mint_failed", detail: lastErr }, { status: 502 }, cors);
}

// ── Vendor onboarding ────────────────────────────────────────────────────────
function vendorToMenuItems(profile: VendorProfile): MenuItem[] {
  const restaurant = profile.name.trim().slice(0, 80);
  const address = profile.address?.trim().slice(0, 160);
  return (profile.dishes || [])
    .filter((d) => d?.name && d.name.trim().length > 1)
    .map((d: VendorDishInput) => {
      const dish = d.name.trim().slice(0, 80);
      const cuisine = mapCuisine(profile.cuisine, dish);
      const id = `vendor-${slug(restaurant)}__${slug(dish)}`;
      const j = seedNum(id, 9);
      const price =
        d.price && d.price >= 3000 && d.price <= 1_000_000
          ? Math.round(d.price / 500) * 500
          : 25000 + Math.round(j * 70000);
      const rating =
        d.rating && d.rating >= 1 && d.rating <= 5
          ? Math.round(d.rating * 10) / 10
          : d.signature
            ? 4.8
            : 4.6;
      const desc = (d.description || `${dish} at ${restaurant}.`).slice(0, 160);
      return {
        id,
        dish,
        restaurant,
        cuisine,
        basePrice: price,
        baseRating: rating,
        spicy: d.spicy ?? /spicy|pedas|sambal|chilli|chili/i.test(`${dish} ${desc}`),
        vegetarian: d.vegetarian ?? /vegan|vegetarian|tofu|tempeh|veggie/i.test(`${dish} ${desc}`),
        emoji: CUISINE_EMOJI[cuisine] ?? "🍽️",
        description: desc,
        keywords: deriveKeywords(dish, cuisine, desc),
        platforms: ["Direct"],
        source: "vendor",
        address,
      } satisfies MenuItem;
    });
}

function loadVendorsFile(): MenuItem[] {
  try {
    if (!existsSync(VENDORS_FILE)) return [];
    return JSON.parse(readFileSync(VENDORS_FILE, "utf8")) as MenuItem[];
  } catch {
    return [];
  }
}

/** Best-effort: persist to disk for local dev. On serverless FS is read-only, so we
 *  swallow errors — Upstash (vector upsert) is the real store there. */
function saveVendorsFileSafe(items: MenuItem[]): void {
  try {
    mkdirSync(join(HERE, "data"), { recursive: true });
    const ids = new Set(items.map((i) => i.id));
    writeFileSync(VENDORS_FILE, JSON.stringify([...loadVendorsFile().filter((v) => !ids.has(v.id)), ...items], null, 2));
  } catch {
    /* read-only filesystem (Netlify) — ignore */
  }
}

// ── Router ───────────────────────────────────────────────────────────────────
/** Handle an /api/* request. Returns null for non-API paths (caller serves static). */
export async function handleApiRequest(req: Request): Promise<Response | null> {
  const url = new URL(req.url);
  // Netlify may rewrite /api/x → /.netlify/functions/api/x; normalize it back.
  const pathname = url.pathname.replace(/^\/\.netlify\/functions\/api/, "/api");
  if (!pathname.startsWith("/api/")) return null;

  const origin = req.headers.get("origin") || "";
  const cors = corsHeaders(origin, url);

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

  // CSRF: block cross-origin browser POSTs (same-origin + localhost + site URLs ok).
  if (req.method === "POST" && origin && !isAllowedOrigin(origin, url)) {
    return json({ error: "forbidden_origin" }, { status: 403 }, cors);
  }

  if (pathname === "/api/health") {
    return json(
      {
        ok: true,
        voiceConfigured: VOICE_CONFIGURED,
        authConfigured: AUTH_CONFIGURED,
        vectorConfigured: isVectorConfigured(),
        base: BASE,
      },
      { status: 200 },
      cors,
    );
  }

  // Search is open (browsing doesn't require auth).
  if (pathname === "/api/search" && req.method === "POST") {
    let body: SearchQuery;
    try {
      body = (await req.json()) as SearchQuery;
    } catch {
      return json({ error: "bad_json" }, { status: 400 }, cors);
    }
    if (!body?.query || typeof body.query !== "string") {
      return json({ error: "missing_query" }, { status: 400 }, cors);
    }
    return json(await search(body), { status: 200 }, cors);
  }

  // Voice requires sign-in when Clerk is configured (covers customer + vendor voice).
  if (pathname === "/api/voice/session" && req.method === "POST") {
    const auth = await requireAuth(req, origin, cors);
    if (auth instanceof Response) return auth;
    let body: { voice?: string; key?: string; mode?: string } = {};
    try {
      body = await req.json();
    } catch {
      /* empty body is fine */
    }
    return mintVoiceSession(body, cors);
  }

  // Placing an order requires sign-in. Demo handoff — no real order is created.
  if (pathname === "/api/order" && req.method === "POST") {
    const auth = await requireAuth(req, origin, cors);
    if (auth instanceof Response) return auth;
    let body: { resultId?: string } = {};
    try {
      body = await req.json();
    } catch {
      /* resultId optional */
    }
    const orderId = `vb_${Date.now().toString(36)}`;
    return json(
      { ok: true, orderId, resultId: body?.resultId ?? null, userId: auth.userId },
      { status: 200 },
      cors,
    );
  }

  // Vendor onboarding — OPEN (no auth). Persists to Upstash (+ disk in local dev).
  if (pathname === "/api/vendor" && req.method === "POST") {
    let profile: VendorProfile;
    try {
      profile = (await req.json()) as VendorProfile;
    } catch {
      return json({ error: "bad_json" }, { status: 400 }, cors);
    }
    if (
      !profile?.name?.trim() ||
      !profile?.address?.trim() ||
      !Array.isArray(profile.dishes) ||
      profile.dishes.length === 0
    ) {
      return json(
        { error: "missing_fields", detail: "name, address and at least one dish are required" },
        { status: 400 },
        cors,
      );
    }
    const items = vendorToMenuItems(profile);
    if (items.length === 0) return json({ error: "no_valid_dishes" }, { status: 400 }, cors);

    saveVendorsFileSafe(items); // best-effort (no-op on read-only serverless FS)
    addVendorDishes(items); // surface in this instance immediately
    let upserted = 0;
    if (isVectorConfigured()) {
      try {
        upserted = await upsertDishes(items);
      } catch {
        /* vector is best-effort */
      }
    }
    return json(
      { ok: true, vendorId: slug(profile.name), dishCount: items.length, upserted },
      { status: 200 },
      cors,
    );
  }

  return json({ error: "not_found" }, { status: 404 }, cors);
}
