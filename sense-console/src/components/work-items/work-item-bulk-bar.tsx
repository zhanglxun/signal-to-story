import { useState } from "react"
import { ChevronDownIcon, RocketIcon, XIcon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  buildSourceCategoryTree,
  isCategoryGroup,
  type SourceCategory,
  type SourceCategoryNode,
} from "@/contracts/source-category"
import {
  workItemStatusLabels,
  type WorkItem,
  type WorkItemStatus,
} from "@/contracts/work-item"
import { useContentAction } from "@/hooks/use-content-action"
import {
  setWorkItemCategory,
  setWorkItemStatus,
} from "@/services/work-item-service"

/** 人能直接设的状态；其余状态随稿件送审、定稿、发布自动变化。 */
const manualStatuses = ["todo", "done", "dropped"] as const

/** 勾选后的批量操作。没有勾选时按钮禁用但仍显示，表格位置不会跳动。 */
export function WorkItemBulkBar({
  selected,
  categories,
  total,
  liveIds,
  publishableCount,
  canPublish,
  onSelectAll,
  onClear,
  onPublish,
}: {
  selected: readonly WorkItem[]
  categories: SourceCategory[]
  /** 当前筛选结果的总条数（跨分页）。 */
  total: number
  liveIds: ReadonlySet<string>
  publishableCount: number
  canPublish: boolean
  onSelectAll: () => void
  onClear: () => void
  onPublish: () => void
}) {
  const { busy, run } = useContentAction()
  const [done, setDone] = useState(0)
  const count = selected.length
  const disabled = busy || !count

  async function updateAll(
    rows: readonly WorkItem[],
    update: (item: WorkItem) => Promise<unknown>,
    label: string
  ) {
    const errors: string[] = []
    const skipped = count - rows.length
    setDone(0)
    // One by one: a card someone else just changed fails alone, the rest still go through.
    const ok = await run(async () => {
      for (const item of rows) {
        try {
          await update(item)
        } catch (error) {
          errors.push(
            `${item.title}：${error instanceof Error ? error.message : "更新失败"}`
          )
        }
        setDone((n) => n + 1)
      }
    }, null)
    if (!ok) return
    const summary = [
      `${rows.length - errors.length} 条已${label}`,
      skipped && `${skipped} 条无需更改或已上线，已跳过`,
      errors.length && `${errors.length} 条未更新`,
    ]
      .filter(Boolean)
      .join("，")
    if (errors.length)
      toast.warning(summary, { description: errors.slice(0, 3).join("\n") })
    else toast.success(summary)
  }

  const categoryOptions = (
    node: SourceCategoryNode,
    nested = false
  ): React.ReactNode[] => [
    <DropdownMenuItem
      key={node.id}
      className={nested ? "pl-6" : undefined}
      onClick={() =>
        void updateAll(
          selected.filter(
            (i) => !liveIds.has(i.id) && i.category_id !== node.id
          ),
          (i) => setWorkItemCategory(i, node.id),
          `归到「${node.name}」`
        )
      }
    >
      {node.name}
    </DropdownMenuItem>,
    ...node.children.flatMap((child) => categoryOptions(child, true)),
  ]

  return (
    <div
      role="toolbar"
      aria-label="批量操作"
      className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-lg border bg-background p-2"
    >
      <span className="px-1 text-sm" aria-live="polite">
        {busy ? `正在处理 ${done} / ${count}` : `已选 ${count} / ${total} 条`}
      </span>
      {count < total && (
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
        <DropdownMenu>
          <DropdownMenuTrigger
            render={<Button variant="outline" size="sm" disabled={disabled} />}
          >
            改栏目
            <ChevronDownIcon data-icon="inline-end" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            {buildSourceCategoryTree(categories).map((node) => (
              <DropdownMenuGroup key={node.id}>
                {isCategoryGroup(node) ? (
                  <>
                    <DropdownMenuLabel>{node.name}</DropdownMenuLabel>
                    {node.children.flatMap((child) => categoryOptions(child))}
                  </>
                ) : (
                  categoryOptions(node)
                )}
              </DropdownMenuGroup>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={<Button variant="outline" size="sm" disabled={disabled} />}
          >
            改状态
            <ChevronDownIcon data-icon="inline-end" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            {manualStatuses.map((status: WorkItemStatus) => (
              <DropdownMenuItem
                key={status}
                variant={status === "dropped" ? "destructive" : "default"}
                onClick={() =>
                  void updateAll(
                    selected.filter((i) => i.status !== status),
                    (i) => setWorkItemStatus(i, status),
                    `设为「${workItemStatusLabels[status]}」`
                  )
                }
              >
                设为{workItemStatusLabels[status]}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        {canPublish && (
          <Button
            size="sm"
            disabled={disabled || !publishableCount}
            onClick={onPublish}
          >
            <RocketIcon data-icon="inline-start" />
            {count ? `审核并发布 ${publishableCount} 条` : "审核并发布"}
          </Button>
        )}
      </div>
    </div>
  )
}
