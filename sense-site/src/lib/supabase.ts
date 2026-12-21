import { createClient, type SupabaseClient } from "@supabase/supabase-js"

import { siteEnv } from "@/lib/env"

let client: SupabaseClient | null = null

/** Reader-site client: Project URL + publishable key only. Public reads must not inherit a logged-in session. */
export function getSiteSupabase() {
  if (!siteEnv.isSupabaseConfigured) return null
  client ??= createClient(siteEnv.supabaseUrl, siteEnv.supabasePublishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storageKey: "sense-site.auth",
    },
  })
  return client
}
