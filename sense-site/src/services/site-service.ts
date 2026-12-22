import type { EntryPage, EntryQuery, SiteEntry, SiteEntryBody, SiteInfo } from "@/contracts/site"

/**
 * One read surface for every page, backed by Supabase Data API and RLS.
 */
export interface SiteService {
  getSite(): Promise<SiteInfo>
  listEntries(query: EntryQuery): Promise<EntryPage>
  getEntry(slug: string): Promise<SiteEntry | null>
  readEntry(entry: SiteEntry): Promise<SiteEntryBody>
}

export class SiteServiceError extends Error {
  readonly kind: "unavailable" | "forbidden" | "network" | "invalid"
  constructor(kind: SiteServiceError["kind"], message: string) {
    super(message)
    this.kind = kind
  }
}

let override: SiteService | null = null
let cached: Promise<SiteService> | null = null

export async function getSiteService(): Promise<SiteService> {
  if (override) return override
  // Compared at build time: the preview data never reaches a live or demo bundle.
  if (import.meta.env.MODE === "preview")
    cached ??= Promise.all([import("@/preview/preview-site-service"), import("@/preview/entries.json")]).then(
      ([m, data]) => m.createPreviewSiteService(data.default),
    )
  else cached ??= import("@/services/supabase-site-service").then((m) => m.createSupabaseSiteService())
  return cached
}

/** Test hook: replace the active implementation. */
export function setSiteServiceForTests(service: SiteService | null) {
  override = service
  cached = null
}
