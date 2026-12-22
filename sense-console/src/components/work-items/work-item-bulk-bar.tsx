import {
  ArchiveRestoreIcon,
  ArchiveXIcon,
  ChevronDownIcon,
  CloudOffIcon,
  RocketIcon,
  Trash2Icon,
} from "lucide-react"

import { SelectionBar } from "@/components/shared/selection-bar"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import type { ItemConfirm } from "@/components/work-items/confirm-items-dialog"
import {
  buildSourceCategoryTree,
  isCategoryGroup,
  type SourceCategory,
  type SourceCategoryNode,
} from "@/contracts/source-category"
import type { WorkItem, WorkItemStage } from "@/contracts/work-item"
import { useBulkAction } from "@/hooks/use-bulk-action"
import {
  dropWorkItem,
  restoreWorkItem,
  setWorkItemCategory,
} from "@/services/work-item-service"

/** 勾选事项后的批量操作；每个按钮只处理适用的条目，其余跳过。 */
export function WorkItemBulkBar({
  tab,
  selected,
  categories,
  total,
  publishableCount,
  canPublish,
  onSelectAll,
  onClear,
  onPublish,
  onConfirm,
}: {
  tab: WorkItemStage | "all"
  selected: readonly WorkItem[]
  categories: SourceCategory[]
  /** 当前筛选结果的总条数（跨分页）。 */
  total: number
  publishableCount: number
  canPublish: boolean
  onSelectAll: () => void
  onClear: () => void
  onPublish: () => void
  onConfirm: (confirm: ItemConfirm) => void
}) {
  const { busy, progress, runEach } = useBulkAction()
  const offline = selected.filter((i) => i.status !== "done")
  const live = selected.filter((i) => i.status === "done")
  const dropped = selected.filter((i) => i.status === "dropped")
  const open = offline.filter((i) => i.status !== "dropped")

  const categoryOptions = (
    node: SourceCategoryNode,
    nested = false
  ): React.ReactNode[] => [
    <DropdownMenuItem
      key={node.id}
      className={nested ? "pl-6" : undefined}
      onClick={() => {
        const rows = offline.filter((i) => i.category_id !== node.id)
        void runEach(
          rows,
          (i) => setWorkItemCategory(i, node.id),
          `已归到「${node.name}」`,
          selected.length - rows.length
        )
      }}
    >
      {node.name}
    </DropdownMenuItem>,
    ...node.children.flatMap((child) => categoryOptions(child, true)),
  ]

  return (
    <SelectionBar
      count={selected.length}
      total={total}
      busy={busy}
      progress={progress}
      onSelectAll={onSelectAll}
      onClear={onClear}
    >
      {tab !== "done" && (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="outline"
                size="sm"
                disabled={busy || !offline.length}
              />
            }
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
      )}
      {tab !== "done" && tab !== "dropped" && (
        <Button
          variant="outline"
          size="sm"
          disabled={busy || !open.length}
          onClick={() =>
            void runEach(
              open,
              dropWorkItem,
              "已放弃，可在「已放弃」里恢复",
              selected.length - open.length
            )
          }
        >
          <ArchiveXIcon data-icon="inline-start" />
          放弃
        </Button>
      )}
      {tab === "dropped" && (
        <Button
          variant="outline"
          size="sm"
          disabled={busy || !dropped.length}
          onClick={() => void runEach(dropped, restoreWorkItem, "已恢复")}
        >
          <ArchiveRestoreIcon data-icon="inline-start" />
          恢复
        </Button>
      )}
      {tab === "done" ? (
        canPublish && (
          <Button
            variant="outline"
            size="sm"
            disabled={busy || !live.length}
            onClick={() => onConfirm({ kind: "unpublish", items: live })}
          >
            <CloudOffIcon data-icon="inline-start" />
            下线
          </Button>
        )
      ) : (
        <Button
          variant="destructive"
          size="sm"
          disabled={busy || !offline.length}
          title={live.length ? "已发布的要先下线才能删除" : undefined}
          onClick={() => onConfirm({ kind: "delete", items: offline })}
        >
          <Trash2Icon data-icon="inline-start" />
          {offline.length && live.length ? `删除 ${offline.length} 条` : "删除"}
        </Button>
      )}
      {canPublish && (tab === "ready" || tab === "all") && (
        <Button
          size="sm"
          disabled={busy || !publishableCount}
          onClick={onPublish}
        >
          <RocketIcon data-icon="inline-start" />
          {selected.length ? `审核并发布 ${publishableCount} 条` : "审核并发布"}
        </Button>
      )}
    </SelectionBar>
  )
}
