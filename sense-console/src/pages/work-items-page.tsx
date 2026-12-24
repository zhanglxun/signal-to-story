import { useState } from "react"
import { Link, useNavigate, useSearchParams } from "react-router"
import { useIsFetching, useQuery, useQueryClient } from "@tanstack/react-query"
import { PlusIcon, RefreshCwIcon, WorkflowIcon, XIcon } from "lucide-react"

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
import { Separator } from "@/components/ui/separator"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { BulkPublishDialog } from "@/components/work-items/bulk-publish-dialog"
import {
  ConfirmItemsDialog,
  type ItemConfirm,
} from "@/components/work-items/confirm-items-dialog"
import { WorkItemBulkBar } from "@/components/work-items/work-item-bulk-bar"
import { WorkItemForm } from "@/components/work-items/work-item-form"
import { WorkItemReviewDrawer } from "@/components/work-items/work-item-review-drawer"
import type { RowAction } from "@/components/work-items/work-item-row-actions"
import { WorkItemsTable } from "@/components/work-items/work-items-table"
import { cn } from "@/lib/utils"
import {
  workItemFormValues,
  workItemKindLabels,
  workItemKinds,
  workItemStageOf,
  workItemStages,
  type WorkItem,
  type WorkItemKind,
  type WorkItemStage,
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
  dropWorkItem,
  restoreWorkItem,
  setWorkItemCategory,
  updateWorkItem,
} from "@/services/work-item-service"

type StageFilter = WorkItemStage | "all"
/** 地址栏 ?tab= 记住当前标签；inbox 是还没变成事项的输入。 */
type Tab = StageFilter | "inbox"
const stages = Object.keys(workItemStages) as WorkItemStage[]
const tabs: readonly string[] = ["inbox", "all", ...stages]
const inStage = (item: WorkItem, stage: StageFilter) =>
  stage === "all" || workItemStageOf(item.status) === stage

const PAGE_SIZE = 20

const kindFilterItems: Record<WorkItemKind | "all", string> = {
  all: "全部形态",
  article: workItemKindLabels.article,
  video: workItemKindLabels.video,
}

export function WorkItemsPage() {
  const content = useContentData()
  const queryClient = useQueryClient()
  const org = content.workspace?.organization?.id
  const categoriesQuery = useQuery({
    queryKey: ["source-categories", org],
    queryFn: () => getSourceCategories(org!),
    enabled: Boolean(org),
  })
  const fetchingContent = useIsFetching({ queryKey: ["cloud-content", org] })
  const fetchingInbox = useIsFetching({ queryKey: ["intake-inbox", org] })
  const fetchingCategories = useIsFetching({ queryKey: ["source-categories", org] })
  const isRefreshing = fetchingContent + fetchingInbox + fetchingCategories > 0
  const [createOpen, setCreateOpen] = useState(false)
  const [editingItemId, setEditingItemId] = useState<string | null>(null)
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
  const [picked, setPicked] = useState<string[]>([])
  const [publishing, setPublishing] = useState<string[] | null>(null)
  const [confirming, setConfirming] = useState<ItemConfirm | null>(null)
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
  const canReview = Boolean(content.workspace.canReview)
  const editingItem = editingItemId
    ? (workItems.find((i) => i.id === editingItemId) ?? null)
    : null
  // Only rows the current tab and filters still show can be acted on.
  const selected = filteredItems.filter((i) => picked.includes(i.id))

  function handleAction(action: RowAction, item: WorkItem) {
    if (action === "edit") setEditingItemId(item.id)
    else if (action === "publish") setPublishing([item.id])
    else if (action === "drop")
      void run(() => dropWorkItem(item), "已放弃，可在「已放弃」里恢复")
    else if (action === "restore")
      void run(() => restoreWorkItem(item), "已恢复")
    else setConfirming({ kind: action, items: [item] })
  }

  const hasFilters =
    Boolean(search.trim()) ||
    kindFilter !== "all" ||
    categoryFilter !== null

  function handleRefresh() {
    void Promise.all([
      queryClient.invalidateQueries({ queryKey: ["cloud-content", organizationId] }),
      queryClient.invalidateQueries({ queryKey: ["intake-inbox", organizationId] }),
      queryClient.invalidateQueries({ queryKey: ["source-categories", organizationId] }),
    ])
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="事项"
        description="从收集到发布都在这里：待整理的线索选好栏目、转为事项，然后写稿、审核，最后发布到读者站。"
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!organizationId || isRefreshing}
              onClick={handleRefresh}
            >
              <RefreshCwIcon
                className={cn("size-4", isRefreshing && "animate-spin")}
              />
              刷新
            </Button>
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
          setParams({ tab: String(value) }, { replace: true })
        }}
      >
        <div className="flex flex-wrap items-center gap-3">
          {/* 待整理读取线索表，尚未转为事项，独立成组避免与后面的状态混在一起。 */}
          <TabsList className="group-data-horizontal/tabs:h-auto">
            <TabsTrigger value="inbox">
              待整理 {inboxCount.data ?? ""}
            </TabsTrigger>
          </TabsList>
          <Separator orientation="vertical" className="hidden h-5 sm:block" />
          <TabsList className="flex-wrap justify-start group-data-horizontal/tabs:h-auto">
            {stages.map((s) => (
              <TabsTrigger key={s} value={s}>
                {workItemStages[s].label} {count(s)}
              </TabsTrigger>
            ))}
            <TabsTrigger value="all">全部 {count("all")}</TabsTrigger>
          </TabsList>
        </div>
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
            {hasFilters && (
              <Button
                variant="ghost"
                onClick={() => {
                  setSearch("")
                  setKindFilter("all")
                  setCategoryFilter(null)
                }}
              >
                重置
                <XIcon data-icon="inline-end" />
              </Button>
            )}
          </div>

          {canManage && (
            <WorkItemBulkBar
              tab={filter}
              selected={selected}
              categories={categories}
              total={filteredItems.length}
              publishableCount={
                selected.filter((i) => publishableIds.has(i.id)).length
              }
              canPublish={canPublish}
              onSelectAll={() => setPicked(filteredItems.map((i) => i.id))}
              onClear={() => setPicked([])}
              onPublish={() => setPublishing(selected.map((i) => i.id))}
              onConfirm={setConfirming}
            />
          )}

          <WorkItemsTable
            items={pageItems}
            documents={documents}
            categories={categories}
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
            onAction={handleAction}
          />

          <PaginationBar
            page={page}
            pageCount={pageCount}
            totalCount={totalCount}
            onPageChange={setPage}
          />
        </>
      )}

      {confirming && (
        <ConfirmItemsDialog
          {...confirming}
          documents={documents}
          onClose={(done) => {
            setConfirming(null)
            if (done) setPicked([])
          }}
        />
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

          <WorkItemReviewDrawer
            item={editingItem}
            documents={documents}
            categories={categories}
            canManage={canManage}
            canReview={canReview}
            canPublish={canPublish}
            busy={busy}
            onClose={() => setEditingItemId(null)}
            onSave={async (item, input, baseUpdatedAt) => {
              let nextUpdatedAt: string | undefined
              const target = baseUpdatedAt
                ? { ...item, updated_at: baseUpdatedAt }
                : item
              await run(async () => {
                const updated = await updateWorkItem(target, input)
                nextUpdatedAt = updated.updated_at
              }, "已保存事项")
              return nextUpdatedAt
            }}
          />
        </>
      )}
    </div>
  )
}
