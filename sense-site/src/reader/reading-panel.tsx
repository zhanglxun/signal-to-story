import { useEffect, useState } from "react"

import {
  changeReading,
  DEFAULTS,
  fonts,
  lines,
  MAX_SIZE,
  MIN_SIZE,
  papers,
  useReadingSettings,
  widths,
} from "@/features/reading/settings"

export function Choice<K extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: Record<K, string>
  value: K
  onChange: (value: K) => void
}) {
  return (
    <div className="choice" role="group" aria-label={label}>
      {(Object.keys(options) as K[]).map((key) => (
        <button
          key={key}
          type="button"
          aria-pressed={key === value}
          onClick={() => onChange(key)}
        >
          {options[key]}
        </button>
      ))}
    </div>
  )
}

function Switch({
  title,
  hint,
  checked,
  onChange,
}: {
  title: string
  hint: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className="setSwitch"
      onClick={() => onChange(!checked)}
    >
      <span>
        <b>{title}</b>
        <small>{hint}</small>
      </span>
      <i aria-hidden="true" />
    </button>
  )
}

/** Characters on the first full line of the article, as drawn on this screen. */
function measureLine() {
  const paragraph = Array.from(
    document.querySelectorAll<HTMLElement>(
      '[data-testid="markdown-body"] .site-prose > p',
    ),
  ).find((p) => (p.textContent?.length ?? 0) > 60)
  if (!paragraph) return null
  const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  if (typeof range.getBoundingClientRect !== "function") return null
  let top: number | null = null
  let count = 0
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const length = node.textContent?.length ?? 0
    for (let i = 0; i < length; i++) {
      range.setStart(node, i)
      range.setEnd(node, i + 1)
      const box = range.getBoundingClientRect()
      if (!box.height) continue
      top ??= box.bottom
      if (box.top >= top)
        return { count, width: Math.round(paragraph.clientWidth) }
      count++
    }
  }
  return null
}

export function ReadingPanel({
  focus,
  onFocus,
}: {
  focus: boolean
  onFocus: (focus: boolean) => void
}) {
  const s = useReadingSettings()
  const [measure, setMeasure] = useState<ReturnType<typeof measureLine>>(null)
  const size =
    s.size ?? (window.matchMedia("(max-width: 720px)").matches ? 16 : 18)
  useEffect(() => {
    const frame = requestAnimationFrame(() => setMeasure(measureLine()))
    return () => cancelAnimationFrame(frame)
  }, [s.font, s.size, s.width])
  return (
    <div className="readingPanel">
      <div className="setRow">
        <span>字体</span>
        <Choice
          label="字体"
          options={fonts}
          value={s.font}
          onChange={(font) => changeReading({ font })}
        />
      </div>
      <div className="setRow">
        <span>字号</span>
        <div className="choice" role="group" aria-label="字号">
          <button
            type="button"
            aria-label="缩小字号"
            disabled={size <= MIN_SIZE}
            onClick={() => changeReading({ size: size - 1 })}
          >
            A−
          </button>
          <output aria-label="当前字号">{size}</output>
          <button
            type="button"
            aria-label="放大字号"
            disabled={size >= MAX_SIZE}
            onClick={() => changeReading({ size: size + 1 })}
          >
            A+
          </button>
        </div>
      </div>
      <div className="setRow">
        <span>栏宽</span>
        <Choice
          label="栏宽"
          options={widths}
          value={s.width}
          onChange={(width) => changeReading({ width })}
        />
      </div>
      <div className="setRow">
        <span>行距</span>
        <Choice
          label="行距"
          options={lines}
          value={s.line}
          onChange={(line) => changeReading({ line })}
        />
      </div>
      {measure && (
        <p className="setMeasure">
          <b>现在一行 {measure.count} 字</b>
          正文宽 {measure.width}px，30～40 字读起来最省力
        </p>
      )}
      <span className="setLabel">底色</span>
      <div className="papers" role="group" aria-label="底色">
        {(Object.keys(papers) as (keyof typeof papers)[]).map((paper) => (
          <button
            key={paper}
            type="button"
            aria-pressed={s.paper === paper}
            onClick={() => changeReading({ paper })}
          >
            <i data-swatch={paper} aria-hidden="true">
              Aa
            </i>
            {papers[paper]}
          </button>
        ))}
      </div>
      <Switch
        title="晚上自动切夜读"
        hint="19:00–7:00 换成「炭灰」"
        checked={s.autoNight}
        onChange={(autoNight) => changeReading({ autoNight })}
      />
      <Switch
        title="专注阅读"
        hint="收起侧栏和顶栏，只留正文，再点一次退出"
        checked={focus}
        onChange={onFocus}
      />
      <p className="setFoot">
        会记住你的选择，登录后换设备也一样。
        <button
          type="button"
          onClick={() => changeReading({ ...DEFAULTS, answer: s.answer })}
        >
          恢复默认
        </button>
      </p>
    </div>
  )
}
