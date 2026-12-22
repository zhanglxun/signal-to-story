import type { KeyboardEvent, RefObject } from "react"
import { PanelLeftCloseIcon, PanelLeftOpenIcon } from "lucide-react"

import { NavGroups } from "@/components/layout/nav-groups"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { type NavigationItem, type NavigationModule } from "@/config/navigation"
import { cn } from "@/lib/utils"

export function AppSider({
  activeModule,
  activeItem,
  collapsed,
  onCollapse,
}: {
  activeModule: NavigationModule
  activeItem?: NavigationItem
  collapsed: boolean
  onCollapse: () => void
}) {
  return (
    <div
      data-slot="app-sider-container"
      data-state={collapsed ? "collapsed" : "expanded"}
      className={cn(
        "hidden shrink-0 overflow-hidden transition-[width] duration-200 ease-out motion-reduce:transition-none md:block",
        collapsed ? "w-0" : "w-[180px]",
      )}
    >
      <aside
        className={cn(
          "flex h-full w-[180px] flex-col border-r border-sidebar-border/80 bg-muted/30 text-sidebar-foreground transition-[transform,opacity] duration-200 ease-out motion-reduce:transition-none dark:bg-sidebar",
          collapsed && "pointer-events-none -translate-x-3 opacity-0",
        )}
        aria-label={`${activeModule.label}菜单`}
        aria-hidden={collapsed || undefined}
        inert={collapsed || undefined}
      >
        <div className="flex h-14 shrink-0 items-center justify-between gap-2 px-3.5">
          <span className="truncate pl-0.5 text-sm font-semibold tracking-tight text-sidebar-foreground">
            {activeModule.label}
          </span>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="size-7 shrink-0 rounded-lg text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
                  onClick={onCollapse}
                  aria-label="收起菜单"
                />
              }
            >
              <PanelLeftCloseIcon className="size-4" />
            </TooltipTrigger>
            <TooltipContent side="right" sideOffset={6}>
              收起为紧凑导航
            </TooltipContent>
          </Tooltip>
        </div>
        <ScrollArea className="min-h-0 flex-1">
          <nav className="px-2 pt-1 pb-4">
            <NavGroups groups={activeModule.groups} activeItem={activeItem} />
          </nav>
        </ScrollArea>
      </aside>
    </div>
  )
}

export function AppSiderFlyout({
  id,
  flyoutRef,
  module,
  activeItem,
  onExpandSider,
  onClose,
  onReturnFocusToRail,
  onMouseEnter,
  onMouseLeave,
}: {
  id: string
  flyoutRef?: RefObject<HTMLElement | null>
  module: NavigationModule
  activeItem?: NavigationItem
  onExpandSider: () => void
  onClose: () => void
  onReturnFocusToRail: (moduleId: string) => void
  onMouseEnter?: () => void
  onMouseLeave?: () => void
}) {
  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape" || event.key === "ArrowLeft") {
      event.preventDefault()
      event.stopPropagation()
      onReturnFocusToRail(module.id)
      return
    }

    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const container = event.currentTarget
      const links = Array.from(container.querySelectorAll<HTMLAnchorElement>("nav a[href]"))
      if (links.length === 0) return
      const currentIndex = links.indexOf(document.activeElement as HTMLAnchorElement)
      event.preventDefault()
      if (event.key === "ArrowDown") {
        const nextIndex = currentIndex === -1 ? 0 : (currentIndex + 1) % links.length
        links[nextIndex]?.focus()
      } else {
        const prevIndex = currentIndex <= 0 ? links.length - 1 : currentIndex - 1
        links[prevIndex]?.focus()
      }
    }
  }

  return (
    <aside
      id={id}
      ref={flyoutRef}
      aria-label={`${module.label}浮动菜单`}
      data-slot="app-sider-flyout"
      data-module-id={module.id}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onKeyDown={handleKeyDown}
      className="absolute top-2.5 bottom-2.5 left-[72px] z-30 hidden w-[180px] flex-col rounded-2xl border border-sidebar-border/90 bg-popover/98 text-sidebar-foreground shadow-xl ring-1 ring-foreground/5 backdrop-blur-md animate-in duration-150 fade-in-0 slide-in-from-left-1.5 md:flex motion-reduce:animate-none"
    >
      {/* Invisible 6px hover bridge between AppRail (66px) and floating card (72px) */}
      <div aria-hidden="true" className="absolute inset-y-0 -left-2 w-2" />
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-sidebar-border/60 px-3.5">
        <span className="truncate pl-0.5 text-sm font-semibold tracking-tight text-sidebar-foreground">
          {module.label}
        </span>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                className="size-7 shrink-0 rounded-lg text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
                onClick={onExpandSider}
                aria-label="固定展开菜单"
              />
            }
          >
            <PanelLeftOpenIcon className="size-4" />
          </TooltipTrigger>
          <TooltipContent side="right" sideOffset={6}>
            固定展开二级导航
          </TooltipContent>
        </Tooltip>
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <nav className="px-2 pt-2 pb-3.5">
          <NavGroups groups={module.groups} activeItem={activeItem} onNavigate={onClose} />
        </nav>
      </ScrollArea>
    </aside>
  )
}
