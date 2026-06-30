import type {
  SearchQuery,
  SearchResponse,
  VendorProfile,
  VendorSubmitResponse,
} from "@shared/types";

export interface HealthResponse {
  ok: boolean;
  voiceConfigured: boolean;
  authConfigured: boolean;
  vectorConfigured: boolean;
  base: string;
}

export interface VoiceSession {
  value: string; // ephemeral client token
  model: string;
  base: string;
  expires_at?: number;
}

async function postJson<T>(url: string, body: unknown, token?: string | null): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = (data && (data.detail || data.error)) || `${res.status} ${res.statusText}`;
    throw new Error(String(msg));
  }
  return data as T;
}

export function searchFood(query: SearchQuery): Promise<SearchResponse> {
  return postJson<SearchResponse>("/api/search", query);
}

export async function getHealth(): Promise<HealthResponse> {
  const res = await fetch("/api/health");
  return (await res.json()) as HealthResponse;
}

export function createVoiceSession(
  opts: { voice?: string; key?: string; token?: string | null; mode?: "customer" | "vendor" } = {},
): Promise<VoiceSession> {
  const { token, ...body } = opts;
  return postJson<VoiceSession>("/api/voice/session", body, token);
}

/** Submit a vendor profile (open — no auth) → writes it into the live search index. */
export function submitVendor(profile: VendorProfile): Promise<VendorSubmitResponse> {
  return postJson<VendorSubmitResponse>("/api/vendor", profile);
}

export interface OrderResponse {
  ok: boolean;
  orderId: string;
}

export function placeOrder(resultId: string, token?: string | null): Promise<OrderResponse> {
  return postJson<OrderResponse>("/api/order", { resultId }, token);
}
