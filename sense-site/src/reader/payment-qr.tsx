import { useState } from "react"

import { Button } from "@/components/ui/button"

function PlaceholderArt() {
  return (
    <svg
      viewBox="0 0 80 80"
      className="text-muted-foreground/70 size-28"
      aria-hidden="true"
    >
      {[
        [4, 4],
        [54, 4],
        [4, 54],
      ].map(([x, y]) => (
        <g key={`${x}-${y}`} fill="none" stroke="currentColor">
          <rect x={x + 2} y={y + 2} width="18" height="18" strokeWidth="4" />
          <rect x={x + 8} y={y + 8} width="6" height="6" fill="currentColor" />
        </g>
      ))}
      <path
        d="M34 8h6v6h-6zM42 16h6v6h-6zM8 34h6v6H8zM18 40h6v6h-6zM56 34h6v6h-6zM66 42h6v6h-6zM34 56h6v6h-6zM46 58h8v8h-8zM60 60h12v12H60zM36 68h6v6h-6z"
        fill="currentColor"
      />
      <rect x="34" y="30" width="12" height="12" fill="var(--spark)" />
    </svg>
  )
}

/** Stands in for a merchant code while online payment is not connected. Nothing here can be paid. */
export function PlaceholderQr({ label }: { label: string }) {
  return (
    <div className="bg-muted/40 flex flex-col items-center gap-2 rounded-xl border border-dashed p-6 text-center">
      <div className="bg-background grid size-36 place-items-center rounded-lg border">
        <PlaceholderArt />
      </div>
      <p className="text-sm font-medium">{label}</p>
    </div>
  )
}

/**
 * Slot for the payment provider's `qr_content`. An image data URL is shown directly; drawing a code from a
 * payment link needs a QR renderer, which is added here when a provider is connected.
 */
export function PaymentQr({ content }: { content: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div
      data-testid="payment-qr"
      className="flex flex-col items-center gap-3 rounded-xl border p-4 text-center"
    >
      {content.startsWith("data:image/") ? (
        <img src={content} alt="支付二维码" className="size-48" />
      ) : (
        <>
          <p className="text-muted-foreground text-xs">支付链接</p>
          <p className="font-mono text-xs break-all">{content}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={async () => {
              await navigator.clipboard.writeText(content)
              setCopied(true)
            }}
          >
            {copied ? "已复制" : "复制支付链接"}
          </Button>
        </>
      )}
    </div>
  )
}
