// VoiceBite local server (Bun). Delegates /api/* to the shared handler (server/handler.ts)
// — the same handler the Netlify Function uses — and serves the built frontend in prod.
// In dev, the Vite server (8080) proxies /api here. On Netlify there's NO long-lived
// server: the frontend is static and /api/* is a Netlify Function (netlify/functions/api).
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import { handleApiRequest, AUTH_CONFIGURED, VOICE_CONFIGURED } from "./handler";
import { isVectorConfigured } from "./vector";

const PORT = Number(process.env.API_PORT || process.env.PORT || 8099);
const HERE = fileURLToPath(new URL(".", import.meta.url));
const DIST = join(HERE, "..", "dist");

Bun.serve({
  port: PORT,
  hostname: "127.0.0.1",
  idleTimeout: 60,
  async fetch(req) {
    const apiResponse = await handleApiRequest(req);
    if (apiResponse) return apiResponse;

    // Static frontend (production only — in dev, Vite serves the app).
    const url = new URL(req.url);
    if (existsSync(DIST)) {
      const rel = url.pathname === "/" ? "/index.html" : url.pathname;
      const file = Bun.file(join(DIST, rel));
      if (await file.exists()) return new Response(file);
      const index = Bun.file(join(DIST, "index.html")); // SPA fallback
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
    `   voice: ${VOICE_CONFIGURED ? "✓" : "✗ (text search still works)"}` +
    `  ·  auth: ${AUTH_CONFIGURED ? "✓ Clerk" : "✗ (ungated demo mode)"}` +
    `  ·  vector: ${isVectorConfigured() ? "✓ Upstash" : "✗ (mock/cached data)"}`,
);
