import type { ContentDocument } from "@/contracts/content"
import type { WorkItem } from "@/contracts/work-item"

const httpsUrl = (value: unknown) =>
  typeof value === "string" && value.startsWith("https://") ? value : undefined

/** 已上线稿件用线上封面，否则用事项里准备好的封面。 */
export function workItemCover(
  item: Pick<WorkItem, "brief">,
  documents: readonly ContentDocument[] = []
) {
  const live = documents.find((d) => d.published_at)
  if (live) return httpsUrl(live.published_meta?.cover_url)
  const meta = item.brief.site_meta as { cover_url?: unknown } | undefined
  return httpsUrl(meta?.cover_url)
}
