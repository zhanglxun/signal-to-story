import { Link } from "react-router"
import { Card } from "@/components/ui/card"
import { Rows, Save, type Saves, type ReaderCard } from "./cards"
export function ChannelItems({
  shown,
  layout,
  saves,
}: {
  shown: ReaderCard[]
  layout: string
  saves: Saves
}) {
  const grid = layout === "grid"
  return grid ? (
    <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
      {shown.map((i) => (
        <Card key={i.id} className="gap-0 pt-0">
          <Link to={"/content/" + (i.slug ?? i.id)}>
            <img
              alt=""
              className="aspect-video w-full object-cover"
              src={i.cover}
            />
            <div className="px-5 pt-4">
              <h3>{i.title}</h3>
              <p className="text-muted-foreground line-clamp-2">{i.summary}</p>
            </div>
          </Link>
          <div className="mt-auto flex items-center justify-between px-5 pt-3">
            <small>{i.tag}</small>
            <Save saves={saves} id={i.id} />
          </div>
        </Card>
      ))}
    </div>
  ) : layout === "timeline" ? (
    shown.map((i) => (
      <Link
        className="block border-l pb-7 pl-5"
        key={i.id}
        to={"/content/" + (i.slug ?? i.id)}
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
  )
}
