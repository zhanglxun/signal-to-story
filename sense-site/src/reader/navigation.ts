import { useState } from "react"
import { safeStorage } from "@/lib/format"
export const path = (name: string) =>
  name === "今天"
    ? "/"
    : name === "全部内容"
      ? "/explore"
      : "/browse/" + encodeURIComponent(name)
export function useLocal(key: string) {
  const [saved, set] = useState<string[]>(() => {
    try {
      const data: unknown = JSON.parse(safeStorage()?.getItem(key) ?? "[]")
      return Array.isArray(data)
        ? data.filter((id): id is string => typeof id === "string")
        : []
    } catch {
      return []
    }
  })
  function toggle(id: string) {
    const next = saved.includes(id)
      ? saved.filter((v) => v !== id)
      : [id, ...saved]
    set(next)
    try {
      safeStorage()?.setItem(key, JSON.stringify(next))
    } catch {
      /* keep in-memory state */
    }
  }
  return { saved, toggle }
}
