import { BookOpen, Compass, Layers3, Menu, Search, Sparkles, X } from "lucide-react"
import { useState } from "react"
import { Link, NavLink, Outlet, useParams, useSearchParams } from "react-router"

import { MarkdownView } from "@/components/site/markdown-view"
import { renderMarkdown } from "@/lib/markdown"
import { categoryName, getArticle, getTopic, previewData, type PreviewArticle } from "./data-service"
import "./preview.css"

const nav = [
  { to: "/preview", label: "首页", icon: Sparkles, end: true },
  { to: "/preview/explore", label: "全部内容", icon: BookOpen },
  { to: "/preview/topics", label: "专题", icon: Layers3 },
  { to: "/preview/about", label: "关于我们", icon: Compass },
]

export function PreviewLayout() {
  const [open, setOpen] = useState(false)
  return <div className="preview-shell">
    <a className="sr-only focus:not-sr-only" href="#preview-main">跳到正文</a>
    <aside className={`preview-sidebar ${open ? "is-open" : ""}`}>
      <div className="preview-brand"><Link to="/preview" onClick={() => setOpen(false)}><span className="preview-brand-mark">✳</span><span>Signal <i>to</i> Story<small>星火工厂 · 读者站</small></span></Link><button className="preview-close" aria-label="关闭菜单" onClick={() => setOpen(false)}><X size={20} /></button></div>
      <div className="preview-nav-label">发现值得读的故事</div>
      <nav aria-label="主导航" className="preview-nav">{nav.map(({to, label, icon: Icon, end}) => <NavLink key={to} to={to} end={end} onClick={() => setOpen(false)} className={({isActive}) => isActive ? "active" : ""}><Icon size={17}/>{label}</NavLink>)}</nav>
      <div className="preview-sidebar-note"><span>一封来自未来的信</span><p>在变化里保持好奇，<br/>把想法变成真实的故事。</p><Link to="/preview/about">认识 Signal to Story</Link></div>
      <div className="preview-sidebar-foot">READ CURIOUSLY. CREATE THOUGHTFULLY.</div>
    </aside>
    {open && <button className="preview-overlay" aria-label="关闭菜单" onClick={() => setOpen(false)} />}
    <div className="preview-main-wrap"><header className="preview-topbar"><button className="preview-menu" aria-label="打开菜单" onClick={() => setOpen(true)}><Menu size={21}/></button><Link to="/preview" className="preview-top-brand">Signal to Story</Link><span className="preview-top-text">IDEAS INTO STORIES</span><Link className="preview-top-search" to="/preview/explore"><Search size={17}/> <span>搜索内容</span></Link></header><div className="preview-notice" role="note">页面设计预览 · 以下内容为模拟数据</div><main id="preview-main" className="preview-content"><Outlet /></main><footer className="preview-footer"><div><strong>Signal to Story</strong><p>让值得被看见的想法，成为故事。</p></div><span>星火工厂 · 阅读与创造</span></footer></div>
  </div>
}

function Artwork({ variant, small = false }: { variant: string; small?: boolean }) {
  return <div aria-hidden="true" className={`preview-art ${variant} ${small ? "preview-art-small" : ""}`}><span className="art-orbit orbit-one"/><span className="art-orbit orbit-two"/><span className="art-core">✳</span><span className="art-caption">SIGNAL / STORY</span></div>
}
function ArticleCard({ article }: { article: PreviewArticle }) {
  return <Link className="preview-article-card" to={`/preview/content/${article.slug}`}><Artwork variant={article.cover} small/><div className="preview-card-meta">{categoryName(article.category)} <span>·</span> {article.readTime}</div><h3>{article.title}</h3><p>{article.summary}</p><div className="preview-card-date">{article.date.replaceAll("-", ".")}</div></Link>
}
function TopicCard({ topic }: { topic: (typeof previewData.topics)[number] }) {
  const count = topic.stages.reduce((sum, stage) => sum + stage.articles.length, 0)
  return <Link className="preview-topic-card" to={`/preview/topics/${topic.slug}`}><Artwork variant={topic.cover} small/><div className="preview-card-meta">{topic.eyebrow} <span>·</span> {count} 篇内容</div><h3>{topic.title}</h3><p>{topic.description}</p><span className="preview-text-link">查看专题</span></Link>
}
function SectionHeading({ kicker, title, to, action }: { kicker: string; title: string; to: string; action: string }) {
  return <div className="preview-section-heading"><div><span className="preview-kicker">{kicker}</span><h2>{title}</h2></div><Link className="preview-text-link" to={to}>{action}</Link></div>
}
export function PreviewHome() {
  const [hero, ...rest] = previewData.articles
  return <><section className="preview-intro"><div><span className="preview-kicker">SIGNAL TO STORY · EDITORIAL</span><h1>世界很大，<br/><em>一起看清一点。</em></h1><p>关注 AI、创作与真实世界。<br/>从纷繁信息中，找到值得讲述的故事。</p><Link className="preview-button" to="/preview/explore">开始探索</Link></div><div className="preview-intro-aside"><span>THOUGHTS FOR<br/>CURIOUS MINDS</span><div>✳</div><p>观察变化，理解当下。<br/>然后，创造一点新的可能。</p></div></section>
    <section className="preview-section"><SectionHeading kicker="THE COVER STORY" title="今天，先读这一篇" to="/preview/explore" action="全部内容"/><Link className="preview-hero-card" to={`/preview/content/${hero.slug}`}><Artwork variant={hero.cover}/><div className="preview-hero-copy"><span className="preview-kicker">{hero.label} · {categoryName(hero.category)}</span><h2>{hero.title}</h2><p>{hero.summary}</p><span className="preview-hero-meta">{hero.date.replaceAll("-", ".")} / {hero.readTime}阅读</span><span className="preview-text-link">阅读故事</span></div></Link></section>
    <section className="preview-section"><SectionHeading kicker="THE LATEST" title="最近在读" to="/preview/explore" action="查看全部"/><div className="preview-card-grid">{rest.slice(0,3).map(a => <ArticleCard key={a.slug} article={a}/>)}</div></section>
    <section className="preview-section"><SectionHeading kicker="CURATED FOR YOU" title="沿着一个问题，读下去" to="/preview/topics" action="全部专题"/><p className="preview-section-subtitle">把零散的内容连成线，慢慢读懂一个方向。</p><div className="preview-topic-grid">{previewData.topics.map(topic => <TopicCard key={topic.slug} topic={topic}/>)}</div></section>
    <section className="preview-endnote"><span>✳</span><div><h2>保持好奇，继续创造。</h2><p>不止于知道发生了什么，更想和你一起探索接下来能做什么。</p></div><Link to="/preview/about">关于我们</Link></section></>
}
export function PreviewExplore() {
  const [params, setParams] = useSearchParams()
  const [search, setSearch] = useState(params.get("q") ?? "")
  const category = params.get("category") ?? ""
  const q = (params.get("q") ?? "").trim().toLowerCase()
  const articles = previewData.articles.filter(a => (!category || a.category === category) && (!q || `${a.title} ${a.summary}`.toLowerCase().includes(q)))
  function update(key: string, value: string) { const next = new URLSearchParams(params); if (value) next.set(key, value); else next.delete(key); setParams(next) }
  return <><header className="preview-page-head"><span className="preview-kicker">THE READING ROOM</span><h1>发现值得读的故事。</h1><p>关于 AI、工作和创造，我们把观察与实践留在这里。</p></header><form className="preview-search" onSubmit={e => { e.preventDefault(); update("q", search.trim()) }}><Search size={19}/><label className="sr-only" htmlFor="preview-search">搜索标题或摘要</label><input id="preview-search" value={search} onChange={e => setSearch(e.target.value)} placeholder="搜索感兴趣的内容"/><button type="submit">搜索</button></form><div className="preview-filters" aria-label="内容栏目"><button className={!category ? "active" : ""} onClick={() => update("category", "")}>全部内容</button>{previewData.categories.map(c => <button className={category === c.slug ? "active" : ""} key={c.slug} onClick={() => update("category", c.slug)}>{c.name}</button>)}</div><div className="preview-list-label">{category ? categoryName(category) : "全部内容"}<span>{articles.length} 篇故事</span></div>{articles.length ? <div className="preview-card-grid">{articles.map(a => <ArticleCard key={a.slug} article={a}/>)}</div> : <p className="preview-empty">没有找到相关内容，试试其他关键词。</p>}</>
}
export function PreviewTopics() { return <><header className="preview-page-head"><span className="preview-kicker">CURATED COLLECTIONS</span><h1>沿着一个问题，<br/>读得更深一点。</h1><p>从入门到实践，我们把相关内容整理成一条条阅读路线。</p></header><div className="preview-topic-grid">{previewData.topics.map(t => <TopicCard key={t.slug} topic={t}/>)}</div></> }
export function PreviewTopicDetail() {
  const { slug = "" } = useParams(); const topic = getTopic(slug)
  if (!topic) return <PreviewNotFound />
  return <><Link className="preview-back" to="/preview/topics">专题 / 返回全部专题</Link><header className="preview-topic-detail-head"><div><span className="preview-kicker">{topic.eyebrow} · 专题</span><h1>{topic.title}</h1><p>{topic.description}</p><span>{topic.stages.length} 个阶段 · {topic.stages.reduce((n,s) => n+s.articles.length,0)} 篇内容</span></div><Artwork variant={topic.cover}/></header><div className="preview-stages">{topic.stages.map((stage, index) => <section key={stage.title}><span className="preview-kicker">阅读阶段 {index + 1}</span><h2>{stage.title}</h2><p>{stage.description}</p><div>{stage.articles.map(slug => { const a = getArticle(slug); return a ? <Link key={slug} className="preview-stage-link" to={`/preview/content/${slug}`}><span><strong>{a.title}</strong><small>{categoryName(a.category)} · {a.readTime}阅读</small></span><span>阅读</span></Link> : null })}</div></section>)}</div></>
}
export function PreviewArticleDetail() {
  const { slug = "" } = useParams(); const article = getArticle(slug)
  if (!article) return <PreviewNotFound />
  const rendered = renderMarkdown(article.body)
  return <article className="preview-reading"><Link className="preview-back" to="/preview/explore">全部内容 / {categoryName(article.category)}</Link><header><span className="preview-kicker">{article.label} · {categoryName(article.category)}</span><h1>{article.title}</h1><p>{article.summary}</p><div className="preview-reading-meta">{article.source} · {article.date.replaceAll("-", ".")} · {article.readTime}阅读</div></header><Artwork variant={article.cover}/><div className="preview-reading-body"><MarkdownView html={rendered.html}/></div><div className="preview-article-end">✳<p>感谢阅读。愿每个想法，都有机会成为一个故事。</p></div><SectionHeading kicker="KEEP READING" title="继续探索" to="/preview/explore" action="全部内容"/><div className="preview-card-grid">{previewData.articles.filter(a => a.slug !== slug).slice(0,3).map(a => <ArticleCard key={a.slug} article={a}/>)}</div></article>
}
export function PreviewAbout() { return <div className="preview-about"><span className="preview-kicker">ABOUT SIGNAL TO STORY</span><h1>把值得看见的想法，<br/>变成故事。</h1><p>Signal to Story 是星火工厂的读者站。我们关注 AI 如何改变工作、创作与生活，也关注技术背后真实的人和问题。</p><h2>从信息，到理解，再到行动。</h2><p>我们相信好的内容应该有清楚的来源、诚实的判断和易于理解的表达。用工具拓展可能，也用人的判断守住内容的质量。</p><Link className="preview-button" to="/preview/explore">探索内容</Link></div> }
export function PreviewNotFound() { return <div className="preview-page-head"><span className="preview-kicker">NOT FOUND</span><h1>没有找到这个页面。</h1><p>它可能已经移动，或暂时不可用。</p><Link className="preview-text-link" to="/preview">返回首页</Link></div> }
