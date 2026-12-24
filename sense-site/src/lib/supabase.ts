import { createClient, type SupabaseClient } from "@supabase/supabase-js"

import { siteEnv } from "@/lib/env"

let publicClient: SupabaseClient | null = null
let authClient: SupabaseClient | null = null

/**
 * Public reader-site client: Project URL + publishable key only.
 * Must stay strictly anonymous (`anon`) because content_documents grants public column-scoped SELECT
 * exclusively to `anon`; signed-in readers would otherwise lose access to public articles.
 */
export function getSiteSupabase() {
  if (!siteEnv.isSupabaseConfigured) return null
  publicClient ??= createClient(
    siteEnv.supabaseUrl,
    siteEnv.supabasePublishableKey,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storageKey: "sense-site.public-anon",
      },
    },
  )
  return publicClient
}

/**
 * Separate Supabase Auth client for reader sessions (Email OTP / Magic Link).
 * Distinct storageKey prevents GoTrueClient conflicts with the public anon client.
 */
export function getReaderAuthSupabase() {
  if (!siteEnv.isSupabaseConfigured) return null
  authClient ??= createClient(
    siteEnv.supabaseUrl,
    siteEnv.supabasePublishableKey,
    {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: "pkce",
        storageKey: "sense-site.reader-auth",
      },
    },
  )
  return authClient
}
