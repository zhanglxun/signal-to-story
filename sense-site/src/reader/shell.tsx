import { channelGroups, channelCode } from "@/services/channels"
import { path } from "./navigation"
import { useState, useEffect } from "react"
import {
  Link,
  NavLink,
  useLocation,
  useNavigate,
  useParams,
} from "react-router"
import {
  Sun,
  Sunrise,
  Moon,
  Menu,
  PanelLeft,
  Search,
  Newspaper,
  Zap,
  BookOpen,
  CalendarDays,
  Layers,
  Code2,
  Boxes,
  GraduationCap,
  Briefcase,
  Notebook,
  Blocks,
  MessageSquareText,
  Workflow,
  Palette,
  Video,
  Headphones,
  Feather,
  Library,
  Sparkles,
  School,
  Crown,
  User,
  Building,
  Handshake,
  Mail,
  ChevronDown,
  ArrowLeft,
} from "lucide-react"
import { Button } from "@/components/ui/button"

import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { useTheme } from "@/features/theme/theme"
import groups from "./groups.json"

import "./reader.css"
const icons = [
  Newspaper,
  Zap,
  BookOpen,
  CalendarDays,
  Layers,
  Code2,
  Boxes,
  GraduationCap,
  Briefcase,
  Notebook,
  Blocks,
  MessageSquareText,
  Workflow,
  Palette,
  Video,
  Headphones,
  Feather,
  Library,
  Sparkles,
  School,
  Crown,
  User,
  Building,
  Handshake,
]
const labels = Object.values(groups).flat()
function Navigation({ close, live }: { close: () => void; live: boolean }) {
  const go = useNavigate()
  return (
    <div className="rail">
      <div className="brand">
        <Link to="/">
          <img src="/favicon.svg" width="31" alt="" />
          星火工厂
        </Link>
        <Button
          variant="ghost"
          size="icon"
          aria-label="收起菜单"
          onClick={close}
        >
          <PanelLeft />
        </Button>
      </div>
      <Button
        variant="outline"
        className="lookup"
        onClick={() => go("/search")}
      >
        <Search />
        {live ? "搜索文章" : "搜索，或问星火"} <kbd>⌘ K</kbd>
      </Button>
      <nav>
        <NavLink to="/">
          <Sunrise />
          今天
        </NavLink>
        {Object.entries(
          live
            ? { 阅读: ["全部内容"], ...channelGroups, 我的: ["我的书架"] }
            : groups,
        ).map(([group, names]) => (
          <details key={group} open>
            <summary>
              {group}
              <ChevronDown size={13} />
            </summary>
            {names.map((name) => {
              const Icon = icons[labels.indexOf(name)] ?? Layers
              const code = live ? channelCode(name) : undefined
              return (
                <NavLink key={name} to={code ? "/browse/" + code : path(name)}>
                  <Icon />
                  {name}
                  {!live && name === "AI 速递" && <em>新</em>}
                </NavLink>
              )
            })}
          </details>
        ))}
      </nav>
      {live ? (
        <Link className="account" to="/search">
          <Search />
          搜索文章
        </Link>
      ) : (
        <Link className="account" to="/account">
          <User />
          体验读者 <small>离线演示</small>
        </Link>
      )}
    </div>
  )
}
export function ReaderShell({
  page,
  children,
  live = false,
  date,
}: {
  page: string
  children: React.ReactNode
  live?: boolean
  date: string
}) {
  const { section } = useParams()
  const { theme, toggle } = useTheme()
  const go = useNavigate()
  const loc = useLocation()
  const [drawer, setDrawer] = useState(false)
  const [hide, setHide] = useState(false)
  useEffect(() => {
    document.title = page + " · 星火工厂"
    window.scrollTo(0, 0)
    function hot(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault()
        go("/search")
      }
    }
    window.addEventListener("keydown", hot)
    return () => window.removeEventListener("keydown", hot)
  }, [loc.key, page, go])
  return (
    <div className={"reader " + (hide ? "hide" : "")}>
      <div className="desktopRail">
        <Navigation live={live} close={() => setHide(true)} />
      </div>
      <Sheet open={drawer} onOpenChange={setDrawer}>
        <SheetContent
          showCloseButton={false}
          side="left"
          className="max-w-72"
          onClick={(e) => {
            if ((e.target as Element).closest("a,.lookup")) setDrawer(false)
          }}
        >
          <SheetTitle className="sr-only">菜单</SheetTitle>
          <Navigation live={live} close={() => setDrawer(false)} />
        </SheetContent>
      </Sheet>
      <main>
        <header>
          <Button
            className="openMenu"
            variant="ghost"
            size="icon"
            aria-label="展开菜单"
            onClick={() =>
              window.innerWidth < 901 ? setDrawer(true) : setHide(false)
            }
          >
            <Menu />
          </Button>
          {section === "content" && (
            <Link to={live ? "/explore" : path(page)} aria-label="返回栏目">
              <ArrowLeft />
            </Link>
          )}
          <h2>{page}</h2>
          {!section && <small>{date}</small>}
          <div className="ml-auto flex items-center gap-2">
            <Button
              size="icon"
              variant="ghost"
              aria-label="切换主题"
              onClick={toggle}
            >
              {theme === "dark" ? <Sun /> : <Moon />}
            </Button>
            {!live && (
              <Button onClick={() => go("/subscribe")}>
                <Mail />
                订阅
              </Button>
            )}
          </div>
        </header>
        {children}{" "}
        <footer>星火工厂 · Signal to Story {!live && "/ 离线样例"}</footer>
      </main>
      <div className="mobile">
        {(live
          ? ["今天", "全部内容", "我的书架"]
          : ["今天", "深度解读", "问星火", "我的书架"]
        ).map((n) => (
          <NavLink key={n} to={path(n)}>
            {n}
          </NavLink>
        ))}
        <Link to="/search">搜索</Link>
      </div>
    </div>
  )
}
