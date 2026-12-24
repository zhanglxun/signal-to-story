import { Link } from "react-router"
import { Newspaper, ArrowRight } from "lucide-react"
import { Card } from "@/components/ui/card"
import { useEntries } from "@/features/site-queries"
import { arrange, homeConfig, ordered } from "@/services/channels"
import type { SiteEntry } from "@/contracts/site"
import { Hero, Rows, type Saves } from "./cards"
import { card } from "@/services/reader-card"

/** Reader's own calendar day as YYYY-MM-DD. */
const localDate = (value: string | number = Date.now()) =>
  new Date(value).toLocaleDateString("sv-SE")

function dayLabel(date: string) {
  if (date === localDate()) return "今日更新"
  if (date === localDate(Date.now() - 86_400_000)) return "昨天"
  const [, month, day] = date.split("-").map(Number)
  return `${month}月${day}日`
}

/** Consecutive entries published on the same day; the input is already newest first. */
function byDay(entries: SiteEntry[]) {
  const groups: { date: string; items: SiteEntry[] }[] = []
  for (const entry of entries) {
    const date = localDate(entry.published_at)
    const last = groups.at(-1)
    if (last?.date === date) last.items.push(entry)
    else groups.push({ date, items: [entry] })
  }
  return groups
}

function useOrdered(ids: string[]) {
  const query = useEntries({ ids, limit: 30 })
  return ordered(ids, query.data?.pages[0].items ?? [])
}
export function Related({ item, saves }: { item: SiteEntry; saves: Saves }) {
  const rows = useOrdered(item.related_ids ?? [])
  if (!rows.length) return null
  return (
    <section>
      <h2>
        {item.channel === "topic"
          ? "专题目录"
          : item.channel === "daily" || item.channel === "weekly"
            ? "本期内容"
            : "关联阅读"}
      </h2>
      <Rows items={rows.map(card)} saves={saves} />
    </section>
  )
}
export function CuratedHome({
  latest,
  saves,
}: {
  latest: SiteEntry[]
  saves: Saves
}) {
  const visible = (i: SiteEntry) => !homeConfig.hidden.includes(i.id)
  const pickIds = [
    ...new Set([
      ...homeConfig.headline,
      ...homeConfig.featured,
      ...homeConfig.topics,
    ]),
  ]
  const picks = useOrdered(pickIds)
  // The page follows publishing time alone. Issues and topics have their own place in the sidebar, so
  // a sidebar query that finishes later never reorders what the reader already sees.
  const { hero, rows, topics } = arrange(
    latest.filter((i) => i.channel !== "daily" && i.channel !== "topic"),
    picks,
  )
  const featured = rows.filter((i) => homeConfig.featured.includes(i.id))
  const days = byDay(rows.filter((i) => !homeConfig.featured.includes(i.id)))
  const dayQuery = useEntries({ channel: "daily", limit: 5, newestIssue: true })
  const day = dayQuery.data?.pages[0].items.find(
    (i) => i.channel === "daily" && visible(i),
  )
  const topicQuery = useEntries({ channel: "topic", limit: 5 })
  const topic =
    topics[0] ??
    topicQuery.data?.pages[0].items.find(
      (i) => i.channel === "topic" && visible(i),
    )
  const waiting = dayQuery.isPending || topicQuery.isPending
  return (
    <>
      {hero && <Hero hero={card(hero)} />}
      <div className={waiting || day || topic ? "columns-reader" : "mt-8"}>
        <section className="min-w-0">
          {featured.length > 0 && (
            <>
              <h2>编辑精选</h2>
              <Rows items={featured.map(card)} saves={saves} />
            </>
          )}
          {days.map(({ date, items }) => (
            <div key={date} className="dayGroup">
              <h2>{dayLabel(date)}</h2>
              <Rows items={items.map(card)} saves={saves} />
            </div>
          ))}
          <Link className="more" to="/explore">
            浏览全部内容 →
          </Link>
        </section>
        {(waiting || day || topic) && (
          <aside>
            {day && (
              <Card className="daily">
                <h2>
                  <Newspaper />
                  AI 日报
                </h2>
                <small>{day.issue_date ?? day.published_at.slice(0, 10)}</small>
                <Link to={"/content/" + day.slug}>
                  <h3>{day.title}</h3>
                </Link>
                <p>{day.summary}</p>
                <Link className="more" to={"/content/" + day.slug}>
                  阅读完整日报 <ArrowRight />
                </Link>
              </Card>
            )}
            {topic && (
              <Link className="topic" to={"/content/" + topic.slug}>
                专题精选<h3>{topic.title} →</h3>
              </Link>
            )}
          </aside>
        )}
      </div>
    </>
  )
}
