// Types shared between the Bun backend and the React frontend.

// "Direct" = a vendor that isn't on any delivery app (onboarded via voice/form).
export type Platform = "GoFood" | "GrabFood" | "ShopeeFood" | "Direct";

export type OfferTag = "Cheapest" | "Fastest" | "Top Rated" | "Best Value" | "Direct";

export type SortMode = "best" | "cheapest" | "fastest" | "rating";

/** Where a listing came from: the mock/crawled catalog, or a self-onboarded vendor. */
export type ListingSource = "catalog" | "vendor";

/** A single rankable listing: one dish, on one platform (or "Direct" for a vendor). */
export interface FoodResult {
  id: string;
  dish: string;
  restaurant: string;
  platform: Platform;
  price: number; // dish price in Rupiah
  deliveryFee: number; // in Rupiah (0 for Direct vendors)
  rating: number; // 0..5, one decimal
  reviews: number;
  etaMinutes: number; // 0 for Direct vendors (no delivery)
  distanceKm: number;
  cuisine: string;
  spicy: boolean;
  vegetarian: boolean;
  emoji: string; // simple emoji "thumbnail" for the demo
  description: string;
  keywords?: string[]; // server-side ranking signal (not rendered by the client)
  source: ListingSource;
  address?: string; // for Direct vendors — used by "Get directions"
  tags: OfferTag[]; // assigned per result set (Cheapest / Fastest / ...)
  /** short reason this match ranked where it did — shown + spoken */
  reason: string;
}

/** One dish a vendor reports during onboarding. */
export interface VendorDishInput {
  name: string;
  price?: number; // Rupiah
  rating?: number; // 0..5
  signature?: boolean; // a highest-rated / popular item
  spicy?: boolean;
  vegetarian?: boolean;
  description?: string;
}

/** A vendor's self-reported profile, captured by voice or the form. */
export interface VendorProfile {
  name: string;
  description?: string;
  cuisine?: string;
  address: string;
  dishes: VendorDishInput[];
}

export interface VendorSubmitResponse {
  ok: boolean;
  vendorId: string;
  dishCount: number;
}

/** Parameters the voice agent (or text box) sends to /api/search. */
export interface SearchQuery {
  query: string;
  maxPrice?: number | null;
  cuisine?: string | null;
  sort?: SortMode | null;
  spicy?: boolean | null;
  vegetarian?: boolean | null;
}

export interface SearchResponse {
  query: SearchQuery;
  /** one-line natural-language summary the voice agent can speak verbatim */
  summary: string;
  results: FoodResult[]; // ranked, best first
  totalConsidered: number;
  appliedMaxPrice: number | null;
  appliedCuisine: string | null;
}
