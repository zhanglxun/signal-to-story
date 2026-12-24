import { createClient } from "npm:@supabase/supabase-js@2.57.4"
import { handleMembershipPay } from "../_shared/payments/handler.ts"

const env = (name: string) => Deno.env.get(name)?.trim() ?? ""
const url = env("SUPABASE_URL")
const auth = { persistSession: false, autoRefreshToken: false }

Deno.serve(req => {
  const authorization = req.headers.get("Authorization") ?? ""
  const reader = createClient(url, env("SUPABASE_ANON_KEY"), { auth, global: { headers: { Authorization: authorization } } })
  return handleMembershipPay(req, {
    env, now: Date.now, fetch: (url, init) => fetch(url, init),
    callerId: async () => {
      const { data, error } = await reader.auth.getUser()
      return error || data.user?.is_anonymous ? null : data.user?.id ?? null
    },
    readOrder: async id => {
      const { data, error } = await reader.from("membership_orders")
        .select("user_id,order_no,plan_name,amount_cents,channel,status,expires_at").eq("id", id).maybeSingle()
      if (error) throw error
      return data
    },
    fulfill: async args => {
      const admin = createClient(url, env("SUPABASE_SERVICE_ROLE_KEY"), { auth })
      return await admin.rpc("fulfill_membership_payment", args)
    },
    log: (event, fields) => console.error(JSON.stringify({ event, ...fields })),
  })
})
