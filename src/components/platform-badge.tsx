import type { Platform } from "@shared/types";
import { PLATFORM_META } from "@/lib/platform";
import { cn } from "@/lib/utils";

export function PlatformAvatar({ platform, className }: { platform: Platform; className?: string }) {
  const meta = PLATFORM_META[platform];
  return (
    <div
      className={cn(
        "flex shrink-0 items-center justify-center rounded-xl text-sm font-bold text-white",
        className,
      )}
      style={{ backgroundColor: meta.colorVar }}
      aria-hidden
    >
      {meta.short}
    </div>
  );
}

export function PlatformChip({ platform }: { platform: Platform }) {
  const meta = PLATFORM_META[platform];
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold"
      style={{ backgroundColor: `color-mix(in oklch, ${meta.colorVar} 14%, transparent)`, color: meta.colorVar }}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: meta.colorVar }} />
      {meta.label}
    </span>
  );
}
