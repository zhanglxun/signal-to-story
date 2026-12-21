import { useState } from "react"
import { Link } from "react-router"
import { ArrowRight, Newspaper, MoveUpRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { collect, site } from "@/services/reader"
import { Hero, Rows, type Saves } from "./cards"
export function Home({ saves }: { saves: Saves }) {
  const [filter, set] = useState<keyof typeof site.filters>("最新发布")
  const hero = site.entries[0]
  const issue = site.entries.find((i) => i.channel === "AI 日报")
  const topic = site.entries.find((i) => i.channel === "专题")
  const bullets = collect(site.daily)
  return (
    <>
      {hero && <Hero hero={hero} />}{" "}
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
