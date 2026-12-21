import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { API_URL, ensureGuestSession } from "../lib/api";

type AuthValue = { user: User | null; loading: boolean };
const AuthContext = createContext<AuthValue>({ user: null, loading: true });

async function syncGuestToAccount(accessToken: string) {
  try {
    await fetch(`${API_URL}/api/session/sync`, {
      method: "POST",
      credentials: "include",
      headers: { Authorization: `Bearer ${accessToken}` },
    });
  } catch (error) {
    console.error("No se pudieron sincronizar los datos de invitado.", error);
  }
}

async function startGuestSession(force = false) {
  try {
    await ensureGuestSession(force);
  } catch (error) {
    console.error("No se pudo iniciar la sesión de invitado.", error);
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!supabase) {
      startGuestSession(true).finally(() => setLoading(false));
      return;
    }
    let alive = true;
    let subscription: { unsubscribe: () => void } | undefined;

    async function initialize() {
      await startGuestSession(true);
      const { data } = await supabase!.auth.getSession();
      if (!alive) return;
      setUser(data.session?.user ?? null);
      if (data.session?.access_token) await syncGuestToAccount(data.session.access_token);
      if (!alive) return;
      const auth = await supabase!.auth.onAuthStateChange((event, session) => {
        setUser(session?.user ?? null);
        if (event === "SIGNED_IN" && session?.access_token) {
          void syncGuestToAccount(session.access_token);
        } else if (event === "SIGNED_OUT") {
          void startGuestSession(true);
        }
      });
      subscription = auth.data.subscription;
      setLoading(false);
    }

    void initialize();
    return () => {
      alive = false;
      subscription?.unsubscribe();
    };
  }, []);

  return <AuthContext.Provider value={{ user, loading }}>{children}</AuthContext.Provider>;
}

export function useAuth() { return useContext(AuthContext); }
