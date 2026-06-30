import { useState } from "react";
import { KeyRound, ShieldCheck } from "lucide-react";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerDescription,
  DrawerFooter,
} from "@/components/ui/drawer";
import { Button } from "@/components/ui/button";

interface SettingsDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  serverConfigured: boolean;
  storedKey: string;
  onSaveKey: (key: string) => void;
}

export function SettingsDrawer({
  open,
  onOpenChange,
  serverConfigured,
  storedKey,
  onSaveKey,
}: SettingsDrawerProps) {
  const [value, setValue] = useState(storedKey);

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="pb-[max(1rem,env(safe-area-inset-bottom))]">
        <DrawerHeader>
          <div className="mx-auto mb-1 flex h-12 w-12 items-center justify-center rounded-full bg-accent">
            <KeyRound className="h-6 w-6 text-primary" />
          </div>
          <DrawerTitle className="text-center">Set up real voice</DrawerTitle>
          <DrawerDescription className="text-center">
            Voice uses the OpenAI Realtime API. You can talk to VoiceBite once a key is set.
          </DrawerDescription>
        </DrawerHeader>

        <div className="space-y-4 px-5">
          <div className="rounded-2xl border border-border bg-muted/40 p-3 text-sm">
            <p className="font-semibold">
              {serverConfigured ? "✅ Server key detected" : "Option A — server key (recommended)"}
            </p>
            <p className="mt-1 text-muted-foreground">
              {serverConfigured
                ? "An OPENAI_API_KEY is configured on the backend — voice is ready to use."
                : "Add OPENAI_API_KEY to a .env file next to the server and restart it. The key stays server-side."}
            </p>
          </div>

          <div>
            <p className="mb-1.5 text-sm font-semibold">Option B — paste a key (stored in this browser)</p>
            <input
              value={value}
              onChange={(e) => setValue(e.target.value)}
              type="password"
              placeholder="sk-proj-…"
              className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm outline-none focus:border-primary/50 focus:ring-2 focus:ring-primary/15"
              autoComplete="off"
            />
            <p className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
              <ShieldCheck className="h-3.5 w-3.5" />
              Kept in localStorage on this device and sent only to your backend to mint a token.
            </p>
          </div>
        </div>

        <DrawerFooter>
          <Button
            size="lg"
            onClick={() => {
              onSaveKey(value.trim());
              onOpenChange(false);
            }}
          >
            Save
          </Button>
          {storedKey && (
            <Button
              variant="ghost"
              onClick={() => {
                setValue("");
                onSaveKey("");
              }}
            >
              Clear saved key
            </Button>
          )}
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
