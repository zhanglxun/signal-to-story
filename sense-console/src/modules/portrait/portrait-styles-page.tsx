import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ImagePlusIcon, PencilIcon, PlusIcon, SparklesIcon, Trash2Icon } from "lucide-react"

import { PageHeader } from "@/components/page-header"
import { ConfirmDeleteDialog } from "@/components/shared/confirm-delete-dialog"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { Textarea } from "@/components/ui/textarea"
import { getContentWorkspace } from "@/services/content-workspace-service"
import { PORTRAIT_ASPECT_RATIOS, type PortraitAspectRatio, type PortraitStyle } from "./contracts"
import {
  deletePortraitStyle,
  listPortraitStyles,
  savePortraitStyle,
  seedPortraitStyles,
  uploadPortraitStyleCover,
} from "./service"

type StyleFormState = {
  id?: number
  styleKey: string
  title: string
  promptText: string
  negativePrompt: string
  exampleImageUrl: string
  status: "inbox" | "curated" | "archived"
  notes: string
  mood: string
  setting: string
  palette: string
  light: string
  wardrobe: string
  cameraLanguage: string
  defaultAspectRatio: PortraitAspectRatio
  defaultFrameCount: number
}

const EMPTY_FORM: StyleFormState = {
  styleKey: "",
  title: "",
  promptText: "",
  negativePrompt: "",
  exampleImageUrl: "",
  status: "curated",
  notes: "",
  mood: "",
  setting: "",
  palette: "",
  light: "",
  wardrobe: "",
  cameraLanguage: "",
  defaultAspectRatio: "3:4",
  defaultFrameCount: 9,
}

function formFromStyle(style: PortraitStyle): StyleFormState {
  return {
    id: style.id,
    styleKey: style.styleKey ?? "",
    title: style.title,
    promptText: style.promptText,
    negativePrompt: style.negativePrompt ?? "",
    exampleImageUrl: style.exampleImageUrl ?? "",
    status: style.status,
    notes: style.notes ?? "",
    mood: style.styleMeta.mood ?? "",
    setting: style.styleMeta.setting ?? "",
    palette: style.styleMeta.palette ?? "",
    light: style.styleMeta.light ?? "",
    wardrobe: style.styleMeta.wardrobe ?? "",
    cameraLanguage: style.styleMeta.camera_language ?? "",
    defaultAspectRatio: style.styleMeta.default_aspect_ratio ?? "3:4",
    defaultFrameCount: style.styleMeta.default_frame_count ?? 9,
  }
}

const statusLabel: Record<PortraitStyle["status"], string> = {
  curated: "已上架",
  inbox: "草稿",
  archived: "已停用",
}

export function PortraitStylesPage() {
  const queryClient = useQueryClient()
  const workspaceQuery = useQuery({ queryKey: ["content-workspace"], queryFn: getContentWorkspace })
  const organizationId = workspaceQuery.data?.organization?.id

  const stylesQuery = useQuery({
    queryKey: ["portrait", "styles", organizationId],
    queryFn: () => listPortraitStyles(organizationId!),
    enabled: Boolean(organizationId),
  })

  const [dialogOpen, setDialogOpen] = useState(false)
  const [form, setForm] = useState<StyleFormState>(EMPTY_FORM)
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [uploadingCover, setUploadingCover] = useState(false)

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["portrait", "styles", organizationId] })

  const seedMutation = useMutation({
    mutationFn: () => seedPortraitStyles(organizationId!),
    onSuccess: (count) => {
      setErrorMsg(null)
      setNotice(count > 0 ? `已导入 ${count} 套内置婚纱风格（ai-wedding-photo-skill）。` : "9 套内置婚纱风格均已存在，无需重复导入。")
      void invalidate()
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : "初始化风格库失败。"),
  })

  const saveMutation = useMutation({
    mutationFn: () =>
      savePortraitStyle({
        id: form.id,
        organizationId: organizationId!,
        styleKey: form.styleKey,
        title: form.title,
        promptText: form.promptText,
        negativePrompt: form.negativePrompt,
        exampleImageUrl: form.exampleImageUrl,
        status: form.status,
        notes: form.notes,
        styleMeta: {
          mood: form.mood.trim() || undefined,
          setting: form.setting.trim() || undefined,
          palette: form.palette.trim() || undefined,
          light: form.light.trim() || undefined,
          wardrobe: form.wardrobe.trim() || undefined,
          camera_language: form.cameraLanguage.trim() || undefined,
          default_aspect_ratio: form.defaultAspectRatio,
          default_frame_count: form.defaultFrameCount,
        },
      }),
    onSuccess: () => {
      setDialogOpen(false)
      setErrorMsg(null)
      setNotice(form.id ? "风格已更新。" : "已新增风格。")
      void invalidate()
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : "保存风格失败。"),
  })

  const handleCoverFile = async (file: File | undefined) => {
    if (!file || !organizationId) return
    setUploadingCover(true)
    setErrorMsg(null)
    try {
      const url = await uploadPortraitStyleCover(organizationId, file)
      setForm((prev) => ({ ...prev, exampleImageUrl: url }))
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "样图上传失败。")
    } finally {
      setUploadingCover(false)
    }
  }

  const openCreate = () => {
    setForm(EMPTY_FORM)
    setErrorMsg(null)
    setDialogOpen(true)
  }

  const openEdit = (style: PortraitStyle) => {
    setForm(formFromStyle(style))
    setErrorMsg(null)
    setDialogOpen(true)
  }

  const styles = stylesQuery.data ?? []

  return (
    <div className="space-y-4">
      <PageHeader
        title="人物写真风格库"
        description="复用提示词与图例表（usage_type = portrait_style）管理婚纱与人像风格模板，供客片订单直接选用与本地 CLI 导演参考。"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              disabled={!organizationId || seedMutation.isPending}
              onClick={() => seedMutation.mutate()}
            >
              <SparklesIcon data-icon="inline-start" />
              {seedMutation.isPending ? "导入中…" : "导入 9 套内置婚纱风格"}
            </Button>
            <Button disabled={!organizationId} onClick={openCreate}>
              <PlusIcon data-icon="inline-start" />
              新建风格
            </Button>
          </div>
        }
      />

      {notice && (
        <Alert>
          <AlertTitle>操作完成</AlertTitle>
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      )}

      {(errorMsg || stylesQuery.error) && (
        <Alert variant="destructive">
          <AlertTitle>操作失败</AlertTitle>
          <AlertDescription>{errorMsg ?? (stylesQuery.error instanceof Error ? stylesQuery.error.message : "加载失败")}</AlertDescription>
        </Alert>
      )}

      {styles.length === 0 && !stylesQuery.isLoading ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <SparklesIcon />
            </EmptyMedia>
            <EmptyTitle>还没有人物写真风格</EmptyTitle>
            <EmptyDescription>
              点击上方「导入 9 套内置婚纱风格」一键写入 ai-wedding-photo-skill 的 9 套精选风格，或手动新建自定义人像风格。
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button disabled={!organizationId || seedMutation.isPending} onClick={() => seedMutation.mutate()}>
              <SparklesIcon data-icon="inline-start" />
              一键导入 9 套风格
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {styles.map((style) => (
            <Card key={style.id} className="flex flex-col">
              <CardHeader>
                <div className="min-w-0">
                  <CardTitle className="truncate text-base">{style.title}</CardTitle>
                  <CardDescription className="truncate font-mono text-xs">{style.styleKey ?? `style-${style.id}`}</CardDescription>
                </div>
                <CardAction>
                  <Badge variant={style.status === "curated" ? "default" : "outline"}>{statusLabel[style.status]}</Badge>
                </CardAction>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col gap-3">
                <div className="relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-lg border bg-muted/50">
                  {style.exampleImageUrl ? (
                    <img src={style.exampleImageUrl} alt={style.title} loading="lazy" className="size-full object-cover" />
                  ) : (
                    <span className="text-xs text-muted-foreground">暂无样图（编辑可上传九宫格预览）</span>
                  )}
                </div>
                <p className="line-clamp-3 text-sm text-foreground/90">{style.promptText}</p>
                <div className="flex flex-wrap gap-1.5 text-xs">
                  {style.styleMeta.default_aspect_ratio && (
                    <Badge variant="secondary">画幅 {style.styleMeta.default_aspect_ratio}</Badge>
                  )}
                  {style.styleMeta.default_frame_count && (
                    <Badge variant="secondary">默认 {style.styleMeta.default_frame_count} 帧</Badge>
                  )}
                </div>
                {style.negativePrompt && (
                  <p className="line-clamp-2 text-xs text-muted-foreground">禁忌：{style.negativePrompt}</p>
                )}
              </CardContent>
              <CardFooter className="justify-end gap-2">
                <Button variant="outline" size="sm" onClick={() => openEdit(style)}>
                  <PencilIcon data-icon="inline-start" />
                  编辑
                </Button>
                <ConfirmDeleteDialog
                  trigger={
                    <Button variant="ghost" size="sm" className="text-destructive">
                      <Trash2Icon data-icon="inline-start" />
                      删除
                    </Button>
                  }
                  title="删除写真风格"
                  description={`确认删除风格「${style.title}」吗？已有订单中记录的风格快照不受影响。`}
                  mutationFn={() => deletePortraitStyle(organizationId!, style.id)}
                  invalidateKeys={[["portrait", "styles", organizationId]]}
                  successMessage="风格已删除。"
                />
              </CardFooter>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{form.id ? "编辑写真风格" : "新建写真风格"}</DialogTitle>
            <DialogDescription>风格规则将自动注入本地 CLI 导演的分镜规划与逐帧生图提示词。</DialogDescription>
          </DialogHeader>
          <FieldGroup className="gap-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel>风格名称 *</FieldLabel>
                <Input
                  value={form.title}
                  onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                  placeholder="例如：日系胶片自然风"
                />
              </Field>
              <Field>
                <FieldLabel>风格标识（style_key）*</FieldLabel>
                <Input
                  value={form.styleKey}
                  onChange={(e) => setForm((p) => ({ ...p, styleKey: e.target.value }))}
                  placeholder="例如：japanese-film-natural"
                />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field>
                <FieldLabel>状态</FieldLabel>
                <NativeSelect
                  value={form.status}
                  onChange={(e) => setForm((p) => ({ ...p, status: e.target.value as StyleFormState["status"] }))}
                >
                  <NativeSelectOption value="curated">已上架</NativeSelectOption>
                  <NativeSelectOption value="inbox">草稿</NativeSelectOption>
                  <NativeSelectOption value="archived">已停用</NativeSelectOption>
                </NativeSelect>
              </Field>
              <Field>
                <FieldLabel>默认画幅</FieldLabel>
                <NativeSelect
                  value={form.defaultAspectRatio}
                  onChange={(e) => setForm((p) => ({ ...p, defaultAspectRatio: e.target.value as PortraitAspectRatio }))}
                >
                  {PORTRAIT_ASPECT_RATIOS.map((r) => (
                    <NativeSelectOption key={r} value={r}>
                      {r}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
              <Field>
                <FieldLabel>默认帧数</FieldLabel>
                <Input
                  type="number"
                  min={1}
                  max={12}
                  value={form.defaultFrameCount}
                  onChange={(e) => setForm((p) => ({ ...p, defaultFrameCount: Number(e.target.value) || 9 }))}
                />
              </Field>
            </div>
            <Field>
              <FieldLabel>风格主指导提示词 *</FieldLabel>
              <Textarea
                rows={3}
                value={form.promptText}
                onChange={(e) => setForm((p) => ({ ...p, promptText: e.target.value }))}
                placeholder="描述该风格的核心气质、光线、胶片/质感与身份保持原则"
              />
            </Field>
            <Field>
              <FieldLabel>禁忌项（Avoid / Negative Prompt）</FieldLabel>
              <Textarea
                rows={2}
                value={form.negativePrompt}
                onChange={(e) => setForm((p) => ({ ...p, negativePrompt: e.target.value }))}
                placeholder="例如：重度磨皮、影楼僵硬摆拍、重复站姿"
              />
            </Field>
            <Field>
              <FieldLabel>风格预览样图（七牛云直传或 URL）</FieldLabel>
              <div className="flex items-center gap-2">
                <Input
                  value={form.exampleImageUrl}
                  onChange={(e) => setForm((p) => ({ ...p, exampleImageUrl: e.target.value }))}
                  placeholder="https://..."
                />
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-3 py-2 text-xs font-medium hover:bg-accent">
                  <ImagePlusIcon className="size-3.5" />
                  {uploadingCover ? "上传中…" : "上传样图"}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    disabled={uploadingCover}
                    onChange={(e) => void handleCoverFile(e.target.files?.[0])}
                  />
                </label>
              </div>
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel>情绪基调（Mood）</FieldLabel>
                <Input value={form.mood} onChange={(e) => setForm((p) => ({ ...p, mood: e.target.value }))} />
              </Field>
              <Field>
                <FieldLabel>典型场景（Setting）</FieldLabel>
                <Input value={form.setting} onChange={(e) => setForm((p) => ({ ...p, setting: e.target.value }))} />
              </Field>
              <Field>
                <FieldLabel>色彩色盘（Palette）</FieldLabel>
                <Input value={form.palette} onChange={(e) => setForm((p) => ({ ...p, palette: e.target.value }))} />
              </Field>
              <Field>
                <FieldLabel>光线质感（Light）</FieldLabel>
                <Input value={form.light} onChange={(e) => setForm((p) => ({ ...p, light: e.target.value }))} />
              </Field>
              <Field>
                <FieldLabel>服饰建议（Wardrobe）</FieldLabel>
                <Input value={form.wardrobe} onChange={(e) => setForm((p) => ({ ...p, wardrobe: e.target.value }))} />
              </Field>
              <Field>
                <FieldLabel>镜头语言（Camera）</FieldLabel>
                <Input value={form.cameraLanguage} onChange={(e) => setForm((p) => ({ ...p, cameraLanguage: e.target.value }))} />
              </Field>
            </div>
          </FieldGroup>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              取消
            </Button>
            <Button
              disabled={saveMutation.isPending || !form.title.trim() || !form.promptText.trim()}
              onClick={() => saveMutation.mutate()}
            >
              {saveMutation.isPending ? "保存中…" : "保存风格"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
