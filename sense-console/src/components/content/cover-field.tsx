import { useState } from "react"
import { useMutation } from "@tanstack/react-query"
import { SparklesIcon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { generateCover, type GeneratedCover } from "@/services/cover-service"

/** 按读者站现有画风生成封面。结果只填进表单，由人确认后随发布一起批准。 */
export function CoverField({
  organizationId,
  documentId,
  summary,
  coverUrl,
  coverAlt,
  onGenerated,
}: {
  organizationId: string
  documentId: string
  summary: string
  coverUrl: string
  coverAlt: string
  onGenerated: (cover: GeneratedCover) => void
}) {
  const [direction, setDirection] = useState("")
  const mutation = useMutation({
    mutationFn: () =>
      generateCover({
        organizationId,
        documentId,
        summary,
        direction: direction.trim(),
      }),
    onSuccess: (cover) => {
      onGenerated(cover)
      toast.success("封面已生成，请确认后再发布")
    },
    onError: (error) => toast.error(error.message),
  })
  return (
    <div className="grid gap-2 text-sm">
      <span>封面</span>
      {coverUrl && (
        <img
          src={coverUrl}
          alt={coverAlt}
          className="aspect-[10/7] w-full max-w-sm rounded-lg border object-cover"
        />
      )}
      <div className="flex flex-wrap gap-2">
        <Input
          aria-label="封面画面要求"
          className="min-w-48 flex-1"
          maxLength={200}
          value={direction}
          placeholder="画面要求（选填），如：远处有一座灯塔"
          disabled={mutation.isPending}
          onChange={(e) => setDirection(e.target.value)}
        />
        <Button
          type="button"
          variant="outline"
          disabled={mutation.isPending}
          onClick={() => mutation.mutate()}
        >
          {mutation.isPending ? <Spinner /> : <SparklesIcon />}
          {mutation.isPending
            ? "生成中，约需 1 分钟"
            : coverUrl
              ? "重新生成"
              : "AI 生成封面"}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        沿用读者站现有画风（山峦、红日、旅人）。每次生成按张计费；留空则使用默认插画。
      </p>
    </div>
  )
}
