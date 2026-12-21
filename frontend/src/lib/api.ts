import { supabase } from "./supabase";

export const API_URL = "https://neuralforge-api-qtzm.onrender.com";

let guestSessionReady = false;
let guestSessionPromise: Promise<void> | null = null;

export async function ensureGuestSession(force = false) {
  if (force) {
    guestSessionReady = false;
    guestSessionPromise = null;
  }
  if (guestSessionReady) return;
  if (!guestSessionPromise) {
    guestSessionPromise = fetch(`${API_URL}/api/session/guest`, { credentials: "include" })
      .then(response => {
        if (!response.ok) throw new Error("No se pudo iniciar la sesión de invitado.");
        guestSessionReady = true;
      })
      .finally(() => { guestSessionPromise = null; });
  }
  await guestSessionPromise;
}

export async function apiFetch(input: RequestInfo | URL, init: RequestInit = {}) {
  const { data } = await supabase?.auth.getSession() ?? { data: { session: null } };
  if (!data.session?.access_token) await ensureGuestSession();
  const headers = new Headers(init.headers);
  if (data.session?.access_token) headers.set("Authorization", `Bearer ${data.session.access_token}`);
  return fetch(input, { ...init, credentials: "include", headers });
}
