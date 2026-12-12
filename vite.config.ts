import react from '@vitejs/plugin-react'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { resolve } from 'node:path'
import { defineConfig, type Plugin, type ViteDevServer } from 'vite'

// /lab is preview-only: production builds (Vercel's VERCEL_ENV=production, the `release` branch) leave it out entirely,
// so badfoxmc.com has no /lab. Local builds and preview deployments include it.
const withLab = process.env.VERCEL_ENV !== 'production'

/** `npm run dev` serves /lab and /api/holdings through the same handler Vercel runs (503 until BLOCKFROST_API_KEY is set). */
function devApi(): Plugin {
  let handler: ((req: Request) => Promise<Response>) | null = null
  const load = async (server: ViteDevServer) => {
    if (!handler) {
      const mod = await server.ssrLoadModule('/api/_lib/holdings.ts')
      handler = mod.createHoldingsHandler({ apiKey: process.env.BLOCKFROST_API_KEY, apiUrl: process.env.BLOCKFROST_API_URL })
    }
    return handler!
  }
  return {
    name: 'bfmc-dev-api',
    apply: 'serve',
    configureServer(server) {
      // /lab -> lab/index.html, as on Vercel (vercel.json rewrites it there)
      server.middlewares.use((req, _res, next) => {
        if (req.url === '/lab' || req.url?.startsWith('/lab?')) req.url = '/lab/' + req.url.slice(4)
        next()
      })
      server.middlewares.use('/api/holdings', (req: IncomingMessage & { originalUrl?: string }, res: ServerResponse) => {
        load(server)
          .then((h) => h(new Request(new URL(req.originalUrl ?? req.url ?? '/', 'http://localhost'), { method: req.method })))
          .then(async (r) => {
            res.statusCode = r.status
            r.headers.forEach((v, k) => res.setHeader(k, v))
            res.end(Buffer.from(await r.arrayBuffer()))
          })
          .catch(() => {
            res.statusCode = 500
            res.end()
          })
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), devApi()],
  build: {
    // three.js is one lazy chunk (~250 kB gzipped); the page shell loads without it
    chunkSizeWarningLimit: 1000,
    rolldownOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        ...(withLab ? { lab: resolve(import.meta.dirname, 'lab/index.html') } : {}),
      },
    },
  },
})
