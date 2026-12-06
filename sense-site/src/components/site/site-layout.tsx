import { BookOpen, Compass, Menu, Search, Sparkles, X } from "lucide-react"
import { useState } from "react"
import { Link, NavLink, Outlet } from "react-router"

import { brandConfig } from "@/config/brand"
import { useSiteInfo } from "@/features/site-queries"
import "./editorial.css"

const nav = [
  { to: "/", label: "首页", icon: Sparkles, end: true },
  { to: "/explore", label: "全部内容", icon: BookOpen },
  { to: "/about", label: "关于我们", icon: Compass },
]

export function SiteLayout() {
  const [open, setOpen] = useState(false)
  const site = useSiteInfo()
  return (
    <div className="editorial-shell">
      <a className="sr-only focus:not-sr-only" href="#editorial-main">
        跳到正文
      </a>
      <aside className={`editorial-sidebar ${open ? "is-open" : ""}`}>
        <div className="editorial-brand">
          <Link to="/" onClick={() => setOpen(false)}>
            <span className="editorial-brand-mark">✳</span>
            <span>
              Signal <i>to</i> Story<small>星火工厂 · 读者站</small>
            </span>
          </Link>
          <button
            className="editorial-close"
            aria-label="关闭菜单"
            onClick={() => setOpen(false)}
          >
            <X size={20} />
          </button>
        </div>
        <div className="editorial-nav-label">发现值得读的故事</div>
        <nav aria-label="主导航" className="editorial-nav">
          {nav.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={() => setOpen(false)}
              className={({ isActive }) => (isActive ? "active" : "")}
            >
              <Icon size={17} />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="editorial-sidebar-note">
          <span>一封来自未来的信</span>
          <p>
            在变化里保持好奇，
            <br />
            把想法变成真实的故事。
          </p>
          <Link to="/about">认识 Signal to Story</Link>
        </div>
        <div className="editorial-sidebar-foot">
          READ CURIOUSLY. CREATE THOUGHTFULLY.
        </div>
      </aside>
      {open && (
        <button
          className="editorial-overlay"
          aria-label="关闭菜单"
          onClick={() => setOpen(false)}
        />
      )}
      <div className="editorial-main-wrap">
        <header className="editorial-topbar">
          <button
            className="editorial-menu"
            aria-label="打开菜单"
            onClick={() => setOpen(true)}
          >
            <Menu size={21} />
          </button>
          <Link
            to="/"
            className="editorial-top-brand"
            aria-label={site.data?.name ?? brandConfig.productName}
          >
            Signal to Story
          </Link>
          <span className="editorial-top-text">IDEAS INTO STORIES</span>
          <Link className="editorial-top-search" to="/explore" aria-label="搜索内容">
            <Search size={17} aria-hidden="true" /> <span>搜索内容</span>
          </Link>
        </header>
        <main id="editorial-main" className="editorial-content">
          <Outlet />
        </main>
        <footer className="editorial-footer">
          <div>
            <strong>Signal to Story</strong>
            <p>让值得被看见的想法，成为故事。</p>
          </div>
          <span>星火工厂 · 阅读与创造</span>
        </footer>
      </div>
    </div>
  )
}
