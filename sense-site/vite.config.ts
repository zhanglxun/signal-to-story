import path from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig, loadEnv } from "vite"

// Static SPA. Deploy dist/ with an SPA fallback to index.html (see docs/deployment.md).
export default defineConfig(({ command, mode }) => {
  // The public site must never ship without its data source; fail the build instead.
  if (command === "build" && mode === "live") {
    const env = loadEnv(mode, __dirname, "VITE_")
    const missing = [
      "VITE_SUPABASE_URL",
      "VITE_SUPABASE_PUBLISHABLE_KEY",
      "VITE_SITE_ORGANIZATION_ID",
    ].filter((key) => !env[key]?.trim())
    if (missing.length)
      throw new Error(
        `读者站构建缺少配置：${missing.join("、")}（见 .env.example）`,
      )
  }
  return {
    plugins: [react(), tailwindcss()],
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            "react-vendor": ["react", "react-dom", "react-router"],
            "base-ui": ["@base-ui/react"],
            query: ["@tanstack/react-query"],
          },
        },
      },
    },
    resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  }
})
