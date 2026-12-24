import { ArrowUp } from "lucide-react"
import { useEffect, useRef, useState } from "react"

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { useNotes } from "@/features/ask/notes"
import { useReaderAuth } from "@/features/auth/reader-auth-context"
import { useNow } from "@/features/membership/queries"
import {
  isNight,
  paperFor,
  paperTheme,
  useReadingSettings,
  useReadingSync,
} from "@/features/reading/settings"
import { useTheme } from "@/features/theme/theme"
import type { Heading } from "@/lib/markdown"
import { AskPanel, type PanelTab } from "./ask-panel"
import { ReadingPanel } from "./reading-panel"

import "./reader-tools.css"

const MAX_QUOTE = 300

/** Puts the reader's choices on <html>, only while an article is open. */
function useReadingLook(focus: boolean, docked: boolean) {
  const settings = useReadingSettings()
  const { setOverride } = useTheme()
  const now = useNow(settings.autoNight)
  const paper = paperFor(settings, isNight(new Date(now)))
  useEffect(() => {
    setOverride(paperTheme(paper))
    return () => setOverride(null)
  }, [paper, setOverride])
  useEffect(() => {
    const root = document.documentElement
    root.dataset.readFont = settings.font
    root.dataset.readWidth = settings.width
    root.dataset.readLine = settings.line
    root.dataset.paper = paper
    if (settings.size)
      root.style.setProperty("--read-size", `${settings.size}px`)
    return () => {
      delete root.dataset.readFont
      delete root.dataset.readWidth
      delete root.dataset.readLine
      delete root.dataset.paper
      root.style.removeProperty("--read-size")
    }
  }, [settings, paper])
  useEffect(() => {
    const root = document.documentElement
    root.toggleAttribute("data-focus", focus)
    root.toggleAttribute("data-docked", docked)
    return () => {
      root.removeAttribute("data-focus")
      root.removeAttribute("data-docked")
    }
  }, [focus, docked])
}

type Picked = { text: string; x: number; y: number }

/** The sentence the reader selected in the article body, and where to offer the two actions. */
function usePicked() {
  const [picked, setPicked] = useState<Picked | null>(null)
  useEffect(() => {
    const read = () => {
      const selection = window.getSelection()
      const text = selection?.toString().replace(/\s+/g, " ").trim() ?? ""
      const node = selection?.rangeCount
        ? selection.getRangeAt(0).commonAncestorContainer
        : null
      const host = node instanceof Element ? node : node?.parentElement
      if (text.length < 2 || !host?.closest('[data-testid="markdown-body"]'))
        return setPicked(null)
      const box = selection!.getRangeAt(0).getBoundingClientRect?.()
      setPicked({
        text:
          text.length > MAX_QUOTE ? text.slice(0, MAX_QUOTE - 1) + "…" : text,
        x: Math.min(
          Math.max((box?.left ?? 0) + (box?.width ?? 0) / 2, 100),
          window.innerWidth - 100,
        ),
        y: Math.max((box?.top ?? 0) - 8, 64),
      })
    }
    // The browser updates the selection after the event that ends it.
    const later = () => window.setTimeout(read)
    const clear = () => setPicked(null)
    document.addEventListener("pointerup", later)
    document.addEventListener("keyup", later)
    window.addEventListener("scroll", clear, { passive: true })
    return () => {
      document.removeEventListener("pointerup", later)
      document.removeEventListener("keyup", later)
      window.removeEventListener("scroll", clear)
    }
  }, [])
  return { picked, clear: () => setPicked(null) }
}

/** Bottom-right bar of an article: back to top, reading settings, notes and 问星火. */
export function ReaderTools({
  documentId,
  headings,
}: {
  documentId: string
  headings: Heading[]
}) {
  const { user } = useReaderAuth()
  const [tab, setTab] = useState<PanelTab | null>(null)
  const [focus, setFocus] = useState(false)
  const [quote, setQuote] = useState("")
  const bar = useRef<HTMLDivElement>(null)
  const notes = useNotes(documentId)
  const { picked, clear } = usePicked()
  useReadingSync(user?.id)
  useReadingLook(focus, tab !== null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return
      if (tab) setTab(null)
      else setFocus(false)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [tab])

  const act = (next: PanelTab) => {
    if (!picked) return
    if (next === "ask") setQuote(picked.text)
    else notes.add({ quote: picked.text })
    setTab(next)
    window.getSelection()?.removeAllRanges()
    clear()
  }
  const open = (next: PanelTab) => setTab(tab === next ? null : next)

  return (
    <>
      {picked && (
        <div
          className="pickMenu"
          style={{ left: picked.x, top: picked.y }}
          // Keep the text selected while the button is pressed.
          onMouseDown={(e) => e.preventDefault()}
        >
          <button type="button" onClick={() => act("ask")}>
            ✦ 问这句
          </button>
          <button type="button" onClick={() => act("notes")}>
            记笔记
          </button>
        </div>
      )}
      <div
        ref={bar}
        className="readerTools"
        role="toolbar"
        aria-label="阅读工具"
      >
        <button
          type="button"
          aria-label="回到顶部"
          onClick={() =>
            window.scrollTo({
              top: 0,
              behavior: window.matchMedia("(prefers-reduced-motion: reduce)")
                .matches
                ? "auto"
                : "smooth",
            })
          }
        >
          <ArrowUp />
        </button>
        <Popover>
          <PopoverTrigger
            render={<button type="button" aria-label="阅读设置" />}
          >
            Aa
          </PopoverTrigger>
          <PopoverContent
            side="top"
            align="end"
            sideOffset={10}
            anchor={bar}
            className="readingPopover"
          >
            <ReadingPanel focus={focus} onFocus={setFocus} />
          </PopoverContent>
        </Popover>
        <button
          type="button"
          aria-expanded={tab === "notes"}
          onClick={() => open("notes")}
        >
          笔记
        </button>
        <button
          type="button"
          className="askOpen"
          aria-expanded={tab === "ask"}
          onClick={() => open("ask")}
        >
          ✦ 问星火
        </button>
      </div>
      {tab && (
        <AskPanel
          tab={tab}
          onTab={setTab}
          onClose={() => setTab(null)}
          documentId={documentId}
          headings={headings}
          notes={notes}
          quote={quote}
          onQuote={setQuote}
        />
      )}
    </>
  )
}
