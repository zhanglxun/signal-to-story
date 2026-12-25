import { type CSSProperties, type ReactNode, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react"

import {
  parseStoryBlock,
  type BarsData,
  type CardsData,
  type CompareData,
  type FunnelData,
  type PromptData,
  type RouteData,
  type SceneData,
  type SceneNode,
  type StepsData,
  type SwitchesData,
} from "./story-blocks"
import "./story.css"

const calm = () =>
  typeof window === "undefined" ||
  !("IntersectionObserver" in window) ||
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches

/** True once the element has scrolled into view; immediately true when motion is unwanted. */
function useSeen<T extends Element>() {
  const ref = useRef<T>(null)
  const [seen, setSeen] = useState(calm)
  useEffect(() => {
    const el = ref.current
    if (seen || !el) return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setSeen(true)
          io.disconnect()
        }
      },
      { rootMargin: "0px 0px -18% 0px" }
    )
    io.observe(el)
    return () => io.disconnect()
  }, [seen])
  return [ref, seen] as const
}

const at = (i: number) => ({ "--i": i }) as CSSProperties
const format = (n: number) => n.toLocaleString("zh-CN")

function Frame({
  data,
  kind,
  children,
}: {
  data: { title: string; note?: string; source?: string }
  kind: string
  children: ReactNode
}) {
  const [ref, seen] = useSeen<HTMLElement>()
  const id = useId()
  return (
    <figure ref={ref} className={`story-fig story-${kind}`} data-seen={seen} aria-labelledby={id}>
      <div className="story-head">
        <p className="story-title" id={id}>
          {data.title}
        </p>
        {data.note && <p className="story-note">{data.note}</p>}
      </div>
      {children}
      {data.source && <figcaption className="story-source">{data.source}</figcaption>}
    </figure>
  )
}

function Compare({ data }: { data: CompareData }) {
  return (
    <Frame data={data} kind="compare">
      <ul>
        {data.rows.map((r, i) => (
          <li key={r.label} data-key={r.key} style={at(i)}>
            <b>{r.label}</b>
            <p className="was">
              <i>{data.left}</i>
              <span>{r.left}</span>
            </p>
            <p className="now">
              <i>{data.right}</i>
              <span>{r.right}</span>
            </p>
          </li>
        ))}
      </ul>
    </Frame>
  )
}

function Bars({ data }: { data: BarsData }) {
  return (
    <Frame data={data} kind="bars">
      {data.groups.map((g, gi) => (
        <div key={gi} className="story-group">
          {g.title && <p className="story-sub">{g.title}</p>}
          {g.bars.map((b, i) => (
            <div key={b.label} className="story-bar" data-tone={b.tone ?? "plain"}>
              <p>
                <span>
                  {b.label}
                  {b.sub && <small>{b.sub}</small>}
                </span>
                <strong>
                  {format(b.value)}
                  {data.unit}
                </strong>
              </p>
              <div>
                <i style={{ ...at(gi * 2 + i), "--w": `${(b.value / data.max) * 100}%` } as CSSProperties} />
              </div>
            </div>
          ))}
        </div>
      ))}
    </Frame>
  )
}

const MAX_DOTS = 1200

function Funnel({ data }: { data: FunnelData }) {
  const [ref, seen] = useSeen<HTMLDivElement>()
  const last = data.steps.length - 1
  const [step, setStep] = useState(() => (calm() ? last : 0))
  const [playing, setPlaying] = useState(() => !calm())
  useEffect(() => {
    if (!seen || !playing) return
    const timer = setTimeout(
      () => (step < last ? setStep(step + 1) : setPlaying(false)),
      step === 0 ? 900 : 1500
    )
    return () => clearTimeout(timer)
  }, [seen, playing, step, last])

  const total = data.steps[0].value
  const scale = Math.min(1, MAX_DOTS / Math.max(total, 1))
  const count = Math.round(total * scale)
  const cols = Math.max(1, Math.round(Math.sqrt(count * 2)))
  // Fixed shuffle: the survivors are scattered, and the same ones survive on every replay.
  const rank = useMemo(() => {
    const order = Array.from({ length: count }, (_, i) => i)
    let seed = 7
    for (let i = count - 1; i > 0; i--) {
      seed = (seed * 48271) % 2147483647
      const j = seed % (i + 1)
      ;[order[i], order[j]] = [order[j], order[i]]
    }
    return order
  }, [count])
  const current = data.steps[step]
  const alive = current.value > 0 ? Math.max(1, Math.round(current.value * scale)) : 0

  return (
    <Frame data={data} kind="funnel">
      <div ref={ref} className="story-dots" data-few={current.value <= total * 0.05}>
        <svg viewBox={`0 0 ${cols * 10} ${Math.ceil(count / cols) * 10}`} aria-hidden="true">
          {rank.map((r, i) => (
            <circle
              key={i}
              cx={(i % cols) * 10 + 5}
              cy={Math.floor(i / cols) * 10 + 5}
              r={3.4}
              data-off={r >= alive}
              style={{ transitionDelay: `${(r * 37) % 600}ms` }}
            />
          ))}
        </svg>
        <p aria-live="off">
          <strong>{format(current.value)}</strong>
          <span>{current.label}</span>
        </p>
      </div>
      <ol>
        {data.steps.map((s, i) => (
          <li key={s.label}>
            <button
              type="button"
              aria-pressed={i === step}
              data-past={i <= step}
              onClick={() => {
                setPlaying(false)
                setStep(i)
              }}
            >
              <strong>{format(s.value)}</strong>
              <span>{s.label}</span>
              {s.lost && <em>{s.lost}</em>}
            </button>
          </li>
        ))}
      </ol>
      <button
        type="button"
        className="story-action"
        disabled={playing}
        onClick={() => {
          setStep(0)
          setPlaying(true)
        }}
      >
        {playing ? "正在播放" : "再看一遍"}
      </button>
    </Frame>
  )
}

function Steps({ data }: { data: StepsData }) {
  return (
    <Frame data={data} kind="steps">
      <ol>
        {data.steps.map((s, i) => (
          <li key={i} style={at(i)} data-tone={s.tone ?? "plain"}>
            <b>{s.title}</b>
            <p>{s.text}</p>
            {s.result && <p className="result">{s.result}</p>}
          </li>
        ))}
      </ol>
    </Frame>
  )
}

function useCounter(target: number) {
  const [shown, setShown] = useState(target)
  const from = useRef(target)
  useEffect(() => {
    const start = from.current
    if (start === target) return
    const began = performance.now()
    const duration = calm() ? 0 : 450
    let frame = requestAnimationFrame(function tick(now) {
      const p = duration ? Math.min(1, Math.max(0, now - began) / duration) : 1
      from.current = Math.round(start + (target - start) * (1 - (1 - p) ** 3))
      setShown(from.current)
      if (p < 1) frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [target])
  return shown
}

function Switches({ data }: { data: SwitchesData }) {
  const [picked, setPicked] = useState<number[]>(() => data.items.map(() => 0))
  const total = data.items.reduce((sum, item, i) => sum + item.choices[picked[i]].delta, data.base)
  const shown = useCounter(total)
  const diff = total - data.base
  const percent = data.base ? (diff / data.base) * 100 : 0
  return (
    <Frame data={data} kind="switches">
      <div className="story-total">
        <p>{data.total}</p>
        <strong aria-hidden="true">
          {format(shown)}
          <small>{data.unit}</small>
        </strong>
        <span role="status">
          {diff === 0
            ? "这是开头给出的数字"
            : `比开头的数字${diff > 0 ? "多" : "少"} ${format(Math.abs(diff))}${data.unit ?? ""}（${Math.abs(percent).toFixed(1)}%）`}
        </span>
      </div>
      {data.items.map((item, i) => (
        <div key={item.label} className="story-switch" role="group" aria-label={item.label}>
          <span>{item.label}</span>
          <div>
            {item.choices.map((c, ci) => (
              <button
                key={c.label}
                type="button"
                aria-pressed={picked[i] === ci}
                onClick={() => setPicked(picked.map((p, pi) => (pi === i ? ci : p)))}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>
      ))}
      <button
        type="button"
        className="story-action"
        disabled={picked.every((p) => p === 0)}
        onClick={() => setPicked(data.items.map(() => 0))}
      >
        恢复开头的选择
      </button>
    </Frame>
  )
}

function Route({ data }: { data: RouteData }) {
  const [picked, setPicked] = useState(0)
  const current = data.cases[picked]
  return (
    <Frame data={data} kind="route">
      <div className="story-chips" role="group" aria-label={data.title}>
        {data.cases.map((c, i) => (
          <button key={c.label} type="button" aria-pressed={i === picked} onClick={() => setPicked(i)}>
            {c.label}
          </button>
        ))}
      </div>
      <ul className="story-lanes">
        {data.lanes.map((l, i) => (
          <li key={l.name} data-on={i === current.lane}>
            <b>{l.name}</b>
            <span>{l.text}</span>
          </li>
        ))}
      </ul>
      <p className="story-why" role="status">
        <b>
          {current.label} → {data.lanes[current.lane].name}
        </b>
        {current.why}
      </p>
    </Frame>
  )
}

function Prompt({ data }: { data: PromptData }) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle")
  return (
    <Frame data={data} kind="prompt">
      <pre>{data.text}</pre>
      <button
        type="button"
        className="story-action"
        onClick={() =>
          void Promise.resolve()
            .then(() => navigator.clipboard.writeText(data.text))
            .then(
              () => setState("done"),
              () => setState("failed")
            )
        }
      >
        {state === "done" ? "已复制" : state === "failed" ? "复制失败，请手动选中" : "复制这段话"}
      </button>
    </Frame>
  )
}

/** Front of a takeaway card: one of five scenes in the site's sunset palette. */
export function StoryCardFace({ card, index, total }: { card: CardsData["cards"][number]; index: number; total: number }) {
  return (
    <span className="story-face" data-hue={index % 5}>
      <small>
        {index + 1} / {total} · {card.tag}
      </small>
      <b>{card.front}</b>
      <svg viewBox="0 0 240 70" preserveAspectRatio="none" aria-hidden="true">
        <path className="far" d="M0 44 26 30 48 38 82 12 112 34 138 24 170 42 204 20 240 36V70H0Z" />
        <path className="near" d="M0 60 34 48 70 58 108 42 150 57 190 46 240 60V70H0Z" />
      </svg>
    </span>
  )
}

function Cards({ data }: { data: CardsData }) {
  const [flipped, setFlipped] = useState<number[]>([])
  return (
    <Frame data={data} kind="cards">
      <ul>
        {data.cards.map((c, i) => {
          const open = flipped.includes(i)
          return (
            <li key={c.section + i} style={at(i)}>
              <button
                type="button"
                data-hue={i % 5}
                aria-pressed={open}
                onClick={() => setFlipped(open ? flipped.filter((f) => f !== i) : [...flipped, i])}
              >
                <span className="front" aria-hidden={open}>
                  <StoryCardFace card={c} index={i} total={data.cards.length} />
                  <em>点一下，看怎么用</em>
                </span>
                <span className="back" aria-hidden={!open}>
                  <small>怎么用</small>
                  <span>{c.back}</span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </Frame>
  )
}

type Of<T extends SceneNode["t"]> = Extract<SceneNode, { t: T }>
const toneOf = (tone?: string) => ({ "data-tone": tone ?? "plain" })

function SceneLine({ node }: { node: Of<"line"> }) {
  const top = Math.max(...node.series.flatMap((s) => s.values)) || 1
  const x = (i: number) => (i / (node.xs.length - 1)) * 100
  const y = (v: number) => 100 - (v / top) * 100
  return (
    <div className="sc-line">
      <ul>
        {node.series.map((s) => (
          <li key={s.name} {...toneOf(s.tone)}>
            {s.name}
            <strong>
              {format(s.values[0])} → {format(s.values[s.values.length - 1])}
              {node.unit}
            </strong>
          </li>
        ))}
      </ul>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {node.series.map((s) => (
          <polyline
            key={s.name}
            {...toneOf(s.tone)}
            pathLength={1}
            points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(" ")}
          />
        ))}
      </svg>
      <p>
        <span>{node.xs[0]}</span>
        <span>{node.xs[node.xs.length - 1]}</span>
      </p>
    </div>
  )
}

/** Nodes sit on a grid; the arrows are measured, so they survive any width and font size. */
function SceneGraph({ node }: { node: Of<"graph"> }) {
  const box = useRef<HTMLDivElement>(null)
  const id = useId()
  const [lines, setLines] = useState<{ d: string; x: number; y: number; text?: string }[]>([])
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => {
      const rect = (name: string) => {
        const n = el.querySelector<HTMLElement>(`[data-node="${CSS.escape(name)}"]`)!
        return { x: n.offsetLeft + n.offsetWidth / 2, y: n.offsetTop + n.offsetHeight / 2, w: n.offsetWidth / 2 + 5, h: n.offsetHeight / 2 + 5 }
      }
      setLines(
        node.edges.map((e) => {
          const [a, b] = [rect(e.from), rect(e.to)]
          // A pair of opposite arrows runs side by side.
          const twin = node.edges.some((o) => o.from === e.to && o.to === e.from)
          const [dx, dy] = [b.x - a.x, b.y - a.y]
          const len = Math.hypot(dx, dy) || 1
          const [ox, oy] = twin ? [(-dy / len) * 9, (dx / len) * 9] : [0, 0]
          const cut = (r: { w: number; h: number }) =>
            Math.min(dx ? r.w / Math.abs(dx) : Infinity, dy ? r.h / Math.abs(dy) : Infinity)
          const p = (t: number) => [a.x + ox + dx * t, a.y + oy + dy * t]
          const [from, to] = [p(cut(a)), p(1 - cut(b))]
          // On a flat, short arrow the label would cover the arrow, so it moves beside it.
          const lift = Math.abs(dy) < Math.abs(dx) * 0.3 ? (oy > 0 ? 13 : -13) : 0
          return { d: `M${from}L${to}`, x: (from[0] + to[0]) / 2, y: (from[1] + to[1]) / 2 + lift, text: e.text }
        })
      )
    }
    measure()
    if (!("ResizeObserver" in window)) return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [node])
  return (
    <div
      ref={box}
      className="sc-graph"
      style={{ gridTemplateColumns: `repeat(${Math.max(...node.nodes.map((n) => n.col))}, minmax(0, 1fr))` }}
    >
      <svg aria-hidden="true">
        <marker id={id} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0 8 4 0 8z" />
        </marker>
        {lines.map((l, i) => (
          <path key={i} className="edge" d={l.d} markerEnd={`url(#${CSS.escape(id)})`} />
        ))}
      </svg>
      {node.nodes.map((n) => (
        <div key={n.id} data-node={n.id} {...toneOf(n.tone)} style={{ gridColumn: n.col, gridRow: n.row }}>
          {n.text}
        </div>
      ))}
      {lines.map((l, i) => l.text && (
        <small key={i} style={{ left: l.x, top: l.y }}>
          {l.text}
        </small>
      ))}
    </div>
  )
}

function SceneTabs({ node }: { node: Of<"tabs"> }) {
  const [ref, seen] = useSeen<HTMLDivElement>()
  const [open, setOpen] = useState(0)
  const [playing, setPlaying] = useState(() => !!node.play && !calm())
  const last = node.tabs.length - 1
  useEffect(() => {
    if (!seen || !playing) return
    const timer = setTimeout(() => (open < last ? setOpen(open + 1) : setPlaying(false)), 2600)
    return () => clearTimeout(timer)
  }, [seen, playing, open, last])
  return (
    <div ref={ref} className="sc-tabs">
      <div className="story-chips" role="group">
        {node.tabs.map((t, i) => (
          <button
            key={t.label}
            type="button"
            aria-pressed={i === open}
            onClick={() => {
              setPlaying(false)
              setOpen(i)
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div key={open} className="sc-view" aria-live={playing ? "off" : "polite"}>
        <Scene node={node.tabs[open].view} />
      </div>
    </div>
  )
}

function SceneGuess({ node }: { node: Of<"guess"> }) {
  const [picked, setPicked] = useState<number>()
  return (
    <div className="sc-guess">
      <p className="sc-text" data-big="true">
        {node.ask}
      </p>
      <div className="story-chips" role="group" aria-label={node.ask}>
        {node.options.map((o, i) => (
          <button
            key={o}
            type="button"
            aria-pressed={i === picked}
            data-right={picked !== undefined && i === node.answer}
            onClick={() => setPicked(i)}
          >
            {o}
          </button>
        ))}
      </div>
      <div role="status">
        {picked !== undefined && (
          <div className="sc-view">
            <p className="sc-text">
              <b>{picked === node.answer ? "猜对了" : `答案是「${node.options[node.answer]}」`}</b>
            </p>
            <Scene node={node.view} />
          </div>
        )}
      </div>
    </div>
  )
}

function Scene({ node }: { node: SceneNode }): ReactNode {
  switch (node.t) {
    case "text":
      return (
        <p className="sc-text" data-big={node.big} {...toneOf(node.tone)}>
          {node.text}
        </p>
      )
    case "stat":
      return (
        <p className="sc-stat" {...toneOf(node.tone)}>
          <strong>{node.value}</strong>
          <span>{node.label}</span>
        </p>
      )
    case "say":
      return (
        <div className="sc-say" data-right={node.right} {...toneOf(node.tone)}>
          <small>{node.who}</small>
          <p>{node.text}</p>
        </div>
      )
    case "code":
      return <pre className="sc-code">{node.text}</pre>
    case "box":
      return (
        <div className="sc-box" {...toneOf(node.tone)}>
          {node.title && <p className="story-sub">{node.title}</p>}
          {node.items.map((n, i) => (
            <Scene key={i} node={n} />
          ))}
        </div>
      )
    case "stack":
    case "row":
      return (
        <div className={`sc-${node.t}`} data-stats={node.items.every((n) => n.t === "stat")}>
          {node.items.map((n, i) => (
            <Scene key={i} node={n} />
          ))}
        </div>
      )
    case "flow":
      return (
        <div className="sc-flow" data-down={node.down || node.items.length > 4}>
          <ol>
            {node.items.map((p, i) => (
              <li key={i} {...toneOf(p.tone)}>
                <b>{p.title}</b>
                {p.text && <span>{p.text}</span>}
              </li>
            ))}
          </ol>
          {node.loop && <p>↺ {node.loop}</p>}
        </div>
      )
    case "layers":
      return (
        <ol className="sc-layers">
          {node.items.map((p, i) => (
            <li
              key={i}
              {...toneOf(p.tone)}
              data-under={node.hidden && i >= node.hidden.after}
              style={
                node.shape === "pyramid" ? { width: `${46 + (54 * i) / (node.items.length - 1)}%` } : undefined
              }
            >
              {node.hidden?.after === i && <em>{node.hidden.label}</em>}
              <b>{p.title}</b>
              {p.text && <span>{p.text}</span>}
            </li>
          ))}
        </ol>
      )
    case "matrix":
      return (
        <table className="sc-matrix">
          <thead>
            <tr>
              <td />
              {node.cols.map((c) => (
                <th key={c} scope="col">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {node.rows.map((r) => (
              <tr key={r.label}>
                <th scope="row">{r.label}</th>
                {r.cells.map((c, i) => (
                  <td key={i} data-col={node.cols[i]} {...toneOf(c.tone)}>
                    {c.text}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )
    case "timeline": {
      const span = node.items[node.items.length - 1].at - node.items[0].at || 1
      return (
        <ol className="sc-timeline">
          {node.items.map((x, i) => (
            // The gap above an entry is proportional to the time that passed.
            <li
              key={i}
              {...toneOf(x.tone)}
              style={{ paddingTop: i ? 12 + ((x.at - node.items[i - 1].at) / span) * 150 : 0 }}
            >
              <b>{x.when}</b>
              <span>{x.text}</span>
            </li>
          ))}
        </ol>
      )
    }
    case "dots":
      return (
        <div className="sc-dots" {...toneOf(node.tone)}>
          <div aria-hidden="true">
            {Array.from({ length: node.total }, (_, i) => (
              <i key={i} data-on={i < node.on} />
            ))}
          </div>
          <p>
            <strong>
              {node.on} / {node.total}
            </strong>
            {node.label}
          </p>
        </div>
      )
    case "split":
      return (
        <div className="sc-split">
          {node.rows.map((r) => (
            <div key={r.label}>
              <p>{r.label}</p>
              <div>
                {r.parts.map((p) => (
                  <i key={p.label} {...toneOf(p.tone)} style={{ flexGrow: p.value }} />
                ))}
              </div>
              <ul>
                {r.parts.map((p) => (
                  <li key={p.label} {...toneOf(p.tone)}>
                    {p.label}
                    <strong>
                      {format(p.value)}
                      {node.unit}
                    </strong>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )
    case "line":
      return <SceneLine node={node} />
    case "plane":
      return (
        <div className="sc-plane">
          <p>↑ {node.y[1]}</p>
          <div>
            {node.points.map((p) => (
              <span key={p.label} {...toneOf(p.tone)} data-flip={p.x > 60} style={{ left: `${p.x}%`, bottom: `${p.y}%` }}>
                {p.label}
              </span>
            ))}
          </div>
          <p>
            <span>
              ← {node.x[0]} · ↓ {node.y[0]}
            </span>
            <span>{node.x[1]} →</span>
          </p>
        </div>
      )
    case "graph":
      return <SceneGraph node={node} />
    case "tabs":
      return <SceneTabs node={node} />
    case "guess":
      return <SceneGuess node={node} />
  }
}

function SceneFigure({ data }: { data: SceneData }) {
  return (
    <Frame data={data} kind="scene">
      <Scene node={data.view} />
    </Frame>
  )
}

/** Draws one story fence. Readers never see broken data; editors get the reason via showErrors. */
export function StoryFigure({ info, raw, showErrors }: { info: string; raw: string; showErrors?: boolean }) {
  const block = useMemo(() => parseStoryBlock(info, raw), [info, raw])
  if ("error" in block)
    return showErrors ? (
      <p role="alert" className="story-error">
        {block.error}。读者站不会显示这张图卡。
      </p>
    ) : null
  switch (block.kind) {
    case "scene":
      return <SceneFigure key={raw} data={block.data} />
    case "compare":
      return <Compare data={block.data} />
    case "bars":
      return <Bars data={block.data} />
    case "funnel":
      return <Funnel key={raw} data={block.data} />
    case "steps":
      return <Steps data={block.data} />
    case "switches":
      return <Switches key={raw} data={block.data} />
    case "route":
      return <Route key={raw} data={block.data} />
    case "prompt":
      return <Prompt data={block.data} />
    case "cards":
      return <Cards key={raw} data={block.data} />
  }
}
