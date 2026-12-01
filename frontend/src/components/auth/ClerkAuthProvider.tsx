import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ClerkProvider, useAuth } from "@clerk/react";
import { dark } from "@clerk/ui/themes";
import { setActiveCompany, setTokenGetter } from "@/lib/api";
import { queryClient } from "@/lib/queryClient";

const appearance = {
  theme: dark,
  variables: {
    colorPrimary: "#2563EB",
    colorPrimaryForeground: "#FFFFFF",
    colorBackground: "#131D2E",
    colorForeground: "#F8FAFC",
    colorInput: "#101827",
    colorInputForeground: "#F8FAFC",
    colorBorder: "#26354F",
    fontFamily: "'Inter Variable', sans-serif",
    borderRadius: "0.7rem",
  },
  captcha: { theme: "dark" as const },
};

interface ClerkConfig { enabled: boolean; publishable_key: string; proxy_url: string }

// Registers Clerk's getToken for the fetch layer synchronously, before child queries run.
function AuthBridge({ children }: { children: React.ReactNode }) {
  const { getToken, isSignedIn, userId, isLoaded } = useAuth();
  const lastUser = useRef<string | null | undefined>(undefined);
  if (isLoaded && lastUser.current !== (userId ?? null)) {
    // Account switched (or signed out) without a full reload: drop every cached company record.
    if (lastUser.current !== undefined) {
      queryClient.clear();
      setActiveCompany(null);
    }
    lastUser.current = userId ?? null;
  }
  setTokenGetter(isSignedIn ? () => getToken() : null);
  return <>{children}</>;
}

export default function ClerkAuthProvider({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const [config, setConfig] = useState<ClerkConfig | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async (attempt = 0): Promise<void> => {
      try {
        const cfg = (await (await fetch(`/api/clerk/config`)).json()) as ClerkConfig;
        if (cfg.enabled) {
          if (!cancelled) setConfig(cfg);
          return;
        }
      } catch {
        /* backend restarting — retry */
      }
      if (cancelled) return;
      if (attempt >= 20) {
        setUnavailable(true);
        return;
      }
      setTimeout(() => void load(attempt + 1), 1500);
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  if (unavailable)
    return <p style={{ padding: 24 }}>O acesso está indisponível no momento. Atualize a página para tentar novamente.</p>;
  if (!config) return null;
  return (
    <ClerkProvider
      publishableKey={config.publishable_key}
      proxyUrl={config.proxy_url || undefined}
      appearance={appearance}
      routerPush={(to: string) => navigate(to)}
      routerReplace={(to: string) => navigate(to, { replace: true })}
      signInUrl="/sign-in"
      signUpUrl="/sign-up"
      signInFallbackRedirectUrl="/app"
      signUpFallbackRedirectUrl="/app"
      afterSignOutUrl="/"
    >
      <AuthBridge>{children}</AuthBridge>
    </ClerkProvider>
  );
}
