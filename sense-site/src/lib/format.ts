import { withoutStoryBlocks } from "@/components/story/story-blocks"

export function formatDate(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ""
  return date.toLocaleDateString("sv-SE").replaceAll("-", ".")
}

export function estimateReadingMinutes(markdown: string) {
  return Math.max(1, Math.ceil(withoutStoryBlocks(markdown).replace(/\s/g, "").length / 400))
}

export function safeStorage() {
  try {
    return typeof window === "undefined" ? null : window.localStorage
  } catch {
    return null
  }
}
