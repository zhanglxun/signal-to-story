import type { ReactNode } from "react"
import { XIcon } from "lucide-react"

import { Button } from "@/components/ui/button"

/** 勾选后的批量操作栏。没有勾选时仍显示，表格位置不会跳动。 */
export function SelectionBar({
  count,
  total,
  busy,
  progress,
  onSelectAll,
  onClear,
  children,
}: {
  count: number
  total: number
  busy: boolean
  /** 正在处理时代替「已选」的文字。 */
  progress?: string
  onSelectAll?: () => void
  onClear: () => void
  children: ReactNode
}) {
  return (
    <div
      role="toolbar"
      aria-label="批量操作"
      className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-lg border bg-background p-2"
    >
      <span className="px-1 text-sm" aria-live="polite">
        {(busy && progress) || `已选 ${count} / ${total} 条`}
      </span>
      {onSelectAll && count < total && (
        <Button variant="link" size="sm" disabled={busy} onClick={onSelectAll}>
          选择全部 {total} 条
        </Button>
      )}
      {count > 0 && (
        <Button variant="ghost" size="sm" disabled={busy} onClick={onClear}>
          <XIcon data-icon="inline-start" />
          取消选择
        </Button>
      )}
      <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
        {children}
      </div>
    </div>
  )
}
