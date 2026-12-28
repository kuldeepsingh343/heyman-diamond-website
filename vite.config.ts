import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const rootDir = fileURLToPath(new URL('.', import.meta.url))

// https://vite.dev/config/
export default defineConfig({
  root: resolve(rootDir, 'frontend'),
  envDir: rootDir,
  publicDir: resolve(rootDir, 'frontend', 'public'),
  build: {
    outDir: resolve(rootDir, 'dist'),
    emptyOutDir: true,
  },
  plugins: [react()],
  server: {
    allowedHosts: true,
    proxy: {
      // Forward all /api/* requests to the Node.js backend during development.
      // Run `npm run start:api` in a separate terminal (port 3000).
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
})
