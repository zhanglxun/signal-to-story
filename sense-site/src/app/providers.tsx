import { QueryClientProvider, type QueryClient } from "@tanstack/react-query"
import { useState, type ReactNode } from "react"

import type { ReaderAuthContextValue } from "@/features/auth/reader-auth-context"
import { ReaderAuthProvider } from "@/features/auth/reader-auth-provider"
import { ThemeProvider } from "@/features/theme/theme"
import { createQueryClient } from "@/lib/query-client"

export function AppProviders({
  children,
  client,
  auth,
}: {
  children: ReactNode
  client?: QueryClient
  auth?: ReaderAuthContextValue
}) {
  const [queryClient] = useState(() => client ?? createQueryClient())
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <ReaderAuthProvider value={auth}>{children}</ReaderAuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  )
}
