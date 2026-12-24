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
  BookOpen,
  CalendarDays,
  Layers,
  Code2,
  Boxes,
  GraduationCap,
  Briefcase,
  Blocks,
  MessageSquareText,
  Palette,
  Video,
  Headphones,
  Feather,
  Library,
  Sparkles,
  Crown,
  User,
  Handshake,
  Mail,
  ChevronDown,
  ChevronsUpDown,
  Puzzle,
  type LucideIcon,
} from "lucide-react"
import { Button, buttonVariants } from "@/components/ui/button"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"

import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { useTheme } from "@/features/theme/theme"
import { useReaderAuth } from "@/features/auth/reader-auth-context"
import { tierLabel } from "@/features/membership/format"
import { useReaderMembership } from "@/features/membership/queries"
import { safeStorage } from "@/lib/format"
import serviceGroups from "./groups.json"

import "./reader.css"
const icons: Record<string, LucideIcon> = {
  "AI 日报": Newspaper,
  "AI 解读": BookOpen,
  "AI 周报": CalendarDays,
  专题: Layers,
  "AI 编程": Code2,
  开源项目: Boxes,
  教程课程: GraduationCap,
  案例库: Briefcase,
  "AI 工具": Blocks,
  提示词: MessageSquareText,
  Skills: Puzzle,
  灵感库: Palette,
  视频: Video,
  播客: Headphones,
  随笔: Feather,
  我的书架: Library,
  问星火: Sparkles,
  会员中心: Crown,
  关于我们: User,
  联系合作: Handshake,
}
const menu: Record<string, string[]> = { ...channelGroups, ...serviceGroups }
const DEMO_MEMBER = "demo.member"

function today() {
  const now = new Date()
  return `${now.getMonth() + 1}月${now.getDate()}日 · 周${"日一二三四五六"[now.getDay()]}`
}

/** Demo switches between signed-out and signed-in samples; live uses Supabase Email OTP auth. */
function Account({ live }: { live: boolean }) {
  const { user, isLoading, signOut } = useReaderAuth()
  const loc = useLocation()
  const account = useReaderMembership(live)
  const [member, set] = useState(
    () => !live && safeStorage()?.getItem(DEMO_MEMBER) === "1",
  )
  function change(next: boolean) {
    safeStorage()?.setItem(DEMO_MEMBER, next ? "1" : "0")
    set(next)
  }

  if (live) {
    const loginHref =
      loc.pathname === "/account"
        ? "/account"
        : `/account?redirect=${encodeURIComponent(loc.pathname + loc.search)}`

    if (!user)
      return (
        <div className="join">
          <Link className={buttonVariants({ size: "lg" })} to={loginHref}>
            <User />
            登录 / 免费注册
          </Link>
          <p>{isLoading ? "正在恢复登录状态…" : "邮箱验证码登录 · 免费注册"}</p>
        </div>
      )

    return (
      <Popover>
        <PopoverTrigger render={<button type="button" className="account" />}>
          <User />
          <span>
            {account.data?.display_name || user.displayName}
            {/* Never claim a tier before the database has answered. */}
            <small>
              {account.data ? tierLabel(account.data) : user.email}
            </small>
          </span>
          <ChevronsUpDown />
        </PopoverTrigger>
        <PopoverContent side="top" align="start" className="accountMenu">
          <Link to="/account">个人中心</Link>
          <Link to={path("我的书架")}>我的书架</Link>
          <Link to={path("会员中心")}>会员中心</Link>
          <button type="button" onClick={() => void signOut()}>
            退出登录
          </button>
        </PopoverContent>
      </Popover>
    )
  }

  if (!member)
    return (
      <div className="join">
        <Button size="lg" onClick={() => change(true)}>
          <User />
          登录 / 免费注册
        </Button>
        <p>收藏、阅读进度跨设备同步</p>
      </div>
    )
  return (
    <Popover>
      <PopoverTrigger render={<button type="button" className="account" />}>
        <User />
        <span>
          体验读者
          <small>免费账号 · 演示</small>
        </span>
        <ChevronsUpDown />
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="accountMenu">
        <Link to="/account">个人中心</Link>
        <Link to="/content/agent">继续阅读</Link>
        <Link to="/subscribe">订阅设置</Link>
        <button type="button" onClick={() => change(false)}>
          退出登录
        </button>
      </PopoverContent>
    </Popover>
  )
}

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
        搜索文章 <kbd>⌘ K</kbd>
      </Button>
      <nav aria-label="主菜单">
        <NavLink to="/">
          <Sunrise />
          今天
          <time>{today()}</time>
        </NavLink>
        {Object.entries(menu).map(([group, names]) => (
          <details key={group} open>
            <summary>
              {group}
              <ChevronDown size={13} />
            </summary>
            {names.map((name) => {
              const Icon = icons[name] ?? Layers
              const code = live ? channelCode(name) : undefined
              return (
                <NavLink key={name} to={code ? "/browse/" + code : path(name)}>
                  <Icon />
                  {name}
                </NavLink>
              )
            })}
          </details>
        ))}
      </nav>
      <Account live={live} />
    </div>
  )
}
export function ReaderShell({
  page,
  parent,
  children,
  live = false,
}: {
  page: string
  /** Menu entry the current article belongs to. */
  parent?: string
  children: React.ReactNode
  live?: boolean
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
      <header className="topbar">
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
        <nav aria-label="当前位置" className="crumbs">
          <Link to="/">星火工厂</Link>
          {parent && <Link to={path(parent)}>{parent}</Link>}
          <b>{page}</b>
        </nav>
        <div className="tools">
          <Link className="version" to="/updates">
            <em>v1.0</em> 更新日志
          </Link>
          <Button
            size="icon"
            variant="ghost"
            aria-label="切换主题"
            onClick={toggle}
          >
            {theme === "dark" ? <Sun /> : <Moon />}
          </Button>
          {!live && (
            <>
              <Link className="vip" to={path("会员中心")}>
                会员
              </Link>
              <Button
                className="rounded-full px-4"
                onClick={() => go("/subscribe")}
              >
                <Mail />
                订阅
              </Button>
            </>
          )}
        </div>
      </header>
      <main>
        {section && section !== "content" && (
          <h1 className="pageTitle">{page}</h1>
        )}
        {children}{" "}
        <footer>星火工厂 · Signal to Story {!live && "/ 离线样例"}</footer>
      </main>
      <div className="mobile">
        {(live
          ? ["今天", "全部内容", "我的书架"]
          : ["今天", "AI 日报", "AI 解读", "我的书架"]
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
