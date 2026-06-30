import type { OfferTag, Platform } from "@shared/types";

export const PLATFORM_META: Record<Platform, { short: string; colorVar: string; label: string }> = {
  GoFood: { short: "GO", colorVar: "var(--gofood)", label: "GoFood" },
  GrabFood: { short: "GR", colorVar: "var(--grabfood)", label: "GrabFood" },
  ShopeeFood: { short: "SH", colorVar: "var(--shopeefood)", label: "ShopeeFood" },
  Direct: { short: "★", colorVar: "var(--primary)", label: "Direct" },
};

export const TAG_META: Record<
  OfferTag,
  { variant: "default" | "success" | "warning" | "secondary"; emoji: string }
> = {
  "Best Value": { variant: "default", emoji: "✨" },
  Cheapest: { variant: "success", emoji: "💸" },
  Fastest: { variant: "secondary", emoji: "⚡" },
  "Top Rated": { variant: "warning", emoji: "⭐" },
  Direct: { variant: "default", emoji: "📍" },
};

export const ALL_PLATFORMS: Platform[] = ["GoFood", "GrabFood", "ShopeeFood"];
