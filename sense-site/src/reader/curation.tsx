import { Link } from "react-router"
import { Newspaper, ArrowRight } from "lucide-react"
import { Card } from "@/components/ui/card"
import { useEntries } from "@/features/site-queries"
import { arrange, homeConfig, ordered } from "@/services/channels"
import type { SiteEntry } from "@/contracts/site"
import { Hero, Rows, type Saves } from "./cards"
import { card } from "@/services/reader-card"

/** Reader's own calendar day as YYYY-MM-DD. */
const localDate = () => new Date().toLocaleDateString("sv-SE")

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
  const picks = useOrdered([
    ...new Set([
      ...homeConfig.headline,
      ...homeConfig.featured,
      ...homeConfig.topics,
    ]),
  ])
  const { hero, rows, topics } = arrange(latest, picks)
  const day = useEntries({
    channel: "daily",
    limit: 5,
    newestIssue: true,
  }).data?.pages[0].items.find((i) => i.channel === "daily" && visible(i))
  const topicQuery = useEntries({ channel: "topic", limit: 5 })
  const topic =
    topics[0] ??
    topicQuery.data?.pages[0].items.find(
      (i) => i.channel === "topic" && visible(i),
    )
  // "Today" is the newest daily issue: its items lead the page, in the order the editor gave them.
  const issue = useOrdered(day?.related_ids ?? []).filter(visible)
  const lead = (homeConfig.headline.length ? undefined : issue[0]) ?? hero
  const today = issue.filter((i) => i.id !== lead?.id)
  const shown = new Set([lead?.id, day?.id, ...today.map((i) => i.id)])
  const others = [...(hero ? [hero] : []), ...rows].filter(
    (i) => !shown.has(i.id),
  )
  return (
    <>
      {lead && <Hero hero={card(lead)} />}
      <div className={day || topic ? "columns-reader" : "mt-8"}>
        <section className="min-w-0">
          {today.length > 0 && (
            <>
              <h2>
                {day?.issue_date === localDate()
                  ? "今日更新"
                  : `${day?.issue_date ?? "最近一期"} 更新`}
              </h2>
              <Rows items={today.map(card)} saves={saves} />
            </>
          )}
          {others.length > 0 && (
            <>
              <h2>最新发布</h2>
              <Rows items={others.map(card)} saves={saves} />
            </>
          )}
          <Link className="more" to="/explore">
            浏览全部内容 →
          </Link>
        </section>
        {(day || topic) && (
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
