import { useState } from "react"
import { Link } from "react-router"
import {
  ArrowRight,
  Bookmark,
  Clock3,
  Newspaper,
  MoveUpRight,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { collect, site, type Story } from "@/services/reader"
export type Saves = { saved: string[]; toggle: (id: string) => void }
export function Save({ id, saves }: { id: string; saves: Saves }) {
  const on = saves.saved.includes(id)
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={on ? "取消收藏" : "收藏"}
      aria-pressed={on}
      onClick={() => saves.toggle(id)}
    >
      <Bookmark fill={on ? "currentColor" : "none"} />
    </Button>
  )
}
export function Rows({ items, saves }: { items: Story[]; saves: Saves }) {
  return items.length ? (
    items.map((i) => (
      <div key={i.id} className="story">
        <Link to={"/content/" + i.id}>
          <img src={i.cover} alt="" />
          <div>
            <small>
              <b>{i.channel}</b> {i.tag}
            </small>
            <h3>{i.title}</h3>
            <p>{i.summary}</p>
            <small>
              {i.time} · {i.duration} 分钟阅读
            </small>
          </div>
        </Link>
        <Save id={i.id} saves={saves} />
      </div>
    ))
  ) : (
    <p className="text-muted-foreground py-10">这里暂时没有内容</p>
  )
}
export function Home({ saves }: { saves: Saves }) {
  const [filter, set] = useState<keyof typeof site.filters>("最新发布")
  const hero = site.entries[0]
  return (
    <>
      <Link
        className="hero"
        to={"/content/" + hero.id}
        style={{ backgroundImage: "url(" + hero.cover + ")" }}
      >
        <strong>
          <img width="16" src="/favicon.svg" alt="" />
          今日头条 <span> / </span> {hero.channel}
        </strong>
        <h1>
          {hero.title.split("，")[0]}，<br />
          {hero.title.split("，")[1]}
        </h1>
        <p>{hero.summary}</p>
        <div className="flex items-center gap-4">
          <b>
            阅读全文 <ArrowRight size={16} />
          </b>
          <small>
            <Clock3 size={14} /> {hero.duration} 分钟阅读
          </small>
        </div>
      </Link>
      <div className="columns-reader">
        <section className="min-w-0">
          <div className="tabs">
            {Object.keys(site.filters).map((f) => (
              <Button
                key={f}
                variant="ghost"
                aria-pressed={filter === f}
                onClick={() => set(f as keyof typeof site.filters)}
              >
                {f}
              </Button>
            ))}
          </div>
          <Rows
            saves={saves}
            items={
              filter === "最新发布"
                ? site.entries.slice(1, 8)
                : collect(site.filters[filter])
            }
          />
          <Link className="more" to="/explore">
            浏览全部内容 <ArrowRight />
          </Link>
        </section>
        <aside>
          <Card className="daily">
            <h2>
              <Newspaper />
              AI 日报
              <Link to="/content/day" aria-label="查看日报">
                <MoveUpRight />
              </Link>
            </h2>
            <small>今天值得关注的 5 件事</small>
            {collect(site.daily).map((i, n) => (
              <Link className="bullet" key={i.id} to={"/content/" + i.id}>
                <b>0{n + 1}</b>
                {i.title}
              </Link>
            ))}
            <Link className="more" to="/content/day">
              阅读完整日报 <ArrowRight />
            </Link>
          </Card>
          <Link className="topic" to="/content/topic">
            专题精选
            <h3>{site.entries.find((i) => i.id === "topic")?.title} →</h3>
          </Link>
        </aside>
      </div>
    </>
  )
}
