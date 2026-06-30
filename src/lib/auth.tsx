import { createContext, useContext, type ReactNode } from "react";
import { useAuth, useClerk } from "@clerk/react";

/** Clerk is active only when a publishable key is provided at build time. */
export const CLERK_ENABLED = !!import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

export interface AuthBridge {
  /** Whether Clerk is configured at all. */
  enabled: boolean;
  /** Signed in? (Always true in ungated demo mode, so write actions just work.) */
  isSignedIn: boolean;
  /** Fetch a Clerk session token for the API, or null when ungated. */
  getToken: () => Promise<string | null>;
  /** Open the Clerk sign-in modal (no-op when ungated). */
  openSignIn: () => void;
}

const DEFAULT_BRIDGE: AuthBridge = {
  enabled: false,
  isSignedIn: true, // ungated demo mode — order/voice work without sign-in
  getToken: async () => null,
  openSignIn: () => {},
};

const AuthContext = createContext<AuthBridge>(DEFAULT_BRIDGE);

export function useAuthBridge(): AuthBridge {
  return useContext(AuthContext);
}

/** Mounts ONLY when Clerk is enabled, so Clerk hooks are always inside a provider. */
function ClerkBridge({ children }: { children: ReactNode }) {
  const { isSignedIn, getToken } = useAuth();
  const clerk = useClerk();
  const value: AuthBridge = {
    enabled: true,
    isSignedIn: !!isSignedIn,
    getToken: () => getToken(),
    openSignIn: () => clerk.openSignIn({}),
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/** Provides the auth bridge. When Clerk is off, the default (ungated) context applies. */
export function AuthBridgeProvider({ children }: { children: ReactNode }) {
  if (!CLERK_ENABLED) return <>{children}</>;
  return <ClerkBridge>{children}</ClerkBridge>;
}
