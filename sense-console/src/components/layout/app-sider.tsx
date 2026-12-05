import { NavGroups } from "@/components/layout/nav-groups"
import { ScrollArea } from "@/components/ui/scroll-area"
import { type NavigationItem, type NavigationModule } from "@/config/navigation"
import { cn } from "@/lib/utils"

export function AppSider({ activeModule, activeItem, collapsed }: { activeModule: NavigationModule; activeItem?: NavigationItem; collapsed: boolean }) {
  return (
    <div className={cn("hidden shrink-0 overflow-hidden transition-[width] duration-300 ease-in-out md:block", collapsed ? "w-0" : "w-[180px]")}>
      <aside className={cn("flex h-full w-[180px] flex-col border-r bg-sidebar transition-[transform,opacity] duration-300 ease-in-out", collapsed && "-translate-x-full opacity-0")} aria-label={`${activeModule.label}菜单`} aria-hidden={collapsed}>
        <div className="flex h-14 shrink-0 items-center border-b px-4">
          <span className="truncate text-sm font-semibold">{activeModule.label}</span>
        </div>
        <ScrollArea className="min-h-0 flex-1">
          <nav className="p-2">
            <NavGroups groups={activeModule.groups} activeItem={activeItem} />
          </nav>
        </ScrollArea>
      </aside>
    </div>
  )
}
