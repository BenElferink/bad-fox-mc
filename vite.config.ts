import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  // three.js is one lazy chunk (~250 kB gzipped); the page shell loads without it
  build: { chunkSizeWarningLimit: 1000 },
})
