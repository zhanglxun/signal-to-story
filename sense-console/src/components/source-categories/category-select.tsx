import { Fragment } from "react"
import { CornerDownRightIcon, LayersIcon } from "lucide-react"

import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select"
import { buildSourceCategoryTree, isCategoryGroup, type SourceCategory, type SourceCategoryNode } from "@/contracts/source-category"

const ALL_VALUE = "__all__"

/**
 * The one shared category picker for the whole app. Any dropdown that lets
 * someone choose a `source_categories` row — a filter, a create/edit form
 * field, a future storyboard/asset category field, whatever — should render
 * this instead of hand-rolling another `NativeSelect`/`Select` over the
 * category list. See `docs/conventions/frontend.md` for the rule.
 *
 * Menu groups are plain headings; channels are selectable, with their
 * subcategories indented underneath. A chosen subcategory shows as
 * 「栏目 / 子类」 in the closed trigger.
 */
export function CategorySelect({
  categories,
  value,
  onChange,
  placeholder = "选择分类",
  allOptionLabel,
  id,
  className,
  ariaLabel,
  disabled,
}: {
  categories: SourceCategory[]
  value: number | null
  onChange: (value: number | null) => void
  placeholder?: string
  /** When set, renders a leading option (e.g. "全部分类") that resolves to `null` — use for filters, omit for required form fields. */
  allOptionLabel?: string
  id?: string
  className?: string
  ariaLabel?: string
  disabled?: boolean
}) {
  const tree = buildSourceCategoryTree(categories)

  // Base UI's `Select.Value` only shows the raw value string unless `items`
  // (a value → label map) is passed to the root — without it, picking a
  // category would show its numeric id instead of its name in the trigger.
  const itemLabels: Record<string, string> = {}
  if (allOptionLabel) itemLabels[ALL_VALUE] = allOptionLabel
  const label = (node: SourceCategoryNode, prefix = "") => {
    itemLabels[String(node.id)] = prefix + node.name
    for (const child of node.children) label(child, isCategoryGroup(node) ? "" : `${prefix}${node.name} / `)
  }
  tree.forEach((node) => label(node))

  const option = (node: SourceCategoryNode, nested = false): React.ReactNode => (
    <Fragment key={node.id}>
      <SelectItem value={String(node.id)} className={nested ? "pl-7" : undefined}>
        {nested && <CornerDownRightIcon className="size-3.5 text-muted-foreground" />}
        {node.name}
      </SelectItem>
      {node.children.map((child) => option(child, true))}
    </Fragment>
  )

  return (
    <Select
      items={itemLabels}
      disabled={disabled}
      value={value === null ? (allOptionLabel ? ALL_VALUE : null) : String(value)}
      onValueChange={(next) => {
        if (next === null) return
        onChange(next === ALL_VALUE ? null : Number(next))
      }}
    >
      <SelectTrigger id={id} className={className ?? "w-full"} aria-label={ariaLabel}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {allOptionLabel && (
          <SelectItem value={ALL_VALUE}>
            <LayersIcon className="text-muted-foreground" />
            {allOptionLabel}
          </SelectItem>
        )}
        {tree.map((node) => (
          <SelectGroup key={node.id}>
            {isCategoryGroup(node) ? (
              <>
                <SelectLabel>{node.name}</SelectLabel>
                {node.children.map((child) => option(child))}
              </>
            ) : (
              option(node)
            )}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  )
}
