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

// Route every /api/* request to this function.
export const config = { path: "/api/*" };
