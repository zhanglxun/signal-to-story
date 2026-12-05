import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

/**
 * One line, cut with "…" when too long; hovering (or focusing) shows the full text.
 * Use for long cells in data tables (links, summaries). Pass `href` to render a link.
 */
export function TruncatedText({
  text,
  href,
  className,
  emptyText = "—",
}: {
  text: string | null | undefined
  href?: string | null
  className?: string
  emptyText?: string
}) {
  const value = text?.trim()
  if (!value) return <span className="text-muted-foreground">{emptyText}</span>
  const base = cn("block min-w-0 truncate", className)
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          href ? (
            <a className={cn(base, "text-primary hover:underline")} href={href} target="_blank" rel="noreferrer" />
          ) : (
            <span className={base} tabIndex={0} />
          )
        }
      >
        {value}
      </TooltipTrigger>
      <TooltipContent className="max-w-sm break-all whitespace-pre-wrap">{value}</TooltipContent>
    </Tooltip>
  )
}
