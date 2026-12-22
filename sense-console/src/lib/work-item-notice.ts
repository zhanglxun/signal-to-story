import type { ContentDocument } from "@/contracts/content"
import type { WorkItem } from "@/contracts/work-item"

/** 只有需要人留意时才返回一句话；正常情况不打扰。blocked 是还不能一键发布的原因。 */
export function statusNotice(
  item: WorkItem,
  docs: readonly ContentDocument[],
  blocked: string | null
): { text: string; warning: boolean } | null {
  const master = docs.find((d) => d.platform === "master")
  if (item.status === "waiting")
    return {
      text:
        master?.status === "changes_requested"
          ? "稿件被退回，等你修改"
          : "AI 没有写完，进去查看原因或重新出稿",
      warning: true,
    }
  if (item.status === "ready" && blocked)
    return { text: `还不能一键发布：${blocked}`, warning: true }
  if (
    item.status === "done" &&
    master?.published_revision &&
    master.revision > master.published_revision
  )
    return { text: "有修改还没发布，读者看到的是旧版", warning: false }
  return null
}
