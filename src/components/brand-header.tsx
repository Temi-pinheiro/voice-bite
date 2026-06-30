import { Mic, KeyRound, LogIn, Store, UtensilsCrossed } from "lucide-react";
import { UserButton } from "@clerk/react";
import { useAuthBridge } from "@/lib/auth";

interface BrandHeaderProps {
  voiceConfigured: boolean;
  onOpenSettings: () => void;
  onHome: () => void;
  appMode: "customer" | "vendor";
  onToggleMode: () => void;
}

export function BrandHeader({
  voiceConfigured,
  onOpenSettings,
  onHome,
  appMode,
  onToggleMode,
}: BrandHeaderProps) {
  const { enabled, isSignedIn, openSignIn } = useAuthBridge();
  const toVendor = appMode === "customer";

  return (
    <header className="sticky top-0 z-30 border-b border-border/70 bg-background/80 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-lg items-center justify-between px-4">
        <button type="button" onClick={onHome} className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
            <Mic className="h-4 w-4" />
          </span>
          <span className="text-lg font-extrabold tracking-tight">VoiceBite</span>
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleMode}
            className="flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            {toVendor ? <Store className="h-3.5 w-3.5" /> : <UtensilsCrossed className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{toVendor ? "For restaurants" : "For diners"}</span>
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            className="flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: voiceConfigured ? "var(--success)" : "var(--muted-foreground)" }}
            />
            <KeyRound className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{voiceConfigured ? "Voice ready" : "Set up voice"}</span>
          </button>

          {enabled &&
            (isSignedIn ? (
              <UserButton />
            ) : (
              <button
                type="button"
                onClick={openSignIn}
                className="flex items-center gap-1.5 rounded-full bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90"
              >
                <LogIn className="h-3.5 w-3.5" />
                Sign in
              </button>
            ))}
        </div>
      </div>
    </header>
  );
}
