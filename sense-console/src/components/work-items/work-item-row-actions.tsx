import { Link } from "react-router"
import {
  ArchiveRestoreIcon,
  ArchiveXIcon,
  ClipboardCheckIcon,
  CloudOffIcon,
  ExternalLinkIcon,
  PencilIcon,
  RocketIcon,
  SquarePenIcon,
  Trash2Icon,
} from "lucide-react"

import { IconAction } from "@/components/shared/icon-action"
import type { ContentDocument } from "@/contracts/content"
import { workItemStageOf, type WorkItem } from "@/contracts/work-item"
import { siteArticleUrl } from "@/lib/site-url"

export type RowAction =
  | "publish"
  | "edit"
  | "drop"
  | "restore"
  | "delete"
  | "unpublish"

/** 每个状态只放当下用得到的 2～3 个操作，全部直接可见。 */
export function WorkItemRowActions({
  item,
  live,
  publishable,
  canManage,
  canPublish,
  busy,
  onAction,
}: {
  item: WorkItem
  live?: ContentDocument
  publishable: boolean
  canManage: boolean
  canPublish: boolean
  busy: boolean
  onAction: (action: RowAction, item: WorkItem) => void
}) {
  const stage = workItemStageOf(item.status)
  const detail = <Link to={`/work-items/${item.id}`} />
  const siteUrl = siteArticleUrl(live?.slug)
  const name = item.title
  const act = (action: RowAction) => () => onAction(action, item)

  return (
    <div className="flex items-center justify-end gap-0.5">
      {stage === "writing" && (
        <IconAction tip="去写稿" label={`去写稿：${name}`} render={detail}>
          <SquarePenIcon />
        </IconAction>
      )}
      {stage === "review" && (
        <IconAction tip="去审核" label={`去审核：${name}`} render={detail}>
          <ClipboardCheckIcon />
        </IconAction>
      )}
      {stage === "ready" &&
        canPublish &&
        (publishable ? (
          <IconAction
            tip="审核并发布"
            label={`审核并发布：${name}`}
            disabled={busy}
            onClick={act("publish")}
          >
            <RocketIcon />
          </IconAction>
        ) : (
          <IconAction
            tip="补齐信息后发布"
            label={`补齐信息后发布：${name}`}
            render={detail}
          >
            <RocketIcon />
          </IconAction>
        ))}
      {stage === "done" && (
        <>
          {siteUrl && (
            <IconAction
              tip="在读者站查看"
              label={`在读者站查看：${name}`}
              render={<a href={siteUrl} target="_blank" rel="noreferrer" />}
            >
              <ExternalLinkIcon />
            </IconAction>
          )}
          {canManage && (
            <IconAction
              tip="编辑稿件"
              label={`编辑稿件：${name}`}
              render={detail}
            >
              <PencilIcon />
            </IconAction>
          )}
          {canPublish && (
            <IconAction
              tip="从读者站下线"
              label={`从读者站下线：${name}`}
              destructive
              disabled={busy}
              onClick={act("unpublish")}
            >
              <CloudOffIcon />
            </IconAction>
          )}
        </>
      )}
      {canManage &&
        (stage === "writing" || stage === "review" || stage === "ready") && (
          <>
            <IconAction
              tip="编辑标题和栏目"
              label={`编辑：${name}`}
              disabled={busy}
              onClick={act("edit")}
            >
              <PencilIcon />
            </IconAction>
            <IconAction
              tip="放弃（可恢复）"
              label={`放弃：${name}`}
              destructive
              disabled={busy}
              onClick={act("drop")}
            >
              <ArchiveXIcon />
            </IconAction>
          </>
        )}
      {canManage && stage === "dropped" && (
        <>
          <IconAction
            tip="恢复"
            label={`恢复：${name}`}
            disabled={busy}
            onClick={act("restore")}
          >
            <ArchiveRestoreIcon />
          </IconAction>
          <IconAction
            tip="永久删除"
            label={`永久删除：${name}`}
            destructive
            disabled={busy}
            onClick={act("delete")}
          >
            <Trash2Icon />
          </IconAction>
        </>
      )}
    </div>
  )
}
