import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export function isSupabaseBrowserConfigured(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return Boolean(
    url &&
      key &&
      url.startsWith("http") &&
      !url.includes("seu-projeto.supabase.co") &&
      key !== "sua-anon-key-aqui"
  );
}

let cachedBrowserClient: SupabaseClient | null = null;

/**
 * Singleton read/realtime Supabase browser client using public anon key.
 * Used exclusively for Realtime Broadcast + Presence in live sessions.
 */
export function getSupabaseBrowserClient(): SupabaseClient | null {
  if (typeof window === "undefined") return null;
  if (!isSupabaseBrowserConfigured()) return null;
  if (cachedBrowserClient) return cachedBrowserClient;

  cachedBrowserClient = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
      realtime: {
        params: {
          eventsPerSecond: 20,
        },
      },
    }
  );

  return cachedBrowserClient;
}
