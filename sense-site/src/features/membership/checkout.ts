import type {
  MembershipOrderRow,
  PaidPlanKey,
  PaymentChannel,
} from "./contracts"
import { newIdempotencyKey } from "./service"

/** `new` creates (or reuses) an order once per key; `resume` continues an order found after a reload. */
export type CheckoutRequest =
  | {
      kind: "new"
      planKey: PaidPlanKey
      channel: PaymentChannel
      key: string
    }
  | { kind: "resume"; order: MembershipOrderRow }

export const newCheckout = (
  planKey: PaidPlanKey,
  channel: PaymentChannel = "wechat_pay",
): CheckoutRequest => ({
  kind: "new",
  planKey,
  channel,
  key: newIdempotencyKey(),
})
