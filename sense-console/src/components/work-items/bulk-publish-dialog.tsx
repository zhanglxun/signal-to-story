import { useState } from "react"
import { toast } from "sonner"

import { MarkdownPreview } from "@/components/content/markdown-preview"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Spinner } from "@/components/ui/spinner"
import { WorkItemCover } from "@/components/work-items/work-item-cover"
import type { ContentDocument } from "@/contracts/content"
import type { SourceCategory } from "@/contracts/source-category"
import type { WorkItem } from "@/contracts/work-item"
import { useContentAction } from "@/hooks/use-content-action"
import { channelLabel } from "@/lib/site-channel"
import { workItemCover } from "@/lib/work-item-cover"
import {
  checkPublishable,
  publishPrepared,
  type PreparedItem,
} from "@/services/bulk-publish-service"

/** 发布前的最后确认：只处理在事项列表里勾选的条目。 */
export function BulkPublishDialog({
  items,
  documents,
  categories,
  onClose,
}: {
  items: readonly WorkItem[]
  documents: ContentDocument[]
  categories: SourceCategory[]
  onClose: () => void
}) {
  const [reading, setReading] = useState<string | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  // Rows published from this dialog: done, so they are not listed as "not published".
  const [published, setPublished] = useState<string[]>([])
  const [progress, setProgress] = useState<number | null>(null)
  const { busy, run } = useContentAction()

  const ready: PreparedItem[] = []
  const blocked: { item: WorkItem; reason: string }[] = []
  for (const item of items) {
    if (published.includes(item.id)) continue
    const result = checkPublishable(item, documents, categories)
    if (typeof result === "string") blocked.push({ item, reason: result })
    else ready.push(result)
  }

  async function publish() {
    setErrors({})
    setProgress(0)
    const failed: Record<string, string> = {}
    const total = ready.length
    const ok = await run(async () => {
      await publishPrepared(ready, documents, (result) => {
        if (result.error) failed[result.id] = result.error
        setProgress((n) => (n ?? 0) + 1)
      })
    }, null)
    setErrors(failed)
    setPublished((now) => [
      ...now,
      ...ready.map((p) => p.item.id).filter((id) => !failed[id]),
    ])
    setProgress(null)
    if (!ok) return
    const failedCount = Object.keys(failed).length
    if (failedCount) {
      toast.warning(
        `已发布 ${total - failedCount} 条，${failedCount} 条没有发布，原因见列表`
      )
    } else {
      toast.success(`已发布 ${total} 条，刷新读者站即可看到`)
      onClose()
    }
  }

  return (
    <Dialog open onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>审核并发布 {ready.length} 条到读者站</DialogTitle>
          <DialogDescription>
            点标题可展开正文核对。确认后以你的身份审核通过并发布；日报和专题只会关联已上线的文章。
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto rounded-md border">
          <ul className="divide-y">
            {ready.map(({ item, meta, body }) => (
              <li key={item.id} className="space-y-3 p-3">
                <div className="flex items-start gap-3">
                  <WorkItemCover
                    url={workItemCover(item)}
                    className="w-20 sm:w-28"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <button
                      type="button"
                      className="text-left text-sm font-medium hover:underline"
                      aria-expanded={reading === item.id}
                      onClick={() =>
                        setReading(reading === item.id ? null : item.id)
                      }
                    >
                      {item.title}
                    </button>
                    <p className="line-clamp-2 text-xs leading-5 text-muted-foreground">
                      {meta.summary}
                    </p>
                    <Badge variant="outline">
                      {channelLabel(meta.channel)}
                    </Badge>
                    {errors[item.id] && (
                      <p role="alert" className="text-xs text-destructive">
                        未发布：{errors[item.id]}
                      </p>
                    )}
                  </div>
                </div>
                {reading === item.id && (
                  <div className="rounded-md bg-muted/40 p-4">
                    <MarkdownPreview body={body} showMeta={false} />
                  </div>
                )}
              </li>
            ))}
          </ul>
          {blocked.length > 0 && (
            <div className="border-t bg-muted/40 p-3 text-sm first:border-t-0">
              <p className="font-medium">
                以下 {blocked.length} 条这次不会发布
              </p>
              <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                {blocked.map(({ item, reason }) => (
                  <li key={item.id}>
                    {item.title}：{reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            取消
          </Button>
          <Button
            disabled={busy || !ready.length}
            onClick={() => void publish()}
          >
            {progress !== null && <Spinner data-icon="inline-start" />}
            {progress === null
              ? `审核通过并发布 ${ready.length} 条`
              : `正在发布 ${progress} 条`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
