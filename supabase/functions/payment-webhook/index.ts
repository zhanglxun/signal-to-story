import { createClient } from "npm:@supabase/supabase-js@2.57.4"
import { handlePaymentWebhook } from "../_shared/payments/handler.ts"

const env = (name: string) => Deno.env.get(name)?.trim() ?? ""

Deno.serve(req => {
  const channel = new URL(req.url).pathname.match(/\/payment-webhook\/([^/]+)\/?$/)?.[1] ?? ""
  return handlePaymentWebhook(channel, req, {
    env, now: Date.now,
    fulfill: async args => {
      const admin = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } })
      return await admin.rpc("fulfill_membership_payment", args)
    },
    log: (event, fields) => console.error(JSON.stringify({ event, ...fields })),
  })
})
