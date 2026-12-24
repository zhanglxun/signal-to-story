import { useState } from "react"
import { Link } from "react-router"
import { ExternalLinkIcon, FileTextIcon } from "lucide-react"

import { DocumentEditor } from "@/components/content/document-editor"
import { Badge } from "@/components/ui/badge"
import { buttonVariants } from "@/components/ui/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { WorkItemForm } from "@/components/work-items/work-item-form"
import { WorkItemStatusBadge } from "@/components/work-items/work-item-status-badge"
import {
  platforms,
  statusLabels,
  type ContentDocument,
} from "@/contracts/content"
import type { SourceCategory } from "@/contracts/source-category"
import {
  workItemFormValues,
  type WorkItem,
  type WorkItemInput,
} from "@/contracts/work-item"
import { cn } from "@/lib/utils"

export function WorkItemReviewDrawer({
  item,
  documents,
  categories,
  canManage,
  canReview,
  canPublish,
  busy,
  onClose,
  onSave,
}: {
  item: WorkItem | null
  documents: readonly ContentDocument[]
  categories: SourceCategory[]
  canManage: boolean
  canReview: boolean
  canPublish: boolean
  busy: boolean
  onClose: () => void
  onSave: (
    item: WorkItem,
    input: WorkItemInput,
    baseUpdatedAt?: string
  ) => Promise<string | void>
}) {
  const [selectedDocId, setSelectedDocId] = useState("")

  const itemDocs = item
    ? documents.filter((d) => d.work_item_id === item.id)
    : []
  const sortedDocs = [...itemDocs].sort((a, b) => {
    if (a.platform === "master" && b.platform !== "master") return -1
    if (b.platform === "master" && a.platform !== "master") return 1
    return 0
  })
  const activeDoc =
    sortedDocs.find((d) => d.id === selectedDocId) ?? sortedDocs[0] ?? null

  return (
    <Sheet
      open={Boolean(item)}
      onOpenChange={(open) => {
        if (!open) {
          setSelectedDocId("")
          onClose()
        }
      }}
    >
      <SheetContent
        side="right"
        className="w-full gap-0 p-0 sm:!max-w-[min(92vw,72rem)]"
      >
        {item && (
          <>
            <SheetHeader className="border-b px-6 py-4 pr-14">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <SheetTitle className="text-lg">{item.title}</SheetTitle>
                    <WorkItemStatusBadge status={item.status} />
                  </div>
                  <SheetDescription>
                    审核标题、栏目与正文内容，支持预览、编辑原文、双栏对照及直接定稿。
                  </SheetDescription>
                </div>
                <Link
                  to={`/work-items/${item.id}`}
                  className={cn(
                    buttonVariants({ variant: "outline", size: "sm" }),
                    "shrink-0"
                  )}
                >
                  <ExternalLinkIcon className="size-3.5" />
                  打开详情页
                </Link>
              </div>
            </SheetHeader>

            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
              <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
                <section className="min-w-0 space-y-4">
                  {sortedDocs.length > 1 && activeDoc && (
                    <Tabs
                      value={activeDoc.id}
                      onValueChange={(value) => {
                        if (value) setSelectedDocId(String(value))
                      }}
                    >
                      <TabsList className="flex-wrap justify-start group-data-horizontal/tabs:h-auto">
                        {sortedDocs.map((doc) => (
                          <TabsTrigger key={doc.id} value={doc.id}>
                            <span>
                              {doc.platform === "master"
                                ? "母稿"
                                : platforms[doc.platform]}
                            </span>
                            <Badge variant="outline" className="ml-1 text-[10px]">
                              {statusLabels[doc.status]}
                            </Badge>
                          </TabsTrigger>
                        ))}
                      </TabsList>
                    </Tabs>
                  )}

                  {activeDoc ? (
                    <DocumentEditor
                      key={activeDoc.id}
                      document={activeDoc}
                      canEdit={canManage}
                      canReview={canReview}
                      canPublish={canPublish}
                      hideSidePanels
                    />
                  ) : (
                    <Empty className="border py-12">
                      <EmptyHeader>
                        <EmptyMedia variant="icon">
                          <FileTextIcon />
                        </EmptyMedia>
                        <EmptyTitle>暂无稿件正文</EmptyTitle>
                        <EmptyDescription>
                          当前事项还没有关联的稿件，可以前往详情页新建或使用 AI 生成初稿。
                        </EmptyDescription>
                      </EmptyHeader>
                      <Link
                        to={`/work-items/${item.id}`}
                        className={buttonVariants({
                          variant: "outline",
                          size: "sm",
                        })}
                      >
                        <ExternalLinkIcon className="size-3.5" />
                        去详情页写稿
                      </Link>
                    </Empty>
                  )}
                </section>

                <aside className="min-w-0 space-y-4 lg:sticky lg:top-0 lg:self-start">
                  <div className="rounded-lg border bg-card p-4">
                    <h3 className="mb-3 text-sm font-medium text-foreground">
                      标题与栏目信息
                    </h3>
                    <WorkItemForm
                      key={`${item.id}:${item.updated_at}`}
                      initial={{
                        ...workItemFormValues(item),
                        updated_at: item.updated_at,
                      }}
                      categories={categories}
                      busy={busy}
                      submitLabel="保存修改"
                      onSave={(input, baseUpdatedAt) =>
                        onSave(item, input, baseUpdatedAt)
                      }
                    />
                  </div>
                </aside>
              </div>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}
