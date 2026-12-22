import { useState } from "react"
import { toast } from "sonner"

import type { WorkItem } from "@/contracts/work-item"
import { useContentAction } from "@/hooks/use-content-action"

/** 逐条执行：某一条失败（例如刚被别人改过）只影响它自己，其余照常完成。 */
export function useBulkAction() {
  const { busy, run } = useContentAction()
  const [progress, setProgress] = useState("")

  async function runEach(
    rows: readonly WorkItem[],
    action: (item: WorkItem) => Promise<unknown>,
    done: string,
    skipped = 0
  ) {
    const errors: string[] = []
    setProgress(`正在处理 0 / ${rows.length}`)
    const ok = await run(async () => {
      for (const [index, item] of rows.entries()) {
        try {
          await action(item)
        } catch (error) {
          errors.push(
            `${item.title}：${error instanceof Error ? error.message : "操作失败"}`
          )
        }
        setProgress(`正在处理 ${index + 1} / ${rows.length}`)
      }
    }, null)
    if (!ok) return false
    const summary = [
      `${rows.length - errors.length} 条${done}`,
      skipped && `${skipped} 条不适用，已跳过`,
      errors.length && `${errors.length} 条没有成功`,
    ]
      .filter(Boolean)
      .join("，")
    if (errors.length)
      toast.warning(summary, { description: errors.slice(0, 3).join("\n") })
    else toast.success(summary)
    return true
  }

  return { busy, progress, runEach }
}
