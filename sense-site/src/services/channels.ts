import config from "@/config/site-channels.json"
import overrides from "@/config/home.json"
import type { SiteEntry } from "@/contracts/site"

export const channels: Record<
  string,
  { label: string; group: string; layout: string; enabled: boolean }
> = config
export function channelCode(code: string) {
  return Object.hasOwn(channels, code)
    ? code
    : Object.keys(channels).find((k) => channels[k].label === code)
}
/** Menu groups. Disabled channels keep resolving for existing articles but leave the menu. */
export const channelGroups = Object.values(channels)
  .filter((row) => row.enabled)
  .reduce<Record<string, string[]>>((groups, row) => {
    ;(groups[row.group] ??= []).push(row.label)
    return groups
  }, {})
export function ordered(ids: string[], rows: SiteEntry[]) {
  const byId = new Map(rows.map((row) => [row.id, row]))
  return [...new Set(ids)].flatMap((id) => byId.get(id) ?? [])
}
export const homeConfig: Record<keyof typeof overrides, string[]> = overrides
export function arrange(
  latest: SiteEntry[],
  selected: SiteEntry[],
  config = homeConfig,
) {
  const visible = [...selected, ...latest].filter(
    (i) => !config.hidden.includes(i.id),
  )
  const hero =
    ordered(config.headline, visible)[0] ??
    latest.find((i) => !config.hidden.includes(i.id))
  const rows = ordered(
    [...config.featured, ...latest.map((i) => i.id)],
    visible,
  ).filter((i) => i.id !== hero?.id)
  return {
    hero,
    rows,
    topics: ordered(config.topics, visible).filter(
      (i) => i.channel === "topic",
    ),
  }
}
