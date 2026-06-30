import { useCallback, useState } from "react";
import { toast } from "sonner";
import confetti from "canvas-confetti";
import { Check, Plus, Search, Sparkles, Store, Trash2 } from "lucide-react";
import type { VendorProfile } from "@shared/types";
import { VoiceOrb } from "@/components/voice-orb";
import { Transcript } from "@/components/transcript";
import { Button } from "@/components/ui/button";
import { useVoiceSession, type VoiceStatus } from "@/hooks/use-voice-session";
import { submitVendor } from "@/lib/api";

const STATUS_TEXT: Record<VoiceStatus, string> = {
  idle: "Tap to tell us about your restaurant — or fill it in below",
  connecting: "Connecting…",
  listening: "Listening… tell me your restaurant's name",
  thinking: "Got it…",
  speaking: "VoiceBite is speaking…",
  error: "Voice hit a snag — tap to retry, or use the form",
};

const EMPTY: VendorProfile = { name: "", cuisine: "", address: "", dishes: [{ name: "" }] };

interface VendorOnboardingProps {
  voiceAvailable: boolean;
  getToken: () => Promise<string | null>;
  onOpenVoiceSetup: () => void;
  onGoToSearch: (query: string) => void;
}

export function VendorOnboarding({
  voiceAvailable,
  getToken,
  onOpenVoiceSetup,
  onGoToSearch,
}: VendorOnboardingProps) {
  const [draft, setDraft] = useState<VendorProfile>(EMPTY);
  const [submitting, setSubmitting] = useState(false);
  const [live, setLive] = useState<{ vendorId: string; dishCount: number; firstDish: string } | null>(
    null,
  );

  // The vendor voice agent calls submit_vendor → fill the editable form.
  const onVendorSubmit = useCallback((profile: VendorProfile) => {
    setDraft((prev) => ({
      name: profile.name || prev.name,
      cuisine: profile.cuisine ?? prev.cuisine,
      address: profile.address || prev.address,
      description: profile.description ?? prev.description,
      dishes:
        Array.isArray(profile.dishes) && profile.dishes.length
          ? profile.dishes.map((d) => ({ ...d }))
          : prev.dishes,
    }));
    toast.success("Filled in from your voice — review and tap “Go live”.");
  }, []);

  const voice = useVoiceSession({ mode: "vendor", onVendorSubmit, getToken });

  const toggleVoice = useCallback(() => {
    if (voice.isLive || voice.status === "connecting") {
      voice.stop();
      return;
    }
    if (!voiceAvailable) {
      toast("Add an OpenAI key to use voice — or just fill in the form below.");
      onOpenVoiceSetup();
      return;
    }
    void voice.start();
  }, [voice, voiceAvailable, onOpenVoiceSetup]);

  // ---- form helpers ----
  const setField = <K extends keyof VendorProfile>(key: K, value: VendorProfile[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));
  const updateDish = (i: number, patch: Partial<VendorProfile["dishes"][number]>) =>
    setDraft((d) => ({ ...d, dishes: d.dishes.map((dish, idx) => (idx === i ? { ...dish, ...patch } : dish)) }));
  const addDish = () => setDraft((d) => ({ ...d, dishes: [...d.dishes, { name: "" }] }));
  const removeDish = (i: number) =>
    setDraft((d) => ({ ...d, dishes: d.dishes.filter((_, idx) => idx !== i) }));

  const cleanDishes = draft.dishes.filter((dish) => dish.name.trim().length > 1);
  const canSubmit = draft.name.trim() && draft.address.trim() && cleanDishes.length > 0;

  const goLive = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    try {
      const res = await submitVendor({ ...draft, dishes: cleanDishes });
      if (voice.isLive) voice.stop();
      confetti({ particleCount: 100, spread: 75, origin: { y: 0.6 }, colors: ["#ee5a2b", "#f59e0b", "#16a34a"] });
      setLive({ vendorId: res.vendorId, dishCount: res.dishCount, firstDish: cleanDishes[0].name });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't go live. Try again.");
    } finally {
      setSubmitting(false);
    }
  };

  if (live) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center px-4 pt-12 text-center">
        <div className="mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-success/15">
          <Check className="h-8 w-8 text-success" />
        </div>
        <h1 className="text-2xl font-extrabold tracking-tight">You're live on VoiceBite! 🎉</h1>
        <p className="mt-2 text-muted-foreground">
          <span className="font-semibold text-foreground">{draft.name}</span> and its{" "}
          {live.dishCount} dish{live.dishCount === 1 ? "" : "es"} are now in search. Customers who
          ask for what you serve can find you and get directions — even though you're not on any
          delivery app.
        </p>
        <Button size="lg" className="mt-6" onClick={() => onGoToSearch(live.firstDish || draft.name)}>
          <Search className="h-4 w-4" />
          See yourself in search
        </Button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md px-4 pb-40 pt-5">
      <div className="flex flex-col items-center gap-2 text-center">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3 py-1 text-xs font-semibold text-accent-foreground">
          <Store className="h-3.5 w-3.5" /> For restaurants
        </span>
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">Get found on VoiceBite</h1>
        <p className="max-w-xs text-sm text-muted-foreground">
          Not on any delivery app? Tell us about your place by voice — we'll list you so hungry
          customers can discover you and get directions.
        </p>

        <div className="mt-2">
          <VoiceOrb
            status={voice.status}
            isLive={voice.isLive}
            amplitudeRef={voice.amplitudeRef}
            onToggle={toggleVoice}
          />
        </div>
        <p className="text-sm font-medium text-muted-foreground" aria-live="polite">
          {STATUS_TEXT[voice.status]}
        </p>
      </div>

      {voice.isLive && (voice.turns.length > 0 || voice.liveUserText || voice.liveAssistantText) && (
        <div className="mt-4">
          <Transcript
            turns={voice.turns}
            liveUserText={voice.liveUserText}
            liveAssistantText={voice.liveAssistantText}
            status={voice.status}
          />
        </div>
      )}

      {/* editable profile (filled by voice, or type it in) */}
      <div className="mt-6 space-y-4 rounded-2xl border border-border bg-card p-4">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Sparkles className="h-4 w-4 text-primary" /> Your restaurant
        </div>

        <Field label="Restaurant name">
          <input
            value={draft.name}
            onChange={(e) => setField("name", e.target.value)}
            placeholder="e.g. Warung Ibu Oka"
            className={inputCls}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Cuisine">
            <input
              value={draft.cuisine ?? ""}
              onChange={(e) => setField("cuisine", e.target.value)}
              placeholder="e.g. Balinese"
              className={inputCls}
            />
          </Field>
          <Field label="Area / address">
            <input
              value={draft.address}
              onChange={(e) => setField("address", e.target.value)}
              placeholder="e.g. Ubud, Bali"
              className={inputCls}
            />
          </Field>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-semibold text-muted-foreground">Your best dishes</p>
          {draft.dishes.map((dish, i) => (
            <div key={i} className="flex items-center gap-2">
              <input
                value={dish.name}
                onChange={(e) => updateDish(i, { name: e.target.value })}
                placeholder="Dish name"
                className={`${inputCls} flex-1`}
              />
              <div className="relative w-28 shrink-0">
                <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                  Rp
                </span>
                <input
                  value={dish.price ?? ""}
                  onChange={(e) =>
                    updateDish(i, { price: e.target.value ? Number(e.target.value) : undefined })
                  }
                  inputMode="numeric"
                  placeholder="price"
                  className={`${inputCls} pl-7`}
                />
              </div>
              <button
                type="button"
                onClick={() => removeDish(i)}
                aria-label="Remove dish"
                className="shrink-0 rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-destructive"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={addDish}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
          >
            <Plus className="h-4 w-4" /> Add a dish
          </button>
        </div>
      </div>

      {/* sticky go-live bar */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border/70 bg-background/90 backdrop-blur-md">
        <div className="mx-auto max-w-md px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <Button size="lg" className="w-full" disabled={!canSubmit || submitting} onClick={goLive}>
            {submitting ? "Going live…" : "Go live on VoiceBite"}
          </Button>
        </div>
      </div>
    </div>
  );
}

const inputCls =
  "w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm outline-none focus:border-primary/50 focus:ring-2 focus:ring-primary/15";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}
