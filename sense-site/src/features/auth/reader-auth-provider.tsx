import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react"

import {
  ReaderAuthContext,
  sanitizeRedirectPath,
  toReaderUser,
  type ReaderAuthContextValue,
  type ReaderUser,
} from "@/features/auth/reader-auth-context"
import { getReaderAuthErrorMessage } from "@/features/auth/reader-auth-errors"
import { siteEnv } from "@/lib/env"
import { getReaderAuthSupabase } from "@/lib/supabase"

const NOT_ENABLED_MESSAGE = "当前模式未启用 Supabase 读者登录。"

function LiveReaderAuthProvider({ children }: { children: ReactNode }) {
  const enabled =
    import.meta.env.MODE === "live" && siteEnv.isSupabaseConfigured
  const [user, setUser] = useState<ReaderUser | null>(null)
  const [isLoading, setIsLoading] = useState(enabled)

  useEffect(() => {
    if (!enabled) return
    const supabase = getReaderAuthSupabase()
    if (!supabase) return

    let active = true

    void supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!active) return
        if (error) {
          console.warn("[reader-auth] 无法读取读者会话。", error)
        }
        setUser(data.session?.user ? toReaderUser(data.session.user) : null)
        setIsLoading(false)
      })
      .catch((error) => {
        if (!active) return
        console.warn("[reader-auth] 恢复读者会话失败。", error)
        setUser(null)
        setIsLoading(false)
      })

    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return
      setUser(session?.user ? toReaderUser(session.user) : null)
      setIsLoading(false)
    })

    return () => {
      active = false
      data.subscription.unsubscribe()
    }
  }, [enabled])

  const sendEmailOtp = useCallback(
    async (email: string, redirectTo?: string) => {
      if (!enabled) throw new Error(NOT_ENABLED_MESSAGE)
      const supabase = getReaderAuthSupabase()
      if (!supabase) throw new Error(NOT_ENABLED_MESSAGE)

      const trimmed = email.trim()
      if (!trimmed) throw new Error("请输入邮箱地址。")

      const safePath = sanitizeRedirectPath(redirectTo, "/account")
      const emailRedirectTo =
        safePath === "/account"
          ? `${window.location.origin}/account`
          : `${window.location.origin}/account?redirect=${encodeURIComponent(safePath)}`

      const { error } = await supabase.auth.signInWithOtp({
        email: trimmed,
        options: {
          shouldCreateUser: true,
          emailRedirectTo,
        },
      })
      if (error) {
        throw new Error(
          getReaderAuthErrorMessage(error, "发送验证码失败，请稍后重试。"),
        )
      }
    },
    [enabled],
  )

  const verifyEmailOtp = useCallback(
    async (email: string, token: string) => {
      if (!enabled) throw new Error(NOT_ENABLED_MESSAGE)
      const supabase = getReaderAuthSupabase()
      if (!supabase) throw new Error(NOT_ENABLED_MESSAGE)

      const trimmedEmail = email.trim()
      const cleanToken = token.replace(/\s+/g, "")
      if (!/^\d{6}$/.test(cleanToken)) {
        throw new Error("请输入 6 位数字验证码。")
      }

      const { data, error } = await supabase.auth.verifyOtp({
        email: trimmedEmail,
        token: cleanToken,
        type: "email",
      })
      if (error) {
        throw new Error(
          getReaderAuthErrorMessage(error, "验证失败，请核对验证码后重试。"),
        )
      }
      if (data.user) {
        setUser(toReaderUser(data.user))
      }
    },
    [enabled],
  )

  const signOut = useCallback(async () => {
    if (!enabled) {
      setUser(null)
      return
    }
    const supabase = getReaderAuthSupabase()
    if (supabase) {
      const { error } = await supabase.auth.signOut({ scope: "local" })
      if (error) {
        throw new Error(
          getReaderAuthErrorMessage(error, "退出登录失败，请稍后再试。"),
        )
      }
    }
    setUser(null)
  }, [enabled])

  const value = useMemo<ReaderAuthContextValue>(
    () => ({
      user,
      isLoading,
      isConfigured: enabled,
      sendEmailOtp,
      verifyEmailOtp,
      signOut,
    }),
    [
      enabled,
      isLoading,
      sendEmailOtp,
      signOut,
      user,
      verifyEmailOtp,
    ],
  )

  return (
    <ReaderAuthContext.Provider value={value}>
      {children}
    </ReaderAuthContext.Provider>
  )
}

export function ReaderAuthProvider({
  children,
  value,
}: {
  children: ReactNode
  value?: ReaderAuthContextValue
}) {
  if (value) {
    return (
      <ReaderAuthContext.Provider value={value}>
        {children}
      </ReaderAuthContext.Provider>
    )
  }
  return <LiveReaderAuthProvider>{children}</LiveReaderAuthProvider>
}
