import {
  CircleAlertIcon,
  CircleHelpIcon,
  TriangleAlertIcon,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import {
  workItemStageOf,
  workItemStages,
  type WorkItemStage,
  type WorkItemStatus,
} from "@/contracts/work-item"

/** 色值是 index.css 里的 --status-* 语义变量。 */
const tones: Record<WorkItemStage, string> = {
  writing: "bg-status-info/10 text-status-info",
  review: "bg-status-review/10 text-status-review",
  ready: "bg-status-ready/10 text-status-ready",
  done: "bg-status-success/10 text-status-success",
  dropped: "bg-muted text-muted-foreground",
}

export function WorkItemStatusBadge({ status }: { status: WorkItemStatus }) {
  const stage = workItemStageOf(status)
  return (
    <Badge variant="secondary" className={tones[stage]}>
      {workItemStages[stage].label}
    </Badge>
  )
}

export function StatusNotice({
  text,
  warning,
}: {
  text: string
  warning: boolean
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={text}
            className={
              warning ? "text-status-warning" : "text-muted-foreground"
            }
          />
        }
      >
        {warning ? <TriangleAlertIcon /> : <CircleAlertIcon />}
      </TooltipTrigger>
      <TooltipContent>{text}</TooltipContent>
    </Tooltip>
  )
}

/** 表头的「?」：悬停或点击查看每个状态的含义。 */
export function StatusHelp() {
  return (
    <Popover>
      <PopoverTrigger
        openOnHover
        delay={150}
        render={
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="各状态的含义"
            className="text-muted-foreground"
          />
        }
      >
        <CircleHelpIcon />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80">
        <PopoverTitle>各状态的含义</PopoverTitle>
        <dl className="space-y-2">
          {Object.entries(workItemStages).map(([key, stage]) => (
            <div key={key} className="flex items-start gap-3">
              <dt className="w-14 shrink-0">
                <Badge
                  variant="secondary"
                  className={tones[key as WorkItemStage]}
                >
                  {stage.label}
                </Badge>
              </dt>
              <dd className="text-xs leading-5 whitespace-normal text-muted-foreground">
                {stage.help}
              </dd>
            </div>
          ))}
        </dl>
        <p className="border-t pt-2 text-xs text-muted-foreground">
          状态随写稿、审核和发布自动变化，不用手动改。
        </p>
      </PopoverContent>
    </Popover>
  )
}
