import { Link } from "react-router"
import { Bookmark, ArrowRight, Clock3 } from "lucide-react"
import { Button } from "@/components/ui/button"
export type ReaderCard = {
  id: string
  slug?: string
  channel: string
  title: string
  summary: string
  cover: string
  alt?: string
  tag?: string
  time: string
  duration?: number
}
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
export function Rows({ items, saves }: { items: ReaderCard[]; saves: Saves }) {
  return items.length ? (
    items.map((i) => (
      <div key={i.id} className="story">
        <Link to={"/content/" + (i.slug ?? i.id)}>
          <img
            src={i.cover}
            alt={i.alt ?? ""}
            onError={(e) => {
              if (!e.currentTarget.src.endsWith("/art/1.webp"))
                e.currentTarget.src = "/art/1.webp"
            }}
          />
          <div>
            <small>
              <b>{i.channel}</b> {i.tag}
            </small>
            <h3>{i.title}</h3>
            <p>{i.summary}</p>
            <small>
              {i.time} {i.duration && <>· {i.duration} 分钟阅读</>}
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
export function Hero({ hero }: { hero: ReaderCard }) {
  return (
    <Link
      className="hero"
      to={"/content/" + (hero.slug ?? hero.id)}
      style={{ backgroundImage: "url(/art/0.webp)" }}
    >
      <strong>
        <img width="16" src="/favicon.svg" alt="" />
        今日头条 <span> / </span> {hero.channel}
      </strong>
      <h1>{hero.title}</h1>
      <p>{hero.summary}</p>
      <div className="flex items-center gap-4">
        <b>
          阅读全文 <ArrowRight size={16} />
        </b>
        <small>
          <Clock3 size={14} />{" "}
          {hero.duration ? hero.duration + " 分钟阅读" : hero.time}
        </small>
      </div>
    </Link>
  )
}
