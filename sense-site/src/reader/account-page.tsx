import { useEffect, useState, type FormEvent } from "react"
import { Link, useNavigate, useSearchParams } from "react-router"
import {
  ArrowRight,
  Bookmark,
  CheckCircle2,
  Clock3,
  Crown,
  KeyRound,
  LogOut,
  Mail,
  ShieldCheck,
  User,
} from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button, buttonVariants } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import {
  sanitizeRedirectPath,
  useReaderAuth,
} from "@/features/auth/reader-auth-context"
import {
  formatDay,
  remainingDays,
  RENEWAL_REMINDER_DAYS,
  tierLabel,
} from "@/features/membership/format"
import {
  useNow,
  useOwnMembershipOrders,
  useReaderMembership,
  useSaveDisplayName,
} from "@/features/membership/queries"
import { path } from "./navigation"
import { OrderHistory } from "./order-history"

const RESEND_SECONDS = 60

export function AccountPage() {
  const {
    user,
    isLoading,
    isConfigured,
    sendEmailOtp,
    verifyEmailOtp,
    signOut,
  } = useReaderAuth()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const redirectTarget = sanitizeRedirectPath(params.get("redirect"), "")

  const [step, setStep] = useState<"email" | "otp">("email")
  const [email, setEmail] = useState("")
  const [token, setToken] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [countdown, setCountdown] = useState(0)

  const account = useReaderMembership(true)
  const orders = useOwnMembershipOrders(true)
  const saveName = useSaveDisplayName()
  const membership = account.data
  const [nicknameDraft, setNicknameDraft] = useState<string | null>(null)
  const displayName = membership?.display_name || user?.displayName || ""
  const nickname = nicknameDraft ?? displayName
  const now = useNow(Boolean(user))
  const serverNow = now + (membership?.clockOffsetMs ?? 0)
  const daysLeft =
    membership?.is_active && membership.expires_at
      ? remainingDays(membership.expires_at, serverNow)
      : null

  useEffect(() => {
    if (user && redirectTarget && redirectTarget !== "/account") {
      navigate(redirectTarget, { replace: true })
    }
  }, [navigate, redirectTarget, user])

  useEffect(() => {
    if (countdown <= 0) return
    const timer = window.setTimeout(() => setCountdown((c) => c - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [countdown])

  async function handleSendOtp(event?: FormEvent) {
    event?.preventDefault()
    setError("")
    setNotice("")
    const trimmed = email.trim()
    if (!trimmed) {
      setError("请输入邮箱地址。")
      return
    }
    setBusy(true)
    try {
      await sendEmailOtp(trimmed, redirectTarget || "/account")
      setStep("otp")
      setToken("")
      setCountdown(RESEND_SECONDS)
      setNotice(`验证码已发送至 ${trimmed}，请查收邮件（也请留意垃圾邮件箱）。`)
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "发送验证码失败，请稍后重试。",
      )
    } finally {
      setBusy(false)
    }
  }

  async function handleVerifyOtp(event: FormEvent) {
    event.preventDefault()
    setError("")
    setNotice("")
    setBusy(true)
    try {
      await verifyEmailOtp(email.trim(), token)
      setToken("")
    } catch (err) {
      setError(err instanceof Error ? err.message : "验证失败，请重试。")
    } finally {
      setBusy(false)
    }
  }

  function handleSaveNickname(event: FormEvent) {
    event.preventDefault()
    saveName.mutate(nickname, { onSuccess: () => setNicknameDraft(null) })
  }

  async function handleSignOut() {
    setError("")
    setBusy(true)
    try {
      await signOut()
      setStep("email")
      setNotice("")
      setToken("")
      setNicknameDraft(null)
      saveName.reset()
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "退出登录失败，请稍后再试。",
      )
    } finally {
      setBusy(false)
    }
  }

  if (isLoading) {
    return (
      <div className="max-w-md space-y-4">
        <Skeleton className="h-8 w-44" />
        <Skeleton className="h-48 w-full rounded-xl" />
      </div>
    )
  }

  if (!user) {
    return (
      <section className="mx-auto max-w-md space-y-6 py-4">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              {step === "email" ? (
                <Mail className="size-5 text-[var(--spark)]" />
              ) : (
                <KeyRound className="size-5 text-[var(--spark)]" />
              )}
              {step === "email" ? "邮箱验证码登录 / 注册" : "输入 6 位验证码"}
            </CardTitle>
            <CardDescription>
              {step === "email"
                ? "无需密码，输入邮箱获取一次性验证码即可登录。"
                : "我们已向你的邮箱发送 6 位登录验证码。"}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {!isConfigured && (
              <Alert>
                <ShieldCheck className="size-4" />
                <AlertTitle>当前环境未启用读者登录</AlertTitle>
                <AlertDescription>
                  离线演示或未配置 Supabase
                  的预览环境无法发送真实邮件验证码。请在 live 模式下使用。
                </AlertDescription>
              </Alert>
            )}

            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}

            {notice && (
              <Alert>
                <CheckCircle2 className="size-4 text-[var(--spark)]" />
                <AlertDescription>{notice}</AlertDescription>
              </Alert>
            )}

            {step === "email" ? (
              <form
                className="space-y-4"
                onSubmit={(e) => void handleSendOtp(e)}
              >
                <div className="space-y-2">
                  <Label htmlFor="reader-email">邮箱地址</Label>
                  <Input
                    id="reader-email"
                    type="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                    required
                    disabled={!isConfigured || busy}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
                <Button
                  type="submit"
                  className="w-full"
                  size="lg"
                  disabled={!isConfigured || busy}
                >
                  {busy ? "发送中…" : "发送登录验证码"}
                </Button>
              </form>
            ) : (
              <form
                className="space-y-4"
                onSubmit={(e) => void handleVerifyOtp(e)}
              >
                <div className="bg-muted/60 flex items-center justify-between rounded-lg px-3 py-2 text-sm">
                  <span className="truncate font-medium">{email.trim()}</span>
                  <button
                    type="button"
                    className="text-muted-foreground hover:text-foreground shrink-0 text-xs underline"
                    disabled={busy}
                    onClick={() => {
                      setStep("email")
                      setError("")
                      setNotice("")
                      setToken("")
                    }}
                  >
                    更换邮箱
                  </button>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="reader-otp">6 位数字验证码</Label>
                  <Input
                    id="reader-otp"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    placeholder="000000"
                    required
                    autoFocus
                    disabled={!isConfigured || busy}
                    className="text-center font-mono text-lg tracking-[0.4em]"
                    value={token}
                    onChange={(e) =>
                      setToken(e.target.value.replace(/\D/g, "").slice(0, 6))
                    }
                  />
                </div>

                <Button
                  type="submit"
                  className="w-full"
                  size="lg"
                  disabled={!isConfigured || busy || token.length !== 6}
                >
                  {busy ? "验证中…" : "验证并登录"}
                </Button>

                <div className="text-muted-foreground flex items-center justify-end text-xs">
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    className="h-auto p-0 text-xs"
                    disabled={!isConfigured || busy || countdown > 0}
                    onClick={() => void handleSendOtp()}
                  >
                    {countdown > 0 ? `${countdown}s 后可重发` : "重新发送"}
                  </Button>
                </div>
              </form>
            )}

            <Separator />

            <p className="text-muted-foreground text-xs leading-5">
              未注册邮箱将自动创建免费读者账号；读者账号没有任何管理后台访问权限。
            </p>
          </CardContent>
        </Card>
      </section>
    )
  }

  const joinedDate = user.createdAt
    ? new Date(user.createdAt).toLocaleDateString("zh-CN")
    : null

  return (
    <section className="max-w-3xl space-y-6">
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[var(--glow)] text-[var(--spark)]">
              <User className="size-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="truncate text-lg">
                  {displayName}
                </CardTitle>
                <Badge variant="secondary">
                  {membership
                    ? tierLabel(membership)
                    : account.isError
                      ? "身份待同步"
                      : "同步中…"}
                </Badge>
              </div>
              <CardDescription className="truncate">
                {user.email}
                {joinedDate ? ` · 加入于 ${joinedDate}` : ""}
              </CardDescription>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => void handleSignOut()}
          >
            <LogOut />
            退出登录
          </Button>
        </CardHeader>

        <CardContent className="space-y-4">
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          {account.isError && (
            <Alert variant="destructive">
              <AlertTitle>账号同步失败</AlertTitle>
              <AlertDescription className="space-y-2">
                <p>你仍处于登录状态。{account.error.message}</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={account.isFetching}
                  onClick={() => void account.refetch()}
                >
                  重试同步账号
                </Button>
              </AlertDescription>
            </Alert>
          )}
          {membership?.expires_at && daysLeft !== null && (
            <p className="text-sm">
              有效期至 {formatDay(membership.expires_at)} · 剩余 {daysLeft} 天
            </p>
          )}
          {daysLeft !== null && daysLeft <= RENEWAL_REMINDER_DAYS && (
            <Alert>
              <Clock3 className="size-4 text-[var(--spark)]" />
              <AlertTitle>会员即将到期</AlertTitle>
              <AlertDescription className="space-y-2">
                <p>续费后新时长从当前到期日往后叠加，不会自动扣款。</p>
                <Link
                  to={path("会员中心")}
                  className={buttonVariants({ size: "sm" })}
                >
                  去会员中心续费 <ArrowRight />
                </Link>
              </AlertDescription>
            </Alert>
          )}
          <form
            className="flex flex-col gap-3 sm:flex-row sm:items-end"
            onSubmit={handleSaveNickname}
          >
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="reader-nickname">读者昵称</Label>
              <Input
                id="reader-nickname"
                maxLength={40}
                placeholder="输入你在读者站显示的昵称"
                disabled={saveName.isPending}
                value={nickname}
                onChange={(e) => {
                  setNicknameDraft(e.target.value)
                  saveName.reset()
                }}
              />
            </div>
            <Button type="submit" disabled={saveName.isPending}>
              {saveName.isPending ? "保存中…" : "保存昵称"}
            </Button>
          </form>
          {saveName.isSuccess && (
            <p className="text-muted-foreground text-xs">昵称已保存。</p>
          )}
          {saveName.isError && (
            <p className="text-destructive text-xs">{saveName.error.message}</p>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card size="sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Bookmark className="size-4 text-[var(--spark)]" />
              我的书架
            </CardTitle>
            <CardDescription>
              当前收藏保存在本机浏览器，后续版本接入跨设备云端同步。
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Link
              to={path("我的书架")}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              打开书架 <ArrowRight />
            </Link>
          </CardContent>
        </Card>

        <Card size="sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Crown className="size-4 text-[var(--spark)]" />
              会员中心
            </CardTitle>
            <CardDescription>
              查看会员档位、权益对比与订阅流程。
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Link
              to={path("会员中心")}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              查看会员方案 <ArrowRight />
            </Link>
          </CardContent>
        </Card>

        <Card size="sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="size-4 text-[var(--spark)]" />
              全部内容
            </CardTitle>
            <CardDescription>
              阅读 AI 日报、解读、编程实测、开源项目与精选工作流。
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Link
              to="/explore"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              去浏览 <ArrowRight />
            </Link>
          </CardContent>
        </Card>
      </div>

      <OrderHistory orders={orders} serverNowMs={serverNow} />
    </section>
  )
}
