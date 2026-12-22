import { Link } from "react-router"

import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuItem,
} from "@/components/ui/sidebar"
import { getNavigationIcon, type NavigationGroup, type NavigationItem } from "@/config/navigation"
import { cn } from "@/lib/utils"

/**
 * Module navigation groups shared across desktop AppSider (inline & compact flyout) and MobileNavigation.
 * Uses clean vertical whitespace without extra left indentation or internal borders.
 */
export function NavGroups({
  groups,
  activeItem,
  onNavigate,
}: {
  groups: NavigationGroup[]
  activeItem?: NavigationItem
  onNavigate?: () => void
}) {
  return (
    <div className="flex flex-col gap-5">
      {groups.map((group) => (
        <SidebarGroup key={group.id} aria-label={group.label} className="p-0">
          {group.label && (
            <SidebarGroupLabel className="mb-1 h-6 px-2.5 text-xs font-medium tracking-wide text-muted-foreground/85">
              {group.label}
            </SidebarGroupLabel>
          )}
          <SidebarGroupContent>
            <SidebarMenu className="gap-0.5">
              {group.items.map((item) => {
                const Icon = getNavigationIcon(item.icon)
                const active = item.id === activeItem?.id
                return (
                  <SidebarMenuItem key={item.id}>
                    <Link
                      to={item.path}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      data-active={active ? "" : undefined}
                      className={cn(
                        "group/nav-item relative flex h-9 w-full items-center gap-2 rounded-lg px-2.5 text-sm leading-none transition-colors duration-150 outline-none select-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                        active
                          ? "bg-sidebar-primary/10 font-medium text-sidebar-primary hover:bg-sidebar-primary/15 dark:bg-sidebar-primary/15 dark:hover:bg-sidebar-primary/20"
                          : "font-normal text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                      )}
                    >
                      <Icon
                        className={cn(
                          "size-4 shrink-0 transition-colors",
                          active
                            ? "text-sidebar-primary"
                            : "text-muted-foreground group-hover/nav-item:text-sidebar-accent-foreground",
                        )}
                      />
                      <span className="truncate">{item.label}</span>
                    </Link>
                  </SidebarMenuItem>
                )
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      ))}
    </div>
  )
}
