export type SourceCategory = {
  id: number
  organizationId: string
  parentId: number | null
  name: string
  iconUrl: string | null
  sortOrder: number
  isActive: boolean
  description: string | null
  /** 默认读者站栏目；为空时子分类沿用上级分类。 */
  defaultChannel: string | null
  createdBy: string
  createdAt: string
  updatedBy: string
  updatedAt: string
}

export type CreateSourceCategoryInput = {
  organizationId: string
  parentId: number | null
  name: string
  iconUrl?: string
  sortOrder: number
  isActive: boolean
  description?: string
}

export type UpdateSourceCategoryInput = CreateSourceCategoryInput & {
  id: number
}

/** 三层：菜单分组 → 栏目 → 子类。 */
export type SourceCategoryNode = SourceCategory & {
  children: SourceCategoryNode[]
}

export function buildSourceCategoryTree(categories: SourceCategory[]): SourceCategoryNode[] {
  const sorted = [...categories].sort((a, b) => a.sortOrder - b.sortOrder)
  const byParent = new Map<number, SourceCategory[]>()
  for (const category of sorted) {
    if (category.parentId === null) continue
    const siblings = byParent.get(category.parentId) ?? []
    siblings.push(category)
    byParent.set(category.parentId, siblings)
  }
  const nest = (category: SourceCategory): SourceCategoryNode => ({
    ...category,
    children: (byParent.get(category.id) ?? []).map(nest),
  })
  return sorted.filter((category) => category.parentId === null).map(nest)
}

/** 只有菜单分组不能直接归类：它是顶级、有下级、自己又没有对应栏目。 */
export const isCategoryGroup = (node: SourceCategoryNode) =>
  node.parentId === null && !node.defaultChannel && node.children.length > 0

/** 选了栏目，也包含它下面的子类。 */
export function isInCategory(categories: readonly SourceCategory[], id: number | null, target: number) {
  return id === target || categories.some((c) => c.id === id && c.parentId === target)
}
