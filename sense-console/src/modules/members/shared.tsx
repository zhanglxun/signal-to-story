import { useId, type ComponentProps, type ReactNode } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { PageHeader } from "@/components/page-header"
import { PaginationBar } from "@/components/pagination-bar"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Empty, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldLabel, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { Table, TableHeader, TableHead, TableRow, TableBody } from "@/components/ui/table"
import { getContentWorkspace } from "@/services/content-workspace-service"
import { PAGE_SIZE } from "./contracts"

export function MembershipAccess({
  title,
  children,
}: {
  title: string
  children: (organizationId: string, owner: boolean) => ReactNode
}) {
  const workspace = useQuery({ queryKey: ["content-workspace"], queryFn: getContentWorkspace })
  if (workspace.isSuccess && workspace.data.organization && workspace.data.canManageAccounts) {
    return children(workspace.data.organization.id, !!workspace.data.canManageOrganization)
  }
  return (
    <div className="space-y-4">
      <PageHeader title={title} />
      {workspace.isPending ? (
        <Spinner />
      ) : (
        <p role="alert">{workspace.error?.message ?? "无权限查看或管理读者与会员，请联系组织管理员。"}</p>
      )}
    </div>
  )
}

export function Choice<T extends string>({
  label,
  items,
  value,
  onChange,
}: {
  label: string
  items: Record<T, string>
  value: T
  onChange: (value: T) => void
}) {
  return (
    <Select
      items={items}
      value={value}
      onValueChange={(v) => {
        if (v !== null) onChange(v)
      }}
    >
      <SelectTrigger aria-label={label} className="max-w-64 min-w-32">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {Object.entries<string>(items).map(([key, text]) => (
          <SelectItem key={key} value={key}>
            {text}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export function Search({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (text: string) => void
}) {
  return (
    <Input
      type="search"
      className="sm:w-64"
      aria-label={label}
      placeholder={label + "…"}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  )
}

export function MemberTable({
  query,
  page,
  setPage,
  columns,
  select,
  hideActions = false,
  children,
}: {
  query: { data?: { totalCount: number }; error: Error | null; refetch: () => unknown }
  page: number
  setPage: (value: number) => void
  columns: string[]
  select?: ReactNode
  hideActions?: boolean
  children: ReactNode
}) {
  if (query.error)
    return (
      <div role="alert" className="flex items-center gap-3 text-sm text-destructive">
        {query.error.message}
        <Button variant="outline" onClick={() => query.refetch()}>
          重试
        </Button>
        {page > 1 && (
          <Button variant="outline" onClick={() => setPage(1)}>
            返回第一页
          </Button>
        )}
      </div>
    )
  if (!query.data) return <Spinner />
  const { totalCount } = query.data
  return (
    <>
      <div className="overflow-hidden rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              {select && <TableHead className="w-9 pl-3">{select}</TableHead>}
              {columns.map((title) => (
                <TableHead key={title}>{title}</TableHead>
              ))}
              {!hideActions && <TableHead className="sticky right-0 bg-background pr-3 text-right">操作</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>{children}</TableBody>
        </Table>
        {page > Math.ceil(totalCount / PAGE_SIZE) && (
          <Empty>
            <EmptyTitle>{totalCount ? "本页记录已变更" : "暂无符合条件的记录"}</EmptyTitle>
            {page > 1 && (
              <Button variant="outline" onClick={() => setPage(1)}>
                返回第一页
              </Button>
            )}
          </Empty>
        )}
      </div>
      <PaginationBar
        page={page}
        pageCount={Math.max(1, Math.ceil(totalCount / PAGE_SIZE))}
        totalCount={totalCount}
        onPageChange={setPage}
      />
    </>
  )
}

export function FormInput({ label, ...props }: ComponentProps<typeof Input> & { label: string }) {
  const id = useId()
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input id={id} {...props} />
    </Field>
  )
}

export function MemberDialog({
  title,
  description,
  close,
  busy,
  contentClassName = "sm:max-w-md",
  children,
}: {
  title: string
  description: ReactNode
  close: () => void
  busy?: boolean
  contentClassName?: string
  children: ReactNode
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close()
      }}
    >
      <DialogContent className={`max-h-[90dvh] overflow-y-auto ${contentClassName}`} showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="break-words">{description}</DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  )
}

export function ActionForm({
  title,
  description,
  close,
  submit,
  confirm,
  disabled,
  destructive,
  contentClassName,
  children,
}: {
  title: string
  description: ReactNode
  close: () => void
  submit: (data: FormData) => Promise<string | void>
  confirm: string
  disabled?: boolean
  destructive?: boolean
  contentClassName?: string
  children: ReactNode
}) {
  const client = useQueryClient()
  const mutation = useMutation({
    mutationFn: submit,
    onSuccess: (message) => {
      void client.invalidateQueries({ queryKey: ["members"] })
      if (message) {
        toast.success(message)
        close()
      }
    },
  })
  return (
    <MemberDialog
      title={title}
      description={description}
      close={close}
      busy={mutation.isPending}
      contentClassName={contentClassName}
    >
      <form
        className="grid gap-5"
        onSubmit={(e) => {
          e.preventDefault()
          if (!disabled && !mutation.isPending) mutation.mutate(new FormData(e.currentTarget))
        }}
      >
        <fieldset disabled={mutation.isPending} className="min-w-0">
          <FieldGroup>{children}</FieldGroup>
        </fieldset>
        {mutation.error && (
          <p role="alert" className="text-destructive">
            {mutation.error.message}
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={mutation.isPending} onClick={close}>
            取消
          </Button>
          <Button
            type="submit"
            variant={destructive ? "destructive" : "default"}
            disabled={disabled || mutation.isPending}
          >
            {mutation.isPending ? "提交中…" : confirm}
          </Button>
        </DialogFooter>
      </form>
    </MemberDialog>
  )
}
