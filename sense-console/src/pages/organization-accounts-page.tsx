import { useMemo, useState, type FormEvent } from "react"
import { Link, useSearchParams } from "react-router"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  BadgeMinusIcon,
  BadgePlusIcon,
  PlusIcon,
  ReceiptTextIcon,
  ShieldCheckIcon,
  UsersIcon,
} from "lucide-react"
import { toast } from "sonner"

import { PageHeader } from "@/components/page-header"
import { IconAction } from "@/components/shared/icon-action"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { TableCell, TableRow } from "@/components/ui/table"
import type { OrganizationRole } from "@/contracts/organization"
import { GrantMembershipDialog, RevokeMembershipDialog } from "@/modules/members/account-membership-dialogs"
import {
  DAY,
  accountGroups,
  readerStatuses,
  time,
  type AccountGroup,
  type OrganizationMemberAccount,
} from "@/modules/members/contracts"
import { listOrganizationAccounts } from "@/modules/members/service"
import { Choice, MemberTable, Search } from "@/modules/members/shared"
import {
  createOrganizationAccount,
  getOrganizationAccountsWorkspace,
} from "@/services/organization-service"

const workspaceKey = ["organization-accounts-workspace"] as const

function parseAccountGroup(value: string | null): AccountGroup | "all" {
  if (value === "admin" || value === "staff" || value === "reader") return value
  return "all"
}

function IdentityBadge({ role, roleName }: { role: string; roleName: string }) {
  if (role === "owner") {
    return (
      <Badge variant="default" className="gap-1">
        <ShieldCheckIcon className="size-3" />
        管理员 · {roleName}
      </Badge>
    )
  }
  if (role === "admin") {
    return (
      <Badge variant="default" className="gap-1">
        <ShieldCheckIcon className="size-3" />
        {roleName.includes("管理员") ? roleName : `管理员 · ${roleName}`}
      </Badge>
    )
  }
  if (role !== "reader") {
    return <Badge variant="secondary">后台 · {roleName}</Badge>
  }
  return <Badge variant="outline">读者</Badge>
}

export function OrganizationAccountsPage() {
  const queryClient = useQueryClient()
  const [params, setParams] = useSearchParams()
  const [open, setOpen] = useState(false)
  const [displayName, setDisplayName] = useState("")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [role, setRole] = useState<OrganizationRole>("")
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState("")
  const [membershipStatus, setMembershipStatus] = useState<keyof typeof readerStatuses | "all">("all")
  const [grant, setGrant] = useState<{ account: OrganizationMemberAccount; key: string }>()
  const [revoke, setRevoke] = useState<OrganizationMemberAccount>()

  const accountGroup = parseAccountGroup(params.get("group"))

  const workspaceQuery = useQuery({
    queryKey: workspaceKey,
    queryFn: getOrganizationAccountsWorkspace,
  })
  const organizationId = workspaceQuery.data?.organization?.id

  const currentRole = useMemo(
    () => workspaceQuery.data?.roles.find((item) => item.key === workspaceQuery.data?.currentAccount?.role),
    [workspaceQuery.data],
  )
  const roleNameByKey = useMemo(
    () => new Map(workspaceQuery.data?.roles.map((item) => [item.key, item.name])),
    [workspaceQuery.data?.roles],
  )
  const grantableRoles = useMemo(
    () =>
      workspaceQuery.data?.roles.filter(
        (item) => item.isAssignable && currentRole?.permissions.includes(item.assignmentPermission),
      ) ?? [],
    [currentRole?.permissions, workspaceQuery.data?.roles],
  )
  const canManageAccounts = Boolean(currentRole?.permissions.includes("account.manage"))
  const effectiveGroup: AccountGroup | "all" =
    !canManageAccounts && accountGroup === "reader" ? "all" : accountGroup

  const filters = {
    organizationId: organizationId ?? "",
    page,
    search,
    status: canManageAccounts ? membershipStatus : "all",
    accountGroup: effectiveGroup,
    includeOrders: canManageAccounts,
  }
  const accountsQuery = useQuery({
    queryKey: ["members", "accounts", filters],
    queryFn: () => listOrganizationAccounts(filters),
    enabled: Boolean(organizationId),
    refetchInterval: 60_000,
  })

  const mutation = useMutation({
    mutationFn: createOrganizationAccount,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["members", "accounts"] })
      setDisplayName("")
      setEmail("")
      setPassword("")
      setRole("")
      setOpen(false)
      toast.success("账号已创建，可以使用邮箱和临时密码登录。")
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "账号创建失败。"),
  })

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!organizationId) return
    mutation.mutate({
      organizationId,
      displayName,
      email,
      password,
      role,
    })
  }

  function changeGroup(next: AccountGroup | "all") {
    setPage(1)
    setParams((previous) => {
      if (next === "all") previous.delete("group")
      else previous.set("group", next)
      return previous
    })
  }

  if (workspaceQuery.isLoading) return <p className="text-sm text-muted-foreground">正在加载组织与账号…</p>
  if (workspaceQuery.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>无法加载系统管理</AlertTitle>
        <AlertDescription>{workspaceQuery.error.message}</AlertDescription>
      </Alert>
    )
  }
  if (!workspaceQuery.data?.organization) {
    return (
      <Alert>
        <AlertTitle>账号尚未加入组织</AlertTitle>
        <AlertDescription>请先完成首个 Owner 初始化，再使用后台创建后续账号。</AlertDescription>
      </Alert>
    )
  }

  const organization = workspaceQuery.data.organization
  const accounts = accountsQuery.data?.rows ?? []
  const totalCount = accountsQuery.data?.totalCount ?? 0

  const accountFilters = (
    <div className="flex flex-wrap items-center gap-2">
      <Search
        label="搜索邮箱或昵称"
        value={search}
        onChange={(value) => {
          setSearch(value)
          setPage(1)
        }}
      />
      {canManageAccounts ? (
        <Choice<AccountGroup | "all">
          label="账号身份"
          items={{ all: "全部账号", ...accountGroups }}
          value={effectiveGroup}
          onChange={changeGroup}
        />
      ) : (
        <Choice<"all" | "admin" | "staff">
          label="账号身份"
          items={{ all: "全部成员", admin: accountGroups.admin, staff: accountGroups.staff }}
          value={effectiveGroup === "reader" ? "all" : effectiveGroup}
          onChange={changeGroup}
        />
      )}
      {canManageAccounts && (
        <Choice
          label="会员状态"
          items={{ all: "全部会员状态", ...readerStatuses }}
          value={membershipStatus}
          onChange={(value) => {
            setMembershipStatus(value)
            setPage(1)
          }}
        />
      )}
    </div>
  )

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="System management"
        title="组织与账号"
        description="统一管理组织成员、管理员身份标识与读者站注册账号，直接办理会员开通、延期或撤销。"
        actions={
          canManageAccounts ? (
            <Dialog open={open} onOpenChange={setOpen}>
              <DialogTrigger render={<Button />}>
                <PlusIcon data-icon="inline-start" />
                创建账号
              </DialogTrigger>
              <DialogContent className="sm:max-w-md">
                <form onSubmit={submit} className="contents">
                  <DialogHeader>
                    <DialogTitle>创建后台账号</DialogTitle>
                    <DialogDescription>
                      账号创建后邮箱会被直接确认，可立即使用邮箱和临时密码登录。
                    </DialogDescription>
                  </DialogHeader>
                  <div className="grid gap-4 py-2">
                    <div className="grid gap-2">
                      <Label htmlFor="account-name">显示名称</Label>
                      <Input
                        id="account-name"
                        value={displayName}
                        onChange={(event) => setDisplayName(event.target.value)}
                        maxLength={80}
                        required
                      />
                    </div>
                    <div className="grid gap-2">
                      <Label htmlFor="account-email">邮箱账号</Label>
                      <Input
                        id="account-email"
                        type="email"
                        autoComplete="off"
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        required
                      />
                    </div>
                    <div className="grid gap-2">
                      <Label htmlFor="account-password">临时密码</Label>
                      <Input
                        id="account-password"
                        type="password"
                        autoComplete="new-password"
                        minLength={8}
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        required
                      />
                      <p className="text-xs text-muted-foreground">至少 8 位，请通过安全渠道交给账号使用者。</p>
                    </div>
                    <div className="grid gap-2">
                      <Label htmlFor="account-role">角色</Label>
                      <NativeSelect
                        id="account-role"
                        className="w-full"
                        value={role}
                        onChange={(event) => setRole(event.target.value)}
                        required
                      >
                        <NativeSelectOption value="" disabled>
                          请选择角色
                        </NativeSelectOption>
                        {grantableRoles.map((item) => (
                          <NativeSelectOption key={item.key} value={item.key}>
                            {item.name}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </div>
                  </div>
                  <DialogFooter>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setOpen(false)}
                      disabled={mutation.isPending}
                    >
                      取消
                    </Button>
                    <Button type="submit" disabled={mutation.isPending}>
                      {mutation.isPending ? "创建中…" : "创建账号"}
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
          ) : undefined
        }
      />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <UsersIcon className="size-4" />
            {organization.name}
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 text-sm sm:grid-cols-3">
          <div>
            <p className="text-muted-foreground">组织标识</p>
            <p className="mt-1 font-medium">{organization.slug}</p>
          </div>
          <div>
            <p className="text-muted-foreground">域名</p>
            <p className="mt-1 font-medium">{organization.domain ?? "未设置"}</p>
          </div>
          <div>
            <p className="text-muted-foreground">当前筛选账号数</p>
            <p className="mt-1 font-medium tabular-nums">{totalCount}</p>
          </div>
        </CardContent>
      </Card>

      {accountFilters}

      <MemberTable
        query={accountsQuery}
        page={page}
        setPage={setPage}
        hideActions={!canManageAccounts}
        columns={
          canManageAccounts
            ? ["账号 / 邮箱", "身份与角色", "会员状态 / 等级", "到期时间", "注册 / 最近活跃"]
            : ["账号 / 邮箱", "身份与角色", "状态", "创建时间"]
        }
      >
        {accounts.map((account) => {
          const profile = account.profiles
          const name = profile?.display_name ?? account.user_id.slice(0, 8)
          const emailAddress = profile?.email ?? "—"
          const roleName = roleNameByKey.get(account.role) ?? account.role
          const expires = account.membership_expires_at
          const days = expires ? Math.ceil((Date.parse(expires) - accountsQuery.dataUpdatedAt) / DAY) : 0
          return (
            <TableRow key={account.user_id}>
              <TableCell>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-medium">{name}</span>
                  {profile?.status === "suspended" && <Badge variant="destructive">已停用</Badge>}
                </div>
                <p className="text-xs text-muted-foreground">{emailAddress}</p>
              </TableCell>
              <TableCell>
                <IdentityBadge role={account.role} roleName={roleName} />
              </TableCell>
              {canManageAccounts ? (
                <>
                  <TableCell>
                    <Badge variant={days > 0 ? "default" : "outline"}>
                      {days > 0 ? "会员中" : expires ? "已过期" : "从未开通"}
                    </Badge>
                    {days > 0 && <p className="mt-1 text-xs">{account.current_orders?.[0]?.plan_name}</p>}
                  </TableCell>
                  <TableCell>
                    {time(expires)}
                    {days > 0 && (
                      <p className={days <= 7 ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
                        剩余 {days} 天
                      </p>
                    )}
                  </TableCell>
                  <TableCell className="text-xs">
                    {time(account.created_at)}
                    <p className="text-muted-foreground">{time(account.last_seen_at)}</p>
                  </TableCell>
                  <TableCell className="sticky right-0 bg-background text-right whitespace-nowrap">
                    <IconAction
                      tip="开通 / 延期"
                      label={`开通 / 延期 ${emailAddress}`}
                      onClick={() =>
                        setGrant({ account, key: crypto.getRandomValues(new Uint32Array(4)).join("-") })
                      }
                    >
                      <BadgePlusIcon />
                    </IconAction>
                    <IconAction
                      tip="查看订单"
                      label={`查看订单 ${emailAddress}`}
                      render={<Link to={"/readers/orders?userId=" + encodeURIComponent(account.user_id)} />}
                    >
                      <ReceiptTextIcon />
                    </IconAction>
                    <IconAction
                      tip="撤销会员"
                      label={`撤销会员 ${emailAddress}`}
                      destructive
                      disabled={days <= 0}
                      onClick={() => setRevoke(account)}
                    >
                      <BadgeMinusIcon />
                    </IconAction>
                  </TableCell>
                </>
              ) : (
                <>
                  <TableCell>
                    <Badge variant={profile?.status === "active" ? "default" : "outline"}>
                      {profile?.status === "active" ? "已启用" : "已停用"}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">{time(account.created_at)}</TableCell>
                </>
              )}
            </TableRow>
          )
        })}
      </MemberTable>

      {grant && (
        <GrantMembershipDialog
          key={grant.key}
          account={grant.account}
          idempotencyKey={grant.key}
          close={() => setGrant(undefined)}
        />
      )}
      {revoke && <RevokeMembershipDialog account={revoke} close={() => setRevoke(undefined)} />}
    </div>
  )
}
