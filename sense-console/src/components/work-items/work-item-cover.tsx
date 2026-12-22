import { useState } from "react"
import { ImageIcon } from "lucide-react"

import { cn } from "@/lib/utils"

/** 封面缩略图；没有封面或图片打不开时显示占位，文字说明是哪一种。 */
export function WorkItemCover({
  url,
  className,
}: {
  url?: string
  className?: string
}) {
  const [failedUrl, setFailedUrl] = useState<string>()
  const failed = Boolean(url) && failedUrl === url
  return (
    <div
      className={cn(
        "flex aspect-[16/10] w-28 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted text-muted-foreground",
        className
      )}
    >
      {url && !failed ? (
        <img
          src={url}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          className="size-full object-cover"
          onError={() => setFailedUrl(url)}
        />
      ) : (
        <span className="flex flex-col items-center gap-1 text-xs">
          <ImageIcon className="size-4" />
          {failed ? "图片打不开" : "无封面"}
        </span>
      )}
    </div>
  )
}
