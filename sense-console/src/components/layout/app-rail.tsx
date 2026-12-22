import type { KeyboardEvent } from "react"
import { useRef } from "react"
import { useNavigate } from "react-router"

import { BrandMark } from "@/components/brand-mark"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import {
  CONSOLE_VERSION,
  getNavigationIcon,
  navigationConfig,
  type NavigationModule,
} from "@/config/navigation"
import type { RailStyle } from "@/features/appearance/appearance-context"
import { cn } from "@/lib/utils"

export type AppRailProps = {
  activeModule: NavigationModule
  railStyle: RailStyle
  siderCollapsed?: boolean
  previewModuleId?: string | null
  flyoutId?: string
  onPreviewModule?: (moduleId: string) => void
  onFocusModule?: (moduleId: string) => void
  onDismissPreview?: () => void
  onScheduleClosePreview?: () => void
  onCancelClosePreview?: () => void
  onEnterFlyout?: (moduleId: string) => void
}

export function AppRail({
  activeModule,
  railStyle,
  siderCollapsed = false,
  previewModuleId = null,
  flyoutId,
  onPreviewModule,
  onFocusModule,
  onDismissPreview,
  onScheduleClosePreview,
  onCancelClosePreview,
  onEnterFlyout,
}: AppRailProps) {
  const navigate = useNavigate()
  const railRef = useRef<HTMLElement | null>(null)
  const colored = railStyle === "colored"
  const modules = navigationConfig.modules

  const focusModuleByIndex = (index: number) => {
    const target = modules[index]
    if (!target) return
    railRef.current?.querySelector<HTMLButtonElement>(`[data-rail-module="${target.id}"]`)?.focus()
  }

  const handleModuleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, module: NavigationModule) => {
    const currentIndex = modules.findIndex((entry) => entry.id === module.id)
    if (currentIndex === -1) return

    if (event.key === "ArrowDown") {
      event.preventDefault()
      focusModuleByIndex((currentIndex + 1) % modules.length)
      return
    }

    if (event.key === "ArrowUp") {
      event.preventDefault()
      focusModuleByIndex((currentIndex - 1 + modules.length) % modules.length)
      return
    }

    if (event.key === "Home") {
      event.preventDefault()
      focusModuleByIndex(0)
      return
    }

    if (event.key === "End") {
      event.preventDefault()
      focusModuleByIndex(modules.length - 1)
      return
    }

    if (siderCollapsed && event.key === "ArrowRight") {
      event.preventDefault()
      onEnterFlyout?.(module.id)
      return
    }

    if (siderCollapsed && event.key === "Escape" && previewModuleId) {
      event.preventDefault()
      onDismissPreview?.()
    }
  }

  const renderModuleButton = (module: NavigationModule) => {
    const Icon = getNavigationIcon(module.icon)
    const active = module.id === activeModule.id
    const previewing = siderCollapsed && previewModuleId === module.id

    return (
      <Tooltip key={module.id}>
        <TooltipTrigger
          render={
            <button
              type="button"
              data-rail-module={module.id}
              data-active={active ? "" : undefined}
              data-preview={previewing ? "" : undefined}
              aria-current={active ? "page" : undefined}
              aria-expanded={siderCollapsed ? previewing : undefined}
              aria-controls={siderCollapsed && previewing ? flyoutId : undefined}
              onMouseEnter={() => {
                if (siderCollapsed) {
                  onPreviewModule?.(module.id)
                }
              }}
              onFocus={() => {
                if (siderCollapsed) {
                  ;(onFocusModule ?? onPreviewModule)?.(module.id)
                }
              }}
              onKeyDown={(event) => handleModuleKeyDown(event, module)}
              onClick={() => {
                onDismissPreview?.()
                navigate(module.defaultPath)
              }}
              className={cn(
                "group/rail-btn relative mx-auto flex h-[52px] w-[54px] flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-[11px] leading-none tracking-tight transition-colors duration-150 outline-none select-none focus-visible:ring-2",
                active ? "font-medium" : "font-normal",
                colored
                  ? [
                      "focus-visible:ring-primary-foreground/60",
                      active
                        ? "bg-primary-foreground/15 text-primary-foreground hover:bg-primary-foreground/20"
                        : previewing
                          ? "bg-primary-foreground/10 text-primary-foreground"
                          : "text-primary-foreground/70 hover:bg-primary-foreground/10 hover:text-primary-foreground",
                    ]
                  : [
                      "focus-visible:ring-sidebar-ring",
                      active
                        ? "bg-sidebar-primary/10 text-sidebar-primary hover:bg-sidebar-primary/15 dark:bg-sidebar-primary/15 dark:hover:bg-sidebar-primary/20"
                        : previewing
                          ? "bg-sidebar-accent text-sidebar-accent-foreground"
                          : "text-sidebar-foreground/70 hover:bg-sidebar-accent/80 hover:text-sidebar-accent-foreground",
                    ],
              )}
            />
          }
        >
          <Icon className="size-5 shrink-0" />
          <span className="max-w-full truncate">{module.label}</span>
        </TooltipTrigger>
        {!siderCollapsed && (
          <TooltipContent side="right" sideOffset={8}>
            {module.label}
          </TooltipContent>
        )}
      </Tooltip>
    )
  }

  return (
    <aside
      ref={railRef}
      className={cn(
        "z-30 hidden min-h-0 w-[66px] shrink-0 flex-col border-r md:flex",
        colored
          ? "border-primary/15 bg-primary text-primary-foreground"
          : "border-sidebar-border/80 bg-muted/45 text-sidebar-foreground dark:bg-sidebar",
      )}
      aria-label="一级模块"
      data-rail-style={railStyle}
      onMouseEnter={() => {
        if (siderCollapsed) onCancelClosePreview?.()
      }}
      onMouseLeave={() => {
        if (siderCollapsed) onScheduleClosePreview?.()
      }}
    >
      <button
        type="button"
        className={cn(
          "flex h-14 shrink-0 items-center justify-center transition-opacity outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-inset",
          colored
            ? "focus-visible:ring-primary-foreground/60"
            : "focus-visible:ring-sidebar-ring",
        )}
        onMouseEnter={() => {
          if (siderCollapsed) onScheduleClosePreview?.()
        }}
        onClick={() => {
          onDismissPreview?.()
          navigate("/dashboard")
        }}
        aria-label="返回驾驶舱"
      >
        {colored ? (
          <div className="grid size-8 place-items-center rounded-lg bg-primary-foreground text-primary shadow-2xs">
            <span className="text-xs font-semibold tracking-tight">S²</span>
          </div>
        ) : (
          <BrandMark compact />
        )}
      </button>

      <ScrollArea className="min-h-0 flex-1">
        <nav aria-label="主导航模块" className="flex flex-col gap-1 px-1.5 py-2">
          {modules.map(renderModuleButton)}
        </nav>
      </ScrollArea>

      <div
        className="mt-auto flex shrink-0 flex-col items-center px-1.5 pt-2 pb-3"
        onMouseEnter={() => {
          if (siderCollapsed) onScheduleClosePreview?.()
        }}
      >
        <Tooltip>
          <TooltipTrigger
            render={
              <span
                data-slot="console-version"
                aria-label={`当前版本 v${CONSOLE_VERSION}`}
                className={cn(
                  "cursor-default rounded-md px-1.5 py-0.5 font-mono text-[10px] leading-tight tracking-tight transition-colors select-none",
                  colored
                    ? "text-primary-foreground/55 hover:bg-primary-foreground/10 hover:text-primary-foreground/85"
                    : "text-muted-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-foreground",
                )}
              />
            }
          >
            v{CONSOLE_VERSION}
          </TooltipTrigger>
          <TooltipContent side="right" sideOffset={8}>
            星火工厂 Signal to Story · v{CONSOLE_VERSION}
          </TooltipContent>
        </Tooltip>
      </div>
    </aside>
  )
}
