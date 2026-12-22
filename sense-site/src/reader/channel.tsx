import { useState } from "react"
import { ChannelItems } from "./channel-items"
import { Button } from "@/components/ui/button"

import { channelCode, channels } from "@/services/channels"
import { collect, type Story } from "@/services/reader"
import { Rows, type Saves } from "./cards"
export function Channel({ items, saves }: { items: Story[]; saves: Saves }) {
  const [filter, set] = useState("全部")
  if (!items.length) return <Rows items={[]} saves={saves} />
  const first = items[0],
    channel = first.channel
  const shown = items.filter((i) => filter === "全部" || i.tag === filter)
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
      <ChannelItems
        shown={shown}
        saves={saves}
        layout={channels[channelCode(channel) ?? ""]?.layout ?? "list"}
      />
      <h2 className="mt-10">
        {channel === "AI 日报" ? "本期内容" : "关联阅读"}
      </h2>
      <Rows items={collect(shown[0]?.related ?? [])} saves={saves} />
    </>
  )
}
