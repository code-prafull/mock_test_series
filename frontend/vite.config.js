import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // Load .env* files so the proxy target is configurable without code changes.
  const env = loadEnv(mode, process.cwd(), '')
  const backend = env.VITE_DEV_PROXY_TARGET || 'http://localhost:5000'

  return {
    plugins: [react(), tailwindcss()],
    server: {
      // Pinned: the browser session and the Vite proxy target both assume
      // this port, and `strictPort` fails loudly instead of silently moving.
      port: 5174,
      strictPort: true,
      // Proxy REST + Socket.IO in development so the browser stays
      // same-origin: no CORS setup locally, identical to production.
      proxy: {
        '/api': { target: backend, changeOrigin: true },
        '/socket.io': { target: backend, changeOrigin: true, ws: true },
      },
    },
  }
})
