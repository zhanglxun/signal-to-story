import type { SiteEntry } from "@/contracts/site"
import { clampLimit, normalizeKeyword } from "@/contracts/site"
import type { SiteService } from "@/services/site-service"
import { mapEntry, sanitizeBody } from "@/services/supabase-site-service"

/** Same shape as a published row in content_documents. */
export type PreviewRow = Parameters<typeof mapEntry>[0] & {
  published_body: string
}

/** Local preview of collected drafts in the real reader UI. Used only by `npm run dev:preview`. */
export function createPreviewSiteService(rows: PreviewRow[]): SiteService {
  const all = rows
    .map((row) => ({ row, entry: mapEntry(row) }))
    .sort((a, b) => b.entry.published_at.localeCompare(a.entry.published_at))
  const matches = (value: string, keyword: string) =>
    value.toLowerCase().includes(keyword.toLowerCase())

  return {
    async getSite() {
      return { name: "星火工厂 · Signal to Story", description: "" }
    },
    async listEntries(query) {
      const keyword = normalizeKeyword(query.keyword)
      const found: SiteEntry[] = all
        .map((item) => item.entry)
        .filter(
          (i) =>
            (!query.ids || query.ids.includes(i.id)) &&
            (!query.channel || i.channel === query.channel) &&
            (!query.format || i.format === query.format) &&
            (!query.tag || i.tags?.includes(query.tag)) &&
            (!keyword ||
              matches(i.title, keyword) ||
              matches(i.summary, keyword)),
        )
      if (query.newestIssue)
        found.sort((a, b) =>
          (b.issue_date ?? "").localeCompare(a.issue_date ?? ""),
        )
      const start = Number(query.cursor ?? 0)
      const end = start + clampLimit(query.limit)
      return {
        items: found.slice(start, end),
        nextCursor: found.length > end ? String(end) : null,
      }
    },
    async getEntry(slug) {
      return all.find((item) => item.entry.slug === slug)?.entry ?? null
    },
    async readEntry(entry) {
      const row = all.find((item) => item.entry.id === entry.id)!.row
      return sanitizeBody(row.published_body, row.published_meta)
    },
  }
}
