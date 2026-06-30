import { Clock, MapPin, Navigation, Star } from "lucide-react";
import type { FoodResult } from "@shared/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PlatformAvatar, PlatformChip } from "@/components/platform-badge";
import { TAG_META } from "@/lib/platform";
import { cn, formatRupiah, mapsSearchUrl } from "@/lib/utils";

interface ResultCardProps {
  result: FoodResult;
  rank: number;
  onOrder: (result: FoodResult) => void;
}

export function ResultCard({ result, rank, onOrder }: ResultCardProps) {
  const isTop = rank === 0;
  const isVendor = result.source === "vendor";

  return (
    <div
      className={cn(
        "vb-animate-in rounded-2xl border bg-card p-4 shadow-sm transition-shadow hover:shadow-md",
        isTop ? "border-primary/40 ring-1 ring-primary/20" : "border-border",
      )}
      style={{ animationDelay: `${rank * 60}ms` }}
    >
      <div className="flex items-start gap-3">
        <div className="relative">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-muted text-3xl">
            {result.emoji}
          </div>
          <PlatformAvatar
            platform={result.platform}
            className="absolute -bottom-1.5 -right-1.5 h-6 w-6 rounded-lg border-2 border-card text-[10px]"
          />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="truncate font-bold leading-tight">{result.dish}</h3>
              <p className="truncate text-sm text-muted-foreground">{result.restaurant}</p>
            </div>
            <div className="shrink-0 text-right">
              <div className="font-bold text-primary">{formatRupiah(result.price)}</div>
              <div className="text-[11px] text-muted-foreground">
                {isVendor ? "direct" : `+${formatRupiah(result.deliveryFee)} delivery`}
              </div>
            </div>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1 font-medium text-foreground">
              <Star className="h-3.5 w-3.5 fill-[oklch(0.78_0.15_75)] text-[oklch(0.78_0.15_75)]" />
              {result.rating.toFixed(1)}
              {result.reviews > 0 && (
                <span className="font-normal text-muted-foreground">({result.reviews})</span>
              )}
            </span>

            {isVendor ? (
              result.address && (
                <span className="inline-flex min-w-0 items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{result.address}</span>
                </span>
              )
            ) : (
              <>
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5" />
                  {result.etaMinutes} min
                </span>
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5" />
                  {result.distanceKm} km
                </span>
              </>
            )}
            <PlatformChip platform={result.platform} />
          </div>
        </div>
      </div>

      {result.tags.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {result.tags.map((tag) => {
            const meta = TAG_META[tag];
            return (
              <Badge key={tag} variant={meta.variant}>
                <span aria-hidden>{meta.emoji}</span>
                {tag}
              </Badge>
            );
          })}
        </div>
      )}

      <div className="mt-3 flex items-center justify-between gap-3">
        <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{result.reason}</p>
        {isVendor ? (
          <Button asChild size="sm" variant="outline" className="shrink-0">
            <a
              href={mapsSearchUrl(result.restaurant, result.address)}
              target="_blank"
              rel="noopener noreferrer"
            >
              <Navigation className="h-4 w-4" />
              Directions
            </a>
          </Button>
        ) : (
          <Button size="sm" onClick={() => onOrder(result)} className="shrink-0">
            Order
          </Button>
        )}
      </div>
    </div>
  );
}
