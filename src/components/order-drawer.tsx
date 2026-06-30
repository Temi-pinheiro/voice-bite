import { useEffect, useState } from "react";
import confetti from "canvas-confetti";
import { toast } from "sonner";
import { Check, Clock, ExternalLink, Loader2, Star } from "lucide-react";
import type { FoodResult } from "@shared/types";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerDescription,
  DrawerFooter,
} from "@/components/ui/drawer";
import { Button } from "@/components/ui/button";
import { PlatformAvatar, PlatformChip } from "@/components/platform-badge";
import { formatRupiah } from "@/lib/utils";

interface OrderDrawerProps {
  result: FoodResult | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Confirm the order with the backend (authed). Throws on failure. */
  onPlaceOrder: (result: FoodResult) => Promise<void>;
}

export function OrderDrawer({ result, open, onOpenChange, onPlaceOrder }: OrderDrawerProps) {
  const [placed, setPlaced] = useState(false);
  const [placing, setPlacing] = useState(false);

  // reset the success state whenever the drawer opens with a (new) item
  useEffect(() => {
    if (open) {
      setPlaced(false);
      setPlacing(false);
    }
  }, [open, result?.id]);

  if (!result) return null;
  const total = result.price + result.deliveryFee;

  const placeOrder = async () => {
    setPlacing(true);
    try {
      await onPlaceOrder(result);
      setPlaced(true);
      confetti({
        particleCount: 90,
        spread: 70,
        origin: { y: 0.7 },
        colors: ["#ee5a2b", "#f59e0b", "#16a34a"],
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't place the order. Try again.");
    } finally {
      setPlacing(false);
    }
  };

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="pb-[max(1rem,env(safe-area-inset-bottom))]">
        {placed ? (
          <>
            <DrawerHeader>
              <div className="mx-auto mb-1 flex h-14 w-14 items-center justify-center rounded-full bg-success/15">
                <Check className="h-7 w-7 text-success" />
              </div>
              <DrawerTitle className="text-center">Handing you to {result.platform}</DrawerTitle>
              <DrawerDescription className="text-center">
                Your {result.dish} from {result.restaurant} is ready to check out on{" "}
                {result.platform}. (Demo — no real order is placed.)
              </DrawerDescription>
            </DrawerHeader>
            <DrawerFooter>
              <Button size="lg" onClick={() => onOpenChange(false)}>
                Done
              </Button>
            </DrawerFooter>
          </>
        ) : (
          <>
            <DrawerHeader>
              <DrawerTitle>Confirm your pick</DrawerTitle>
              <DrawerDescription>
                VoiceBite hands you to the platform to complete checkout.
              </DrawerDescription>
            </DrawerHeader>

            <div className="px-5">
              <div className="flex items-center gap-3 rounded-2xl border border-border bg-muted/40 p-3">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-muted text-3xl">
                  {result.emoji}
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="truncate font-bold leading-tight">{result.dish}</h3>
                  <p className="truncate text-sm text-muted-foreground">{result.restaurant}</p>
                  <div className="mt-1 flex items-center gap-2">
                    <PlatformChip platform={result.platform} />
                    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                      <Star className="h-3.5 w-3.5 fill-[oklch(0.78_0.15_75)] text-[oklch(0.78_0.15_75)]" />
                      {result.rating.toFixed(1)}
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                      <Clock className="h-3.5 w-3.5" />
                      {result.etaMinutes} min
                    </span>
                  </div>
                </div>
                <PlatformAvatar platform={result.platform} className="h-9 w-9" />
              </div>

              <p className="mt-3 text-sm text-muted-foreground">{result.description}</p>

              <div className="mt-4 space-y-1.5 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Item</span>
                  <span>{formatRupiah(result.price)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Delivery</span>
                  <span>{formatRupiah(result.deliveryFee)}</span>
                </div>
                <div className="flex justify-between border-t border-border pt-1.5 font-bold">
                  <span>Total</span>
                  <span className="text-primary">{formatRupiah(total)}</span>
                </div>
              </div>
            </div>

            <DrawerFooter>
              <Button size="lg" onClick={placeOrder} disabled={placing}>
                {placing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ExternalLink className="h-4 w-4" />
                )}
                {placing ? "Placing…" : `Order on ${result.platform}`}
              </Button>
              <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={placing}>
                Keep looking
              </Button>
            </DrawerFooter>
          </>
        )}
      </DrawerContent>
    </Drawer>
  );
}
