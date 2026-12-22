import { Link } from "react-router"
import {
  CheckCircle2Icon,
  CircleSlashIcon,
  EyeIcon,
  InboxIcon,
  MoreHorizontalIcon,
  PencilIcon,
  RocketIcon,
  RotateCcwIcon,
  Settings2Icon,
} from "lucide-react"

import { CategorySelect } from "@/components/source-categories/category-select"
import { Button, buttonVariants } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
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
import { WorkItemStatusBadge } from "@/components/work-items/work-item-status-badge"
import { statusLabels, type ContentDocument } from "@/contracts/content"
import type { SourceCategory } from "@/contracts/source-category"
import {
  workItemKindLabels,
  type WorkItem,
  type WorkItemStatus,
} from "@/contracts/work-item"
import { channelLabel, suggestChannel } from "@/lib/site-channel"
import { workItemCover } from "@/lib/work-item-cover"

function itemSummary(item: WorkItem) {
  const meta = item.brief.site_meta as { summary?: unknown } | undefined
  const text = meta?.summary || item.brief.text
  return typeof text === "string" ? text.trim() : ""
}

/** 状态徽标下面的一句话：稿件现在到哪了。 */
function progressNote(
  item: WorkItem,
  docs: readonly ContentDocument[],
  publishable: boolean
) {
  if (docs.some((d) => d.published_at)) return "已在读者站上线"
  if (publishable) return "成稿已备好，待你核对"
  const master = docs.find((d) => d.platform === "master") ?? docs[0]
  if (!master) return "还没有稿件"
  const note = `稿件${statusLabels[master.status]}`
  return item.status === "done" ? `${note}，未上线` : note
}

export function WorkItemsTable({
  items,
  documents,
  categories,
  publishableIds,
  selectedIds,
  canManage,
  canPublish,
  busy,
  onSelect,
  onCategory,
  onStatus,
  onEdit,
  onPublish,
}: {
  items: readonly WorkItem[]
  documents: readonly ContentDocument[]
  categories: SourceCategory[]
  publishableIds: ReadonlySet<string>
  selectedIds: ReadonlySet<string>
  canManage: boolean
  canPublish: boolean
  busy: boolean
  onSelect: (ids: string[], on: boolean) => void
  onCategory: (item: WorkItem, categoryId: number | null) => void
  onStatus: (item: WorkItem, status: WorkItemStatus) => void
  onEdit: (item: WorkItem) => void
  onPublish: (item: WorkItem) => void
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
            <TableHead className="w-40">状态</TableHead>
            <TableHead className="hidden w-32 lg:table-cell">
              更新时间
            </TableHead>
            <TableHead className="w-12">
              <span className="sr-only">操作</span>
            </TableHead>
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
                      可以从「待整理」把线索转为事项，或点击右上角「新建事项」。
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
            const publishable = publishableIds.has(item.id)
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
                <TableCell className="whitespace-normal">
                  <div className="space-y-1.5">
                    <WorkItemStatusBadge status={item.status} />
                    <p className="text-xs text-muted-foreground">
                      {progressNote(item, docs, publishable)}
                    </p>
                  </div>
                </TableCell>
                <TableCell className="hidden text-xs text-muted-foreground lg:table-cell">
                  {dates.format(new Date(item.updated_at))}
                </TableCell>
                <TableCell>
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`操作事项 ${item.title}`}
                          disabled={busy}
                        />
                      }
                    >
                      <MoreHorizontalIcon />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-44">
                      <DropdownMenuItem
                        render={<Link to={`/work-items/${item.id}`} />}
                      >
                        <EyeIcon />
                        查看详情
                      </DropdownMenuItem>
                      {canPublish && publishable && (
                        <DropdownMenuItem onClick={() => onPublish(item)}>
                          <RocketIcon />
                          审核并发布…
                        </DropdownMenuItem>
                      )}
                      {canManage && (
                        <>
                          <DropdownMenuItem onClick={() => onEdit(item)}>
                            <PencilIcon />
                            编辑事项…
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          {item.status !== "todo" && (
                            <DropdownMenuItem
                              onClick={() => onStatus(item, "todo")}
                            >
                              <RotateCcwIcon />
                              设为待写稿
                            </DropdownMenuItem>
                          )}
                          {item.status !== "done" && (
                            <DropdownMenuItem
                              onClick={() => onStatus(item, "done")}
                            >
                              <CheckCircle2Icon />
                              设为已完成
                            </DropdownMenuItem>
                          )}
                          {item.status !== "dropped" && (
                            <DropdownMenuItem
                              variant="destructive"
                              onClick={() => onStatus(item, "dropped")}
                            >
                              <CircleSlashIcon />
                              设为已放弃
                            </DropdownMenuItem>
                          )}
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}
