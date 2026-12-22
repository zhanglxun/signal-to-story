import { useState } from "react"
import { RocketIcon } from "lucide-react"

import { MarkdownPreview } from "@/components/content/markdown-preview"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import type { ContentDocument } from "@/contracts/content"
import { useContentAction } from "@/hooks/use-content-action"
import { channelLabel } from "@/lib/site-channel"
import {
  publishPrepared,
  type PreparedItem,
} from "@/services/bulk-publish-service"

export function BulkPublishDialog({
  prepared,
  documents,
}: {
  prepared: PreparedItem[]
  documents: ContentDocument[]
}) {
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<string[]>([])
  const [reading, setReading] = useState<string | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [progress, setProgress] = useState<number | null>(null)
  const { busy, run } = useContentAction()
  // Published rows leave the list after the refresh, so only count what is still here.
  const selected = prepared.filter((p) => picked.includes(p.item.id))
  const all = selected.length === prepared.length && prepared.length > 0

  async function publish() {
    setErrors({})
    setProgress(0)
    const failed: Record<string, string> = {}
    await run(async () => {
      await publishPrepared(selected, documents, (result) => {
        if (result.error) failed[result.id] = result.error
        setProgress((n) => (n ?? 0) + 1)
      })
    }, "批量发布已执行完")
    setErrors(failed)
    setPicked(Object.keys(failed))
    setProgress(null)
  }

  return (
    <>
      <Button
        variant="outline"
        onClick={() => setOpen(true)}
        disabled={!prepared.length && !open}
      >
        <RocketIcon className="size-4" />
        批量发布 {prepared.length}
      </Button>
      <Dialog open={open} onOpenChange={(next) => !busy && setOpen(next)}>
        <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>批量发布到读者站</DialogTitle>
            <DialogDescription>
              这些事项已有成稿。点标题可展开正文核对；你勾选并确认后，系统以你的身份审核通过并发布。
              日报和专题只会关联已上线的文章。
            </DialogDescription>
          </DialogHeader>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={all}
              indeterminate={selected.length > 0 && !all}
              disabled={busy || !prepared.length}
              onCheckedChange={(on) =>
                setPicked(on ? prepared.map((p) => p.item.id) : [])
              }
            />
            全选（已选 {selected.length} / {prepared.length}）
          </label>
          <ul className="min-h-0 flex-1 divide-y overflow-y-auto rounded-md border">
            {!prepared.length && (
              <li className="p-6 text-center text-sm text-muted-foreground">
                没有等待批量发布的成稿
              </li>
            )}
            {prepared.map(({ item, meta, body }) => (
              <li key={item.id} className="space-y-2 p-3">
                <div className="flex items-start gap-3">
                  <Checkbox
                    className="mt-1"
                    aria-label={`选择 ${item.title}`}
                    checked={picked.includes(item.id)}
                    disabled={busy}
                    onCheckedChange={(on) =>
                      setPicked((ids) =>
                        on
                          ? [...ids, item.id]
                          : ids.filter((id) => id !== item.id)
                      )
                    }
                  />
                  <div className="min-w-0 flex-1">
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
                    <p className="line-clamp-2 text-xs text-muted-foreground">
                      {meta.summary}
                    </p>
                    {errors[item.id] && (
                      <p role="alert" className="text-xs text-destructive">
                        未发布：{errors[item.id]}
                      </p>
                    )}
                  </div>
                  <Badge variant="outline">{channelLabel(meta.channel)}</Badge>
                </div>
                {reading === item.id && (
                  <div className="rounded-md bg-muted/40 p-4">
                    <MarkdownPreview body={body} showMeta={false} />
                  </div>
                )}
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              关闭
            </Button>
            <Button
              disabled={busy || !selected.length}
              onClick={() => void publish()}
            >
              {progress === null
                ? `审核通过并发布 ${selected.length} 条`
                : `正在发布 ${progress} / ${selected.length}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
