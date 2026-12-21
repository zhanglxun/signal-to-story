import { Reader } from "@/reader/reader"
import { LiveReader } from "@/reader/live"
export const routes = [
  {
    path: "/:section?/:slug?",
    element: import.meta.env.MODE === "live" ? <LiveReader /> : <Reader />,
  },
]
