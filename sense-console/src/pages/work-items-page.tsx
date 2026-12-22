import { useState } from "react"
import { Link, useNavigate, useSearchParams } from "react-router"
import { useQuery } from "@tanstack/react-query"
import { PlusIcon, RocketIcon, WorkflowIcon, XIcon } from "lucide-react"

import { ContentState } from "@/components/content/content-common"
import { PageHeader } from "@/components/page-header"
import { PaginationBar } from "@/components/pagination-bar"
import { CategorySelect } from "@/components/source-categories/category-select"
import { Button, buttonVariants } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Toggle } from "@/components/ui/toggle"
import { BulkPublishDialog } from "@/components/work-items/bulk-publish-dialog"
import { WorkItemBulkBar } from "@/components/work-items/work-item-bulk-bar"
import { WorkItemForm } from "@/components/work-items/work-item-form"
import { WorkItemsTable } from "@/components/work-items/work-items-table"
import {
  workItemFormValues,
  workItemKindLabels,
  workItemKinds,
  workItemStatusLabels,
  workItemStages,
  type WorkItem,
  type WorkItemKind,
  type WorkItemStage,
  type WorkItemStatus,
} from "@/contracts/work-item"
import { isInCategory } from "@/contracts/source-category"
import { IntakeInbox } from "@/pages/intake-page"
import { listInbox } from "@/services/intake-service"
import { useContentAction } from "@/hooks/use-content-action"
import { useContentData } from "@/hooks/use-content-data"
import { usePagination } from "@/hooks/use-pagination"
import { preparedItems } from "@/services/bulk-publish-service"
import { getSourceCategories } from "@/services/source-category-service"
import {
  createWorkItem,
  setWorkItemCategory,
  setWorkItemStatus,
  updateWorkItem,
} from "@/services/work-item-service"

type StageFilter = WorkItemStage | "all"
/** 地址栏 ?tab= 记住当前标签；inbox 是还没变成事项的输入。 */
type Tab = StageFilter | "inbox"
const stages = Object.keys(workItemStages) as WorkItemStage[]
const tabs: readonly string[] = ["inbox", "all", ...stages]
const inStage = (item: WorkItem, stage: StageFilter) =>
  stage === "all" ||
  (workItemStages[stage].statuses as readonly WorkItemStatus[]).includes(
    item.status
  )

const PAGE_SIZE = 20

const kindFilterItems: Record<WorkItemKind | "all", string> = {
  all: "全部形态",
  article: workItemKindLabels.article,
  video: workItemKindLabels.video,
}

export function WorkItemsPage() {
  const content = useContentData()
  const org = content.workspace?.organization?.id
  const categoriesQuery = useQuery({
    queryKey: ["source-categories", org],
    queryFn: () => getSourceCategories(org!),
    enabled: Boolean(org),
  })
  const [createOpen, setCreateOpen] = useState(false)
  const [editingItem, setEditingItem] = useState<WorkItem | null>(null)
  const [search, setSearch] = useState("")
  const [params, setParams] = useSearchParams()
  const requested = params.get("tab") ?? ""
  const tab = (tabs.includes(requested) ? requested : "writing") as Tab
  const filter: StageFilter = tab === "inbox" ? "writing" : tab
  const inboxCount = useQuery({
    queryKey: ["intake-inbox", org, "count"],
    queryFn: async () => (await listInbox(org!, 1, 1)).totalCount,
    enabled: Boolean(org),
  })
  const [kindFilter, setKindFilter] = useState<WorkItemKind | "all">("all")
  const [categoryFilter, setCategoryFilter] = useState<number | null>(null)
  const [onlyPublishable, setOnlyPublishable] = useState(false)
  const [picked, setPicked] = useState<string[]>([])
  const [publishing, setPublishing] = useState<string[] | null>(null)
  const navigate = useNavigate()
  const { busy, run } = useContentAction()

  const workItems = content.data?.workItems ?? []
  const documents = content.data?.documents ?? []
  const categories = categoriesQuery.data ?? []

  const publishableIds = new Set(
    preparedItems(workItems, documents, categories).map((p) => p.item.id)
  )

  const keyword = search.trim().toLowerCase()
  const filteredItems = workItems
    .filter((i) => inStage(i, filter))
    .filter((i) => (kindFilter === "all" ? true : i.kind === kindFilter))
    .filter(
      (i) =>
        categoryFilter === null ||
        isInCategory(categories, i.category_id, categoryFilter)
    )
    .filter((i) => !onlyPublishable || publishableIds.has(i.id))
    .filter((i) => {
      if (!keyword) return true
      const briefText =
        typeof i.brief.text === "string" ? i.brief.text.toLowerCase() : ""
      return (
        i.title.toLowerCase().includes(keyword) || briefText.includes(keyword)
      )
    })

  const { page, pageCount, pageItems, setPage, totalCount } = usePagination(
    filteredItems,
    PAGE_SIZE
  )

  if (
    content.loading ||
    content.error ||
    !content.workspace?.organization ||
    !content.data
  ) {
    return (
      <ContentState
        {...content}
        hasOrg={Boolean(content.workspace?.organization)}
      />
    )
  }

  const organizationId = content.workspace.organization.id
  const canManage = Boolean(content.workspace.canManage)
  const count = (stage: StageFilter) =>
    workItems.filter((i) => inStage(i, stage)).length
  const canPublish =
    canManage &&
    Boolean(content.workspace.canReview && content.workspace.canPublish)
  const liveIds = new Set(
    documents.filter((d) => d.published_at).map((d) => d.work_item_id)
  )
  // Only rows the current tab and filters still show can be acted on.
  const selected = filteredItems.filter((i) => picked.includes(i.id))
  const publishableHere = workItems.filter(
    (i) => inStage(i, filter) && publishableIds.has(i.id)
  ).length

  const hasFilters =
    Boolean(search.trim()) ||
    kindFilter !== "all" ||
    categoryFilter !== null ||
    onlyPublishable

  return (
    <div className="space-y-4">
      <PageHeader
        title="事项"
        description="从收集到发布都在这里：待整理的线索选好栏目、转为事项，然后写稿审核，最后发布。状态随稿件自动更新。"
        actions={
          <>
            <Link
              to="/production/flow"
              className={buttonVariants({ variant: "outline" })}
            >
              <WorkflowIcon data-icon="inline-start" />
              生产流程说明
            </Link>
            {canManage && (
              <Button onClick={() => setCreateOpen(true)}>
                <PlusIcon data-icon="inline-start" />
                新建事项
              </Button>
            )}
          </>
        }
      />

      <Tabs
        value={tab}
        onValueChange={(value) => {
          if (!value) return
          setPicked([])
          setOnlyPublishable(false)
          setParams({ tab: String(value) }, { replace: true })
        }}
      >
        <TabsList className="flex-wrap justify-start group-data-horizontal/tabs:h-auto">
          <TabsTrigger value="inbox">
            待整理 {inboxCount.data ?? ""}
          </TabsTrigger>
          {stages.map((s) => (
            <TabsTrigger key={s} value={s}>
              {workItemStages[s].label} {count(s)}
            </TabsTrigger>
          ))}
          <TabsTrigger value="all">全部 {count("all")}</TabsTrigger>
        </TabsList>
      </Tabs>

      {tab === "inbox" ? (
        <IntakeInbox />
      ) : (
        <>
          {/* 工具栏 */}
          <div className="flex flex-wrap items-center gap-2">
            <Input
              className="h-8 w-full sm:w-64"
              aria-label="搜索事项"
              placeholder="搜索标题或 Brief…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <Select
              items={kindFilterItems}
              value={kindFilter}
              onValueChange={(value) => {
                if (value) setKindFilter(value as WorkItemKind | "all")
              }}
            >
              <SelectTrigger
                size="sm"
                aria-label="按形态筛选"
                className="h-8 w-32"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全部形态</SelectItem>
                {workItemKinds.map((k) => (
                  <SelectItem key={k} value={k}>
                    {workItemKindLabels[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <CategorySelect
              className="h-8 w-40"
              ariaLabel="按栏目筛选"
              categories={categories}
              value={categoryFilter}
              onChange={setCategoryFilter}
              allOptionLabel="全部栏目"
            />
            {(publishableHere > 0 || onlyPublishable) && (
              <Toggle
                variant="outline"
                pressed={onlyPublishable}
                onPressedChange={setOnlyPublishable}
              >
                <RocketIcon data-icon="inline-start" />
                只看可发布 {publishableHere}
              </Toggle>
            )}
            {hasFilters && (
              <Button
                variant="ghost"
                onClick={() => {
                  setSearch("")
                  setKindFilter("all")
                  setCategoryFilter(null)
                  setOnlyPublishable(false)
                }}
              >
                重置
                <XIcon data-icon="inline-end" />
              </Button>
            )}
          </div>

          {canManage && (
            <WorkItemBulkBar
              selected={selected}
              categories={categories}
              total={filteredItems.length}
              liveIds={liveIds}
              publishableCount={
                selected.filter((i) => publishableIds.has(i.id)).length
              }
              canPublish={canPublish}
              onSelectAll={() => setPicked(filteredItems.map((i) => i.id))}
              onClear={() => setPicked([])}
              onPublish={() => setPublishing(selected.map((i) => i.id))}
            />
          )}

          <WorkItemsTable
            items={pageItems}
            documents={documents}
            categories={categories}
            publishableIds={publishableIds}
            selectedIds={new Set(selected.map((i) => i.id))}
            canManage={canManage}
            canPublish={canPublish}
            busy={busy}
            onSelect={(ids, on) =>
              setPicked((now) => [
                ...now.filter((id) => !ids.includes(id)),
                ...(on ? ids : []),
              ])
            }
            onCategory={(item, id) =>
              void run(() => setWorkItemCategory(item, id), "栏目已更新")
            }
            onStatus={(item, status) =>
              void run(
                () => setWorkItemStatus(item, status),
                `已设为${workItemStatusLabels[status]}`
              )
            }
            onEdit={setEditingItem}
            onPublish={(item) => setPublishing([item.id])}
          />

          <PaginationBar
            page={page}
            pageCount={pageCount}
            totalCount={totalCount}
            onPageChange={setPage}
          />
        </>
      )}

      {publishing && (
        <BulkPublishDialog
          items={workItems.filter((i) => publishing.includes(i.id))}
          documents={documents}
          categories={categories}
          onClose={() => setPublishing(null)}
        />
      )}

      {canManage && (
        <>
          <Dialog open={createOpen} onOpenChange={setCreateOpen}>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
              <DialogHeader>
                <DialogTitle>新建事项</DialogTitle>
                <DialogDescription>
                  创建一个新的图文或视频选题事项，填写基础参数与 Brief。
                </DialogDescription>
              </DialogHeader>
              <WorkItemForm
                key={createOpen ? "create-open" : "create-closed"}
                initial={workItemFormValues()}
                categories={categories}
                busy={busy}
                submitLabel="创建事项"
                onSave={async (input) => {
                  let createdId: string | null = null
                  const ok = await run(async () => {
                    const item = await createWorkItem(organizationId, input)
                    createdId = item.id
                  }, "已创建事项")
                  if (ok && createdId) {
                    setCreateOpen(false)
                    navigate(`/work-items/${createdId}`)
                  }
                }}
              />
            </DialogContent>
          </Dialog>

          <Dialog
            open={Boolean(editingItem)}
            onOpenChange={(open) => {
              if (!open) setEditingItem(null)
            }}
          >
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
              <DialogHeader>
                <DialogTitle>编辑事项</DialogTitle>
                <DialogDescription>
                  更新当前事项的基础信息与 Brief。
                </DialogDescription>
              </DialogHeader>
              {editingItem && (
                <WorkItemForm
                  key={`${editingItem.id}:${editingItem.updated_at}`}
                  initial={{
                    ...workItemFormValues(editingItem),
                    updated_at: editingItem.updated_at,
                  }}
                  categories={categories}
                  busy={busy}
                  submitLabel="保存修改"
                  onSave={async (input) => {
                    const ok = await run(
                      () => updateWorkItem(editingItem, input),
                      "已保存事项"
                    )
                    if (ok) setEditingItem(null)
                  }}
                />
              )}
            </DialogContent>
          </Dialog>
        </>
      )}
    </div>
  )
}
