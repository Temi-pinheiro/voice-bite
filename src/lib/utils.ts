import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Keyless Google Maps link to a place (name + address) for "Get directions". */
export function mapsSearchUrl(restaurant: string, address?: string): string {
  const q = [restaurant, address].filter(Boolean).join(", ");
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q || "Bali")}`;
}

/** Format a number of Indonesian Rupiah as e.g. "Rp42.000" or compact "Rp42k". */
export function formatRupiah(value: number, compact = false): string {
  if (compact) {
    if (value >= 1000) return `Rp${Math.round(value / 1000)}k`;
    return `Rp${value}`;
  }
  return `Rp${value.toLocaleString("id-ID")}`;
}
