import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { FoodResult, OfferTag, SearchQuery, SearchResponse, SortMode } from "../shared/types";
import { buildListings, expandDish, type MenuItem } from "./food-data";
import { isVectorConfigured, vectorSearchDishes } from "./vector";
import { formatRupiah } from "./util";

const HERE = fileURLToPath(new URL(".", import.meta.url));

/** Read & expand a cached MenuItem[] file (crawler or vendor output), if present. */
function loadCachedListings(file: string): FoodResult[] {
  try {
    const p = join(HERE, "data", file);
    if (!existsSync(p)) return [];
    const items = JSON.parse(readFileSync(p, "utf8")) as MenuItem[];
    return items.flatMap(expandDish);
  } catch {
    return [];
  }
}

// In-memory pool used when vector search is off or returns nothing:
// hand-written catalog + crawled dishes (static) + vendor dishes (mutable).
const CATALOG: FoodResult[] = [...buildListings(), ...loadCachedListings("listings.json")];
let VENDORS: FoodResult[] = loadCachedListings("vendors.json");

/** Add/replace vendor dishes in the live pool so a fresh signup shows up at once. */
export function addVendorDishes(items: MenuItem[]): void {
  const expanded = items.flatMap(expandDish);
  const ids = new Set(expanded.map((e) => e.id));
  VENDORS = [...VENDORS.filter((v) => !ids.has(v.id)), ...expanded];
}

function searchPool(): FoodResult[] {
  return [...CATALOG, ...VENDORS];
}

const baseId = (id: string): string => id.split("__")[0];

const STOPWORDS = new Set([
  "i", "a", "an", "the", "want", "would", "like", "some", "me", "please", "get", "find",
  "for", "to", "of", "and", "or", "with", "without", "any", "something", "food", "order",
  "really", "very", "im", "i'm", "feeling", "craving", "hungry", "today", "now", "near",
  "nearby", "around", "rp", "under", "below", "less", "than", "max", "maksimal", "maks",
  "budget", "cheap", "cheapest", "fast", "fastest", "quick", "best", "rated", "top", "good",
  "mau", "yang", "dan", "atau", "di", "bawah", "dibawah", "kurang", "dari", "murah", "cepat",
  // taste/diet descriptors are handled as flags (spicy / vegetarian), so they
  // shouldn't also count as dish relevance — otherwise "spicy chicken" matches
  // every spicy dish equally.
  "spicy", "pedas", "hot", "chilli", "chili", "sambal", "mild", "vegetarian", "vegan",
  "veggie", "plant", "plantbased",
]);

function lower(s: string): string {
  return (s || "").toLowerCase();
}

/** Parse a budget cap (Rupiah) out of free text. Returns null if none found. */
export function parseBudget(text: string): number | null {
  const t = lower(text);
  // amounts like: rp50.000 / 50000 / 50k / 50rb / 50 ribu
  const re = /(?:rp\s*)?(\d{1,3}(?:[.,]\d{3})+|\d+)\s*(k|rb|ribu)?/gi;
  const budgetWords = /(under|below|less than|max|maksimal|maks|budget|di ?bawah|kurang dari|<|cheaper than)/i;
  const hasBudgetWord = budgetWords.test(t);
  let best: number | null = null;
  let m: RegExpExecArray | null;
  while ((m = re.exec(t)) !== null) {
    const raw = m[1];
    const suffix = m[2];
    let n: number;
    if (/[.,]/.test(raw)) {
      n = Number(raw.replace(/[.,]/g, ""));
    } else {
      n = Number(raw);
      if (suffix) n = n * 1000;
      else if (n <= 500) n = n * 1000; // "under 50" => 50k
    }
    if (!Number.isFinite(n) || n < 5000) continue;
    // Only accept as a budget if a budget word is present, or it's clearly money
    // (had rp/k/rb suffix or thousands separators).
    const isMoneyish = !!suffix || /[.,]/.test(raw) || /rp/.test(m[0]);
    if (hasBudgetWord || isMoneyish) {
      best = best === null ? n : Math.min(best, n);
    }
  }
  return best;
}

// Cuisine-name hints only (NOT generic ingredients like "fish"/"rice"/"chicken",
// which would mis-route dishes). Order matters: more specific multi-word phrases
// are listed before single words so they win in detectCuisine().
const CUISINE_HINTS: Record<string, string> = {
  // drinks & desserts first so e.g. "thai tea" beats "thai", "ice cream" wins
  "bubble tea": "Drinks",
  "thai tea": "Drinks",
  boba: "Drinks",
  smoothie: "Drinks",
  juice: "Drinks",
  coffee: "Drinks",
  kopi: "Drinks",
  matcha: "Drinks",
  cappuccino: "Drinks",
  latte: "Drinks",
  "ice cream": "Dessert",
  gelato: "Dessert",
  churros: "Dessert",
  donut: "Dessert",
  martabak: "Dessert",
  dessert: "Dessert",
  cake: "Dessert",
  // mains
  pizza: "Pizza",
  carbonara: "Pasta",
  lasagna: "Pasta",
  spaghetti: "Pasta",
  "aglio olio": "Pasta",
  pasta: "Pasta",
  cheeseburger: "Burgers",
  burger: "Burgers",
  sushi: "Japanese",
  ramen: "Japanese",
  udon: "Japanese",
  katsu: "Japanese",
  gyudon: "Japanese",
  takoyaki: "Japanese",
  teriyaki: "Japanese",
  japanese: "Japanese",
  bibimbap: "Korean",
  tteokbokki: "Korean",
  bulgogi: "Korean",
  kimchi: "Korean",
  korean: "Korean",
  dimsum: "Chinese",
  "dim sum": "Chinese",
  kwetiau: "Chinese",
  wonton: "Chinese",
  capcay: "Chinese",
  bakmi: "Chinese",
  chinese: "Chinese",
  "tom yum": "Thai",
  "pad thai": "Thai",
  "pad krapow": "Thai",
  thai: "Thai",
  biryani: "Indian",
  "butter chicken": "Indian",
  naan: "Indian",
  tandoori: "Indian",
  indian: "Indian",
  shawarma: "Middle Eastern",
  falafel: "Middle Eastern",
  kebab: "Middle Eastern",
  taco: "Mexican",
  burrito: "Mexican",
  quesadilla: "Mexican",
  mexican: "Mexican",
  "fish and chips": "Western",
  steak: "Western",
  ribs: "Western",
  seafood: "Seafood",
  calamari: "Seafood",
  "buddha bowl": "Healthy",
  poke: "Healthy",
  acai: "Healthy",
  salad: "Healthy",
  healthy: "Healthy",
  "eggs benedict": "Breakfast",
  pancake: "Breakfast",
  brunch: "Breakfast",
  breakfast: "Breakfast",
};

function detectCuisine(text: string): string | null {
  const t = lower(text);
  for (const [hint, cuisine] of Object.entries(CUISINE_HINTS)) {
    if (t.includes(hint)) return cuisine;
  }
  return null;
}

function detectSpicy(text: string): boolean {
  return /(spicy|pedas|hot|chilli|chili|sambal)/i.test(text);
}

function detectVegetarian(text: string): boolean {
  return /(vegetarian|vegan|veggie|plant[- ]?based|no meat|meat[- ]?free|tanpa daging)/i.test(text);
}

function detectSort(text: string): SortMode | null {
  const t = lower(text);
  if (/(cheapest|cheap|murah|budget|affordable)/.test(t)) return "cheapest";
  if (/(fastest|quick(est)?|asap|cepat|soon)/.test(t)) return "fastest";
  if (/(best rated|highest rated|top rated|best rating|tertinggi)/.test(t)) return "rating";
  return null;
}

function tokenize(text: string): string[] {
  return lower(text)
    .replace(/rp\s*\d[\d.,]*/g, " ") // drop price expressions like "rp50,000" / "rp50"
    .replace(/\d+\s*(k|rb|ribu)\b/g, " ") // drop "50k" / "50rb"
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOPWORDS.has(w) && !/^\d+$/.test(w));
}

function relevance(listing: FoodResult, tokens: string[]): number {
  if (tokens.length === 0) return 0;
  const kws = listing.keywords ?? [];
  const hay = `${listing.dish} ${listing.restaurant} ${listing.cuisine}`.toLowerCase();
  let score = 0;
  for (const tok of tokens) {
    if (kws.includes(tok)) {
      score += 3;
    } else if (kws.some((k) => k.includes(tok) || tok.includes(k))) {
      score += 1.5;
    } else if (hay.includes(tok)) {
      score += 2;
    }
  }
  return score;
}

function norm(value: number, min: number, max: number): number {
  if (max - min < 1e-9) return 0.5;
  return (value - min) / (max - min);
}

interface Derived {
  query: string;
  maxPrice: number | null;
  explicitCuisine: string | null;
  detectedCuisine: string | null;
  cuisine: string | null;
  wantSpicy: boolean | null;
  wantVeg: boolean | null;
  sort: SortMode;
}

function derive(input: SearchQuery): Derived {
  const query = input.query || "";
  const maxPrice = input.maxPrice ?? parseBudget(query);
  // Only an explicit cuisine (from the voice agent's tool call) hard-filters.
  // A cuisine merely inferred from free text is used as a gentle ranking boost,
  // so it can never wrongly exclude a relevant dish (e.g. mango sticky rice).
  const explicitCuisine = input.cuisine ?? null;
  const detectedCuisine = detectCuisine(query);
  return {
    query,
    maxPrice,
    explicitCuisine,
    detectedCuisine,
    cuisine: explicitCuisine ?? detectedCuisine,
    wantSpicy: input.spicy ?? (detectSpicy(query) || null),
    wantVeg: input.vegetarian ?? (detectVegetarian(query) || null),
    sort: input.sort ?? detectSort(query) ?? "best",
  };
}

/**
 * Search orchestrator. Tries semantic recall over the crawled vector index first;
 * if that's unconfigured or empty, falls back to the in-memory catalog (mock +
 * crawled cache). Either way the candidates run through the same re-ranker, so the
 * response shape, tags and spoken summary are identical.
 */
export async function search(input: SearchQuery): Promise<SearchResponse> {
  const d = derive(input);

  let candidates: FoodResult[] | null = null;
  let recall: Map<string, number> | undefined;

  if (isVectorConfigured()) {
    const hits = await vectorSearchDishes(
      d.query,
      { cuisine: d.explicitCuisine, vegetarian: d.wantVeg, maxPrice: d.maxPrice },
      24,
    );
    if (hits.length) {
      candidates = hits.flatMap((h) => expandDish(h.item));
      recall = new Map(hits.map((h) => [h.item.id, h.score]));
      // Upstash upserts index with a short delay, so a just-onboarded vendor might
      // not be in `hits` yet. Fold in any keyword-relevant in-memory vendors the
      // vector recall missed, so new signups appear immediately.
      const present = new Set(candidates.map((c) => c.id));
      const tokens = tokenize(d.query);
      const freshVendors = VENDORS.filter(
        (v) => !present.has(v.id) && relevance(v, tokens) > 0,
      );
      if (freshVendors.length) candidates = [...candidates, ...freshVendors];
    }
  }

  // semanticRecall=true means "the candidate set is already topically relevant"
  // (don't drop items just because no keyword token matched).
  const semanticRecall = candidates != null;
  return rankCandidates(candidates ?? searchPool(), d, { recall, semanticRecall });
}

function rankCandidates(
  all: FoodResult[],
  d: Derived,
  opts: { recall?: Map<string, number>; semanticRecall?: boolean } = {},
): SearchResponse {
  const { query, maxPrice, explicitCuisine, detectedCuisine, cuisine, wantSpicy, wantVeg, sort } = d;
  const { recall, semanticRecall } = opts;
  const tokens = tokenize(query);

  // 1. Candidate filtering (exact, post-expansion)
  let candidates = all.slice();
  const totalConsidered = candidates.length;

  if (maxPrice != null) candidates = candidates.filter((l) => l.price <= maxPrice);
  if (explicitCuisine) {
    const byCuisine = candidates.filter(
      (l) => l.cuisine.toLowerCase() === explicitCuisine.toLowerCase(),
    );
    if (byCuisine.length >= 1) candidates = byCuisine;
  }
  if (wantVeg) {
    const veg = candidates.filter((l) => l.vegetarian);
    if (veg.length >= 1) candidates = veg;
  }

  // 2. Relevance. For semantic recall, keep all candidates (already topical);
  //    for the catalog path, keep keyword matches when any exist, else all.
  const scored = candidates.map((l) => ({ l, rel: relevance(l, tokens) }));
  const anyRelevant = scored.some((s) => s.rel > 0);
  const pool = semanticRecall || !anyRelevant ? scored : scored.filter((s) => s.rel > 0);

  if (pool.length === 0) {
    return {
      query: { query, maxPrice, cuisine, sort, spicy: wantSpicy, vegetarian: wantVeg },
      summary:
        maxPrice != null
          ? `I couldn't find anything matching that under ${formatRupiah(maxPrice)}. Want me to widen the budget?`
          : `I couldn't find a match for that. Try naming a dish or cuisine — like "spicy noodles" or "pizza".`,
      results: [],
      totalConsidered,
      appliedMaxPrice: maxPrice ?? null,
      appliedCuisine: cuisine ?? null,
    };
  }

  // 3. Composite quality (normalised within the pool).
  const prices = pool.map((s) => s.l.price);
  const minP = Math.min(...prices), maxP = Math.max(...prices);
  // ETAs only make sense for delivery platforms; vendors (no delivery) are neutral.
  const platformEtas = pool.filter((s) => s.l.source !== "vendor").map((s) => s.l.etaMinutes);
  const minE = platformEtas.length ? Math.min(...platformEtas) : 0;
  const maxE = platformEtas.length ? Math.max(...platformEtas) : 1;

  const ranked = pool.map((s) => {
    const isVendor = s.l.source === "vendor";
    const priceScore = 1 - norm(s.l.price, minP, maxP);
    const etaScore = isVendor ? 0.5 : 1 - norm(s.l.etaMinutes, minE, maxE);
    const ratingScore = norm(s.l.rating, 3.8, 5.0);
    const quality = 0.45 * ratingScore + 0.3 * priceScore + 0.25 * etaScore;
    let boost = 0;
    if (wantSpicy && s.l.spicy) boost += 0.2;
    if (detectedCuisine && s.l.cuisine === detectedCuisine) boost += 0.12;
    // small visibility nudge so onboarded local vendors surface
    if (isVendor) boost += 0.15;
    // semantic similarity from the vector index (0..1), when available
    boost += (recall?.get(baseId(s.l.id)) ?? 0) * 1.0;
    // Relevance dominates ordering (a named dish should win); quality breaks ties
    // within the same dish and ranks the platforms against each other.
    const relNorm = anyRelevant ? Math.min(s.rel / 6, 1) : semanticRecall ? 0 : 0.5;
    const finalScore = relNorm * 2.2 + quality * 1.2 + boost;
    return { ...s, quality, finalScore };
  });

  // 4. Sort by requested mode
  ranked.sort((a, b) => {
    switch (sort) {
      case "cheapest":
        return a.l.price - b.l.price || b.quality - a.quality;
      case "fastest":
        return a.l.etaMinutes - b.l.etaMinutes || b.quality - a.quality;
      case "rating":
        return b.l.rating - a.l.rating || b.quality - a.quality;
      default:
        return b.finalScore - a.finalScore;
    }
  });

  // Clone with FRESH tags/reason — listings are shared module state, so we must
  // never mutate the originals (tags would accumulate across requests).
  const top = ranked.slice(0, 5).map((s) => ({ ...s.l, tags: [] as OfferTag[], reason: "" }));

  // 5. Tag superlatives. Cheapest/Fastest/Top-Rated compare delivery platforms only
  //    (a vendor has no ETA and one price). Vendors get a "Direct" tag instead.
  const addTag = (r: FoodResult, tag: OfferTag) => {
    if (!r.tags.includes(tag)) r.tags.push(tag);
  };
  const platformTop = top.filter((r) => r.source !== "vendor");
  if (platformTop.length > 0) {
    addTag(platformTop.reduce((a, b) => (b.price < a.price ? b : a)), "Cheapest");
    addTag(platformTop.reduce((a, b) => (b.etaMinutes < a.etaMinutes ? b : a)), "Fastest");
    addTag(platformTop.reduce((a, b) => (b.rating > a.rating ? b : a)), "Top Rated");
  }
  for (const r of top) if (r.source === "vendor") addTag(r, "Direct");
  if (sort === "best" && top[0] && top[0].source !== "vendor") addTag(top[0], "Best Value");

  // 6. Per-result reason lines
  for (const r of top) {
    r.reason = reasonFor(r);
  }

  return {
    query: { query, maxPrice, cuisine, sort, spicy: wantSpicy, vegetarian: wantVeg },
    summary: buildSummary(top, { maxPrice, cuisine, sort, wantSpicy }),
    results: top,
    totalConsidered,
    appliedMaxPrice: maxPrice ?? null,
    appliedCuisine: cuisine ?? null,
  };
}

function reasonFor(r: FoodResult): string {
  if (r.source === "vendor") return "Direct from the restaurant — not on the apps. Get directions.";
  if (r.tags.includes("Best Value")) return "Best overall mix of price, speed and rating.";
  if (r.tags.includes("Cheapest")) return `Lowest price here at ${formatRupiah(r.price)}.`;
  if (r.tags.includes("Fastest")) return `Quickest delivery — about ${r.etaMinutes} min.`;
  if (r.tags.includes("Top Rated")) return `Highest rated at ${r.rating.toFixed(1)}★.`;
  return `Solid match on ${r.platform}.`;
}

function buildSummary(
  top: FoodResult[],
  ctx: { maxPrice: number | null; cuisine: string | null; sort: SortMode; wantSpicy: boolean | null },
): string {
  if (top.length === 0) return "No matches.";
  const best = top[0];
  const parts: string[] = [];
  const qualifier = ctx.wantSpicy ? "spicy " : "";
  parts.push(`I found ${top.length} ${qualifier}option${top.length === 1 ? "" : "s"}`);
  if (ctx.maxPrice != null) parts.push(`under ${formatRupiah(ctx.maxPrice)}`);
  let lead = parts.join(" ") + ".";

  if (best.source === "vendor") {
    lead += ` My top pick is ${best.dish} from ${best.restaurant} — a local spot not on the apps, ${formatRupiah(
      best.price,
    )}, ${best.rating.toFixed(1)}★. I can get you directions.`;
    return lead;
  }

  const tagWord = best.tags.includes("Best Value")
    ? "best value"
    : best.tags.includes("Cheapest")
      ? "cheapest"
      : best.tags.includes("Fastest")
        ? "fastest"
        : "top pick";
  lead += ` My ${tagWord}: ${best.dish} from ${best.restaurant} on ${best.platform} — ${formatRupiah(
    best.price,
  )}, ${best.rating.toFixed(1)}★, about ${best.etaMinutes} min.`;
  return lead;
}
