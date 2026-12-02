import path from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig, loadEnv } from "vite"

// Static SPA. Deploy dist/ with an SPA fallback to index.html (see docs/deployment.md).
export default defineConfig(({ command, mode }) => {
  if (command === "build") {
    const env = loadEnv(mode, process.cwd(), "VITE_")
    const missing = ["VITE_SUPABASE_URL", "VITE_SUPABASE_PUBLISHABLE_KEY"].filter((name) => !env[name]?.trim())
    if (missing.length) throw new Error(`缺少构建环境变量：${missing.join(", ")}`)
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
          markdown: ["markdown-it"],
        },
      },
    },
  },
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  }
})
