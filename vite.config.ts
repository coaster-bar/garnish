import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
    // Vite's dev server checks the Host header against this list (DNS
    // rebinding protection) — without it, a request arriving through a
    // reverse proxy with a real hostname gets rejected outright.
    allowedHosts: ['coaster.bar'],
  },
})
