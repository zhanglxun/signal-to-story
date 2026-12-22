import channels from "@/config/site-channels.json"
import type { SitePublishMeta } from "@/contracts/site-publish"
import type { SourceCategory } from "@/contracts/source-category"
import { workItemChannel, type WorkItem } from "@/contracts/work-item"

export type ChannelCode = keyof typeof channels

export const channelLabel = (code?: string | null) =>
  code ? channels[code as ChannelCode]?.label : undefined

const enabled = (code?: string | null) =>
  code && channels[code as ChannelCode]?.enabled ? code : undefined

/** 分类的默认栏目（在「来源分类」页维护）；子分类没设时沿用上级分类。 */
export function categoryChannel(
  categories: readonly SourceCategory[],
  id?: number | null
): string | undefined {
  const category = categories.find((c) => c.id === id)
  if (!category) return undefined
  const parent = categories.find((c) => c.id === category.parentId)
  return enabled(category.defaultChannel) ?? enabled(parent?.defaultChannel)
}

/** 事项最终用的栏目：事项上单独指定的优先，否则跟随分类。 */
export function suggestChannel(
  categories: readonly SourceCategory[],
  item: Pick<WorkItem, "brief" | "category_id">
): string | undefined {
  return (
    enabled(workItemChannel(item)) ??
    categoryChannel(categories, item.category_id)
  )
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
