import { supabase } from "./supabase";

export const API_URL = "https://neuralforge-api-qtzm.onrender.com";

export async function apiFetch(input: RequestInfo | URL, init: RequestInit = {}) {
  const { data } = await supabase?.auth.getSession() ?? { data: { session: null } };
  if (!data.session?.access_token) {
    await fetch(`${API_URL}/api/session/guest`, { credentials: "include" });
  }
  const headers = new Headers(init.headers);
  if (data.session?.access_token) headers.set("Authorization", `Bearer ${data.session.access_token}`);
  return fetch(input, { ...init, credentials: "include", headers });
}
