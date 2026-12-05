import { useRef, useState } from "react"
import { Link } from "react-router"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { BookmarkPlusIcon, CheckCircle2Icon, SparklesIcon } from "lucide-react"

import { CategorySelect } from "@/components/source-categories/category-select"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { platformKeys, platforms as platformLabels, type Platform } from "@/contracts/content"
import { newCaptureIdempotencyKey, parseCaptureInput, type QuickCaptureIntent, type QuickCaptureResult } from "@/contracts/quick-capture"
import type { SourceCategory } from "@/contracts/source-category"
import { getContentWorkspace } from "@/services/content-workspace-service"
import { submitQuickCapture } from "@/services/quick-capture-service"
import { getSourceCategories } from "@/services/source-category-service"

const TITLE_MAX = 64
const NOTE_MAX = 4000

export interface QuickCaptureFormProps {
  /** Override for tests / embedding; defaults to the caller's workspace organization. */
  organizationId?: string
  submit?: typeof submitQuickCapture
  onNavigate?: () => void
  autoFocus?: boolean
  /** Prefill (e.g. from the browser bookmarklet via /capture?u=…&t=…). */
  initialUrl?: string
  initialTitle?: string
  loadCategories?: (organizationId: string) => Promise<SourceCategory[]>
}

/**
 * Four fields so an inbox row can be recognised later: link, title, one-line summary, category.
 * Only "link or summary" is required; the database derives a title when it is left empty.
 */
export function QuickCaptureForm({
  organizationId: orgOverride,
  submit = submitQuickCapture,
  onNavigate,
  autoFocus,
  initialUrl,
  initialTitle,
  loadCategories = getSourceCategories,
}: QuickCaptureFormProps) {
  const queryClient = useQueryClient()
  const workspace = useQuery({ queryKey: ["content-workspace"], queryFn: getContentWorkspace, enabled: !orgOverride })
  const organizationId = orgOverride ?? workspace.data?.organization?.id
  const categoriesQuery = useQuery({
    queryKey: ["source-categories", organizationId],
    queryFn: () => loadCategories(organizationId!),
    enabled: Boolean(organizationId),
  })
  const [link, setLink] = useState(initialUrl ?? "")
  const [title, setTitle] = useState(initialTitle ?? "")
  const [note, setNote] = useState("")
  const [categoryId, setCategoryId] = useState<number | null>(null)
  const [intent, setIntent] = useState<QuickCaptureIntent>("capture_only")
  const [selected, setSelected] = useState<Platform[]>([])
  const [result, setResult] = useState<QuickCaptureResult | null>(null)
  // One key per distinct submission: a retry of the same input reuses it (server dedupes), any edit resets it.
  const keyRef = useRef<string | null>(null)
  const inFlight = useRef(false)
  const linkText = link.trim()
  const parsedLink = parseCaptureInput(linkText)
  const url = parsedLink.url
  const linkInvalid = linkText !== "" && url === null
  const summary = note.trim()
  const canSubmit = Boolean(organizationId) && !linkInvalid && (url !== null || summary !== "")

  const mutation = useMutation({
    mutationFn: submit,
    onSuccess: (data) => {
      setResult(data)
      keyRef.current = null
      setLink("")
      setTitle("")
      setNote("")
      void queryClient.invalidateQueries({ queryKey: ["agent-jobs"] })
    },
    onSettled: () => {
      inFlight.current = false
    },
  })

  const edit = <T,>(setter: (v: T) => void) => (v: T) => {
    keyRef.current = null
    mutation.reset()
    setter(v)
  }

  /** Pasting "link + a few words" into the link box moves the words to the summary (if it is still empty). */
  const onLinkChange = (value: string) => {
    const parsed = parseCaptureInput(value)
    if (parsed.kind === "url_with_note" && summary === "") {
      edit(setLink)(parsed.url ?? "")
      setNote(parsed.note ?? "")
      return
    }
    edit(setLink)(value)
  }

  const onSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    if (inFlight.current || !organizationId || !canSubmit) return
    inFlight.current = true
    keyRef.current ??= newCaptureIdempotencyKey()
    setResult(null)
    mutation.mutate({
      organizationId,
      url,
      note: summary || null,
      title: title.trim() || null,
      categoryId,
      intent,
      platforms: intent === "auto_draft" ? selected : [],
      idempotencyKey: keyRef.current,
    })
  }

  if (!orgOverride && workspace.isSuccess && !organizationId) {
    return <Alert><AlertTitle>账号尚未加入组织</AlertTitle><AlertDescription>请先完成组织初始化。</AlertDescription></Alert>
  }

  return (
    <form className="space-y-4" onSubmit={onSubmit} aria-label="速记">
      <div className="space-y-2">
        <Label htmlFor="quick-capture-url">链接</Label>
        <Input
          id="quick-capture-url"
          autoFocus={autoFocus}
          inputMode="url"
          maxLength={600}
          placeholder="https://x.com/… · 公众号文章 · Reddit 帖子"
          value={link}
          aria-invalid={linkInvalid || undefined}
          onChange={(e) => onLinkChange(e.target.value)}
        />
        {linkInvalid && <p className="text-xs text-destructive">请填写不含账号密码的 http(s) 链接（≤512 字符）。</p>}
      </div>

      <div className="space-y-2">
        <Label htmlFor="quick-capture-title">标题（可选）</Label>
        <Input
          id="quick-capture-title"
          maxLength={TITLE_MAX}
          placeholder="让以后一眼认出这是什么，不填则取摘要或链接"
          value={title}
          onChange={(e) => edit(setTitle)(e.target.value)}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="quick-capture-note">一句话说明或摘要</Label>
        <Textarea
          id="quick-capture-note"
          rows={3}
          maxLength={NOTE_MAX}
          placeholder="讲了什么、为什么存它、想从什么角度写；没有链接时就写你的想法"
          value={note}
          onChange={(e) => edit(setNote)(e.target.value)}
        />
      </div>

      <div className="space-y-2">
        <Label>分类（可选）</Label>
        <CategorySelect
          categories={categoriesQuery.data ?? []}
          value={categoryId}
          onChange={edit(setCategoryId)}
          allOptionLabel="不分类"
          ariaLabel="选择分类"
        />
      </div>

      <div className="grid grid-cols-2 gap-2" role="group" aria-label="意图">
        <Button type="button" variant={intent === "capture_only" ? "default" : "outline"} aria-pressed={intent === "capture_only"} onClick={() => edit(setIntent)("capture_only")}>
          <BookmarkPlusIcon />仅收录
        </Button>
        <Button type="button" variant={intent === "auto_draft" ? "default" : "outline"} aria-pressed={intent === "auto_draft"} onClick={() => edit(setIntent)("auto_draft")}>
          <SparklesIcon />自动出稿到待审
        </Button>
      </div>

      {intent === "auto_draft" && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">母稿之外再生成这些平台稿（可不选）</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {platformKeys.map((p) => (
              <label key={p} className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={selected.includes(p)}
                  onCheckedChange={(checked) => edit(setSelected)(checked ? [...selected, p] : selected.filter((x) => x !== p))}
                />
                {platformLabels[p]}
              </label>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">Agent 只产出提案，需你在稿件页采纳并审核；不会自动发布。</p>
        </fieldset>
      )}

      {mutation.isError && (
        <Alert variant="destructive"><AlertTitle>没有保存</AlertTitle><AlertDescription>{(mutation.error as Error).message} 可直接重试，不会重复创建。</AlertDescription></Alert>
      )}

      {result && (
        <Alert>
          <CheckCircle2Icon />
          <AlertTitle>{result.duplicate ? "已收录过（返回原结果）" : result.intent === "auto_draft" ? `已建事项，${result.documents.length} 篇稿件进入出稿队列` : "已收进收件箱"}</AlertTitle>
          <AlertDescription className="flex flex-wrap gap-3">
            {result.itemPath ? <Link to={result.itemPath} onClick={onNavigate}>打开事项</Link> : <Link to={result.inboxPath} onClick={onNavigate}>查看收件箱</Link>}
            {result.documents.length > 0 && <Link to="/tasks" onClick={onNavigate}>查看任务进度</Link>}
          </AlertDescription>
        </Alert>
      )}

      <Button type="submit" className="w-full" disabled={mutation.isPending || !canSubmit}>
        {mutation.isPending ? <><Spinner />提交中</> : intent === "auto_draft" ? "收录并自动出稿" : "收录"}
      </Button>
    </form>
  )
}
