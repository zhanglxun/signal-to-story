import { MenuIcon, MoonIcon, PanelLeftOpenIcon, SettingsIcon, SunIcon } from "lucide-react"

import { NavUser } from "@/components/nav-user"
import { QuickCaptureDialog } from "@/components/quick-capture/quick-capture-dialog"
import { useTheme } from "@/components/theme-provider"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { useAppearance } from "@/features/appearance/appearance-context"

export function AppHeader({
  siderCollapsed,
  onToggleSider,
  onOpenMobileNavigation,
}: {
  siderCollapsed: boolean
  onToggleSider: () => void
  onOpenMobileNavigation: () => void
}) {
  const { theme, setTheme } = useTheme()
  const { setCustomizerOpen } = useAppearance()

  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b bg-background/95 px-3 backdrop-blur supports-[backdrop-filter]:bg-background/80 lg:px-4">
      <Button
        variant="ghost"
        size="icon"
        className="md:hidden"
        onClick={onOpenMobileNavigation}
        aria-label="打开菜单"
      >
        <MenuIcon />
      </Button>
      {siderCollapsed && (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon"
                className="hidden md:inline-flex"
                onClick={onToggleSider}
                aria-label="展开菜单"
              />
            }
          >
            <PanelLeftOpenIcon />
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={6}>
            展开二级导航
          </TooltipContent>
        </Tooltip>
      )}
      <div className="ml-auto flex items-center gap-1">
        <QuickCaptureDialog />
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          aria-label="切换主题"
        >
          {theme === "dark" ? <SunIcon /> : <MoonIcon />}
        </Button>
        <Button variant="ghost" size="icon" onClick={() => setCustomizerOpen(true)} aria-label="外观设置">
          <SettingsIcon />
        </Button>
        <NavUser />
      </div>
    </header>
  )
}
