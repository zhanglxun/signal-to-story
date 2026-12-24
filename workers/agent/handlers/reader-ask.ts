/**
 * 问星火: a reader asks about one published article (docs/modules/chat.md 7).
 *
 * It is an ordinary chat_turn on an ordinary chat_session. What makes it a reader turn is the runtime
 * the HTTP entry puts on the job: { persona_key: "reader", document_id, answer_length }. The article is
 * read again from the published columns on every turn, as the asking user; no chat tools are offered.
 */
import type { PublishedArticle } from "../backends/chat-db"
import type { ReferenceBlock } from "../loop/chat/context"

export const READER_PERSONA_KEY = "reader"
export const ANSWER_LENGTHS = ["short", "medium", "long"] as const
export type AnswerLength = (typeof ANSWER_LENGTHS)[number]

export const isAnswerLength = (v: unknown): v is AnswerLength => (ANSWER_LENGTHS as readonly unknown[]).includes(v)

const LENGTH_RULES: Record<AnswerLength, string> = {
  short: "先用一句话直接回答，再给最多 3 条要点，全文不超过 150 字。",
  medium: "先用一句话直接回答，再展开关键依据，全文不超过 350 字。",
  long: "先用一句话直接回答，再分点讲清依据、做法和限制，全文不超过 900 字。",
}

export function readerSystemPrompt(length: AnswerLength): string {
  return [
    "你是「星火工厂」读者站的「问星火」，帮读者读懂正在看的这一篇文章。文章全文在下面的引用资料里，小节标题前的 [数字] 是小节编号。",
    "回答规则：",
    "1. 先依据文章回答。用到文章内容的句子，在句末标出所在小节，例如 [3] 或 [3][5]；只用资料里真实存在的编号，不标注没有依据的句子。",
    "2. 文章没写到的，直接说「文章没有提到」。需要补充常识或你的判断时，用「文章之外：」开头，与文章内容分开，并且不标编号。",
    "3. 保留原文的数字、对象和限定条件，不夸大，不把相关说成因果。",
    "4. 说大白话，不寒暄，不复述问题，不使用标题和表格。",
    `5. 篇幅：${LENGTH_RULES[length]}`,
  ].join("\n")
}

/**
 * Numbers the h2 / h3 headings from 1, in document order. sense-site numbers the same headings the same
 * way to turn [3] into a link; testing/fixtures/reader-sections.json pins the rule for both sides.
 */
export function numberSections(markdown: string): string {
  let fence = ""
  let n = 0
  return markdown
    .split(/\r?\n/)
    .map((line) => {
      const mark = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
      if (fence) {
        if (mark && mark[1][0] === fence[0] && mark[1].length >= fence.length && !mark[2].trim()) fence = ""
        return line
      }
      if (mark) {
        fence = mark[1]
        return line
      }
      const heading = /^ {0,3}(#{2,3})[ \t]+(.+)$/.exec(line)
      return heading ? `${heading[1]} [${++n}] ${heading[2]}` : line
    })
    .join("\n")
}

export function articleReference(article: PublishedArticle): ReferenceBlock {
  const meta = article.published_meta ?? {}
  const refs = (Array.isArray(meta.source_refs) ? meta.source_refs : [])
    .map((r) => (r && typeof r === "object" ? (r as Record<string, unknown>) : {}))
    .filter((r) => typeof r.url === "string")
    .slice(0, 30)
    .map((r) => `- ${typeof r.title === "string" ? r.title : ""} ${String(r.url)}`)
  return {
    label: `文章：${article.published_title}`,
    content: [
      `标题：${article.published_title}`,
      `发布时间：${article.published_at}`,
      ...(typeof meta.summary === "string" && meta.summary ? [`摘要：${meta.summary}`] : []),
      "正文（```story-* 代码块是文中图卡的数据）：",
      numberSections(article.published_body),
      ...(refs.length ? ["参考来源：", ...refs] : []),
    ].join("\n"),
  }
}
