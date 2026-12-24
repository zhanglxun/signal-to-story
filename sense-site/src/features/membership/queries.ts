import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useState } from "react"

import { useReaderAuth } from "@/features/auth/reader-auth-context"

import {
  MembershipError,
  type ReaderMembershipSnapshot,
  type RedeemResult,
} from "./contracts"
import { getMembershipService } from "./service"

export const membershipKeys = {
  plans: ["membership", "plans"] as const,
  account: (userId?: string) => ["membership", "account", userId] as const,
  orders: (userId?: string) => ["membership", "orders", userId] as const,
  order: (userId: string, orderId?: string) =>
    ["membership", "order", userId, orderId] as const,
  checkout: (userId: string, key: string) =>
    ["membership", "checkout", userId, key] as const,
  payment: (userId: string, orderId?: string) =>
    ["membership", "payment", userId, orderId] as const,
}

export type ReaderMembership = ReaderMembershipSnapshot & {
  /** database clock minus this browser's clock */
  clockOffsetMs: number
}

export const clockOffset = (serverNow: string) =>
  Date.parse(serverNow) - Date.now()

const withClock = (snapshot: ReaderMembershipSnapshot): ReaderMembership => ({
  ...snapshot,
  clockOffsetMs: clockOffset(snapshot.server_now),
})

export function usePublicMembershipPlans(enabled: boolean) {
  return useQuery({
    queryKey: membershipKeys.plans,
    queryFn: () => getMembershipService().fetchPublicMembershipPlans(),
    enabled,
  })
}

/** Creates the reader account on first use. A failure never signs the reader out. */
export function useReaderMembership(enabled: boolean) {
  const { user } = useReaderAuth()
  return useQuery({
    queryKey: membershipKeys.account(user?.id),
    queryFn: async () =>
      withClock(await getMembershipService().ensureReaderAccount()),
    enabled: enabled && Boolean(user),
  })
}

export function useOwnMembershipOrders(enabled: boolean) {
  const { user } = useReaderAuth()
  return useQuery({
    queryKey: membershipKeys.orders(user?.id),
    queryFn: () => getMembershipService().listOwnOrders(user!.id, 10),
    enabled: enabled && Boolean(user),
  })
}

export function useSaveDisplayName() {
  const { user } = useReaderAuth()
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (displayName: string) => {
      const name = displayName.trim()
      if (!name || name.length > 40)
        throw new MembershipError("22023", "昵称长度需在 1 到 40 个字符之间。")
      return withClock(await getMembershipService().ensureReaderAccount(name))
    },
    onSuccess: (membership) =>
      client.setQueryData(membershipKeys.account(user?.id), membership),
  })
}

export function useRedeemCode() {
  const { user } = useReaderAuth()
  const client = useQueryClient()
  const refresh = () => {
    void client.invalidateQueries({
      queryKey: membershipKeys.account(user?.id),
    })
    void client.invalidateQueries({ queryKey: membershipKeys.orders(user?.id) })
  }
  return useMutation<RedeemResult, Error, string>({
    mutationFn: (code) => getMembershipService().redeemMembershipCode(code),
    onSuccess: (result) => {
      client.setQueryData(
        membershipKeys.account(user?.id),
        withClock(result.membership),
      )
      refresh()
    },
    onError: (error) => {
      // Already redeemed by this reader: the membership may be newer than what the page shows.
      if (error instanceof MembershipError && error.code === "MB105") refresh()
    },
  })
}

/** Local clock, ticking once a second while `active`. */
export function useNow(active = true) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [active])
  return now
}
