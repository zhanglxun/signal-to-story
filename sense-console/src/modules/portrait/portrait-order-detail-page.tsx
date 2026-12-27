import { useEffect, useMemo, useState } from "react"
import { Link, useParams } from "react-router"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  ArrowLeftIcon,
  CheckCircle2Icon,
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  ImagePlusIcon,
  PlayIcon,
  PlusIcon,
  RefreshCwIcon,
  SaveIcon,
  SparklesIcon,
  Trash2Icon,
  UploadIcon,
  Wand2Icon,
} from "lucide-react"

import { PageHeader } from "@/components/page-header"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button, buttonVariants } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import {
  formatDateTime,
  formatYuan,
  PORTRAIT_ASPECT_RATIOS,
  PORTRAIT_CHANNEL_LABELS,
  PORTRAIT_CLI_LABELS,
  PORTRAIT_COPY_MODEL_LABELS,
  PORTRAIT_FULFILLMENT_LABELS,
  PORTRAIT_PAY_STATUS_LABELS,
  type PortraitAspectRatio,
  type PortraitCliKey,
  type PortraitCopyModel,
  type PortraitFrame,
  type PortraitFulfillmentStatus,
  type PortraitOrder,
  type PortraitOrderPayload,
  type PortraitSubject,
} from "./contracts"
import { formatFramePromptForModel } from "./prompt-adapters"
import {
  enqueuePortraitJob,
  getPortraitOrder,
  listPortraitOrderJobs,
  listPortraitStyles,
  updatePortraitOrder,
  uploadAndRegisterPortraitAsset,
} from "./service"

const STEP_LABELS = ["1. 收集原图", "2. AI 导演分镜", "3. 逐帧出图", "4. 选片与手工交付"] as const

function currentStepIndex(order: PortraitOrder, payload: PortraitOrderPayload): number {
  if (order.fulfillmentStatus === "delivered") return 4
  const frames = payload.frames ?? []
  const hasOutputs = frames.some((f) => (f.outputs?.length ?? 0) > 0)
  if (hasOutputs) return 3
  if (frames.length > 0 || order.fulfillmentStatus === "planning" || order.fulfillmentStatus === "generating") return 2
  return 1
}

export function PortraitOrderDetailPage() {
  const { orderId } = useParams<{ orderId: string }>()
  const queryClient = useQueryClient()

  const orderQuery = useQuery({
    queryKey: ["portrait", "order", orderId],
    queryFn: () => getPortraitOrder(orderId!),
    enabled: Boolean(orderId),
  })
  const order = orderQuery.data
  const organizationId = order?.organizationId

  const stylesQuery = useQuery({
    queryKey: ["portrait", "styles", organizationId],
    queryFn: () => listPortraitStyles(organizationId!),
    enabled: Boolean(organizationId),
  })

  const jobsQuery = useQuery({
    queryKey: ["portrait", "order-jobs", organizationId, orderId],
    queryFn: () => listPortraitOrderJobs(organizationId!, orderId!),
    enabled: Boolean(organizationId && orderId),
    refetchInterval: (query) => {
      const list = query.state.data ?? []
      return list.some((j) => j.status === "queued" || j.status === "running") ? 4_000 : false
    },
  })

  const [draftOverride, setDraftOverride] = useState<PortraitOrderPayload | null>(null)
  const [cliKeyOverride, setCliKeyOverride] = useState<PortraitCliKey | null>(null)
  const [copyModel, setCopyModel] = useState<PortraitCopyModel>("gemini")
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [uploadingKey, setUploadingKey] = useState<string | null>(null)

  const draft: PortraitOrderPayload = useMemo(() => draftOverride ?? order?.payload ?? {}, [draftOverride, order?.payload])
  const cliKey: PortraitCliKey = cliKeyOverride ?? order?.payload?.cli_key ?? "gemini"
  const dirty = draftOverride !== null || cliKeyOverride !== null

  // Auto-refresh order when a running job finishes
  const activeJobs = (jobsQuery.data ?? []).filter((j) => j.status === "queued" || j.status === "running")
  useEffect(() => {
    if (!orderId || activeJobs.length === 0) return
    const timer = setInterval(() => {
      if (!dirty) void queryClient.invalidateQueries({ queryKey: ["portrait", "order", orderId] })
    }, 5_000)
    return () => clearInterval(timer)
  }, [orderId, activeJobs.length, dirty, queryClient])

  const styles = useMemo(() => stylesQuery.data ?? [], [stylesQuery.data])
  const selectedStyle = useMemo(
    () =>
      styles.find(
        (s) =>
          (draft.style_example_id != null && s.id === draft.style_example_id) ||
          (draft.style_key && s.styleKey === draft.style_key),
      ) ?? null,
    [styles, draft.style_example_id, draft.style_key],
  )

  const refreshAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["portrait", "order", orderId] })
    void queryClient.invalidateQueries({ queryKey: ["portrait", "order-jobs", organizationId, orderId] })
    void queryClient.invalidateQueries({ queryKey: ["portrait", "orders"] })
  }

  const patchDraft = (updater: (prev: PortraitOrderPayload) => PortraitOrderPayload) => {
    setDraftOverride((prev) => updater(prev ?? order?.payload ?? {}))
  }

  const saveMutation = useMutation({
    mutationFn: async (overrides?: { fulfillmentStatus?: PortraitFulfillmentStatus; payload?: PortraitOrderPayload }) => {
      const nextPayload = { ...(overrides?.payload ?? draft), cli_key: cliKey }
      return updatePortraitOrder({
        orderId: orderId!,
        fulfillmentStatus: overrides?.fulfillmentStatus,
        payload: nextPayload,
      })
    },
    onSuccess: () => {
      setDraftOverride(null)
      setCliKeyOverride(null)
      setErrorMsg(null)
      setNotice("订单制作台内容已保存。")
      refreshAll()
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : "保存失败。"),
  })

  const dispatchMutation = useMutation({
    mutationFn: async (input: { jobKind: "portrait_plan" | "portrait_generate"; frameIndexes?: number[] | null }) => {
      if (dirty) {
        await updatePortraitOrder({ orderId: orderId!, payload: { ...draft, cli_key: cliKey } })
        setDraftOverride(null)
        setCliKeyOverride(null)
      }
      return enqueuePortraitJob({
        orderId: orderId!,
        jobKind: input.jobKind,
        cliKey,
        frameIndexes: input.frameIndexes,
      })
    },
    onSuccess: (_res, vars) => {
      setErrorMsg(null)
      setNotice(
        vars.jobKind === "portrait_plan"
          ? `已派发「AI 导演分镜规划」到本机 ${PORTRAIT_CLI_LABELS[cliKey]}，请保持本机 worker 运行。`
          : `已派发「逐帧生图」任务到本机 ${PORTRAIT_CLI_LABELS[cliKey]}，生成后将自动上传七牛云并回填本页。`,
      )
      refreshAll()
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : "派发本地 CLI 任务失败。"),
  })

  const handleAddSubject = (role: string) => {
    patchDraft((prev) => {
      const list = prev.subjects ?? []
      return {
        ...prev,
        subjects: [...list, { id: `sub_${Date.now().toString(36)}`, role, note: "", assets: [] }],
      }
    })
  }

  const handleUploadSubjectPhotos = async (subject: PortraitSubject, files: FileList | null) => {
    if (!files || files.length === 0 || !organizationId || !order) return
    setUploadingKey(`sub:${subject.id}`)
    setErrorMsg(null)
    try {
      const uploadedRefs: PortraitSubject["assets"] = []
      for (const file of Array.from(files)) {
        const ref = await uploadAndRegisterPortraitAsset({
          organizationId,
          orderId: order.id,
          category: "ref_photo",
          name: `${order.orderNo}-${subject.role}-${file.name.slice(0, 40)}`,
          file,
          metadata: { subject_id: subject.id, subject_role: subject.role, source: "upload" },
        })
        uploadedRefs.push(ref)
      }
      const nextSubjects = (draft.subjects ?? []).map((s) =>
        s.id === subject.id ? { ...s, assets: [...(s.assets ?? []), ...uploadedRefs] } : s,
      )
      const nextPayload: PortraitOrderPayload = { ...draft, subjects: nextSubjects, cli_key: cliKey }
      await saveMutation.mutateAsync({ payload: nextPayload })
      setNotice(`已上传 ${uploadedRefs.length} 张「${subject.role}」参考照到七牛云并登记入 assets 资产表。`)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "上传参考照失败。")
    } finally {
      setUploadingKey(null)
    }
  }

  const handleManualFrameOutput = async (frame: PortraitFrame, file: File | undefined) => {
    if (!file || !organizationId || !order) return
    setUploadingKey(`frame:${frame.index}`)
    setErrorMsg(null)
    try {
      const ref = await uploadAndRegisterPortraitAsset({
        organizationId,
        orderId: order.id,
        category: "frame_output",
        name: `${order.orderNo}-第${String(frame.index).padStart(2, "0")}帧-${frame.story_beat.slice(0, 24)}`,
        file,
        metadata: { frame_index: frame.index, source: "manual_backfill" },
      })
      const nextFrames = (draft.frames ?? []).map((f) =>
        f.index === frame.index
          ? {
              ...f,
              status: "succeeded" as const,
              outputs: [...(f.outputs ?? []), ref],
              selected_asset_id: f.selected_asset_id ?? ref.asset_id,
            }
          : f,
      )
      const nextPayload: PortraitOrderPayload = { ...draft, frames: nextFrames, cli_key: cliKey }
      await saveMutation.mutateAsync({
        fulfillmentStatus: order.fulfillmentStatus === "delivered" ? "delivered" : "in_review",
        payload: nextPayload,
      })
      setNotice(`第 ${frame.index} 帧成片已上传七牛云并登记入 assets。`)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "上传成片失败。")
    } finally {
      setUploadingKey(null)
    }
  }

  const handleUploadContactSheet = async (file: File | undefined) => {
    if (!file || !organizationId || !order) return
    setUploadingKey("contact_sheet")
    setErrorMsg(null)
    try {
      const ref = await uploadAndRegisterPortraitAsset({
        organizationId,
        orderId: order.id,
        category: "contact_sheet",
        name: `${order.orderNo}-九宫格样片`,
        file,
        metadata: { source: "manual_backfill" },
      })
      await saveMutation.mutateAsync({ payload: { ...draft, contact_sheet: ref, cli_key: cliKey } })
      setNotice("九宫格样片已上传并登记入 assets。")
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "上传九宫格失败。")
    } finally {
      setUploadingKey(null)
    }
  }

  const handleCopyPrompt = async (frame: PortraitFrame) => {
    const text = formatFramePromptForModel({ frame, payload: draft, style: selectedStyle, model: copyModel })
    try {
      await navigator.clipboard.writeText(text)
      setNotice(`已复制第 ${frame.index} 帧的 ${PORTRAIT_COPY_MODEL_LABELS[copyModel]} 提示词。`)
    } catch {
      setErrorMsg("浏览器未授予剪贴板权限，请手动全选文本框复制。")
    }
  }

  if (orderQuery.isLoading) {
    return <p className="text-sm text-muted-foreground">正在加载客片订单与制作台…</p>
  }

  if (!order) {
    return (
      <div className="space-y-4">
        <Link to="/portrait/orders" className={buttonVariants({ variant: "outline", size: "sm" })}>
          <ArrowLeftIcon data-icon="inline-start" />
          返回客片订单
        </Link>
        <Alert variant="destructive">
          <AlertTitle>未找到写真订单</AlertTitle>
          <AlertDescription>订单不存在或当前账号没有查看权限。</AlertDescription>
        </Alert>
      </div>
    )
  }

  const subjects = draft.subjects ?? []
  const frames = draft.frames ?? []
  const stepIdx = currentStepIndex(order, draft)
  const pendingFrameIndexes = frames.filter((f) => (f.outputs?.length ?? 0) === 0).map((f) => f.index)
  const selectedOutputs = frames
    .map((f) => {
      const chosen = f.outputs?.find((o) => o.asset_id === f.selected_asset_id) ?? f.outputs?.[f.outputs.length - 1]
      return chosen ? { frame: f, asset: chosen } : null
    })
    .filter((item): item is { frame: PortraitFrame; asset: NonNullable<PortraitFrame["outputs"]>[number] } => Boolean(item))

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Link to="/portrait/orders" className="inline-flex items-center gap-1 hover:text-foreground">
          <ArrowLeftIcon className="size-3.5" />
          客片订单
        </Link>
        <span>/</span>
        <span className="font-mono">{order.orderNo}</span>
      </div>

      <PageHeader
        title={order.planName}
        description={`${PORTRAIT_CHANNEL_LABELS[order.channel]} · ${formatYuan(order.amountCents)} · ${PORTRAIT_PAY_STATUS_LABELS[order.status]}${order.externalTradeNo ? ` · 外部单号 ${order.externalTradeNo}` : ""}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={order.fulfillmentStatus === "delivered" ? "default" : "secondary"}>
              {PORTRAIT_FULFILLMENT_LABELS[order.fulfillmentStatus]}
            </Badge>
            <Button variant="outline" size="sm" onClick={refreshAll}>
              <RefreshCwIcon data-icon="inline-start" />
              刷新
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!dirty || saveMutation.isPending}
              onClick={() => saveMutation.mutate({})}
            >
              <SaveIcon data-icon="inline-start" />
              {saveMutation.isPending ? "保存中…" : dirty ? "保存改动" : "已保存"}
            </Button>
            {order.fulfillmentStatus !== "delivered" && (
              <Button
                size="sm"
                disabled={saveMutation.isPending}
                onClick={() =>
                  saveMutation.mutate({
                    fulfillmentStatus: "delivered",
                    payload: { ...draft, delivered_at: new Date().toISOString() },
                  })
                }
              >
                <CheckCircle2Icon data-icon="inline-start" />
                标记已手工交付
              </Button>
            )}
          </div>
        }
      />

      {/* 4-step workflow progress strip */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {STEP_LABELS.map((label, i) => {
          const active = i + 1 <= stepIdx
          return (
            <div
              key={label}
              className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                active ? "border-primary/40 bg-primary/10 text-primary" : "bg-muted/40 text-muted-foreground"
              }`}
            >
              {label}
            </div>
          )
        })}
      </div>

      {notice && (
        <Alert>
          <AlertTitle>提示</AlertTitle>
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      )}
      {errorMsg && (
        <Alert variant="destructive">
          <AlertTitle>操作失败</AlertTitle>
          <AlertDescription>{errorMsg}</AlertDescription>
        </Alert>
      )}

      <Tabs defaultValue="subjects" className="space-y-4">
        <TabsList>
          <TabsTrigger value="subjects">
            1. 客单与原图（{subjects.reduce((n, s) => n + (s.assets?.length ?? 0), 0)} 张）
          </TabsTrigger>
          <TabsTrigger value="studio">
            2. 导演分镜与 CLI 出图（{frames.length} 帧）
          </TabsTrigger>
          <TabsTrigger value="delivery">
            3. 选片与手工交付（{selectedOutputs.length} 张入选）
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: Order brief & Multi-person/pet reference photos */}
        <TabsContent value="subjects" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">风格与拍摄规格</CardTitle>
              <CardDescription>选定风格后会把风格主提示词、禁忌项与构图规则注入本地 CLI 导演。</CardDescription>
            </CardHeader>
            <CardContent>
              <FieldGroup className="gap-3">
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <Field>
                    <FieldLabel>选用风格</FieldLabel>
                    <NativeSelect
                      value={draft.style_example_id ? String(draft.style_example_id) : ""}
                      onChange={(e) => {
                        const chosen = styles.find((s) => String(s.id) === e.target.value)
                        patchDraft((prev) => ({
                          ...prev,
                          style_example_id: chosen?.id ?? null,
                          style_key: chosen?.styleKey ?? null,
                          style_title: chosen?.title ?? null,
                          aspect_ratio: chosen?.styleMeta.default_aspect_ratio ?? prev.aspect_ratio ?? "3:4",
                        }))
                      }}
                    >
                      <NativeSelectOption value="">请选择风格</NativeSelectOption>
                      {styles.map((s) => (
                        <NativeSelectOption key={s.id} value={String(s.id)}>
                          {s.title}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </Field>
                  <Field>
                    <FieldLabel>画幅比例</FieldLabel>
                    <NativeSelect
                      value={draft.aspect_ratio ?? "3:4"}
                      onChange={(e) => patchDraft((prev) => ({ ...prev, aspect_ratio: e.target.value as PortraitAspectRatio }))}
                    >
                      {PORTRAIT_ASPECT_RATIOS.map((r) => (
                        <NativeSelectOption key={r} value={r}>
                          {r}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </Field>
                  <Field>
                    <FieldLabel>目标帧数</FieldLabel>
                    <Input
                      type="number"
                      min={1}
                      max={12}
                      value={draft.frame_count ?? 9}
                      onChange={(e) =>
                        patchDraft((prev) => ({ ...prev, frame_count: Math.max(1, Math.min(12, Number(e.target.value) || 9)) }))
                      }
                    />
                  </Field>
                  <Field>
                    <FieldLabel>客户联系 / 邮箱</FieldLabel>
                    <Input
                      value={draft.customer_email ?? draft.customer_contact ?? ""}
                      onChange={(e) =>
                        patchDraft((prev) => ({ ...prev, customer_contact: e.target.value, customer_email: e.target.value }))
                      }
                      placeholder="闲鱼ID / 微信 / 邮箱"
                    />
                  </Field>
                </div>
                <Field>
                  <FieldLabel>客户补充要求（服饰、眼镜、身高差、场景偏好等）</FieldLabel>
                  <Textarea
                    rows={2}
                    value={draft.requirements ?? ""}
                    onChange={(e) => patchDraft((prev) => ({ ...prev, requirements: e.target.value }))}
                    placeholder="例如：男方戴黑框眼镜不要去掉；女方保留微卷长发；避免过度瘦脸磨皮"
                  />
                </Field>
              </FieldGroup>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div>
                <CardTitle className="text-base">人物 / 宠物主体与参考照（七牛云直传 · 登记入 assets）</CardTitle>
                <CardDescription>支持单人、双人情侣、多人合影及宠物家庭；每个主体可上传多张正脸/半身参考照。</CardDescription>
              </div>
              <CardAction>
                <div className="flex flex-wrap gap-1.5">
                  <Button variant="outline" size="sm" onClick={() => handleAddSubject("新娘")}>
                    <PlusIcon data-icon="inline-start" />
                    新娘
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => handleAddSubject("新郎")}>
                    <PlusIcon data-icon="inline-start" />
                    新郎
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => handleAddSubject("人物")}>
                    <PlusIcon data-icon="inline-start" />
                    人物
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => handleAddSubject("宠物")}>
                    <PlusIcon data-icon="inline-start" />
                    宠物
                  </Button>
                </div>
              </CardAction>
            </CardHeader>
            <CardContent className="space-y-4">
              {subjects.length === 0 ? (
                <p className="text-sm text-muted-foreground">点击右上角添加拍摄主体（如新娘、新郎、宠物），再为每个主体上传参考照。</p>
              ) : (
                subjects.map((subject) => (
                  <div key={subject.id} className="space-y-3 rounded-lg border p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        className="w-32"
                        value={subject.role}
                        onChange={(e) =>
                          patchDraft((prev) => ({
                            ...prev,
                            subjects: (prev.subjects ?? []).map((s) =>
                              s.id === subject.id ? { ...s, role: e.target.value } : s,
                            ),
                          }))
                        }
                        placeholder="主体角色"
                      />
                      <Input
                        className="min-w-48 flex-1"
                        value={subject.note ?? ""}
                        onChange={(e) =>
                          patchDraft((prev) => ({
                            ...prev,
                            subjects: (prev.subjects ?? []).map((s) =>
                              s.id === subject.id ? { ...s, note: e.target.value } : s,
                            ),
                          }))
                        }
                        placeholder="特征备注（如：黑框眼镜、长直发、橘猫白肚皮）"
                      />
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-3 py-2 text-xs font-medium hover:bg-accent">
                        <UploadIcon className="size-3.5" />
                        {uploadingKey === `sub:${subject.id}` ? "上传中…" : "上传参考照（可多选）"}
                        <input
                          type="file"
                          multiple
                          accept="image/jpeg,image/png,image/webp"
                          className="hidden"
                          disabled={uploadingKey === `sub:${subject.id}`}
                          onChange={(e) => void handleUploadSubjectPhotos(subject, e.target.files)}
                        />
                      </label>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="text-destructive"
                        aria-label="删除主体"
                        onClick={() =>
                          patchDraft((prev) => ({
                            ...prev,
                            subjects: (prev.subjects ?? []).filter((s) => s.id !== subject.id),
                          }))
                        }
                      >
                        <Trash2Icon className="size-4" />
                      </Button>
                    </div>
                    {(subject.assets?.length ?? 0) > 0 && (
                      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                        {subject.assets.map((asset) => (
                          <div key={asset.asset_id} className="group relative overflow-hidden rounded-md border bg-muted">
                            <img src={asset.url} alt={asset.name ?? subject.role} className="aspect-square w-full object-cover" />
                            <button
                              type="button"
                              aria-label="移除参考照"
                              className="absolute top-1 right-1 rounded bg-background/85 px-1.5 py-0.5 text-[10px] text-destructive opacity-0 transition group-hover:opacity-100"
                              onClick={() =>
                                patchDraft((prev) => ({
                                  ...prev,
                                  subjects: (prev.subjects ?? []).map((s) =>
                                    s.id === subject.id
                                      ? { ...s, assets: s.assets.filter((a) => a.asset_id !== asset.asset_id) }
                                      : s,
                                  ),
                                }))
                              }
                            >
                              移除
                            </button>
                            <div className="truncate px-1.5 py-1 font-mono text-[10px] text-muted-foreground">
                              #{asset.asset_id}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 2: Director Shot Plan & Local CLI Generation */}
        <TabsContent value="studio" className="space-y-4">
          <Card>
            <CardHeader>
              <div>
                <CardTitle className="text-base">本机 CLI 导演与生图控制</CardTitle>
                <CardDescription>
                  任务入队 `agent_jobs`，由你本机 `workers/agent` 节点调度 Pro 订阅 CLI 隔离运行，成片直传七牛云并登记 `assets`。
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <NativeSelect
                  aria-label="选择本机 CLI 运行时"
                  value={cliKey}
                  onChange={(e) => setCliKeyOverride(e.target.value as PortraitCliKey)}
                >
                  {(Object.keys(PORTRAIT_CLI_LABELS) as PortraitCliKey[]).map((k) => (
                    <NativeSelectOption key={k} value={k}>
                      {PORTRAIT_CLI_LABELS[k]}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
                <Button
                  disabled={dispatchMutation.isPending}
                  onClick={() => dispatchMutation.mutate({ jobKind: "portrait_plan" })}
                >
                  <SparklesIcon data-icon="inline-start" />
                  AI 规划分镜（CLI）
                </Button>
                <Button
                  variant="outline"
                  disabled={dispatchMutation.isPending || frames.length === 0}
                  onClick={() => dispatchMutation.mutate({ jobKind: "portrait_generate", frameIndexes: [frames[0]?.index ?? 1] })}
                >
                  <PlayIcon data-icon="inline-start" />
                  试拍第 1 帧
                </Button>
                <Button
                  variant="outline"
                  disabled={dispatchMutation.isPending || frames.length === 0}
                  onClick={() =>
                    dispatchMutation.mutate({
                      jobKind: "portrait_generate",
                      frameIndexes: pendingFrameIndexes.length > 0 ? pendingFrameIndexes : null,
                    })
                  }
                >
                  <Wand2Icon data-icon="inline-start" />
                  {pendingFrameIndexes.length > 0
                    ? `批量生成剩余 ${pendingFrameIndexes.length} 帧`
                    : "重新批量生成全部"}
                </Button>
                <div className="ml-auto flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">复制提示词适配：</span>
                  <NativeSelect
                    aria-label="提示词复制目标模型"
                    value={copyModel}
                    onChange={(e) => setCopyModel(e.target.value as PortraitCopyModel)}
                  >
                    {(Object.keys(PORTRAIT_COPY_MODEL_LABELS) as PortraitCopyModel[]).map((m) => (
                      <NativeSelectOption key={m} value={m}>
                        {PORTRAIT_COPY_MODEL_LABELS[m]}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </div>
              </div>

              {(jobsQuery.data ?? []).length > 0 && (
                <div className="rounded-lg border bg-muted/40 p-2.5 text-xs">
                  <div className="mb-1 font-medium text-foreground">最近本机 CLI 任务</div>
                  <div className="space-y-1">
                    {(jobsQuery.data ?? []).slice(0, 4).map((job) => (
                      <div key={job.id} className="flex flex-wrap items-center justify-between gap-2">
                        <span>
                          <Badge variant={job.status === "succeeded" ? "default" : job.status === "failed" ? "destructive" : "secondary"}>
                            {job.status}
                          </Badge>{" "}
                          {job.kind === "portrait_plan" ? "导演分镜规划" : "逐帧生图"} · CLI:{" "}
                          {String(job.payload.cli_key ?? "gemini")}
                          {job.error ? ` · ${job.error}` : ""}
                        </span>
                        <span className="text-muted-foreground">{formatDateTime(job.updatedAt)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {draft.creative_brief && (
                <div className="rounded-lg border p-3 text-sm">
                  <div className="mb-1 flex flex-wrap items-center gap-2 font-medium">
                    <span>创意简报</span>
                    {draft.diversity_check && (
                      <Badge variant={draft.diversity_check.passed ? "default" : "destructive"}>
                        {draft.diversity_check.passed ? "6 项多样性检查通过" : `待优化 ${draft.diversity_check.issues?.length ?? 0} 项`}
                      </Badge>
                    )}
                  </div>
                  <p className="text-muted-foreground">{draft.creative_brief}</p>
                  {draft.diversity_check && !draft.diversity_check.passed && (draft.diversity_check.issues?.length ?? 0) > 0 && (
                    <ul className="mt-2 list-disc pl-5 text-xs text-destructive">
                      {draft.diversity_check.issues!.map((issue, idx) => (
                        <li key={`${issue.code}-${idx}`}>{issue.message}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          <div className="flex items-center justify-between">
            <h3 className="text-sm font-medium">分镜列表（每帧独立提示词 · 逐帧生图）</h3>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                patchDraft((prev) => {
                  const list = prev.frames ?? []
                  const nextIdx = list.reduce((m, f) => Math.max(m, f.index), 0) + 1
                  return {
                    ...prev,
                    frames: [
                      ...list,
                      {
                        index: nextIdx,
                        story_beat: `第 ${nextIdx} 帧场景`,
                        shot_size: "互动中景",
                        composition: "三分法构图",
                        action: "自然牵手互动",
                        expression_gaze: "彼此对视微笑",
                        camera_foreground: "50mm平视",
                        location_prop: "主场景",
                        prompt: "",
                        status: "planned",
                        outputs: [],
                      },
                    ],
                  }
                })
              }
            >
              <PlusIcon data-icon="inline-start" />
              手动添加分镜
            </Button>
          </div>

          {frames.length === 0 ? (
            <Card>
              <CardContent className="py-8 text-center text-sm text-muted-foreground">
                暂无分镜。先在第 1 步上传客户参考照并选好风格，然后点击上方「AI 规划分镜（CLI）」或「手动添加分镜」。
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {frames.map((frame) => (
                <Card key={frame.index} className="flex flex-col">
                  <CardHeader>
                    <div className="min-w-0">
                      <CardTitle className="text-sm">
                        第 {String(frame.index).padStart(2, "0")} 帧 · {frame.story_beat}
                      </CardTitle>
                      <CardDescription className="text-xs">
                        {frame.shot_size} · {frame.composition} · {frame.location_prop}
                      </CardDescription>
                    </div>
                    <CardAction>
                      <Badge variant={(frame.outputs?.length ?? 0) > 0 ? "default" : "outline"}>
                        {(frame.outputs?.length ?? 0) > 0 ? `已出 ${frame.outputs.length} 张` : "待生图"}
                      </Badge>
                    </CardAction>
                  </CardHeader>
                  <CardContent className="flex flex-1 flex-col gap-2.5 text-xs">
                    <div className="grid grid-cols-2 gap-1.5 rounded-md bg-muted/40 p-2 text-muted-foreground">
                      <div>动作：{frame.action}</div>
                      <div>表情视线：{frame.expression_gaze}</div>
                      <div className="col-span-2">机位前景：{frame.camera_foreground}</div>
                    </div>
                    <Field>
                      <FieldLabel className="text-xs">独立生图提示词（可直接微调）</FieldLabel>
                      <Textarea
                        rows={3}
                        className="text-xs"
                        value={frame.prompt}
                        onChange={(e) =>
                          patchDraft((prev) => ({
                            ...prev,
                            frames: (prev.frames ?? []).map((f) =>
                              f.index === frame.index ? { ...f, prompt: e.target.value } : f,
                            ),
                          }))
                        }
                      />
                    </Field>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button variant="outline" size="sm" onClick={() => void handleCopyPrompt(frame)}>
                        <CopyIcon data-icon="inline-start" />
                        复制提示词
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={dispatchMutation.isPending}
                        onClick={() => dispatchMutation.mutate({ jobKind: "portrait_generate", frameIndexes: [frame.index] })}
                      >
                        <PlayIcon data-icon="inline-start" />
                        单帧生图
                      </Button>
                      <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-medium hover:bg-accent">
                        <ImagePlusIcon className="size-3.5" />
                        {uploadingKey === `frame:${frame.index}` ? "上传中…" : "手动回填"}
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="hidden"
                          disabled={uploadingKey === `frame:${frame.index}`}
                          onChange={(e) => void handleManualFrameOutput(frame, e.target.files?.[0])}
                        />
                      </label>
                    </div>
                    {(frame.outputs?.length ?? 0) > 0 && (
                      <div className="grid grid-cols-3 gap-2 pt-1">
                        {frame.outputs.map((out) => {
                          const isSelected = frame.selected_asset_id === out.asset_id
                          return (
                            <button
                              key={out.asset_id}
                              type="button"
                              onClick={() =>
                                patchDraft((prev) => ({
                                  ...prev,
                                  frames: (prev.frames ?? []).map((f) =>
                                    f.index === frame.index ? { ...f, selected_asset_id: out.asset_id } : f,
                                  ),
                                }))
                              }
                              className={`relative overflow-hidden rounded-md border text-left ${
                                isSelected ? "ring-2 ring-primary" : ""
                              }`}
                            >
                              <img src={out.url} alt={`第${frame.index}帧`} className="aspect-[3/4] w-full object-cover" />
                              <div className="flex items-center justify-between px-1.5 py-1 text-[10px]">
                                <span className="font-mono">#{out.asset_id}</span>
                                {isSelected && <span className="font-medium text-primary">已入选</span>}
                              </div>
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        {/* TAB 3: Final Selection, Contact Sheet & Manual Delivery */}
        <TabsContent value="delivery" className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle className="text-base">入选交付成片（{selectedOutputs.length} 张）</CardTitle>
                <CardDescription>核对五官还原度与手部细节后逐张下载或打开原图手工交付给客户。</CardDescription>
              </CardHeader>
              <CardContent>
                {selectedOutputs.length === 0 ? (
                  <p className="text-sm text-muted-foreground">还没有成片。请先在第 2 步生成或手动回填成片。</p>
                ) : (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {selectedOutputs.map(({ frame, asset }) => (
                      <div key={`${frame.index}-${asset.asset_id}`} className="overflow-hidden rounded-lg border">
                        <img src={asset.url} alt={frame.story_beat} className="aspect-[3/4] w-full object-cover" />
                        <div className="flex items-center justify-between gap-1 p-2 text-xs">
                          <span className="truncate font-medium">
                            #{String(frame.index).padStart(2, "0")} {frame.story_beat}
                          </span>
                          <div className="flex shrink-0 items-center gap-1">
                            <a
                              href={asset.url}
                              target="_blank"
                              rel="noreferrer"
                              className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
                              aria-label="新窗口查看原图"
                            >
                              <ExternalLinkIcon className="size-3.5" />
                            </a>
                            <a
                              href={asset.url}
                              download={`${order.orderNo}-frame-${String(frame.index).padStart(2, "0")}.png`}
                              className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
                              aria-label="下载图片"
                            >
                              <DownloadIcon className="size-3.5" />
                            </a>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">3×3 九宫格样片与交付备注</CardTitle>
                <CardDescription>本机满 9 帧自动拼图上传，也支持手动上传样片拼图。</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex aspect-square items-center justify-center overflow-hidden rounded-lg border bg-muted/40">
                  {draft.contact_sheet?.url ? (
                    <img src={draft.contact_sheet.url} alt="九宫格样片" className="size-full object-cover" />
                  ) : (
                    <span className="px-4 text-center text-xs text-muted-foreground">暂无九宫格样片</span>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium hover:bg-accent">
                    <UploadIcon className="size-3.5" />
                    {uploadingKey === "contact_sheet" ? "上传中…" : "上传九宫格"}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      disabled={uploadingKey === "contact_sheet"}
                      onChange={(e) => void handleUploadContactSheet(e.target.files?.[0])}
                    />
                  </label>
                  {draft.contact_sheet?.url && (
                    <a
                      href={draft.contact_sheet.url}
                      target="_blank"
                      rel="noreferrer"
                      className={buttonVariants({ variant: "outline", size: "sm" })}
                    >
                      <DownloadIcon data-icon="inline-start" />
                      打开样片
                    </a>
                  )}
                </div>
                <Field>
                  <FieldLabel>手工交付备注</FieldLabel>
                  <Textarea
                    rows={3}
                    value={draft.delivery_note ?? ""}
                    onChange={(e) => patchDraft((prev) => ({ ...prev, delivery_note: e.target.value }))}
                    placeholder="记录网盘链接、已发闲鱼/邮箱时间、客户返修反馈等"
                  />
                </Field>
                {draft.delivered_at && (
                  <p className="text-xs text-muted-foreground">交付时间：{formatDateTime(draft.delivered_at)}</p>
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  )
}
