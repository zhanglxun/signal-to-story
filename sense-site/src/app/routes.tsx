import { Reader } from "@/reader/reader"
import { LiveReader } from "@/reader/live"

// Plain comparisons, so the bundler can drop the demo reader and its sample data from live builds.
const live =
  import.meta.env.MODE === "live" || import.meta.env.MODE === "preview"

export const routes = [
  { path: "/:section?/:slug?", element: live ? <LiveReader /> : <Reader /> },
]
