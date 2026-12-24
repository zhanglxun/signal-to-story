import type { AnswerLength } from "@/features/reading/settings"
import { siteEnv } from "@/lib/env"
import { getReaderAuthSupabase } from "@/lib/supabase"

/**
 * 问星火. Conversations live in the same chat_sessions / chat_messages as the back office chat and the
 * same Agent node answers them. This file only reads the reader's own rows (RLS) and calls the node;
 * who may ask is decided by the node (docs/modules/chat.md 7).
 */
export type AskMessage = {
  id: string
  role: "user" | "assistant"
  content: string
  status: "completed" | "cancelled" | "error"
}
export type AskHistory = { sessionId: string | null; messages: AskMessage[] }
export type AskCode = "denied" | "login" | "error"

export class AskError extends Error {
  readonly code: AskCode
  constructor(code: AskCode, message: string) {
    super(message)
    this.name = "AskError"
    this.code = code
  }
}

export type AskRequest = {
  documentId: string
  sessionId: string | null
  content: string
  length: AnswerLength
  signal: AbortSignal
  /** The node accepted and saved the question. */
  onStart: (jobId: string, sessionId: string) => void
  onText: (delta: string) => void
}

export interface AskService {
  /** For the message shown before asking; the node checks again. */
  canAsk(userId: string): Promise<boolean>
  history(userId: string, documentId: string): Promise<AskHistory>
  ask(request: AskRequest): Promise<{
    messageId: string
    status: AskMessage["status"]
    error?: string
  }>
  cancel(jobId: string): Promise<void>
}

export const DENIED = "暂时没有权限。问星火目前只对管理员开放。"
const LOGIN = "登录已失效，请重新登录。"
const NO_NODE = "连接不上回答问题的服务，请稍后再试。"

function reader() {
  const client = getReaderAuthSupabase()
  if (!client) throw new AskError("error", "当前环境没有接入问答。")
  return client
}

type Row = Record<string, unknown>
const text = (v: unknown) => (typeof v === "string" ? v : "")

async function findNode() {
  const { data, error } = await reader()
    .from("runner_nodes")
    .select("capabilities,last_seen_at")
    .eq("organization_id", siteEnv.organizationId)
    .is("revoked_at", null)
    .order("last_seen_at", { ascending: false, nullsFirst: false })
  if (error) throw new AskError("error", NO_NODE)
  for (const row of (data ?? []) as Row[]) {
    const c = (row.capabilities ?? {}) as Row
    const url = text(c.http_endpoint_hint).replace(/\/+$/, "")
    if (c.supports_http_sse === true && /^https?:\/\//.test(url)) return url
  }
  throw new AskError("error", NO_NODE)
}

async function refusal(response: Response) {
  const body = (await response.json().catch(() => null)) as Row | null
  const message = text(body?.message)
  if (response.status === 401) return new AskError("login", LOGIN)
  if (response.status === 403) return new AskError("denied", DENIED)
  if (response.status === 409)
    return new AskError("error", "上一条回答还在收尾，请过一会儿再问。")
  if (response.status === 404 && message === "接口不存在")
    return new AskError("error", "回答问题的服务还是旧版本，需要重启后才能用。")
  return new AskError("error", message || NO_NODE)
}

/** `event:` / `data:` blocks separated by a blank line; comments are keep-alives. */
export async function* readEvents(stream: ReadableStream<Uint8Array>) {
  const source = stream.getReader()
  const decoder = new TextDecoder()
  let buffer = ""
  for (;;) {
    const { value, done } = await source.read()
    if (done) return
    buffer += decoder.decode(value, { stream: true })
    const blocks = buffer.split("\n\n")
    buffer = blocks.pop() ?? ""
    for (const block of blocks) {
      const type = /^event: (.+)$/m.exec(block)?.[1]
      const data = /^data: (.*)$/m.exec(block)?.[1]
      if (type && data) yield { type, data: JSON.parse(data) as Row }
    }
  }
}

export const supabaseAskService: AskService = {
  async canAsk(userId) {
    const { data, error } = await reader()
      .from("organization_members")
      .select("role")
      .eq("organization_id", siteEnv.organizationId)
      .eq("user_id", userId)
      .maybeSingle()
    if (error) throw new AskError("error", NO_NODE)
    return data?.role === "owner" || data?.role === "admin"
  },

  async history(userId, documentId) {
    const { data: session, error } = await reader()
      .from("chat_sessions")
      .select("id")
      .eq("organization_id", siteEnv.organizationId)
      .eq("owner_id", userId)
      .eq("runtime_config->>persona_key", "reader")
      .eq("runtime_config->>document_id", documentId)
      .is("archived_at", null)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle()
    if (error) throw new AskError("error", "读取之前的问答失败。")
    if (!session) return { sessionId: null, messages: [] }
    const sessionId = String(session.id)
    const messages = await reader()
      .from("chat_messages")
      .select("id,role,content,status")
      .eq("session_id", sessionId)
      .in("role", ["user", "assistant"])
      .order("seq", { ascending: false })
      .limit(60)
    if (messages.error) throw new AskError("error", "读取之前的问答失败。")
    return { sessionId, messages: (messages.data as AskMessage[]).reverse() }
  },

  async ask({ documentId, sessionId, content, length, signal, onStart, onText }) {
    const { data } = await reader().auth.getSession()
    const token = data.session?.access_token
    if (!token) throw new AskError("login", LOGIN)
    const base = await findNode()
    let response: Response
    try {
      response = await fetch(`${base}/v1/reader/turns`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          document_id: documentId,
          session_id: sessionId,
          content,
          answer_length: length,
        }),
        signal,
      })
    } catch (error) {
      if (signal.aborted) throw error
      throw new AskError("error", NO_NODE)
    }
    if (!response.ok || !response.body) throw await refusal(response)
    const session = response.headers.get("x-chat-session-id") ?? sessionId ?? ""
    let failure = ""
    for await (const { type, data: event } of readEvents(response.body)) {
      if (type === "turn_start") onStart(text(event.jobId), session)
      else if (type === "text_delta") onText(text(event.delta))
      else if (type === "error") failure = text(event.message)
      else if (type === "done")
        return {
          messageId: text(event.assistantMessageId),
          status: event.status as AskMessage["status"],
          error: failure || undefined,
        }
    }
    throw new AskError("error", failure || "回答中断了，请重试。")
  },

  async cancel(jobId) {
    await reader().rpc("cancel_agent_job", { p_job_id: jobId })
  },
}

let service: AskService = supabaseAskService
export const getAskService = () => service
export function setAskServiceForTests(next: AskService | null) {
  service = next ?? supabaseAskService
}
