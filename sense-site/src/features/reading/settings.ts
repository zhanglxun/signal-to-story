import { useEffect, useSyncExternalStore } from "react"

import { safeStorage } from "@/lib/format"
import { getReaderAuthSupabase } from "@/lib/supabase"

/**
 * How this reader likes to read. Kept in the browser, and for a signed-in reader also in their own
 * account (Auth user_metadata.reading), so no table is involved and the newer copy wins.
 */
export const fonts = { serif: "宋体", sans: "黑体" } as const
export const widths = { narrow: "窄", standard: "标准", wide: "宽" } as const
export const lines = { tight: "紧", standard: "标准", loose: "松" } as const
export const papers = {
  follow: "跟随",
  white: "纸白",
  cream: "米黄",
  charcoal: "炭灰",
  lamp: "灯下",
  ink: "墨",
} as const
export const answerLengths = {
  short: "简短",
  medium: "适中",
  long: "详细",
} as const
export type Paper = keyof typeof papers
export type AnswerLength = keyof typeof answerLengths

export type ReadingSettings = {
  font: keyof typeof fonts
  /** null = the site's own size for this screen. */
  size: number | null
  width: keyof typeof widths
  line: keyof typeof lines
  paper: Paper
  autoNight: boolean
  answer: AnswerLength
  /** When it was last changed; 0 = never. */
  at: number
}

export const MIN_SIZE = 14
export const MAX_SIZE = 26
export const DEFAULTS: ReadingSettings = {
  font: "sans",
  size: null,
  width: "standard",
  line: "standard",
  paper: "follow",
  autoNight: false,
  answer: "short",
  at: 0,
}
const STORAGE_KEY = "sense-site.reading"
const DARK_PAPERS: Paper[] = ["charcoal", "lamp", "ink"]

/** Stored values are user-editable: keep only what the page knows how to draw. */
export function parseSettings(raw: unknown): ReadingSettings {
  const v = (raw && typeof raw === "object" ? raw : {}) as Record<
    string,
    unknown
  >
  const pick = <T extends object>(options: T, value: unknown, or: keyof T) =>
    typeof value === "string" && Object.hasOwn(options, value)
      ? (value as keyof T)
      : or
  const size = Number(v.size)
  return {
    font: pick(fonts, v.font, DEFAULTS.font),
    size:
      v.size != null && size >= MIN_SIZE && size <= MAX_SIZE
        ? Math.round(size)
        : null,
    width: pick(widths, v.width, DEFAULTS.width),
    line: pick(lines, v.line, DEFAULTS.line),
    paper: pick(papers, v.paper, DEFAULTS.paper),
    autoNight: v.autoNight === true,
    answer: pick(answerLengths, v.answer, DEFAULTS.answer),
    at: typeof v.at === "number" && v.at > 0 ? v.at : 0,
  }
}

function load() {
  try {
    return parseSettings(JSON.parse(safeStorage()?.getItem(STORAGE_KEY) ?? "{}"))
  } catch {
    return DEFAULTS
  }
}

let current: ReadingSettings | null = null
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export const readingSettings = () => (current ??= load())

function store(next: ReadingSettings) {
  current = next
  try {
    safeStorage()?.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    // Private mode: the choice lasts for this visit.
  }
  listeners.forEach((listener) => listener())
}

export const changeReading = (patch: Partial<ReadingSettings>) =>
  store({ ...readingSettings(), ...patch, at: Date.now() })

export function resetReadingForTests() {
  current = null
}

export const useReadingSettings = () =>
  useSyncExternalStore(subscribe, readingSettings)

/** 19:00–7:00 on the reader's own clock. */
export const isNight = (now: Date) => now.getHours() >= 19 || now.getHours() < 7

export const paperFor = (s: ReadingSettings, night: boolean): Paper =>
  s.autoNight && night ? "charcoal" : s.paper

export const paperTheme = (paper: Paper) =>
  paper === "follow" ? null : DARK_PAPERS.includes(paper) ? "dark" : "light"

/** Signed in: take the account's copy if it is newer, then keep the account up to date. */
export function useReadingSync(userId: string | undefined) {
  const settings = useReadingSettings()
  useEffect(() => {
    const auth = userId ? getReaderAuthSupabase()?.auth : undefined
    if (!auth) return
    let active = true
    void auth
      .getUser()
      .then(({ data }) => {
        const saved = parseSettings(data.user?.user_metadata?.reading)
        if (active && saved.at > readingSettings().at) store(saved)
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [userId])
  useEffect(() => {
    const auth = userId ? getReaderAuthSupabase()?.auth : undefined
    if (!auth || !settings.at) return
    const timer = window.setTimeout(() => {
      void auth
        .getUser()
        .then(({ data }) => {
          const saved = parseSettings(data.user?.user_metadata?.reading)
          return data.user && settings.at > saved.at
            ? auth.updateUser({ data: { reading: settings } })
            : undefined
        })
        // The browser copy is already saved; the account catches up next time.
        .catch(() => undefined)
    }, 1500)
    return () => window.clearTimeout(timer)
  }, [userId, settings])
}
