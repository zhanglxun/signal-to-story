import type { LucideIcon } from "lucide-react"
import {
  BookMarkedIcon,
  BookOpenIcon,
  Building2Icon,
  CameraIcon,
  CircleIcon,
  ClapperboardIcon,
  CpuIcon,
  CrownIcon,
  FileTextIcon,
  FilmIcon,
  GaugeIcon,
  ImagePlusIcon,
  InboxIcon,
  LayoutDashboardIcon,
  LibraryIcon,
  ListTodoIcon,
  MessageSquareTextIcon,
  MountainIcon,
  PaletteIcon,
  PlugIcon,
  ReceiptTextIcon,
  ScrollTextIcon,
  SendIcon,
  SettingsIcon,
  ShieldCheckIcon,
  SlidersHorizontalIcon,
  SparklesIcon,
  SquareKanbanIcon,
  SquareTerminalIcon,
  TagsIcon,
  TicketCheckIcon,
  UserCogIcon,
  UsersIcon,
  UserRoundIcon,
} from "lucide-react"

import navigationSource from "@/config/navigation.json"

export type NavigationItem = {
  id: string
  label: string
  path: string
  icon: string
}

/** A display-only section inside a module; every group has a short heading. */
export type NavigationGroup = {
  id: string
  label?: string
  items: NavigationItem[]
}

export const CONSOLE_VERSION = "0.5.0"

export type NavigationModule = {
  id: string
  label: string
  icon: string
  defaultPath: string
  groups: NavigationGroup[]
}

type AuxiliaryRoute = {
  path: string
  moduleId: string
}

type NavigationConfig = {
  modules: NavigationModule[]
  auxiliaryRoutes: AuxiliaryRoute[]
}

const iconMap: Record<string, LucideIcon> = {
  BookMarked: BookMarkedIcon,
  BookOpen: BookOpenIcon,
  Building2: Building2Icon,
  Camera: CameraIcon,
  Clapperboard: ClapperboardIcon,
  Cpu: CpuIcon,
  Crown: CrownIcon,
  FileText: FileTextIcon,
  Film: FilmIcon,
  Gauge: GaugeIcon,
  ImagePlus: ImagePlusIcon,
  Inbox: InboxIcon,
  LayoutDashboard: LayoutDashboardIcon,
  Library: LibraryIcon,
  ListTodo: ListTodoIcon,
  MessageSquareText: MessageSquareTextIcon,
  Mountain: MountainIcon,
  Palette: PaletteIcon,
  Plug: PlugIcon,
  ReceiptText: ReceiptTextIcon,
  ScrollText: ScrollTextIcon,
  Send: SendIcon,
  Settings: SettingsIcon,
  ShieldCheck: ShieldCheckIcon,
  SlidersHorizontal: SlidersHorizontalIcon,
  Sparkles: SparklesIcon,
  SquareKanban: SquareKanbanIcon,
  SquareTerminal: SquareTerminalIcon,
  Tags: TagsIcon,
  TicketCheck: TicketCheckIcon,
  UserCog: UserCogIcon,
  Users: UsersIcon,
  UserRound: UserRoundIcon,
}

export const navigationConfig = navigationSource as NavigationConfig

export function hasNavigationIcon(icon: string) {
  return icon in iconMap
}

export function getNavigationIcon(icon: string) {
  return iconMap[icon] ?? CircleIcon
}

function normalizePathname(pathname: string) {
  if (!pathname || pathname === "/") return "/"
  return pathname.replace(/\/+$/, "") || "/"
}

function matchesPath(pathname: string, configuredPath: string) {
  return pathname === configuredPath || pathname.startsWith(`${configuredPath}/`)
}

export function resolveNavigation(pathname: string) {
  const normalizedPath = normalizePathname(pathname)
  const matchedEntries = navigationConfig.modules.flatMap((module) =>
    module.groups.flatMap((group) => group.items)
      .filter((item) => matchesPath(normalizedPath, item.path))
      .map((item) => ({ module, item })),
  )
  const matched = matchedEntries.sort((left, right) => right.item.path.length - left.item.path.length)[0]

  if (matched) return { activeModule: matched.module, activeItem: matched.item }

  const auxiliaryRoute = [...navigationConfig.auxiliaryRoutes]
    .filter((route) => matchesPath(normalizedPath, route.path))
    .sort((left, right) => right.path.length - left.path.length)[0]
  const auxiliaryModule = auxiliaryRoute
    ? navigationConfig.modules.find((module) => module.id === auxiliaryRoute.moduleId)
    : undefined

  return {
    activeModule: auxiliaryModule ?? navigationConfig.modules[0],
    activeItem: undefined,
  }
}
