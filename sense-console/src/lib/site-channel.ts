import channels from "@/config/site-channels.json"
import mapping from "@/config/site-category-map.json"
import type { SitePublishMeta } from "@/contracts/site-publish"
export function suggestChannel(org: string, id?: number | null, name?: string) {
  const byId: Record<string, Record<string, string>> = mapping.byOrganization
  const names: Record<string, string> = mapping.byName
  const code =
    (id != null ? byId[org]?.[id] : undefined) ??
    (name ? names[name] : undefined) ??
    Object.entries(channels).find(([, v]) => v.label === name)?.[0]
  return code && Object.hasOwn(channels, code) ? code : undefined
}
export function qualityNotes(m: Partial<SitePublishMeta> = {}) {
  const notes: string[] = []
  if (!m.channel) notes.push("待归类")
  if (!m.cover_url && m.channel !== "essay") notes.push("使用默认插画")
  if (
    !m.source_refs?.length &&
    ["analysis", "tool", "open-source", "flash"].includes(m.channel ?? "")
  )
    notes.push("请核对来源")
  if (m.channel === "daily" && (m.related_ids?.length ?? 0) < 5)
    notes.push("本期关联少于 5 篇")
  return notes
}
