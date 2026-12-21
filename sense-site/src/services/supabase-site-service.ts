import { channelCode } from "./channels"
import type { SupabaseClient } from "@supabase/supabase-js"

import {
  clampLimit,
  decodeCursor,
  encodeCursor,
  entryFormats,
  normalizeKeyword,
  type EntryFormat,
  type EntryPage,
  type EntryQuery,
  type SiteEntry,
  type SiteEntryBody,
} from "@/contracts/site"
import { siteEnv } from "@/lib/env"
import { isSafeMediaUrl } from "@/lib/markdown"
import { getSiteSupabase } from "@/lib/supabase"
import { SiteServiceError, type SiteService } from "@/services/site-service"

// Explicit column lists: anon's grant on content_documents is column-scoped, so `*` is denied on purpose.
export const ENTRY_COLUMNS =
  "id,slug,published_revision,published_title,published_meta,published_at"
const BODY_COLUMNS = "published_body,published_meta"

type PgError = { message: string; code?: string } | null

export function mapError(error: PgError): never | void {
  if (!error) return
  if (error.code === "42501")
    throw new SiteServiceError("forbidden", "当前没有访问此内容的权限。")
  if (error.code === "PGRST116")
    throw new SiteServiceError("unavailable", "内容不存在或已下线。")
  throw new SiteServiceError("network", "内容服务暂时不可用，请稍后重试。")
}

type Meta = Record<string, unknown>
type EntryRow = {
  id: string
  slug: string
  published_revision: number
  published_title: string
  published_meta: Meta | null
  published_at: string
}

const text = (v: unknown) => (typeof v === "string" ? v : "")

export function mapEntry(row: EntryRow): SiteEntry {
  const meta = row.published_meta ?? {}
  const format = Object.hasOwn(entryFormats, text(meta.format))
    ? (text(meta.format) as EntryFormat)
    : "article"
  const cover = text(meta.cover_url)
  return {
    id: row.id,
    slug: row.slug,
    title: row.published_title,
    summary: text(meta.summary),
    format,
    cover_url: isSafeMediaUrl(cover) ? cover : "",
    cover_alt: text(meta.cover_alt),
    revision: Number(row.published_revision),
    published_at: row.published_at,
    channel: channelCode(text(meta.channel)),
    issue_date: text(meta.issue_date) || undefined,
    tags: Array.isArray(meta.tags)
      ? meta.tags.filter((x): x is string => typeof x === "string")
      : undefined,
    related_ids: Array.isArray(meta.related_ids)
      ? meta.related_ids.filter(
          (x): x is string => typeof x === "string" && x !== row.id,
        )
      : undefined,
  }
}

export function sanitizeBody(
  markdown: string,
  meta: Meta | null,
): SiteEntryBody {
  const media = Array.isArray(meta?.media) ? meta.media : []
  const refs = Array.isArray(meta?.source_refs) ? meta.source_refs : []
  return {
    markdown,
    media: media.filter(
      (m): m is SiteEntryBody["media"][number] =>
        typeof m === "object" &&
        m !== null &&
        "url" in m &&
        isSafeMediaUrl(String((m as { url: unknown }).url)),
    ),
    source_refs: refs.flatMap((ref) => {
      if (!ref || typeof ref !== "object" || !isSafeMediaUrl(text(ref.url)))
        return []
      return [{ url: text(ref.url), title: text(ref.title) }]
    }),
  }
}

export function createSupabaseSiteService(
  client: SupabaseClient | null = getSiteSupabase(),
  organizationId = siteEnv.organizationId,
): SiteService {
  if (!client)
    throw new SiteServiceError("unavailable", "站点尚未配置数据服务。")
  if (!organizationId)
    throw new SiteServiceError("unavailable", "请配置读者站所属组织。")
  const db = client
  // RLS lets anon see only rows with published_at set; the explicit filter keeps the query honest.
  const published = () => {
    let request = db
      .from("content_documents")
      .select(ENTRY_COLUMNS)
      .not("published_at", "is", null)
    request = request.eq("organization_id", organizationId)
    return request
  }

  return {
    async getSite() {
      return { name: siteEnv.siteName, description: siteEnv.siteDescription }
    },

    async listEntries(query: EntryQuery): Promise<EntryPage> {
      const limit = clampLimit(query.limit)
      let request = published()
      if (query.ids) {
        if (!query.ids.length) return { items: [], nextCursor: null }
        request = request.in("id", query.ids)
      }
      if (query.channel) {
        const legacy = query.channel === "video" || query.channel === "tutorial"
        request = legacy
          ? request.or(
              `published_meta->>channel.eq.${query.channel},and(published_meta->>channel.is.null,published_meta->>format.eq.${query.channel})`,
            )
          : request.eq("published_meta->>channel", query.channel)
      }
      if (query.tag)
        request = request.contains("published_meta", { tags: [query.tag] })
      if (query.newestIssue)
        request = request.order("published_meta->>issue_date", {
          ascending: false,
          nullsFirst: false,
        })
      if (query.format)
        request = request.eq("published_meta->>format", query.format)
      const keyword = normalizeKeyword(query.keyword)
      if (keyword)
        request = request.or(
          `published_title.ilike.*${keyword}*,published_meta->>summary.ilike.*${keyword}*`,
        )
      const cursor = decodeCursor(query.cursor)
      if (cursor)
        request = request.or(
          `published_at.lt.${cursor.publishedAt},and(published_at.eq.${cursor.publishedAt},id.lt.${cursor.id})`,
        )
      const { data, error } = await request
        .order("published_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(limit + 1)
      mapError(error)
      const rows = ((data ?? []) as EntryRow[]).map(mapEntry)
      const items = rows.slice(0, limit)
      return {
        items,
        nextCursor:
          !query.newestIssue && rows.length > limit
            ? encodeCursor(items[items.length - 1])
            : null,
      }
    },

    async getEntry(slug) {
      const { data, error } = await published().eq("slug", slug).maybeSingle()
      mapError(error)
      return data ? mapEntry(data as EntryRow) : null
    },

    async readEntry(entry) {
      const { data, error } = await db
        .from("content_documents")
        .select(BODY_COLUMNS)
        .eq("id", entry.id)
        .eq("organization_id", organizationId)
        .eq("published_revision", entry.revision)
        .eq("published_at", entry.published_at)
        .not("published_at", "is", null)
        .maybeSingle()
      mapError(error)
      if (!data)
        throw new SiteServiceError("unavailable", "内容不存在或已下线。")
      const row = data as {
        published_body: string
        published_meta: Meta | null
      }
      return sanitizeBody(row.published_body, row.published_meta)
    },
  }
}
