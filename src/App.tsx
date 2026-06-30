import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import type { FoodResult, SearchResponse } from "@shared/types";
import { BrandHeader } from "@/components/brand-header";
import { VoiceOrb } from "@/components/voice-orb";
import { Transcript } from "@/components/transcript";
import { ExampleChips } from "@/components/example-chips";
import { ResultsList } from "@/components/results-list";
import { TextSearchBar } from "@/components/text-search-bar";
import { OrderDrawer } from "@/components/order-drawer";
import { SettingsDrawer } from "@/components/settings-drawer";
import { VendorOnboarding } from "@/components/vendor-onboarding";
import { useVoiceSession, type VoiceStatus } from "@/hooks/use-voice-session";
import { getHealth, placeOrder, searchFood } from "@/lib/api";
import { useAuthBridge } from "@/lib/auth";

const KEY_STORAGE = "vb_openai_key";

const STATUS_TEXT: Record<VoiceStatus, string> = {
  idle: "Tap to speak — or type below",
  connecting: "Connecting…",
  listening: "Listening…",
  thinking: "Finding the best options…",
  speaking: "VoiceBite is speaking…",
  error: "Voice hit a snag — tap to retry",
};

type AppMode = "customer" | "vendor";

export default function App() {
  const [serverConfigured, setServerConfigured] = useState(false);
  const [storedKey, setStoredKey] = useState<string>(() => localStorage.getItem(KEY_STORAGE) || "");
  const [results, setResults] = useState<SearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<FoodResult | null>(null);
  const [orderOpen, setOrderOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [appMode, setAppMode] = useState<AppMode>(() =>
    typeof window !== "undefined" && window.location.pathname === "/vendor" ? "vendor" : "customer",
  );

  const { isSignedIn, openSignIn, getToken } = useAuthBridge();

  const onResults = useCallback((res: SearchResponse) => {
    setResults(res);
    setLoading(false);
  }, []);

  const voice = useVoiceSession({ apiKey: storedKey || undefined, onResults, getToken });

  useEffect(() => {
    getHealth()
      .then((h) => setServerConfigured(h.voiceConfigured))
      .catch(() => setServerConfigured(false));
  }, []);

  // Deep link: /?q=spicy+fried+chicken runs a search on load (handy for sharing demos).
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("q");
    if (!q) return;
    setLoading(true);
    searchFood({ query: q })
      .then(onResults)
      .catch(() => setLoading(false));
  }, [onResults]);

  // Keep mode in sync with browser back/forward (/ vs /vendor).
  useEffect(() => {
    const onPop = () =>
      setAppMode(window.location.pathname === "/vendor" ? "vendor" : "customer");
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // Surface voice errors as toasts; nudge to settings if it's a key problem.
  useEffect(() => {
    if (!voice.error) return;
    toast.error(voice.error);
    if (/no_key|key|401|forbidden/i.test(voice.error)) setSettingsOpen(true);
  }, [voice.error]);

  const setMode = useCallback(
    (m: AppMode) => {
      if (voice.isLive) voice.stop(); // stop the customer mic when leaving
      setAppMode(m);
      const path = m === "vendor" ? "/vendor" : "/";
      if (window.location.pathname !== path) window.history.pushState(null, "", path);
    },
    [voice],
  );

  const voiceAvailable = serverConfigured || !!storedKey;

  const handleQuery = useCallback(
    (text: string) => {
      const t = text.trim();
      if (!t) return;
      if (voice.isLive) {
        // Route typed text through the live agent so it replies by voice + searches.
        voice.sendText(t);
        return;
      }
      setLoading(true);
      searchFood({ query: t })
        .then(onResults)
        .catch((e) => {
          setLoading(false);
          toast.error(e instanceof Error ? e.message : "Search failed");
        });
    },
    [voice, onResults],
  );

  const toggleVoice = useCallback(() => {
    if (voice.isLive || voice.status === "connecting") {
      voice.stop();
      return;
    }
    if (!isSignedIn) {
      toast("Sign in to start a voice session.");
      openSignIn();
      return;
    }
    if (!voiceAvailable) {
      toast("Add an OpenAI key to talk — or just type your order below.");
      setSettingsOpen(true);
      return;
    }
    void voice.start();
  }, [voice, voiceAvailable, isSignedIn, openSignIn]);

  const handleSaveKey = useCallback((key: string) => {
    setStoredKey(key);
    if (key) {
      localStorage.setItem(KEY_STORAGE, key);
      toast.success("Voice key saved — tap the mic to talk.");
    } else {
      localStorage.removeItem(KEY_STORAGE);
    }
  }, []);

  const openOrder = useCallback(
    (r: FoodResult) => {
      if (!isSignedIn) {
        toast("Sign in to place your order.");
        openSignIn();
        return;
      }
      setSelected(r);
      setOrderOpen(true);
    },
    [isSignedIn, openSignIn],
  );

  // Confirm the order with the backend (authed); the drawer shows success after.
  const handlePlaceOrder = useCallback(
    async (r: FoodResult) => {
      const token = await getToken();
      await placeOrder(r.id, token);
    },
    [getToken],
  );

  const goHome = useCallback(() => {
    setMode("customer");
    setResults(null);
    setLoading(false);
  }, [setMode]);

  // From the vendor "go live" success → jump to customer search for the new dish.
  const goToSearchFromVendor = useCallback(
    (query: string) => {
      setMode("customer");
      setLoading(true);
      searchFood({ query })
        .then(onResults)
        .catch(() => setLoading(false));
    },
    [setMode, onResults],
  );

  const showHero = !results && !loading;

  if (appMode === "vendor") {
    return (
      <div className="flex min-h-dvh flex-col bg-background">
        <BrandHeader
          voiceConfigured={voiceAvailable}
          onOpenSettings={() => setSettingsOpen(true)}
          onHome={goHome}
          appMode={appMode}
          onToggleMode={() => setMode("customer")}
        />
        <main className="flex-1">
          <VendorOnboarding
            voiceAvailable={voiceAvailable}
            getToken={getToken}
            onOpenVoiceSetup={() => setSettingsOpen(true)}
            onGoToSearch={goToSearchFromVendor}
          />
        </main>
        <SettingsDrawer
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          serverConfigured={serverConfigured}
          storedKey={storedKey}
          onSaveKey={handleSaveKey}
        />
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <BrandHeader
        voiceConfigured={voiceAvailable}
        onOpenSettings={() => setSettingsOpen(true)}
        onHome={goHome}
        appMode={appMode}
        onToggleMode={() => setMode("vendor")}
      />

      <main className="mx-auto w-full max-w-lg flex-1 px-4 pb-36 pt-5">
        <div className="flex flex-col items-center gap-2 text-center">
          {showHero && (
            <>
              <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
                What are you craving?
              </h1>
              <p className="max-w-xs text-sm text-muted-foreground">
                Tap the mic and just say it. VoiceBite finds the best pick across GoFood, GrabFood
                and ShopeeFood.
              </p>
            </>
          )}

          <div className={showHero ? "mt-2" : "mt-0"}>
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

        {showHero && (
          <div className="mt-5">
            <ExampleChips onPick={handleQuery} />
          </div>
        )}

        {(results || loading) && (
          <div className="mt-6">
            <ResultsList data={results} loading={loading} onOrder={openOrder} />
          </div>
        )}
      </main>

      {/* sticky text input — always available, works without a voice key */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border/70 bg-background/90 backdrop-blur-md">
        <div className="mx-auto max-w-lg px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <TextSearchBar
            onSubmit={handleQuery}
            placeholder={voice.isLive ? "Type to the agent…" : "Type what you're craving…"}
          />
        </div>
      </div>

      <OrderDrawer
        result={selected}
        open={orderOpen}
        onOpenChange={setOrderOpen}
        onPlaceOrder={handlePlaceOrder}
      />
      <SettingsDrawer
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        serverConfigured={serverConfigured}
        storedKey={storedKey}
        onSaveKey={handleSaveKey}
      />
    </div>
  );
}
