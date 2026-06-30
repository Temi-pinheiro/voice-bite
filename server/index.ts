// VoiceBite backend — a small Bun server.
//   POST /api/voice/session  → mint a short-lived OpenAI Realtime token (key stays here)
//   POST /api/search         → ranked food results across GoFood / GrabFood / ShopeeFood
//   GET  /api/health         → is a voice key configured?
// In dev, the Vite server (port 8080) proxies /api here. In prod, `bun run start`
// serves the built frontend from ./dist too.
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { verifyToken } from "@clerk/backend";
import { addVendorDishes, search } from "./ranking";
import { isVectorConfigured, upsertDishes } from "./vector";
import type { MenuItem } from "./food-data";
import { CUISINE_EMOJI, deriveKeywords, mapCuisine, seedNum, slug } from "./normalize";
import type { SearchQuery, VendorDishInput, VendorProfile } from "../shared/types";

const KEY = process.env.OPENAI_API_KEY;
const PORT = Number(process.env.API_PORT || process.env.PORT || 8099);
const BASE = (process.env.OPENAI_BASE_URL || "https://api.openai.com").replace(/\/+$/, "");
const REALTIME_MODELS = ["gpt-realtime", "gpt-realtime-2"]; // try GA first, then newer
const HERE = fileURLToPath(new URL(".", import.meta.url));
const DIST = join(HERE, "..", "dist");
const VENDORS_FILE = join(HERE, "data", "vendors.json");

// ── Auth (Clerk) ────────────────────────────────────────────────────────────
const CLERK_SECRET = process.env.CLERK_SECRET_KEY;
const AUTH_CONFIGURED = !!CLERK_SECRET;
const AUTHORIZED_PARTIES = [
  "http://localhost:8080",
  "http://127.0.0.1:8080",
  "http://localhost:8099",
];

/** Verify the Clerk session token on the request; returns the userId or null. */
async function getUserId(req: Request): Promise<string | null> {
  if (!AUTH_CONFIGURED) return null;
  const header = req.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) return null;
  try {
    const payload = await verifyToken(token, {
      secretKey: CLERK_SECRET!,
      authorizedParties: AUTHORIZED_PARTIES,
    });
    return payload.sub ?? null;
  } catch {
    return null;
  }
}

/** Gate a protected route. When Clerk isn't configured, allow through (demo mode). */
async function requireAuth(
  req: Request,
  cors: Record<string, string>,
): Promise<{ userId: string } | Response> {
  if (!AUTH_CONFIGURED) return { userId: "demo" };
  const userId = await getUserId(req);
  if (!userId) return json({ error: "unauthorized" }, { status: 401 }, cors);
  return { userId };
}

// Allow any localhost origin (dev runs on 8080; preview/prod may differ). The
// server binds loopback only, so the key-minting endpoint isn't exposed to the LAN.
const isLocalOrigin = (o: string) => /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o);

// VoiceBite's spoken persona. It has NO food data of its own — it must call the
// search_food tool and speak back exactly what it returns.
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

// Vendor onboarding: a warm host that captures a restaurant's profile by voice.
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

function corsHeaders(origin: string): Record<string, string> {
  const allow = isLocalOrigin(origin) ? origin : "http://localhost:8080";
  return {
    "Access-Control-Allow-Origin": allow,
    Vary: "Origin",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  };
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

// ── Vendor onboarding (open) ─────────────────────────────────────────────────
/** Turn a self-reported vendor profile into "Direct" MenuItems (one per dish). */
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

function saveVendorsFile(items: MenuItem[]): void {
  mkdirSync(join(HERE, "data"), { recursive: true });
  writeFileSync(VENDORS_FILE, JSON.stringify(items, null, 2));
}

Bun.serve({
  port: PORT,
  hostname: "127.0.0.1",
  idleTimeout: 60,
  async fetch(req) {
    const url = new URL(req.url);
    const origin = req.headers.get("origin") || "";
    const cors = corsHeaders(origin);

    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

    // Block cross-origin browser POSTs that would spend the key.
    if (req.method === "POST" && origin && !isLocalOrigin(origin)) {
      return json({ error: "forbidden_origin" }, { status: 403 }, cors);
    }

    if (url.pathname === "/api/health") {
      return json(
        {
          ok: true,
          voiceConfigured: !!KEY,
          authConfigured: AUTH_CONFIGURED,
          vectorConfigured: isVectorConfigured(),
          base: BASE,
        },
        { status: 200 },
        cors,
      );
    }

    // Search is open (browsing doesn't require auth).
    if (url.pathname === "/api/search" && req.method === "POST") {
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

    // Voice requires sign-in (and spends the OpenAI key) when Clerk is configured —
    // this covers both customer and vendor voice. The typed vendor form stays open.
    if (url.pathname === "/api/voice/session" && req.method === "POST") {
      const auth = await requireAuth(req, cors);
      if (auth instanceof Response) return auth;
      let body: { voice?: string; key?: string; mode?: string } = {};
      try {
        body = await req.json();
      } catch {
        /* empty body is fine — use server key + default voice */
      }
      return mintVoiceSession(body, cors);
    }

    // Placing an order requires sign-in. Demo handoff — no real order is created.
    if (url.pathname === "/api/order" && req.method === "POST") {
      const auth = await requireAuth(req, cors);
      if (auth instanceof Response) return auth;
      let body: { resultId?: string } = {};
      try {
        body = await req.json();
      } catch {
        /* resultId is optional */
      }
      const orderId = `vb_${Date.now().toString(36)}`;
      return json(
        { ok: true, orderId, resultId: body?.resultId ?? null, userId: auth.userId },
        { status: 200 },
        cors,
      );
    }

    // Vendor onboarding — OPEN (no auth). Writes the restaurant into the live index.
    if (url.pathname === "/api/vendor" && req.method === "POST") {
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

      // persist to disk (re-submitting the same dish ids updates them)
      const ids = new Set(items.map((i) => i.id));
      saveVendorsFile([...loadVendorsFile().filter((v) => !ids.has(v.id)), ...items]);
      // surface immediately in this process's in-memory pool (no restart needed)
      addVendorDishes(items);
      // upsert vectors (best-effort; search still works via the in-memory pool)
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

    if (url.pathname.startsWith("/api/")) {
      return json({ error: "not_found" }, { status: 404 }, cors);
    }

    // Static frontend (production only — in dev, Vite serves the app).
    if (existsSync(DIST)) {
      const rel = url.pathname === "/" ? "/index.html" : url.pathname;
      const filePath = join(DIST, rel);
      const file = Bun.file(filePath);
      if (await file.exists()) return new Response(file);
      // SPA fallback
      const index = Bun.file(join(DIST, "index.html"));
      if (await index.exists()) return new Response(index);
    }

    return new Response(
      "VoiceBite API is running. In dev, open the Vite app at http://localhost:8080",
      { status: 200, headers: { "Content-Type": "text/plain" } },
    );
  },
});

console.log(
  `🍔 VoiceBite API → http://localhost:${PORT}\n` +
    `   voice: ${KEY ? "✓" : "✗ (text search still works)"}` +
    `  ·  auth: ${AUTH_CONFIGURED ? "✓ Clerk" : "✗ (ungated demo mode)"}` +
    `  ·  vector: ${isVectorConfigured() ? "✓ Upstash" : "✗ (mock/cached data)"}`,
);
