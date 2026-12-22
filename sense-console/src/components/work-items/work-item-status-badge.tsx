import { Badge } from "@/components/ui/badge"
import {
  workItemStatusLabels,
  type WorkItemStatus,
} from "@/contracts/work-item"

/** 颜色按「轮到谁」区分；色值是 index.css 里的 --status-* 语义变量。 */
const tones: Record<WorkItemStatus, string> = {
  todo: "border-border bg-transparent text-foreground",
  doing: "bg-status-info/10 text-status-info",
  waiting: "bg-status-warning/15 text-status-warning",
  review: "bg-status-review/10 text-status-review",
  ready: "bg-status-ready/10 text-status-ready",
  done: "bg-status-success/10 text-status-success",
  dropped: "bg-muted text-muted-foreground line-through",
}

export function WorkItemStatusBadge({ status }: { status: WorkItemStatus }) {
  return (
    <Badge variant="secondary" className={tones[status]}>
      {workItemStatusLabels[status]}
    </Badge>
  )
}
