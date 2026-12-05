import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export function isSupabaseConfigured(): boolean {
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

export function isSupabaseAdminConfigured(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  return Boolean(
    url &&
      secretKey &&
      url.startsWith("http") &&
      !secretKey.includes("sua-secret-key")
  );
}

let cachedReadClient: SupabaseClient | null = null;
let cachedAdminClient: SupabaseClient | null = null;

/**
 * Read-only public client using NEXT_PUBLIC_SUPABASE_ANON_KEY (publishable key).
 * Subject to read-only RLS policies once migration 003 is applied.
 */
export function getSupabaseServerClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (cachedReadClient) return cachedReadClient;

  cachedReadClient = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    }
  );

  return cachedReadClient;
}

/**
 * Privileged server-only write client using SUPABASE_SECRET_KEY (never exposed to browser).
 * Falls back to the public client ONLY when SUPABASE_SECRET_KEY is not yet configured.
 * Callers MUST enforce `requireWriteAuth(request)` before invoking any write repository method.
 */
export function getSupabaseAdminClient(): SupabaseClient | null {
  if (!isSupabaseAdminConfigured()) {
    return getSupabaseServerClient();
  }
  if (cachedAdminClient) return cachedAdminClient;

  cachedAdminClient = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SECRET_KEY!,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    }
  );

  return cachedAdminClient;
}
