import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react"

import { changeReading } from "@/features/reading/settings"
import { safeStorage } from "@/lib/format"

export type Theme = "light" | "dark"
const STORAGE_KEY = "sense-site.theme"
const ThemeContext = createContext<{
  theme: Theme
  toggle: () => void
  /** A reading page with its own paper colour decides light or dark while it is open. */
  setOverride: (theme: Theme | null) => void
} | null>(null)

function initialTheme(): Theme {
  try {
    const stored = safeStorage()?.getItem(STORAGE_KEY)
    if (stored === "light" || stored === "dark") return stored
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light"
  } catch {
    return "light"
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [chosen, setTheme] = useState<Theme>(initialTheme)
  const [override, setOverride] = useState<Theme | null>(null)
  const theme = override ?? chosen
  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark")
  }, [theme])
  const toggle = useCallback(() => {
    const next = theme === "dark" ? "light" : "dark"
    setTheme(next)
    // The switch always does what it says, so it also takes over from a chosen paper.
    if (override) changeReading({ paper: "follow", autoNight: false })
    try {
      safeStorage()?.setItem(STORAGE_KEY, next)
    } catch {
      // Preference is a convenience only.
    }
  }, [theme, override])
  const value = useMemo(() => ({ theme, toggle, setOverride }), [theme, toggle])
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  const value = useContext(ThemeContext)
  if (!value) throw new Error("useTheme must be used inside ThemeProvider")
  return value
}
