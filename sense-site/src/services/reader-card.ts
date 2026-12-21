import { entryFormats, type SiteEntry } from "@/contracts/site"
import type { ReaderCard } from "@/reader/cards"
import { channels } from "./channels"
import { formatDate } from "@/lib/format"
export function card(i: SiteEntry): ReaderCard {
  return {
    id: i.id,
    slug: i.slug,
    title: i.title,
    summary: i.summary,
    cover: i.cover_url || "/art/" + (1 + (i.id.charCodeAt(0) % 4)) + ".webp",
    alt: i.cover_alt,
    channel: channels[i.channel ?? ""]?.label ?? entryFormats[i.format],
    tag: i.tags?.join(" · "),
    time: i.issue_date ?? formatDate(i.published_at),
  }
}
