// Upstash Vector integration — semantic recall over crawled dishes.
// We store ONE vector per dish (text = dish + restaurant + cuisine + description +
// keywords) using Upstash's HOSTED embedding model, so we upsert/query plain text
// and Upstash does the embedding. The per-platform offers are synthesized at query
// time (see expandDish in food-data.ts), so we never store near-duplicate vectors.
import { Index } from "@upstash/vector";
import type { MenuItem } from "./food-data";

const URL = process.env.UPSTASH_VECTOR_REST_URL;
const TOKEN = process.env.UPSTASH_VECTOR_REST_TOKEN;
const NAMESPACE = "dishes";

/** Dish metadata stored alongside each vector (everything needed to expand + rank). */
export type DishMeta = MenuItem;

let _index: Index<DishMeta> | null = null;

export function isVectorConfigured(): boolean {
  return !!(URL && TOKEN);
}

function index(): Index<DishMeta> {
  if (!_index) _index = new Index<DishMeta>({ url: URL!, token: TOKEN! });
  return _index;
}

/** Build an Upstash metadata filter from the structured search params. */
export function buildFilter(params: {
  cuisine?: string | null;
  vegetarian?: boolean | null;
  maxPrice?: number | null;
}): string | undefined {
  const clauses: string[] = [];
  if (params.cuisine) clauses.push(`cuisine = '${params.cuisine.replace(/'/g, "")}'`);
  if (params.vegetarian) clauses.push(`vegetarian = true`);
  // basePrice is the pre-platform price; exact per-platform price is enforced after
  // expansion, so keep this loose (×1.15) to avoid dropping borderline dishes.
  if (params.maxPrice != null) clauses.push(`basePrice <= ${Math.round(params.maxPrice * 1.15)}`);
  return clauses.length ? clauses.join(" AND ") : undefined;
}

/** Upsert crawled dishes (hosted embeddings — we send text, Upstash embeds). */
export async function upsertDishes(items: MenuItem[]): Promise<number> {
  if (!isVectorConfigured() || items.length === 0) return 0;
  const ns = index().namespace(NAMESPACE);
  let n = 0;
  // Upstash accepts batches; chunk to be safe on large ingests.
  const CHUNK = 50;
  for (let i = 0; i < items.length; i += CHUNK) {
    const batch = items.slice(i, i + CHUNK).map((item) => ({
      id: item.id,
      data: embedText(item),
      metadata: item,
    }));
    await ns.upsert(batch);
    n += batch.length;
  }
  return n;
}

/** The text we embed for each dish. */
function embedText(item: MenuItem): string {
  return [item.dish, item.restaurant, item.cuisine, item.description, item.keywords.join(" ")]
    .filter(Boolean)
    .join(" — ");
}

export interface DishHit {
  item: MenuItem;
  score: number; // cosine similarity 0..1
}

/** Semantic search → returns matching dishes with similarity scores (best first). */
export async function vectorSearchDishes(
  query: string,
  params: { cuisine?: string | null; vegetarian?: boolean | null; maxPrice?: number | null },
  topK = 24,
): Promise<DishHit[]> {
  if (!isVectorConfigured()) return [];
  try {
    const res = await index()
      .namespace(NAMESPACE)
      .query({ data: query, topK, includeMetadata: true, filter: buildFilter(params) });
    return res
      .filter((r) => !!r.metadata)
      .map((r) => ({ item: r.metadata as DishMeta, score: r.score ?? 0 }));
  } catch (err) {
    // Index missing / no hosted embedding model / network — let the caller fall back.
    console.error("[vector] query failed, falling back:", err instanceof Error ? err.message : err);
    return [];
  }
}

/** Quick count of stored vectors (used by the ingest summary + health). */
export async function vectorCount(): Promise<number | null> {
  if (!isVectorConfigured()) return null;
  try {
    const info = await index().info();
    return info.vectorCount ?? 0;
  } catch {
    return null;
  }
}
