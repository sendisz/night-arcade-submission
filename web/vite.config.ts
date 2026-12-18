import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '..', 'PORT')
  return {
    plugins: [react()],
    server: {
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:' + (process.env.PORT || env.PORT || '8080'),
          // Keep the browser-facing Host so Go can verify the Origin on writes.
          changeOrigin: false,
        },
      },
    },
  }
})
