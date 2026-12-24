import { ArrowUp, Square, X } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import { Link, useLocation } from "react-router"

import { linkSections } from "@/features/ask/sections"
import { useAsk } from "@/features/ask/use-ask"
import type { useNotes } from "@/features/ask/notes"
import {
  answerLengths,
  changeReading,
  useReadingSettings,
} from "@/features/reading/settings"
import { renderMarkdown, type Heading } from "@/lib/markdown"
import { Choice } from "./reading-panel"

export type PanelTab = "ask" | "notes"
const SUGGESTIONS = [
  "用三句话说清这篇讲了什么",
  "这对我有什么用？",
  "有哪些限制和反方意见？",
]

function Answer({ text, headings }: { text: string; headings: Heading[] }) {
  const html = useMemo(
    () => renderMarkdown(linkSections(text, headings)).html,
    [text, headings],
  )
  return (
    <div
      className="askAnswer site-prose"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}

const quoted = (content: string) => {
  const match = /^> ([^\n]+)\n\n([\s\S]+)$/.exec(content)
  return match ? { quote: match[1], text: match[2] } : { quote: "", text: content }
}

function Question({ content }: { content: string }) {
  const { quote, text } = quoted(content)
  return (
    <div className="askQuestion">
      <i aria-hidden="true">问</i>
      <div>
        {quote && <blockquote>{quote}</blockquote>}
        <p>{text}</p>
      </div>
    </div>
  )
}

export function AskPanel({
  tab,
  onTab,
  onClose,
  documentId,
  headings,
  notes,
  quote,
  onQuote,
}: {
  tab: PanelTab
  onTab: (tab: PanelTab) => void
  onClose: () => void
  documentId: string
  headings: Heading[]
  notes: ReturnType<typeof useNotes>
  quote: string
  onQuote: (quote: string) => void
}) {
  const conversation = useAsk(documentId, true)
  const { messages, live, notice } = conversation
  const { answer: length } = useReadingSettings()
  const [draft, setDraft] = useState("")
  const [note, setNote] = useState("")
  const [saved, setSaved] = useState("")
  const loc = useLocation()
  const input = useRef<HTMLTextAreaElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const stick = useRef(true)

  useEffect(() => {
    if (tab === "ask") input.current?.focus({ preventScroll: true })
  }, [tab, quote])
  useEffect(() => {
    const el = list.current
    if (el && tab === "ask" && stick.current) el.scrollTop = el.scrollHeight
  }, [messages, live, notice, tab])

  async function send(text: string) {
    const question = text.trim()
    if (!question || live) return
    stick.current = true
    const content = quote ? `> ${quote}\n\n${question}` : question
    if (await conversation.ask(content, length)) {
      setDraft((now) => (now.trim() === question ? "" : now))
      onQuote("")
    }
  }

  return (
    <aside className="askPanel" aria-label="问星火与阅读笔记">
      <header>
        <button
          type="button"
          aria-pressed={tab === "ask"}
          onClick={() => onTab("ask")}
        >
          ✦ 问星火
        </button>
        <button
          type="button"
          aria-pressed={tab === "notes"}
          onClick={() => onTab("notes")}
        >
          阅读笔记{notes.notes.length > 0 && ` ${notes.notes.length}`}
        </button>
        <button
          type="button"
          className="askClose"
          aria-label="关闭"
          onClick={onClose}
        >
          <X />
        </button>
      </header>
      {tab === "ask" ? (
        <>
          <div
            className="askList"
            ref={list}
            onScroll={(e) => {
              const el = e.currentTarget
              stick.current =
                el.scrollHeight - el.scrollTop - el.clientHeight < 60
            }}
          >
            <p className="askHint">
              在正文里<b>选中一句话</b>，可以就着这句问；也可以直接问整篇。
            </p>
            <div className="askChips">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  disabled={Boolean(live)}
                  onClick={() => void send(s)}
                >
                  {s}
                </button>
              ))}
            </div>
            {conversation.isLoading && (
              <p className="askHint">正在读取之前的问答…</p>
            )}
            {messages.map((m) =>
              m.role === "user" ? (
                <Question key={m.id} content={m.content} />
              ) : (
                <div key={m.id}>
                  <Answer text={m.content} headings={headings} />
                  {m.status === "cancelled" && (
                    <p className="askHint">已停止</p>
                  )}
                  {m.status === "error" && (
                    <p className="askHint">这次没有答完</p>
                  )}
                  {m.content && (
                    <div className="askActions">
                      <button
                        type="button"
                        disabled={saved === m.id}
                        onClick={() => {
                          notes.add({ text: m.content })
                          setSaved(m.id)
                        }}
                      >
                        {saved === m.id ? "已保存" : "保存到笔记"}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void navigator.clipboard?.writeText(m.content)
                        }
                      >
                        复制
                      </button>
                    </div>
                  )}
                </div>
              ),
            )}
            {live && (
              <>
                <Question content={live.question} />
                {live.answer ? (
                  <Answer text={live.answer} headings={headings} />
                ) : (
                  <p className="askHint askThinking">正在读这篇文章…</p>
                )}
              </>
            )}
            {notice && (
              <p className="askNotice" role="alert">
                {notice.text}{" "}
                {notice.code === "login" && (
                  <Link
                    to={`/account?redirect=${encodeURIComponent(loc.pathname)}`}
                  >
                    去登录
                  </Link>
                )}
              </p>
            )}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void send(draft)
            }}
          >
            {quote && (
              <div className="askQuote">
                <span>{quote}</span>
                <button
                  type="button"
                  aria-label="不引用这句话"
                  onClick={() => onQuote("")}
                >
                  <X />
                </button>
              </div>
            )}
            <div className="askInput">
              <textarea
                ref={input}
                rows={1}
                maxLength={2000}
                aria-label="问题"
                placeholder={quote ? "这句话，想问什么？" : "关于这篇，想问什么？"}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault()
                    void send(draft)
                  }
                }}
              />
              {live ? (
                <button
                  type="button"
                  aria-label="停止回答"
                  onClick={conversation.stop}
                >
                  <Square />
                </button>
              ) : (
                <button aria-label="发送" disabled={!draft.trim()}>
                  <ArrowUp />
                </button>
              )}
            </div>
            <div className="setRow">
              <small>AI 回答可能有误，以原文为准</small>
              <Choice
                label="回答长度"
                options={answerLengths}
                value={length}
                onChange={(answer) => changeReading({ answer })}
              />
            </div>
          </form>
        </>
      ) : (
        <>
          <div className="askList">
            {!notes.notes.length && (
              <p className="askHint">
                还没有笔记。选中正文点“记笔记”，或把回答保存下来。笔记只存在当前浏览器。
              </p>
            )}
            {notes.notes.map((n) => (
              <div key={n.id} className="note">
                {n.quote && <blockquote>{n.quote}</blockquote>}
                <textarea
                  aria-label="笔记内容"
                  placeholder="写点想法…"
                  rows={Math.min(8, Math.max(2, Math.ceil(n.text.length / 22)))}
                  value={n.text}
                  onChange={(e) => notes.edit(n.id, e.target.value)}
                />
                <div className="askActions">
                  <button
                    type="button"
                    onClick={() =>
                      void navigator.clipboard?.writeText(
                        [n.quote && `> ${n.quote}`, n.text]
                          .filter(Boolean)
                          .join("\n\n"),
                      )
                    }
                  >
                    复制
                  </button>
                  <button type="button" onClick={() => notes.remove(n.id)}>
                    删除
                  </button>
                </div>
              </div>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (!note.trim()) return
              notes.add({ text: note.trim() })
              setNote("")
            }}
          >
            <div className="askInput">
              <textarea
                rows={1}
                maxLength={2000}
                aria-label="新笔记"
                placeholder="记一条笔记"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
              <button aria-label="保存笔记" disabled={!note.trim()}>
                <ArrowUp />
              </button>
            </div>
          </form>
        </>
      )}
    </aside>
  )
}
