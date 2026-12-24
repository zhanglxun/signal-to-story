import { useState, type FormEvent } from "react"
import { Link } from "react-router"
import { Ticket } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button, buttonVariants } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { PAYMENT_CONFIG } from "@/config/membership"
import { useReaderAuth } from "@/features/auth/reader-auth-context"
import { formatDay } from "@/features/membership/format"
import { useRedeemCode } from "@/features/membership/queries"

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <section aria-label="激活码兑换">
      <Card className="ring-[var(--spark)]/40">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Ticket className="size-4 text-[var(--spark)]" />
            激活码兑换
          </CardTitle>
          <CardDescription>
            有激活码可直接兑换，套餐与天数由激活码决定。
            {PAYMENT_CONFIG.supportContact}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">{children}</CardContent>
      </Card>
    </section>
  )
}

function CodeForm({
  placeholder,
  busy,
  value,
  onChange,
  onSubmit,
}: {
  placeholder: string
  busy?: boolean
  value: string
  onChange: (value: string) => void
  onSubmit: () => void
}) {
  return (
    <form
      className="flex flex-col gap-2 sm:flex-row"
      onSubmit={(event: FormEvent) => {
        event.preventDefault()
        onSubmit()
      }}
    >
      <Input
        aria-label="激活码"
        autoComplete="off"
        spellCheck={false}
        maxLength={64}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <Button type="submit" disabled={busy || !value.trim()}>
        {busy ? "兑换中…" : "兑换"}
      </Button>
    </form>
  )
}

/** Offline demo: a fixed test code, no requests. */
export function DemoRedeemCard() {
  const [code, setCode] = useState("")
  const [result, setResult] = useState("")
  return (
    <Shell>
      <CodeForm
        placeholder="输入演示码 SPARK"
        value={code}
        onChange={(next) => {
          setCode(next)
          setResult("")
        }}
        onSubmit={() =>
          setResult(
            code.trim().toUpperCase() === "SPARK"
              ? "兑换成功（离线演示），未产生真实交易或权益变更。"
              : "离线演示仅支持测试码 SPARK。",
          )
        }
      />
      {result && <p className="text-muted-foreground text-xs">{result}</p>}
    </Shell>
  )
}

export function RedeemCard({ loginHref }: { loginHref: string }) {
  const { user } = useReaderAuth()
  const [code, setCode] = useState("")
  const redeem = useRedeemCode()

  if (!user)
    return (
      <Shell>
        <Link to={loginHref} className={buttonVariants({ size: "sm" })}>
          登录后兑换
        </Link>
      </Shell>
    )

  return (
    <Shell>
      <CodeForm
        placeholder="输入激活码，大小写和横线均可"
        busy={redeem.isPending}
        value={code}
        onChange={(next) => {
          setCode(next)
          redeem.reset()
        }}
        onSubmit={() => redeem.mutate(code.trim())}
      />
      {redeem.isError && (
        <Alert variant="destructive">
          <AlertDescription>{redeem.error.message}</AlertDescription>
        </Alert>
      )}
      {redeem.isSuccess && (
        <Alert>
          <AlertTitle>兑换成功</AlertTitle>
          <AlertDescription>
            {redeem.data.order.plan_name}已开通{" "}
            {redeem.data.order.duration_days} 天
            {redeem.data.membership.expires_at &&
              `，当前有效期至 ${formatDay(redeem.data.membership.expires_at)}`}
            。
          </AlertDescription>
        </Alert>
      )}
    </Shell>
  )
}
