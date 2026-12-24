import type { ReactElement, ReactNode } from "react"

import { Button } from "@/components/ui/button"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"

/** 列表行里的图标操作：悬停或聚焦显示说明；label 带上对象名，读屏能分清是哪一行。 */
export function IconAction({
  tip,
  label,
  destructive,
  disabled,
  render,
  onClick,
  children,
  // Forward Base UI dialog trigger attributes and ref to the actual button.
  ...triggerProps
}: {
  tip: string
  label: string
  destructive?: boolean
  disabled?: boolean
  /** 跳转类操作传入 <Link /> 或 <a />。 */
  render?: ReactElement
  onClick?: () => void
  children: ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            {...triggerProps}
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            disabled={disabled}
            nativeButton={!render}
            render={render}
            onClick={onClick}
            className={
              destructive
                ? "text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                : "text-muted-foreground hover:text-foreground"
            }
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{tip}</TooltipContent>
    </Tooltip>
  )
}
