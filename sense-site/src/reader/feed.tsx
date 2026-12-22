import { Link } from "react-router"
import { ArrowRight, Newspaper, MoveUpRight } from "lucide-react"
import { Card } from "@/components/ui/card"
import { collect, site } from "@/services/reader"
import { Hero, Rows, type Saves } from "./cards"
export function Home({ saves }: { saves: Saves }) {
  const hero = site.entries[0]
  const issue = site.entries.find((i) => i.channel === "AI 日报")
  const topic = site.entries.find((i) => i.channel === "专题")
  const bullets = collect(site.daily)
  return (
    <>
      {hero && <Hero hero={hero} />}{" "}
      <div className="columns-reader">
        <section className="min-w-0">
          <h2>最新发布</h2>
          <Rows
            saves={saves}
            items={site.entries
              .slice(1)
              .filter((i) => !site.daily.includes(i.id) && i !== issue)
              .slice(0, 7)}
          />
          <Link className="more" to="/explore">
            浏览全部内容 <ArrowRight />
          </Link>
        </section>
        <aside>
          {issue && bullets.length > 0 && (
            <Card className="daily">
              <h2>
                <Newspaper />
                AI 日报
                <Link to={"/content/" + issue.id} aria-label="查看日报">
                  <MoveUpRight />
                </Link>
              </h2>
              <small>今天值得关注的 {bullets.length} 件事</small>
              {bullets.map((i, n) => (
                <Link className="bullet" key={i.id} to={"/content/" + i.id}>
                  <b>0{n + 1}</b>
                  {i.title}
                </Link>
              ))}
              <Link className="more" to={"/content/" + issue.id}>
                阅读完整日报 <ArrowRight />
              </Link>
            </Card>
          )}
          {topic && (
            <Link className="topic" to={"/content/" + topic.id}>
              专题精选
              <h3>{topic.title} →</h3>
            </Link>
          )}
        </aside>
      </div>
    </>
  )
}
