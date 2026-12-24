import { useEffect, useRef, useState } from "react"

import type { CardsData } from "@/components/story/story-blocks"
import { StoryCardFace } from "@/components/story/story-figure"
import type { Heading } from "@/lib/markdown"

const still = () =>
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches

/** Contents, reading progress and the cards a reader earns by finishing a section. */
export function ReadingGuide({
  headings,
  cards,
}: {
  headings: Heading[]
  cards: CardsData["cards"]
}) {
  const sections = headings.filter((h) => h.level === 2)
  const ids = headings.map((h) => h.id).join("|")
  const bar = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState(-1)
  // Furthest heading reached: scrolling back up never takes a card away.
  const [reached, setReached] = useState(-1)

  useEffect(() => {
    if (!ids) return
    const list = ids.split("|")
    let frame = 0
    const update = () => {
      frame = 0
      const room = document.documentElement.scrollHeight - window.innerHeight
      const done = room > 0 ? Math.min(1, window.scrollY / room) : 0
      if (bar.current) bar.current.style.transform = `scaleX(${done})`
      const line = window.innerHeight * 0.4
      let current = -1
      list.forEach((id, i) => {
        const el = document.getElementById(id)
        if (el && el.getBoundingClientRect().top <= line) current = i
      })
      setActive(current)
      setReached((r) => Math.max(r, current))
    }
    const queue = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    queue()
    window.addEventListener("scroll", queue, { passive: true })
    window.addEventListener("resize", queue)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("scroll", queue)
      window.removeEventListener("resize", queue)
    }
  }, [ids])

  if (sections.length < 3) return null
  const sectionAt = (index: number) =>
    headings.slice(0, index + 1).filter((h) => h.level === 2).length - 1
  const finished = sectionAt(reached)
  const earned = cards.flatMap((card, index) => {
    const section = sections.findIndex((s) => s.text.trim() === card.section)
    return section >= 0 && section < finished ? [index] : []
  })
  const links = (
    <ol>
      {headings.map((h, i) => (
        <li key={h.id} data-level={h.level}>
          <a href={`#${h.id}`} aria-current={i === active ? "true" : undefined}>
            {h.level === 2 && (
              <i>{String(sectionAt(i) + 1).padStart(2, "0")}</i>
            )}
            {h.text}
          </a>
        </li>
      ))}
    </ol>
  )
  return (
    <>
      <div className="readProgress" aria-hidden="true">
        <div ref={bar} />
      </div>
      <details className="tocInline">
        <summary>目录 · {sections.length} 节</summary>
        {links}
      </details>
      <nav className="tocRail" aria-label="本文目录">
        <div className="tocTicks" aria-hidden="true">
          {headings.map((h, i) => (
            <i
              key={h.id}
              data-level={h.level}
              data-past={i <= active}
              data-on={i === active}
            />
          ))}
        </div>
        <div className="tocCard">
          <small>本篇目录 · {sections.length} 节</small>
          {links}
        </div>
      </nav>
      {cards.length > 0 && <Deck cards={cards} earned={earned} />}
    </>
  )
}

/** Bottom-right stack. A newly earned card pops up over the text, then flies into it. */
function Deck({
  cards,
  earned,
}: {
  cards: CardsData["cards"]
  earned: number[]
}) {
  const deck = useRef<HTMLButtonElement>(null)
  const flight = useRef<HTMLDivElement>(null)
  const count = earned.length
  const [landed, setLanded] = useState(0)
  const newest = count > landed ? earned[count - 1] : undefined

  useEffect(() => {
    if (count <= landed) return
    const el = flight.current
    const target = deck.current?.getBoundingClientRect()
    const land = () => setLanded(count)
    if (!el || !target || still() || typeof el.animate !== "function") {
      const frame = requestAnimationFrame(land)
      return () => cancelAnimationFrame(frame)
    }
    const { width, height } = el.getBoundingClientRect()
    const column = el.parentElement?.getBoundingClientRect()
    const x = (column ? column.left + column.width / 2 : innerWidth / 2) - width / 2
    const y = innerHeight * 0.42 - height / 2
    const endX = target.left + target.width / 2 - width / 2
    const endY = target.top + target.height / 2 - height / 2
    const place = (px: number, py: number, scale: number, turn: number) =>
      `translate(${px}px, ${py}px) scale(${scale}) rotate(${turn}deg)`
    const animation = el.animate(
      [
        { opacity: 0, transform: place(x, y + 46, 0.6, -9), easing: "cubic-bezier(.2,1.3,.4,1)" },
        { opacity: 1, transform: place(x, y, 1.12, -3), offset: 0.24 },
        { opacity: 1, transform: place(x, y - 6, 1.12, 1), offset: 0.52, easing: "cubic-bezier(.5,0,.8,.5)" },
        // Halfway point sits above the straight line, so the card travels in an arc.
        { opacity: 1, transform: place(x + (endX - x) * 0.55, y + (endY - y) * 0.22, 1, 9), offset: 0.76, easing: "cubic-bezier(.3,.4,.5,1)" },
        { opacity: 1, transform: place(endX, endY, target.width / width, 0) },
      ],
      { duration: 1700, fill: "both" },
    )
    animation.onfinish = land
    return () => animation.cancel()
  }, [count, landed])

  const shown = earned.slice(0, landed).slice(-3)
  const complete = landed === cards.length
  return (
    <>
      <button
        ref={deck}
        type="button"
        className="cardDeck"
        aria-label={`已收 ${landed} / ${cards.length} 张卡，查看全部`}
        onClick={() =>
          document.querySelector(".story-cards")?.scrollIntoView({
            behavior: still() ? "auto" : "smooth",
            block: "center",
          })
        }
      >
        {shown.length ? (
          shown.map((index, i) => (
            <span
              key={index}
              className="deckCard"
              data-depth={shown.length - 1 - i}
            >
              <StoryCardFace
                card={cards[index]}
                index={index}
                total={cards.length}
              />
            </span>
          ))
        ) : (
          <span className="deckEmpty">
            <b>0 / {cards.length}</b>
            读完一节，收一张卡
          </span>
        )}
        {landed > 0 && (
          <em key={landed}>
            {complete ? "集齐了" : `${landed} / ${cards.length}`}
          </em>
        )}
      </button>
      {newest !== undefined && (
        <div ref={flight} className="cardFlight" aria-hidden="true">
          <StoryCardFace
            card={cards[newest]}
            index={newest}
            total={cards.length}
          />
        </div>
      )}
    </>
  )
}
