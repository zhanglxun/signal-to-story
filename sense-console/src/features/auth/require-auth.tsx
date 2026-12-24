import { useQuery } from "@tanstack/react-query"
import { Navigate, Outlet, useLocation } from "react-router"

import { BrandMark } from "@/components/brand-mark"
import { Button } from "@/components/ui/button"
import { useAuth } from "@/features/auth/auth-context"
import { isSupabaseConfigured } from "@/lib/supabase"
import { hasActiveOrganizationMembership } from "@/services/organization-service"

function RestoringWorkspace() {
  return (
    <main className="grid min-h-svh place-items-center bg-background">
      <div className="flex flex-col items-center gap-3 text-sm text-muted-foreground">
        <BrandMark compact />
        <span>正在恢复工作台…</span>
      </div>
    </main>
  )
}

function RequireMembership({ userId }: { userId: string }) {
  const membership = useQuery({
    queryKey: ["console-membership", userId],
    queryFn: () => hasActiveOrganizationMembership(userId),
    refetchOnWindowFocus: true,
  })
  if (membership.isPending) return <RestoringWorkspace />
  if (membership.isError)
    return (
      <main className="grid min-h-svh place-content-center gap-4 text-center">
        <p role="alert">暂时无法核实组织成员身份。</p>
        <Button onClick={() => void membership.refetch()}>重试</Button>
      </main>
    )
  return membership.data === false ? <Navigate to="/forbidden" replace /> : <Outlet />
}

export function RequireAuth() {
  const { user, isLoading, isConfigured } = useAuth()
  const location = useLocation()
  if (isLoading) return <RestoringWorkspace />
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  return isConfigured && isSupabaseConfigured ? <RequireMembership userId={user.id} /> : <Outlet />
}
