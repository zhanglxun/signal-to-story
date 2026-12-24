import { createContext, useContext } from "react"
import type { User } from "@supabase/supabase-js"

export type ReaderUser = {
  id: string
  email: string
  displayName: string
  createdAt?: string
}

export type ReaderAuthContextValue = {
  user: ReaderUser | null
  isLoading: boolean
  isConfigured: boolean
  sendEmailOtp: (email: string, redirectTo?: string) => Promise<void>
  verifyEmailOtp: (email: string, token: string) => Promise<void>
  signOut: () => Promise<void>
}

export function sanitizeRedirectPath(
  raw: string | null | undefined,
  fallback = "/account",
): string {
  const value = raw?.trim() ?? ""
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return fallback
  }
  return value
}

export function toReaderUser(user: User): ReaderUser {
  const email = user.email?.trim() ?? ""
  const emailPrefix = email.includes("@") ? email.split("@")[0] : ""

  return {
    id: user.id,
    email,
    // The nickname lives in profiles.display_name; this is only the fallback until it loads.
    displayName: emailPrefix || "星火读者",
    createdAt: user.created_at,
  }
}

const unconfiguredError = async () => {
  throw new Error("当前模式未启用 Supabase 读者登录。")
}

const fallbackAuthContext: ReaderAuthContextValue = {
  user: null,
  isLoading: false,
  isConfigured: false,
  sendEmailOtp: unconfiguredError,
  verifyEmailOtp: unconfiguredError,
  signOut: async () => {},
}

export const ReaderAuthContext =
  createContext<ReaderAuthContextValue>(fallbackAuthContext)

export function useReaderAuth() {
  return useContext(ReaderAuthContext)
}
