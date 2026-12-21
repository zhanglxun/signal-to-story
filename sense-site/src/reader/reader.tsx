import { Channel } from "./channel"
import { useState } from "react"
import { Link, useParams } from "react-router"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { site, findStory, collect, search } from "@/services/reader"
import { Home } from "./feed"
import { Rows, Save } from "./cards"
import { Services } from "./services"
import { ReaderShell } from "./shell"
import { path, useLocal } from "./navigation"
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
  const [q, setQ] = useState("")
  const [subject, subjectSet] = useState("")
  const [copied, copySet] = useState(false)
  const saves = useLocal("demo.saved")
  const courses = useLocal("demo.courses")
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
    <ReaderShell date={site.date} page={page}>
      {" "}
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
          {story.channel === "视频" && story.media ? (
            <video controls src={story.media} />
          ) : story.channel === "播客" && story.media ? (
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
          {story.channel === "课程" && (
            <Button onClick={() => courses.toggle(slug)}>
              {courses.saved.includes(slug) ? "移出我的课程" : "加入我的课程"}
            </Button>
          )}
          <h2>{story.channel === "AI 日报" ? "本期内容" : "继续探索"}</h2>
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
    </ReaderShell>
  )
}
