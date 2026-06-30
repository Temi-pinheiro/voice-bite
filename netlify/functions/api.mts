// Netlify Function that serves the whole VoiceBite API at /api/* (same-origin).
// Reuses the exact handler the local Bun server uses — see server/handler.ts.
import { handleApiRequest } from "../../server/handler";

export default async (req: Request): Promise<Response> => {
  const res = await handleApiRequest(req);
  return res ?? new Response(JSON.stringify({ error: "not_found" }), {
    status: 404,
    headers: { "Content-Type": "application/json" },
  });
};

// NOTE: routing is done via the redirect in netlify.toml (/api/* →
// /.netlify/functions/api/:splat), which handleApiRequest() normalizes back to
// /api/*. We deliberately do NOT set `config.path` here — combining it with the
// redirect made the legacy /.netlify/functions/api path 404.
