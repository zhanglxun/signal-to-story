import type { FocusEvent } from "react"
import { useCallback, useEffect, useId, useRef, useState } from "react"
import { Outlet, useLocation } from "react-router"

import { AppHeader } from "@/components/layout/app-header"
import { AppRail } from "@/components/layout/app-rail"
import { AppSider, AppSiderFlyout } from "@/components/layout/app-sider"
import { MobileNavigation } from "@/components/layout/mobile-navigation"
import { ThemeCustomizer } from "@/components/theme-customizer"
import { navigationConfig, resolveNavigation } from "@/config/navigation"
import { useAppearance } from "@/features/appearance/appearance-context"

export const SIDER_COLLAPSED_STORAGE_KEY = "signal-to-story.sider-collapsed"
const FLYOUT_CLOSE_DELAY_MS = 150

function readStoredSiderCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDER_COLLAPSED_STORAGE_KEY) === "true"
  } catch {
    return false
  }
}

export function AppShell() {
  const { pathname } = useLocation()
  const { railStyle } = useAppearance()
  const { activeModule, activeItem } = resolveNavigation(pathname)

  const [siderCollapsed, setSiderCollapsed] = useState<boolean>(readStoredSiderCollapsed)
  const [previewState, setPreviewState] = useState<{ moduleId: string; forPath: string } | null>(null)
  const [mobileNavigationOpen, setMobileNavigationOpen] = useState(false)

  const previewModuleId =
    siderCollapsed && previewState?.forPath === pathname ? previewState.moduleId : null

  const flyoutId = useId()
  const navRegionRef = useRef<HTMLDivElement | null>(null)
  const flyoutRef = useRef<HTMLElement | null>(null)
  const closeTimerRef = useRef<number | null>(null)
  const suppressFocusPreviewRef = useRef(false)

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }, [])

  const closeFlyout = useCallback(() => {
    clearCloseTimer()
    setPreviewState(null)
  }, [clearCloseTimer])

  const scheduleCloseFlyout = useCallback(() => {
    clearCloseTimer()
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null
      setPreviewState(null)
    }, FLYOUT_CLOSE_DELAY_MS)
  }, [clearCloseTimer])

  const openFlyout = useCallback(
    (moduleId: string) => {
      clearCloseTimer()
      setPreviewState({ moduleId, forPath: pathname })
    },
    [clearCloseTimer, pathname],
  )

  const updateSiderCollapsed = useCallback(
    (updater: boolean | ((previous: boolean) => boolean)) => {
      setSiderCollapsed((previous) => {
        const next = typeof updater === "function" ? updater(previous) : updater
        try {
          localStorage.setItem(SIDER_COLLAPSED_STORAGE_KEY, String(next))
        } catch {
          // Ignore storage quota or private-mode restrictions.
        }
        return next
      })
      closeFlyout()
    },
    [closeFlyout],
  )

  const openFlyoutOnFocus = useCallback(
    (moduleId: string) => {
      if (suppressFocusPreviewRef.current) {
        suppressFocusPreviewRef.current = false
        return
      }
      openFlyout(moduleId)
    },
    [openFlyout],
  )

  const focusRailModuleButton = useCallback((moduleId: string) => {
    suppressFocusPreviewRef.current = true
    navRegionRef.current
      ?.querySelector<HTMLButtonElement>(`[data-rail-module="${moduleId}"]`)
      ?.focus()
    suppressFocusPreviewRef.current = false
  }, [])

  const handleReturnFocusToRail = useCallback(
    (moduleId: string) => {
      closeFlyout()
      focusRailModuleButton(moduleId)
    },
    [closeFlyout, focusRailModuleButton],
  )

  const handleEnterFlyout = useCallback(
    (moduleId: string) => {
      openFlyout(moduleId)
      window.requestAnimationFrame(() => {
        const firstLink = flyoutRef.current?.querySelector<HTMLAnchorElement>("nav a[href]")
        firstLink?.focus()
      })
    },
    [openFlyout],
  )

  const handleNavRegionBlur = useCallback(
    (event: FocusEvent<HTMLDivElement>) => {
      if (!siderCollapsed || !previewModuleId) return
      const nextTarget = event.relatedTarget as Node | null
      if (nextTarget && !navRegionRef.current?.contains(nextTarget)) {
        closeFlyout()
      }
    },
    [closeFlyout, previewModuleId, siderCollapsed],
  )

  // Clean up pending timer on unmount or route change.
  useEffect(() => clearCloseTimer, [clearCloseTimer, pathname])

  // Support Escape key anywhere & outside pointer click to dismiss compact flyout.
  useEffect(() => {
    if (!siderCollapsed || !previewModuleId) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      const activeElement = document.activeElement
      const focusInsideFlyout = Boolean(activeElement && flyoutRef.current?.contains(activeElement))
      const currentModuleId = previewModuleId
      closeFlyout()
      if (focusInsideFlyout && currentModuleId) {
        focusRailModuleButton(currentModuleId)
      }
    }

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null
      if (target && !navRegionRef.current?.contains(target)) {
        closeFlyout()
      }
    }

    window.addEventListener("keydown", handleKeyDown)
    window.addEventListener("pointerdown", handlePointerDown)
    return () => {
      window.removeEventListener("keydown", handleKeyDown)
      window.removeEventListener("pointerdown", handlePointerDown)
    }
  }, [closeFlyout, focusRailModuleButton, previewModuleId, siderCollapsed])

  const previewModule =
    siderCollapsed && previewModuleId
      ? navigationConfig.modules.find((module) => module.id === previewModuleId) ?? null
      : null

  return (
    <div className="relative flex h-svh overflow-hidden bg-background text-foreground">
      <div
        ref={navRegionRef}
        className="relative flex shrink-0"
        onBlur={handleNavRegionBlur}
      >
        <AppRail
          activeModule={activeModule}
          railStyle={railStyle}
          siderCollapsed={siderCollapsed}
          previewModuleId={previewModule?.id ?? null}
          flyoutId={flyoutId}
          onPreviewModule={openFlyout}
          onFocusModule={openFlyoutOnFocus}
          onDismissPreview={closeFlyout}
          onScheduleClosePreview={scheduleCloseFlyout}
          onCancelClosePreview={clearCloseTimer}
          onEnterFlyout={handleEnterFlyout}
        />
        <AppSider
          activeModule={activeModule}
          activeItem={activeItem}
          collapsed={siderCollapsed}
          onCollapse={() => updateSiderCollapsed(true)}
        />
        {previewModule && (
          <AppSiderFlyout
            id={flyoutId}
            flyoutRef={flyoutRef}
            module={previewModule}
            activeItem={activeItem}
            onExpandSider={() => updateSiderCollapsed(false)}
            onClose={closeFlyout}
            onReturnFocusToRail={handleReturnFocusToRail}
            onMouseEnter={clearCloseTimer}
            onMouseLeave={scheduleCloseFlyout}
          />
        )}
      </div>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <AppHeader
          siderCollapsed={siderCollapsed}
          onToggleSider={() => updateSiderCollapsed((collapsed) => !collapsed)}
          onOpenMobileNavigation={() => setMobileNavigationOpen(true)}
        />
        <main className="min-h-0 flex-1 overflow-auto">
          <div className="@container/main flex min-h-full flex-col gap-4 p-4 lg:p-6">
            {activeModule.id === "video-production" && location.pathname.startsWith("/video/") && (
              <p
                role="note"
                className="rounded-lg border bg-muted p-3 text-sm text-muted-foreground"
              >
                视频模块保留现有演示页面，尚未接入云端生产。请从事项详情导出视频交接包，视频执行将单独建设。
              </p>
            )}
            <Outlet />
          </div>
        </main>
      </div>

      <MobileNavigation
        open={mobileNavigationOpen}
        onOpenChange={setMobileNavigationOpen}
        activeModule={activeModule}
        activeItem={activeItem}
      />
      <ThemeCustomizer />
    </div>
  )
}
