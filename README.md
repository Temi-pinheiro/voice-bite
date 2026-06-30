# 🍔 VoiceBite — demo webapp

**One voice. Every food platform.** A mobile-first, voice-first food-ordering aggregator
demo: say what you're craving and VoiceBite finds the best option across **GoFood**,
**GrabFood** and **ShopeeFood** — ranked by price, speed and rating — then hands you off
to the platform to check out.

This repo is the actual product app (frontend + a small backend) that sits behind the
"Try Demo" button on the marketing page. Browsing/search are open; **signing in (Clerk)
is required to place an order or start a voice session**. Real restaurant/dish data can
be crawled with **Firecrawl** and searched semantically via **Upstash Vector**; without
those keys it falls back to a built-in catalog. The final "order" is a simulated handoff
— no real order is placed.

![flow](docs/flow.png)

## What's in the box

- **Frontend** — Vite + React 19 + TypeScript + Tailwind v4 + shadcn/ui. Mobile-first,
  fully responsive. Warm orange / navy brand to match the marketing site.
- **Auth** — [Clerk](https://clerk.com) (`@clerk/react` + `@clerk/backend`). Browsing is
  open; **Order** and **voice** require sign-in and the backend verifies the session token.
- **Backend** — a tiny [Bun](https://bun.sh) server:
  - `POST /api/voice/session` — mints a short-lived **OpenAI Realtime** token (auth-gated).
    Your OpenAI key stays server-side; the browser only sees an ephemeral token.
  - `POST /api/search` — hybrid search: **Upstash Vector** semantic recall over crawled
    data → re-ranked by the same price/speed/rating logic (budgets like "under Rp50k",
    cuisine, "spicy", "vegetarian", "cheapest/fastest/top rated"). Open (no auth).
  - `POST /api/order` — confirms the (demo) handoff (auth-gated).
  - `GET /api/health` — which capabilities are configured (voice/auth/vector).
- **Crawler** — `bun run ingest` uses **Firecrawl** to pull real Bali restaurant/menu data
  → caches `server/data/listings.json` → upserts one vector per dish to Upstash.
- **Vendor layer** — restaurants **not on any app** self-onboard by voice or form
  (`POST /api/vendor`, open) → written into the vector DB → shown in search as **Direct**
  results with a **Get directions** (Google Maps) button instead of Order.

## The demo flow

1. Tap the mic (or type) and say e.g. _"I want spicy fried chicken under Rp50,000."_
2. The voice agent calls the **`search_food`** tool → hybrid search ranks options.
3. Ranked cards render with **Cheapest / Fastest / Top Rated / Best Value** tags, prices
   in Rupiah, ratings and ETAs across GoFood, GrabFood and ShopeeFood.
4. Tap **Order** → (sign in if you haven't) → confirmation sheet → simulated handoff 🎉.

> The agent is **ears + mouth only**: it has no food knowledge of its own and must call
> `search_food` for every recommendation, so it can never invent a restaurant or price.

## Vendors — get listed without being on an app

Open **For restaurants** in the header (or visit `/vendor`). A restaurant owner can:

1. **Talk it through** — tap the mic; the agent asks for the name, cuisine, address and a
   few best dishes, then calls `submit_vendor` to fill an **editable profile** on screen.
   (No OpenAI key? Just type it into the same form.)
2. Tap **Go live** → `POST /api/vendor` normalizes the dishes, writes them to the vector
   DB, and they appear in customer search immediately — tagged **Direct**, with a small
   visibility boost, and a **Get directions** button instead of Order.

Onboarding is **open** (no sign-in). The cross-platform comparison doesn't apply to a
Direct vendor (they're on no app), so it shows as a single listing.

## How the data works (important)

No public source — API or scraper — provides **cross-platform** (GoFood vs GrabFood vs
ShopeeFood) price comparison for the same dish. So the crawler produces **real**
restaurants, dishes, prices and ratings, and the "same dish across 3 platforms"
comparison is **synthesized deterministically** (`expandDish` in `server/food-data.ts`)
and labelled as a demo. Vector search runs over the real crawled text.

## Prerequisites

- [Bun](https://bun.sh) `≥ 1.2` (backend + package manager)

## Setup & run

```bash
bun install
cp .env.example .env     # then fill in the keys you have (all are optional)
bun run dev
```

`bun run dev` starts **two** processes:

- the Bun API on `http://localhost:8099`
- the Vite app on **`http://localhost:8080`** ← open this

The Vite dev server proxies `/api/*` to the Bun server, so you only open one URL.

### Keys (all optional — the app degrades gracefully)

| Feature | Env vars | Without it |
|---|---|---|
| **Voice** | `OPENAI_API_KEY` (Realtime access) | mic disabled; **text search still works** |
| **Auth** | `VITE_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | app runs **ungated** (order/voice open) |
| **Real data** | `FIRECRAWL_API_KEY` (for `bun run ingest`) | uses the built-in mock catalog |
| **Vector search** | `UPSTASH_VECTOR_REST_URL`, `UPSTASH_VECTOR_REST_TOKEN` | falls back to keyword search |

For voice you can also paste a key in the UI (**Set up voice**), stored only in your
browser's localStorage and sent only to your backend to mint a token.

### Crawl real data

Create an Upstash Vector index **with a hosted embedding model** (e.g.
`text-embedding-3-small`), add the Firecrawl + Upstash keys to `.env`, then:

```bash
bun run ingest     # crawls SEEDS in server/crawl.ts → listings.json → Upstash
```

Edit the `SEEDS` array in `server/crawl.ts` to point at your preferred Bali food pages.

## Production build

```bash
bun run build      # typechecks, then builds the frontend to ./dist
bun run start      # Bun serves ./dist AND the API on http://localhost:8099
```

## Handy

- **Deep link:** `…/?q=cheapest%20pizza` runs a search on load (great for shareable demos).
- **Typecheck:** `bun run typecheck`

## Project structure

```
voicebite-app/
├─ server/              # Bun backend
│  ├─ index.ts          #   routes + Clerk verification + POST /api/vendor (open)
│  ├─ ranking.ts        #   hybrid search: vector recall → re-rank; vendor merge + tags
│  ├─ vector.ts         #   Upstash Vector client (upsert/query, metadata filters)
│  ├─ crawl.ts          #   `bun run ingest` — Firecrawl → normalize → Upstash
│  ├─ normalize.ts      #   shared text→MenuItem helpers (crawler + vendor)
│  ├─ food-data.ts      #   mock catalog + expandDish (platform synth / Direct vendor)
│  ├─ data/*.json       #   crawled (listings) + vendor caches (generated, gitignored)
│  └─ util.ts
├─ shared/types.ts      # types shared by client + server
├─ src/
│  ├─ App.tsx           # the single-page flow + auth gating
│  ├─ hooks/use-voice-session.ts   # OpenAI Realtime over WebRTC + tool calls
│  ├─ lib/auth.tsx      # Clerk auth bridge (safe when Clerk is off)
│  ├─ components/       # voice orb, result cards, drawers, transcript, header, …
│  │  ├─ vendor-onboarding.tsx   # "For restaurants" voice/form onboarding
│  │  └─ ui/            # shadcn/ui primitives
│  └─ lib/              # api client, platform meta, utils
└─ vite.config.ts       # dev proxy /api → :8099, @ and @shared aliases
```

## Notes / limitations (it's a demo)

- Cross-platform price comparison is **synthesized** (see "How the data works"); the
  crawled restaurants/dishes/prices/ratings are real.
- No database — orders are a simulated handoff; `/api/order` just confirms it.
- Costs: OpenAI Realtime ~5–10¢/min; Firecrawl + Upstash + Clerk have free tiers.
- Without any keys, the app still runs end-to-end on the mock catalog, ungated.
