import data from "@/reader/site.json"
export const site = data
export type Story = (typeof data.entries)[number]
export const findStory = (id: string) =>
  site.entries.find((item) => item.id === id)
export function collect(ids: string[]) {
  return ids.flatMap((id) => findStory(id) ?? [])
}
export function search(q: string) {
  const words = q.trim().toLowerCase().split(/\s+/)
  return site.entries.filter((item) =>
    words.every((word) =>
      [item.channel, item.tag, item.title, item.summary, ...item.body]
        .join(" ")
        .toLowerCase()
        .includes(word),
    ),
  )
}
