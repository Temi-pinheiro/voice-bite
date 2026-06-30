import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ClerkProvider } from "@clerk/react";
import App from "@/App";
import { Toaster } from "@/components/ui/sonner";
import { AuthBridgeProvider, CLERK_ENABLED } from "@/lib/auth";
import "@/styles.css";

const publishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

const app = (
  <AuthBridgeProvider>
    <App />
    <Toaster richColors />
  </AuthBridgeProvider>
);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {CLERK_ENABLED && publishableKey ? (
      <ClerkProvider publishableKey={publishableKey} afterSignOutUrl="/">
        {app}
      </ClerkProvider>
    ) : (
      app
    )}
  </StrictMode>,
);
