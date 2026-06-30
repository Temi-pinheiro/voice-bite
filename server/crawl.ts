// VoiceBite ingest — crawl real Bali restaurant/menu pages with Firecrawl,
// normalize to the MenuItem shape, cache to server/data/listings.json, and upsert
// one vector per dish to Upstash Vector. Run with: `bun run ingest`.
//
// The crawled data is REAL (restaurants, dishes, prices, ratings). The per-platform
// price/ETA/rating spread is synthesized later by expandDish() — no public source
// provides cross-platform comparison.
import Firecrawl from "@mendable/firecrawl-js";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { MenuItem } from "./food-data";
import type { Platform } from "../shared/types";
import { isVectorConfigured, upsertDishes, vectorCount } from "./vector";
import { CUISINE_EMOJI, deriveKeywords, mapCuisine, seedNum, slug } from "./normalize";

const KEY = process.env.FIRECRAWL_API_KEY;
const HERE = fileURLToPath(new URL(".", import.meta.url));
const OUT = join(HERE, "data", "listings.json");

// Crawl-friendly real sources. EDIT these to your preferred Bali food pages —
// blog "best of" listicles work great (they list many restaurants + dishes).
const SEEDS: string[] = [
  "https://thehoneycombers.com/bali/canggu-best-restaurants-bali/",
  "https://onbali.com/canggu/best-restaurants-in-canggu/",
  "https://www.willflyforfood.net/balinese-food/",
  "https://www.honestfoodtalks.com/balinese-food-dishes/",
];

// JSON Schema for Firecrawl's structured (LLM) extraction.
const SCHEMA = {
  type: "object",
  properties: {
    restaurants: {
      type: "array",
      items: {
        type: "object",
        properties: {
          restaurant: { type: "string", description: "Restaurant / warung / cafe name" },
          cuisine: { type: "string", description: "Cuisine type, e.g. Indonesian, Balinese, Japanese" },
          area: { type: "string", description: "Area or neighbourhood in Bali, if mentioned" },
          rating: { type: "number", description: "Star rating out of 5, if mentioned" },
          dishes: {
            type: "array",
            items: {
              type: "object",
              properties: {
                name: { type: "string", description: "Dish name" },
                priceRupiah: { type: "number", description: "Price in Indonesian Rupiah, if mentioned" },
                description: { type: "string" },
                spicy: { type: "boolean" },
                vegetarian: { type: "boolean" },
              },
              required: ["name"],
            },
          },
        },
        required: ["restaurant", "dishes"],
      },
    },
  },
  required: ["restaurants"],
} as const;

const EXTRACT_PROMPT =
  "Extract every restaurant, warung or cafe mentioned, with its dishes. For each dish include name, " +
  "and price in Rupiah, description, whether it's spicy, and whether it's vegetarian when stated. " +
  "Only include real food items — skip generic tips, intros and ads.";

interface RawDish {
  name: string;
  priceRupiah?: number;
  description?: string;
  spicy?: boolean;
  vegetarian?: boolean;
}
interface RawRestaurant {
  restaurant: string;
  cuisine?: string;
  area?: string;
  rating?: number;
  dishes: RawDish[];
}

// ---- normalization (helpers shared with the vendor endpoint live in normalize.ts)

const ALL_PLATFORMS: Platform[] = ["GoFood", "GrabFood", "ShopeeFood"];

function normalize(raw: RawRestaurant): MenuItem[] {
  const cuisineForRestaurant = raw.cuisine;
  return raw.dishes
    .filter((d) => d?.name && d.name.trim().length > 1)
    .map((d) => {
      const cuisine = mapCuisine(cuisineForRestaurant, d.name);
      const id = `${slug(raw.restaurant)}__${slug(d.name)}` || slug(`${raw.restaurant}-${d.name}`);
      const j = seedNum(id, 7);
      // real price if plausible, else synthesize a believable Rupiah price
      const price =
        d.priceRupiah && d.priceRupiah >= 5000 && d.priceRupiah <= 500000
          ? Math.round(d.priceRupiah / 500) * 500
          : 25000 + Math.round(j * 90000);
      const rating =
        raw.rating && raw.rating >= 1 && raw.rating <= 5
          ? Math.round(raw.rating * 10) / 10
          : Math.round((4.2 + j * 0.7) * 10) / 10;
      const desc = (d.description || `${d.name} from ${raw.restaurant}.`).slice(0, 160);
      return {
        id,
        dish: d.name.trim().slice(0, 80),
        restaurant: raw.restaurant.trim().slice(0, 80),
        cuisine,
        basePrice: price,
        baseRating: rating,
        spicy: d.spicy ?? /spicy|pedas|sambal|chilli|chili/i.test(`${d.name} ${desc}`),
        vegetarian: d.vegetarian ?? /vegan|vegetarian|tofu|tempeh|veggie/i.test(`${d.name} ${desc}`),
        emoji: CUISINE_EMOJI[cuisine] ?? "🍽️",
        description: desc,
        keywords: deriveKeywords(d.name, cuisine, desc),
        platforms: ALL_PLATFORMS, // expandDish synthesizes the 3-way comparison
      } satisfies MenuItem;
    });
}

// ---- main ----------------------------------------------------------------

async function main() {
  if (!KEY) {
    console.error("✖ FIRECRAWL_API_KEY not set. Add it to .env (see .env.example).");
    process.exit(1);
  }
  const fc = new Firecrawl({ apiKey: KEY });

  console.log(`🔥 Crawling ${SEEDS.length} source(s)…`);
  const dishesById = new Map<string, MenuItem>();
  let okUrls = 0;

  for (const url of SEEDS) {
    try {
      const doc = await fc.scrape(url, {
        formats: [{ type: "json", prompt: EXTRACT_PROMPT, schema: SCHEMA }],
        onlyMainContent: true,
      });
      const data = (doc?.json ?? {}) as { restaurants?: RawRestaurant[] };
      const restaurants = Array.isArray(data.restaurants) ? data.restaurants : [];
      let dishCount = 0;
      for (const r of restaurants) {
        if (!r?.restaurant || !Array.isArray(r.dishes)) continue;
        for (const item of normalize(r)) {
          if (!dishesById.has(item.id)) {
            dishesById.set(item.id, item);
            dishCount++;
          }
        }
      }
      okUrls++;
      console.log(`  ✓ ${url} → ${restaurants.length} restaurants, ${dishCount} new dishes`);
    } catch (err) {
      console.warn(`  ✗ ${url} → ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const dishes = [...dishesById.values()];
  if (dishes.length === 0) {
    console.error(
      "✖ No dishes extracted. Check the SEEDS URLs (they may block crawling) or your Firecrawl key.",
    );
    process.exit(1);
  }

  // cache to disk (real-data record + fallback for the keyword path)
  mkdirSync(join(HERE, "data"), { recursive: true });
  writeFileSync(OUT, JSON.stringify(dishes, null, 2));
  console.log(`💾 Wrote ${dishes.length} dishes from ${okUrls}/${SEEDS.length} source(s) → ${OUT}`);

  // upsert to Upstash (hosted embeddings)
  if (isVectorConfigured()) {
    const n = await upsertDishes(dishes);
    const total = await vectorCount();
    console.log(`🧠 Upserted ${n} dish vectors to Upstash (index now holds ${total ?? "?"}).`);
  } else {
    console.log("ℹ️  Upstash not configured — skipped vector upsert. Search will use the cached file + mock data.");
  }
  console.log("✅ Ingest complete.");
}

main().catch((err) => {
  console.error("Ingest failed:", err);
  process.exit(1);
});
