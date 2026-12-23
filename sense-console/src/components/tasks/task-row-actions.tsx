import { Link } from "react-router"
import {
  ClipboardCheckIcon,
  ExternalLinkIcon,
  FileTextIcon,
  PlayIcon,
  RotateCcwIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react"

import { IconAction } from "@/components/shared/icon-action"
import type { AgentJob } from "@/contracts/agent-job"
import { isTerminalJob } from "@/lib/task-center"
import type { JobTargetInfo } from "@/services/task-center-service"

/** 与「事项」列表对齐：每个状态只直接展示当下用得到的 2～3 个图标操作。 */
export function TaskRowActions({
  job,
  target,
  title,
  latestRetry,
  hasActiveRetry,
  canDispatch,
  busy,
  onRetry,
  onResume,
  onCancel,
  onDelete,
}: {
  job: AgentJob
  target?: JobTargetInfo
  title: string
  latestRetry?: AgentJob
  hasActiveRetry: boolean
  canDispatch: boolean
  busy: boolean
  onRetry: (job: AgentJob) => void
  onResume: (job: AgentJob) => void
  onCancel: (job: AgentJob) => void
  onDelete: (job: AgentJob) => void
}) {
  const terminal = isTerminalJob(job.status)
  const detailLink = <Link to={`/tasks/${job.id}`} />
  const workItemLink = target?.workItemId ? (
    <Link to={`/work-items/${target.workItemId}`} />
  ) : undefined

  return (
    <div className="flex items-center justify-end gap-0.5">
      {job.status === "failed" &&
        (hasActiveRetry && latestRetry ? (
          <IconAction
            tip="查看重试任务"
            label={`查看重试：${title}`}
            render={<Link to={`/tasks/${latestRetry.id}`} />}
          >
            <ExternalLinkIcon />
          </IconAction>
        ) : canDispatch ? (
          <IconAction
            tip="重试任务"
            label={`重试：${title}`}
            disabled={busy}
            onClick={() => onRetry(job)}
          >
            <RotateCcwIcon />
          </IconAction>
        ) : (
          <IconAction
            tip="查看执行日志"
            label={`查看日志：${title}`}
            render={detailLink}
          >
            <ExternalLinkIcon />
          </IconAction>
        ))}

      {job.status === "cancelled" &&
        (canDispatch ? (
          <IconAction
            tip="重新发起"
            label={`重新发起：${title}`}
            disabled={busy}
            onClick={() => onRetry(job)}
          >
            <RotateCcwIcon />
          </IconAction>
        ) : (
          <IconAction
            tip="查看执行日志"
            label={`查看日志：${title}`}
            render={detailLink}
          >
            <ExternalLinkIcon />
          </IconAction>
        ))}

      {job.status === "blocked_needs_human" && canDispatch && (
        <IconAction
          tip="追加一轮继续"
          label={`继续：${title}`}
          disabled={busy}
          onClick={() => onResume(job)}
        >
          <PlayIcon />
        </IconAction>
      )}

      {job.status === "pending_review" && (
        <IconAction
          tip="去审核"
          label={`去审核：${title}`}
          render={workItemLink ?? detailLink}
        >
          <ClipboardCheckIcon />
        </IconAction>
      )}

      {(job.status === "queued" ||
        job.status === "running" ||
        job.status === "pending_review" ||
        job.status === "blocked_needs_human" ||
        job.status === "succeeded") && (
        <IconAction
          tip="查看执行日志"
          label={`查看日志：${title}`}
          render={detailLink}
        >
          <ExternalLinkIcon />
        </IconAction>
      )}

      {workItemLink && job.status !== "pending_review" && (
        <IconAction
          tip="打开所属事项"
          label={`打开所属事项：${title}`}
          render={workItemLink}
        >
          <FileTextIcon />
        </IconAction>
      )}

      {canDispatch && !terminal && (
        <IconAction
          tip={job.cancelRequestedAt ? "正在取消…" : "取消任务"}
          label={`取消任务：${title}`}
          destructive
          disabled={busy || Boolean(job.cancelRequestedAt)}
          onClick={() => onCancel(job)}
        >
          <XIcon />
        </IconAction>
      )}

      {canDispatch && terminal && (
        <IconAction
          tip="删除记录"
          label={`删除：${title}`}
          destructive
          disabled={busy}
          onClick={() => onDelete(job)}
        >
          <Trash2Icon />
        </IconAction>
      )}
    </div>
  )
}
