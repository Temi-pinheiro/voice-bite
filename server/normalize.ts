// Shared normalization helpers used by both the crawler (server/crawl.ts) and the
// vendor onboarding endpoint (server/index.ts) to turn loose text into MenuItems.

/** Our canonical cuisine labels (must match the search_food tool enum). */
export const CUISINES = [
  "Indonesian", "Balinese", "Fast Food", "Pizza", "Pasta", "Burgers", "Japanese", "Korean",
  "Chinese", "Thai", "Indian", "Middle Eastern", "Mexican", "Western", "Breakfast", "Healthy",
  "Seafood", "Dessert", "Drinks",
];

export const CUISINE_EMOJI: Record<string, string> = {
  Indonesian: "🍛", Balinese: "🍛", "Fast Food": "🍔", Pizza: "🍕", Pasta: "🍝", Burgers: "🍔",
  Japanese: "🍱", Korean: "🍜", Chinese: "🥟", Thai: "🍲", Indian: "🍛", "Middle Eastern": "🥙",
  Mexican: "🌮", Western: "🍽️", Breakfast: "🍳", Healthy: "🥗", Seafood: "🐟", Dessert: "🍰",
  Drinks: "🥤",
};

export function slug(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

/** Map a loose cuisine string (+ the dish name) to one of our canonical cuisines. */
export function mapCuisine(raw: string | undefined, dish: string): string {
  const hay = `${raw ?? ""} ${dish}`.toLowerCase();
  const exact = CUISINES.find((c) => c.toLowerCase() === (raw ?? "").trim().toLowerCase());
  if (exact) return exact;
  const hints: [RegExp, string][] = [
    [/pizza/, "Pizza"], [/pasta|spaghetti|carbonara/, "Pasta"], [/burger/, "Burgers"],
    [/sushi|ramen|udon|katsu|teriyaki|japan/, "Japanese"], [/korean|bibimbap|kimchi/, "Korean"],
    [/dim ?sum|chinese|kwetiau|wonton/, "Chinese"], [/thai|tom yum|pad /, "Thai"],
    [/biryani|curry|naan|india/, "Indian"], [/shawarma|kebab|falafel/, "Middle Eastern"],
    [/taco|burrito|mexic/, "Mexican"], [/steak|ribs|fish ?and ?chips|western/, "Western"],
    [/pancake|brunch|breakfast|eggs/, "Breakfast"], [/salad|bowl|healthy|vegan/, "Healthy"],
    [/seafood|prawn|fish|calamari|squid/, "Seafood"], [/cake|gelato|ice cream|dessert|sweet|martabak/, "Dessert"],
    [/coffee|kopi|tea|juice|smoothie|latte/, "Drinks"],
    [/babi guling|betutu|lawar|sate lilit|balinese|bali/, "Balinese"],
  ];
  for (const [re, c] of hints) if (re.test(hay)) return c;
  return "Indonesian"; // Bali default
}

export function deriveKeywords(dish: string, cuisine: string, desc: string): string[] {
  const words = `${dish} ${desc}`
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2);
  return Array.from(new Set([...words, cuisine.toLowerCase()])).slice(0, 12);
}

/** Deterministic pseudo-number (0..1) so synthesized prices/ratings are stable. */
export function seedNum(s: string, salt: number): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}
