import { useState } from "react"
import { useNavigate } from "react-router"
import { ShieldX } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { useAuth } from "@/features/auth/auth-context"

export function ForbiddenPage() {
  const { signOut } = useAuth()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  async function exit() {
    setBusy(true)
    try {
      await signOut()
      navigate("/login", { replace: true })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "退出登录失败，请重试。")
      setBusy(false)
    }
  }
  return (
    <main className="grid min-h-svh place-items-center bg-muted p-6">
      <div className="max-w-md rounded-xl border bg-card p-10 text-center shadow-sm">
        <ShieldX className="mx-auto mb-5 size-10 text-destructive" />
        <p className="text-sm font-medium text-muted-foreground">403 · Access denied</p>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight">你没有访问这个空间的权限</h1>
        <p className="mt-3 mb-7 text-sm leading-6 text-muted-foreground">
          当前账号没有有效的组织成员身份。请联系管理员，或退出后使用组织账号登录。
        </p>
        <Button disabled={busy} onClick={exit}>
          {busy ? "正在退出…" : "退出登录"}
        </Button>
      </div>
    </main>
  )
}
