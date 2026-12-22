import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ChevronRightIcon, FolderTreeIcon, PencilIcon, PlusIcon, TagsIcon, Trash2Icon } from "lucide-react"

import { toast } from "sonner"

import { PageHeader } from "@/components/page-header"
import { ConfirmDeleteDialog } from "@/components/shared/confirm-delete-dialog"
import { ChannelSelect } from "@/components/source-categories/channel-select"
import { SourceCategoryDialog } from "@/components/source-categories/source-category-dialog"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { buildSourceCategoryTree, type SourceCategory, type SourceCategoryNode } from "@/contracts/source-category"
import { channelLabel } from "@/lib/site-channel"
import { getContentWorkspace } from "@/services/content-workspace-service"
import { deleteSourceCategory, getSourceCategories, setCategoryDefaultChannel } from "@/services/source-category-service"

/** 点一下就能改：这个分类的稿件默认发到读者站哪个栏目。 */
function DefaultChannelSelect({ category, parent, canManage }: { category: SourceCategory; parent?: SourceCategory; canManage: boolean }) {
  const queryClient = useQueryClient()
  const mutation = useMutation({
    mutationFn: (channel: string | null) => setCategoryDefaultChannel(category, channel),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["source-categories"] })
      toast.success(`「${category.name}」对应的页面已更新`)
    },
    onError: (error) => toast.error(error.message),
  })
  const inherited = channelLabel(parent?.defaultChannel)
  return (
    <ChannelSelect
      className="w-44"
      ariaLabel={`${category.name} 对应的读者站页面`}
      emptyLabel={inherited ? `沿用上级（${inherited}）` : "未设置"}
      value={category.defaultChannel}
      disabled={!canManage || mutation.isPending}
      onChange={(channel) => mutation.mutate(channel)}
    />
  )
}

const workspaceKey = ["content-workspace"] as const

function CategoryIcon({ category, className = "size-4" }: { category: SourceCategory; className?: string }) {
  if (category.iconUrl) return <img src={category.iconUrl} alt="" className={`${className} rounded object-cover`} />
  return <TagsIcon className={`${className} text-muted-foreground`} />
}

function CategoryRow({
  category,
  organizationId,
  canManage,
  categories,
  level,
}: {
  category: SourceCategory
  organizationId: string
  canManage: boolean
  categories: SourceCategory[]
  /** 1 菜单分组，2 读者站栏目，3 子类 */
  level: number
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-2">
      <div className="flex min-w-0 items-center gap-2">
        {level > 1 && <CategoryIcon category={category} />}
        <span className={`truncate ${level < 3 ? "font-medium" : ""}`}>{category.name}</span>
        <Badge variant={category.isActive ? "outline" : "secondary"}>{category.isActive ? "启用" : "禁用"}</Badge>
        <span className="text-xs text-muted-foreground">排序 {category.sortOrder}</span>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {/* 分组只是菜单小标题，子类跟随栏目；只有栏目这一层对应读者站页面。 */}
        {(level === 2 || category.defaultChannel) && (<>
          <span className="hidden text-xs text-muted-foreground sm:inline">对应页面</span>
          <DefaultChannelSelect
            category={category}
            parent={categories.find((parent) => parent.id === category.parentId)}
            canManage={canManage}
          />
        </>)}
        {canManage && (<>
          {level < 3 && (
            <SourceCategoryDialog
              organizationId={organizationId}
              categories={categories}
              defaultParentId={category.id}
              trigger={<Button variant="ghost" size="icon-sm" aria-label={`为 ${category.name} 新增${level === 1 ? "栏目" : "子类"}`}><PlusIcon /></Button>}
            />
          )}
          <SourceCategoryDialog
            organizationId={organizationId}
            category={category}
            categories={categories}
            trigger={<Button variant="ghost" size="icon-sm" aria-label={`编辑 ${category.name}`}><PencilIcon /></Button>}
          />
          <ConfirmDeleteDialog
            trigger={<Button variant="ghost" size="icon-sm" aria-label={`删除 ${category.name}`}><Trash2Icon /></Button>}
            title={`删除分类"${category.name}"？`}
            description="如果该分类下还有子分类，或已被待处理信息引用，删除会被拒绝。"
            mutationFn={() => deleteSourceCategory(category.id, organizationId)}
            invalidateKeys={[["source-categories", organizationId]]}
            successMessage="分类已删除。"
          />
        </>)}
      </div>
    </div>
  )
}

function CategoryTreeNode({ node, level = 1, ...rest }: {
  node: SourceCategoryNode
  level?: number
  organizationId: string
  canManage: boolean
  categories: SourceCategory[]
}) {
  const row = <CategoryRow category={node} level={level} {...rest} />
  const edge = level === 1 ? "border-b last:border-b-0" : ""
  if (node.children.length === 0) return <div className={`${edge} pl-8`}>{row}</div>
  return (
    <Collapsible defaultOpen className={edge}>
      <div className="flex items-center gap-1">
        <CollapsibleTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`展开/收起 ${node.name}`} className="group/category-trigger" />}>
          <ChevronRightIcon className="transition-transform group-aria-expanded/category-trigger:rotate-90" />
        </CollapsibleTrigger>
        <div className="min-w-0 flex-1">{row}</div>
      </div>
      <CollapsibleContent className="pl-6">
        {node.children.map((child) => <CategoryTreeNode key={child.id} node={child} level={level + 1} {...rest} />)}
      </CollapsibleContent>
    </Collapsible>
  )
}

export function SourceCategoriesPage() {
  const workspaceQuery = useQuery({ queryKey: workspaceKey, queryFn: getContentWorkspace })
  const organizationId = workspaceQuery.data?.organization?.id
  const canManage = Boolean(workspaceQuery.data?.canManage)

  const categoriesQuery = useQuery({
    queryKey: ["source-categories", organizationId],
    queryFn: () => getSourceCategories(organizationId!),
    enabled: Boolean(organizationId),
  })

  if (workspaceQuery.isLoading) return <p className="text-sm text-muted-foreground">正在加载栏目分类…</p>
  if (workspaceQuery.isError) return <Alert variant="destructive"><AlertTitle>无法加载栏目分类</AlertTitle><AlertDescription>{workspaceQuery.error.message}</AlertDescription></Alert>
  if (!organizationId) return <Alert><AlertTitle>账号尚未加入组织</AlertTitle><AlertDescription>请先完成组织和 Owner 初始化。</AlertDescription></Alert>

  const categories = categoriesQuery.data ?? []
  const tree = buildSourceCategoryTree(categories)

  return (
    <div className="space-y-6">
      <PageHeader
        title="栏目分类"
        description="收集和事项都用这一套，与读者站菜单一致：菜单分组 → 栏目 → 子类。内容归到栏目或子类，就发到对应的读者站页面。"
        actions={canManage && (
          <SourceCategoryDialog
            organizationId={organizationId}
            categories={categories}
            trigger={<Button><PlusIcon />新建分组</Button>}
          />
        )}
      />

      {categoriesQuery.isError && <Alert variant="destructive"><AlertTitle>无法读取分类列表</AlertTitle><AlertDescription>{categoriesQuery.error.message}</AlertDescription></Alert>}
      {categoriesQuery.isLoading && <p className="text-sm text-muted-foreground">正在读取分类列表…</p>}

      {!categoriesQuery.isLoading && !categoriesQuery.isError && tree.length === 0 && (
        <Empty className="min-h-72 border">
          <EmptyHeader>
            <EmptyMedia variant="icon"><FolderTreeIcon /></EmptyMedia>
            <EmptyTitle>还没有分类</EmptyTitle>
            <EmptyDescription>从新建第一个菜单分组开始。</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}

      {tree.length > 0 && (
        <Card>
          <CardContent>
            {tree.map((node) => (
              <CategoryTreeNode
                key={node.id}
                node={node}
                organizationId={organizationId}
                canManage={canManage}
                categories={categories}
              />
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
