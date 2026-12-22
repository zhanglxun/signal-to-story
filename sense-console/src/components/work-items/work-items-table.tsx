import { Link } from "react-router"
import { InboxIcon, Settings2Icon } from "lucide-react"

import { CategorySelect } from "@/components/source-categories/category-select"
import { buttonVariants } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { WorkItemCover } from "@/components/work-items/work-item-cover"
import {
  WorkItemRowActions,
  type RowAction,
} from "@/components/work-items/work-item-row-actions"
import {
  StatusHelp,
  StatusNotice,
  WorkItemStatusBadge,
} from "@/components/work-items/work-item-status-badge"
import type { ContentDocument } from "@/contracts/content"
import type { SourceCategory } from "@/contracts/source-category"
import { workItemKindLabels, type WorkItem } from "@/contracts/work-item"
import { channelLabel, suggestChannel } from "@/lib/site-channel"
import { statusNotice } from "@/lib/work-item-notice"
import { workItemCover } from "@/lib/work-item-cover"
import { checkPublishable } from "@/services/bulk-publish-service"

function itemSummary(item: WorkItem) {
  const meta = item.brief.site_meta as { summary?: unknown } | undefined
  const text = meta?.summary || item.brief.text
  return typeof text === "string" ? text.trim() : ""
}

export function WorkItemsTable({
  items,
  documents,
  categories,
  selectedIds,
  canManage,
  canPublish,
  busy,
  onSelect,
  onCategory,
  onAction,
}: {
  items: readonly WorkItem[]
  documents: readonly ContentDocument[]
  categories: SourceCategory[]
  selectedIds: ReadonlySet<string>
  canManage: boolean
  canPublish: boolean
  busy: boolean
  onSelect: (ids: string[], on: boolean) => void
  onCategory: (item: WorkItem, categoryId: number | null) => void
  onAction: (action: RowAction, item: WorkItem) => void
}) {
  const dates = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium" })
  const pageSelected = items.filter((i) => selectedIds.has(i.id)).length
  const allSelected = items.length > 0 && pageSelected === items.length

  return (
    <div className="overflow-hidden rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            {canManage && (
              <TableHead className="w-10 pl-3">
                <Checkbox
                  aria-label="选择本页全部事项"
                  checked={allSelected}
                  indeterminate={pageSelected > 0 && !allSelected}
                  disabled={!items.length}
                  onCheckedChange={(on) =>
                    onSelect(
                      items.map((i) => i.id),
                      on
                    )
                  }
                />
              </TableHead>
            )}
            <TableHead className="min-w-64 pl-3">内容</TableHead>
            <TableHead className="hidden w-48 md:table-cell">
              <span className="inline-flex items-center gap-1">
                读者站栏目
                <Link
                  to="/sources/categories"
                  aria-label="管理栏目和子类"
                  title="管理栏目和子类"
                  className={buttonVariants({
                    variant: "ghost",
                    size: "icon-xs",
                  })}
                >
                  <Settings2Icon />
                </Link>
              </span>
            </TableHead>
            <TableHead className="w-28">
              <span className="inline-flex items-center gap-1">
                状态
                <StatusHelp />
              </span>
            </TableHead>
            <TableHead className="hidden w-32 lg:table-cell">
              更新时间
            </TableHead>
            <TableHead className="w-28 pr-3 text-right">操作</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {!items.length && (
            <TableRow>
              <TableCell colSpan={canManage ? 6 : 5}>
                <Empty>
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <InboxIcon />
                    </EmptyMedia>
                    <EmptyTitle>没有匹配的事项</EmptyTitle>
                    <EmptyDescription>
                      换个状态标签或清空筛选看看，也可以从「待整理」把线索转为事项。
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              </TableCell>
            </TableRow>
          )}
          {items.map((item) => {
            const docs = documents.filter((d) => d.work_item_id === item.id)
            const live = docs.find((d) => d.published_at)
            const summary = itemSummary(item)
            const check = checkPublishable(item, docs, categories)
            const publishable = typeof check !== "string"
            const notice = statusNotice(
              item,
              docs,
              typeof check === "string" ? check : null
            )
            // Once live, what readers actually see wins over the plan.
            const channel = live
              ? channelLabel(live.published_meta?.channel)
              : channelLabel(suggestChannel(categories, item))
            return (
              <TableRow
                key={item.id}
                data-state={selectedIds.has(item.id) ? "selected" : undefined}
              >
                {canManage && (
                  <TableCell className="pl-3">
                    <Checkbox
                      aria-label={`选择 ${item.title}`}
                      checked={selectedIds.has(item.id)}
                      onCheckedChange={(on) => onSelect([item.id], on)}
                    />
                  </TableCell>
                )}
                <TableCell className="py-3 pl-3 whitespace-normal">
                  <div className="flex items-start gap-4">
                    <WorkItemCover
                      url={workItemCover(item, docs)}
                      className="hidden sm:flex"
                    />
                    <div className="min-w-0 space-y-1.5">
                      <Link
                        to={`/work-items/${item.id}`}
                        className="line-clamp-2 leading-snug font-medium hover:underline"
                      >
                        {item.title}
                      </Link>
                      {summary && (
                        <p className="line-clamp-2 max-w-prose text-xs leading-5 text-muted-foreground">
                          {summary}
                        </p>
                      )}
                      <p className="text-xs text-muted-foreground">
                        {workItemKindLabels[item.kind]}
                        <span className="md:hidden">
                          {" "}
                          · 栏目：{channel ?? "待选栏目"}
                        </span>
                      </p>
                    </div>
                  </div>
                </TableCell>
                <TableCell className="hidden md:table-cell">
                  {live ? (
                    <Link
                      to={`/work-items/${item.id}`}
                      title="已上线，改栏目需到详情页调整展示信息后重新发布"
                      className="px-2.5 text-sm underline-offset-4 hover:underline"
                    >
                      {channel ?? "未归栏目"}
                    </Link>
                  ) : (
                    <CategorySelect
                      className="w-44"
                      ariaLabel={`${item.title} 的读者站栏目`}
                      categories={categories}
                      value={item.category_id}
                      allOptionLabel="待定"
                      disabled={!canManage || busy}
                      onChange={(id) => onCategory(item, id)}
                    />
                  )}
                </TableCell>
                <TableCell>
                  <div className="flex items-center gap-1">
                    <WorkItemStatusBadge status={item.status} />
                    {notice && <StatusNotice {...notice} />}
                  </div>
                </TableCell>
                <TableCell className="hidden text-xs text-muted-foreground lg:table-cell">
                  {dates.format(new Date(item.updated_at))}
                </TableCell>
                <TableCell className="pr-3">
                  <WorkItemRowActions
                    item={item}
                    live={live}
                    publishable={publishable}
                    canManage={canManage}
                    canPublish={canPublish}
                    busy={busy}
                    onAction={onAction}
                  />
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}
