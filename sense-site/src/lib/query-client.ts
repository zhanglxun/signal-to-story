import { QueryClient } from "@tanstack/react-query"

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { staleTime: import.meta.env.MODE==="live"?0:30_000, retry: 1, refetchOnWindowFocus: import.meta.env.MODE === "live" },
    },
  })
}
