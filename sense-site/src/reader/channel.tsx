import { useState } from "react"
import { Link } from "react-router"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { collect, type Story } from "@/services/reader"
import { Rows, Save, type Saves } from "./feed"
export function Channel({ items, saves }: { items: Story[]; saves: Saves }) {
  const [filter, set] = useState("全部")
  const first = items[0],
    channel = first.channel
  const shown = items.filter((i) => filter === "全部" || i.tag === filter)
  const grid = [
    "AI 工具",
    "开源项目",
    "提示词库",
    "创意灵感",
    "视频",
    "课程",
    "专题",
    "工作流",
  ].includes(channel)
  return (
    <>
      {items.length > 1 && (
        <div className="mb-6 flex flex-wrap gap-2">
          {["全部", ...new Set(items.map((i) => i.tag))].map((tag) => (
            <Button
              key={tag}
              variant={filter === tag ? "default" : "outline"}
              onClick={() => set(tag)}
            >
              {tag}
            </Button>
          ))}
        </div>
      )}
      {grid ? (
        <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((i) => (
            <Card key={i.id} className="gap-0 pt-0">
              <Link to={"/content/" + i.id}>
                <img
                  alt=""
                  className="aspect-video w-full object-cover"
                  src={i.cover}
                />
                <div className="px-5 pt-4">
                  <h3>{i.title}</h3>
                  <p className="text-muted-foreground line-clamp-2">
                    {i.summary}
                  </p>
                </div>
              </Link>
              <div className="mt-auto flex items-center justify-between px-5 pt-3">
                <small>{i.tag}</small>
                <Save saves={saves} id={i.id} />
              </div>
            </Card>
          ))}
        </div>
      ) : channel === "AI 速递" ? (
        shown.map((i) => (
          <Link
            className="block border-l pb-7 pl-5"
            key={i.id}
            to={"/content/" + i.id}
          >
            <small>
              {i.time} · {i.tag}
            </small>
            <h3>{i.title}</h3>
            {i.summary}
          </Link>
        ))
      ) : (
        <Rows items={shown} saves={saves} />
      )}
      <h2 className="mt-10">
        {channel === "AI 日报" ? "本期内容" : "关联阅读"}
      </h2>
      <Rows items={collect(shown[0].related)} saves={saves} />
    </>
  )
}
