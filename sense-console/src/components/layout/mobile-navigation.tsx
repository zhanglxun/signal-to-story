import { BrandMark } from "@/components/brand-mark"
import { NavGroups } from "@/components/layout/nav-groups"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { navigationConfig, type NavigationItem, type NavigationModule } from "@/config/navigation"
import { cn } from "@/lib/utils"

export function MobileNavigation({ open, onOpenChange, activeModule, activeItem }: { open: boolean; onOpenChange: (open: boolean) => void; activeModule: NavigationModule; activeItem?: NavigationItem }) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="w-[300px] gap-0 p-0 md:hidden">
        <SheetHeader className="border-b px-4 py-3">
          <SheetTitle><BrandMark /></SheetTitle>
          <SheetDescription className="sr-only">Signal to Story 页面导航</SheetDescription>
        </SheetHeader>
        <ScrollArea className="min-h-0 flex-1">
          <nav className="space-y-5 p-4">
            {navigationConfig.modules.map((module) => (
              <section key={module.id}>
                <p className={cn("mb-2 px-3 text-sm font-semibold", module.id === activeModule.id ? "text-primary" : "text-foreground")}>{module.label}</p>
                <NavGroups groups={module.groups} activeItem={activeItem} onNavigate={() => onOpenChange(false)} />
              </section>
            ))}
          </nav>
        </ScrollArea>
      </SheetContent>
    </Sheet>
  )
}
