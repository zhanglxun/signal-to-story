import { Channel } from "./channel"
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
import { Input } from "@/components/ui/input"
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { useTheme } from "@/features/theme/theme"
import { site, findStory, collect, search } from "@/services/reader"
import { Home, Rows, Save } from "./feed"
import { Services } from "./services"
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
const labels = Object.values(site.groups).flat()
const path = (name: string) =>
  name === "今天" ? "/" : "/browse/" + encodeURIComponent(name)
function Navigation({ close }: { close: () => void }) {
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
        搜索，或问星火 <kbd>⌘ K</kbd>
      </Button>
      <nav>
        <NavLink to="/">
          <Sunrise />
          今天
        </NavLink>
        {Object.entries(site.groups).map(([group, names]) => (
          <details key={group} open>
            <summary>
              {group}
              <ChevronDown size={13} />
            </summary>
            {names.map((name) => {
              const Icon = icons[labels.indexOf(name)]
              return (
                <NavLink key={name} to={path(name)}>
                  <Icon />
                  {name}
                  {name === "AI 速递" && <em>新</em>}
                </NavLink>
              )
            })}
          </details>
        ))}
      </nav>
      <Link className="account" to="/account">
        <User />
        体验读者 <small>离线演示</small>
      </Link>
    </div>
  )
}
function useLocal(key: string) {
  const [ids, set] = useState<string[]>(() =>
    JSON.parse(localStorage.getItem("demo." + key) ?? "[]"),
  )
  function update(next: string[]) {
    set(next)
    localStorage.setItem("demo." + key, JSON.stringify(next))
  }
  return {
    saved: ids,
    toggle: (id: string) =>
      update(ids.includes(id) ? ids.filter((v) => v !== id) : [id, ...ids]),
  }
}
export function Reader() {
  const { section = "", slug = "" } = useParams()
  const story = section === "content" ? findStory(slug) : undefined
  const page =
    story?.channel ??
    (section === "browse"
      ? slug
      : ((
          {
            search: "搜索",
            explore: "全部内容",
            subscribe: "订阅更新",
            account: "个人中心",
            about: "关于主理人",
          } as Record<string, string>
        )[section] ?? (section ? "页面未找到" : "今天")))
  const { theme, toggle } = useTheme()
  const go = useNavigate()
  const loc = useLocation()
  const [drawer, setDrawer] = useState(false)
  const [hide, setHide] = useState(false)
  const [q, setQ] = useState("")
  const [subject, subjectSet] = useState("")
  const [copied, copySet] = useState(false)
  const saves = useLocal("saved")
  const courses = useLocal("courses")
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
  const list = site.entries.filter((i) => i.channel === page)
  const query = (
    <Input
      autoFocus
      aria-label="搜索"
      placeholder="搜索文章、工具和教程…"
      value={q}
      onChange={(e) => setQ(e.target.value)}
    />
  )
  const prompt = story?.body[0].replace("{{主题}}", subject || "产品") ?? ""
  return (
    <div className={"reader " + (hide ? "hide" : "")}>
      <div className="desktopRail">
        <Navigation close={() => setHide(true)} />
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
          <Navigation close={() => setDrawer(false)} />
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
          {story && (
            <Link to={path(page)} aria-label="返回栏目">
              <ArrowLeft />
            </Link>
          )}
          <h2>{page}</h2>
          {!section && <small>{site.date}</small>}
          <div className="ml-auto flex items-center gap-2">
            <Button
              size="icon"
              variant="ghost"
              aria-label="切换主题"
              onClick={toggle}
            >
              {theme === "dark" ? <Sun /> : <Moon />}
            </Button>
            <Button onClick={() => go("/subscribe")}>
              <Mail />
              订阅
            </Button>
          </div>
        </header>
        {!section ? (
          <Home saves={saves} />
        ) : story ? (
          <article>
            <small>
              {story.tag} · {site.date}
              <Save id={slug} saves={saves} />
            </small>
            <h1>{story.title}</h1>
            <p>{story.summary}</p>
            {slug === "video" ? (
              <video controls src={story.media} />
            ) : slug === "pod" ? (
              <audio controls src={story.media} />
            ) : (
              <img className="cover" src={story.cover} alt="" />
            )}
            {story.channel === "提示词库" && (
              <Input
                placeholder="输入模板主题"
                value={subject}
                onChange={(e) => {
                  subjectSet(e.target.value)
                  copySet(false)
                }}
              />
            )}
            {story.body.map((line, i) => (
              <p key={line}>
                {story.channel === "提示词库" && !i ? prompt : line}
              </p>
            ))}
            {story.channel === "提示词库" && (
              <Button
                onClick={async () => {
                  await navigator.clipboard.writeText(prompt)
                  copySet(true)
                }}
              >
                {copied ? "已复制" : "复制提示词"}
              </Button>
            )}
            {slug === "course" && (
              <Button onClick={() => courses.toggle(slug)}>
                {courses.saved.includes(slug) ? "移出我的课程" : "加入我的课程"}
              </Button>
            )}
            <h2>{slug === "day" ? "今日 5 件事" : "继续探索"}</h2>
            <Rows items={collect(story.related)} saves={saves} />
          </article>
        ) : section === "search" || section === "explore" ? (
          <>
            {query}
            <Rows items={search(q)} saves={saves} />
          </>
        ) : page === "我的书架" || page === "我的课程" ? (
          <>
            <Link
              className="more"
              to={page === "我的书架" ? "/explore" : path("课程")}
            >
              {page === "我的书架" ? "发现更多内容" : "浏览课程"} →
            </Link>
            <Rows
              items={collect(page === "我的书架" ? saves.saved : courses.saved)}
              saves={saves}
            />
          </>
        ) : list.length ? (
          <Channel key={page} items={list} saves={saves} />
        ) : (
          <Services key={page} page={page} />
        )}
        <footer>星火工厂 · Signal to Story / 离线样例</footer>
      </main>
      <div className="mobile">
        {["今天", "深度解读", "问星火", "我的书架"].map((n) => (
          <NavLink key={n} to={path(n)}>
            {n}
          </NavLink>
        ))}
        <Link to="/search">搜索</Link>
      </div>
    </div>
  )
}
