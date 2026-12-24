type AuthErrorLike = {
  code?: string
  status?: number
  message?: string
}

export function getReaderAuthErrorMessage(error: unknown, fallback: string) {
  const authError = error as AuthErrorLike | null
  const code = authError?.code ?? ""
  const message = authError?.message ?? ""

  if (
    authError?.status === 429 ||
    code === "over_email_send_rate_limit" ||
    code === "over_request_rate_limit"
  ) {
    return "发送过于频繁，请稍后再试。"
  }

  if (
    code === "signup_disabled" ||
    code === "otp_disabled" ||
    /signups? not allowed|signup.*disabled/i.test(message)
  ) {
    return "站内自助注册尚未在 Supabase 控制台开启，请先在 Authentication → Providers (Email) 中允许新用户注册。"
  }

  if (
    code === "otp_expired" ||
    code === "token_expired" ||
    /expired|invalid.*token|invalid.*otp/i.test(message)
  ) {
    return "验证码无效或已过期，请重新发送。"
  }

  if (code === "email_address_invalid" || code === "validation_failed") {
    return "请输入有效的邮箱地址。"
  }

  if (code === "session_not_found") {
    return "登录状态已失效，请重新登录。"
  }

  return fallback
}
