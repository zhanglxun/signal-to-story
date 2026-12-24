import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useRef, useState } from "react"

import { useReaderAuth } from "@/features/auth/reader-auth-context"
import type { AnswerLength } from "@/features/reading/settings"

import {
  AskError,
  DENIED,
  getAskService,
  type AskCode,
  type AskHistory,
  type AskMessage,
} from "./service"

export type AskNotice = { code: AskCode; text: string }
const EMPTY: AskHistory = { sessionId: null, messages: [] }

/** One reader's conversation about one article. */
export function useAsk(documentId: string, open: boolean) {
  const { user, isConfigured } = useReaderAuth()
  const client = useQueryClient()
  const options = {
    queryKey: ["ask", user?.id, documentId],
    queryFn: () => getAskService().history(user!.id, documentId),
    staleTime: Infinity,
  }
  const history = useQuery({
    ...options,
    enabled: open && Boolean(user) && isConfigured,
    refetchOnWindowFocus: false,
  })
  const [live, setLive] = useState<{ question: string; answer: string } | null>(
    null,
  )
  const [notice, setNotice] = useState<AskNotice | null>(null)
  const run = useRef<{ controller: AbortController; jobId: string } | null>(
    null,
  )
  // Leaving the page only closes the stream: the node finishes the answer and saves it.
  useEffect(() => () => run.current?.controller.abort(), [])

  /** False when the question was not sent, so the composer keeps it. */
  async function ask(content: string, length: AnswerLength): Promise<boolean> {
    if (run.current) return false
    setNotice(null)
    if (!isConfigured) {
      setNotice({ code: "error", text: "当前环境没有接入问答。" })
      return false
    }
    if (!user) {
      setNotice({ code: "login", text: "登录后才能提问。" })
      return false
    }
    const current = { controller: new AbortController(), jobId: "" }
    run.current = current
    let answer = ""
    let sessionId: string | null = null
    const keep = (status: AskMessage["status"], id: string = crypto.randomUUID()) =>
      client.setQueryData<AskHistory>(options.queryKey, (old = EMPTY) => ({
        sessionId: sessionId ?? old.sessionId,
        messages: [
          ...old.messages,
          {
            id: crypto.randomUUID(),
            role: "user",
            content,
            status: "completed",
          },
          { id, role: "assistant", content: answer, status },
        ],
      }))
    try {
      const allowed = await client.fetchQuery({
        queryKey: ["ask-access", user.id],
        queryFn: () => getAskService().canAsk(user.id),
        staleTime: 60_000,
      })
      if (!allowed) throw new AskError("denied", DENIED)
      sessionId = (await client.ensureQueryData(options)).sessionId
      setLive({ question: content, answer })
      const result = await getAskService().ask({
        documentId,
        sessionId,
        content,
        length,
        signal: current.controller.signal,
        onStart: (jobId, session) => {
          current.jobId = jobId
          sessionId = session
        },
        onText: (delta) => {
          answer += delta
          setLive({ question: content, answer })
        },
      })
      keep(result.status, result.messageId || undefined)
      if (result.status === "error")
        setNotice({ code: "error", text: result.error ?? "回答出错了，请重试。" })
      return true
    } catch (error) {
      // Once a turn has started the node saves the question, so show it as sent.
      const started = Boolean(current.jobId)
      if (started) keep(current.controller.signal.aborted ? "cancelled" : "error")
      if (!current.controller.signal.aborted)
        setNotice(
          error instanceof AskError
            ? { code: error.code, text: error.message }
            : { code: "error", text: "没能完成回答，请重试。" },
        )
      return started
    } finally {
      run.current = null
      setLive(null)
    }
  }

  function stop() {
    const current = run.current
    if (!current) return
    if (current.jobId)
      void getAskService()
        .cancel(current.jobId)
        .catch(() => undefined)
    current.controller.abort()
  }

  return {
    messages: history.data?.messages ?? [],
    isLoading: history.isLoading,
    live,
    notice,
    ask,
    stop,
  }
}
