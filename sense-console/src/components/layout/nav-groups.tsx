import { NavLink } from "react-router"

import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuItem,
  sidebarMenuButtonVariants,
} from "@/components/ui/sidebar"
import { getNavigationIcon, type NavigationGroup, type NavigationItem } from "@/config/navigation"
import { cn } from "@/lib/utils"

/**
 * The groups of one module, shared by the desktop sider and the mobile sheet.
 * Built on the shadcn sidebar primitives (SidebarGroup / SidebarGroupLabel / SidebarMenu): groups are separated by
 * spacing (no divider), headings are small muted text without icon, and the items under a heading are indented.
 */
export function NavGroups({ groups, activeItem, onNavigate }: { groups: NavigationGroup[]; activeItem?: NavigationItem; onNavigate?: () => void }) {
  return (
    <div className="flex flex-col gap-4">
      {groups.map((group) => (
        <SidebarGroup key={group.id} aria-label={group.label} className="p-0">
          {group.label && <SidebarGroupLabel className="h-7">{group.label}</SidebarGroupLabel>}
          <SidebarGroupContent>
            <SidebarMenu className={cn("gap-0.5", group.label && "pl-2.5")}>
              {group.items.map((item) => {
                const Icon = getNavigationIcon(item.icon)
                const active = item.id === activeItem?.id
                return (
                  <SidebarMenuItem key={item.id}>
                    <NavLink
                      to={item.path}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      data-active={active ? "" : undefined}
                      className={cn(
                        sidebarMenuButtonVariants(),
                        // Active: a faint tint of the theme colour (follows the skin chosen in 外观设置).
                        "data-active:bg-sidebar-primary/10 data-active:text-sidebar-primary data-active:hover:bg-sidebar-primary/15 data-active:hover:text-sidebar-primary"
                      )}
                    >
                      <Icon className={cn(!active && "text-muted-foreground")} />
                      <span>{item.label}</span>
                    </NavLink>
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
