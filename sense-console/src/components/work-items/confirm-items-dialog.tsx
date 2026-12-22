import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import type { ContentDocument } from "@/contracts/content"
import type { WorkItem } from "@/contracts/work-item"
import { useBulkAction } from "@/hooks/use-bulk-action"
import { unpublishDocument } from "@/services/site-publish-service"
import { deleteWorkItem } from "@/services/work-item-service"

export type ItemConfirm = {
  kind: "delete" | "unpublish"
  items: readonly WorkItem[]
}

/** 删除和下线前的确认，单条与批量共用。 */
export function ConfirmItemsDialog({
  kind,
  items,
  documents,
  onClose,
}: ItemConfirm & {
  documents: readonly ContentDocument[]
  /** done 为 true 表示已经执行，不是取消。 */
  onClose: (done: boolean) => void
}) {
  const { busy, progress, runEach } = useBulkAction()
  const deleting = kind === "delete"

  async function confirm() {
    const done = await runEach(
      items,
      async (item) => {
        if (deleting) return deleteWorkItem(item.id)
        for (const doc of documents)
          if (doc.work_item_id === item.id && doc.published_at)
            await unpublishDocument(doc.id)
      },
      deleting ? "已删除" : "已从读者站下线"
    )
    if (done) onClose(true)
  }

  return (
    <AlertDialog open onOpenChange={(open) => !open && !busy && onClose(false)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {deleting
              ? `永久删除 ${items.length} 个事项？`
              : `从读者站下线 ${items.length} 条？`}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {deleting
              ? "事项和它的全部稿件会一起删除，无法恢复。原始线索和 AI 用量记录会保留。只是暂时不做的话，请用「放弃」。"
              : "读者会立即看不到这些内容。稿件保留，之后可以重新发布。"}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <ul className="max-h-48 list-disc space-y-1 overflow-y-auto pl-5 text-sm">
          {items.map((item) => (
            <li key={item.id}>{item.title}</li>
          ))}
        </ul>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>取消</AlertDialogCancel>
          <AlertDialogAction
            variant={deleting ? "destructive" : "default"}
            disabled={busy}
            onClick={(event) => {
              event.preventDefault()
              void confirm()
            }}
          >
            {busy ? progress : deleting ? "永久删除" : "确认下线"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
