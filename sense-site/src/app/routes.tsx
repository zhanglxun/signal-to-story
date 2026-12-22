import { Reader } from "@/reader/reader"
import { LiveReader } from "@/reader/live"
export const routes = [
  {
    path: "/:section?/:slug?",
    element: ["live", "preview"].includes(import.meta.env.MODE) ? (
        <LiveReader />
      ) : (
        <Reader />
      ),
  },
]
