import react from '@vitejs/plugin-react'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { resolve } from 'node:path'
import { defineConfig, type Plugin, type ViteDevServer } from 'vite'

// /lab is preview-only, and fails closed: it is built for Vercel preview deployments and local builds (no VERCEL,
// VERCEL_ENV or CI), and left out of every other build, production (the `release` branch, badfoxmc.com) included.
const vercelEnv = process.env.VERCEL_ENV
const withLab = vercelEnv === 'preview' || (!process.env.VERCEL && !vercelEnv && !process.env.CI)
console.log(`[bfmc] /lab ${withLab ? 'included' : 'left out'} (VERCEL_ENV=${vercelEnv ?? 'unset'})`)

/** `npm run dev` serves /lab and /api/holdings through the same function Vercel runs (503 without the Demeter env). */
function devApi(): Plugin {
  let handler: ((req: Request) => Promise<Response>) | null = null
  const load = async (server: ViteDevServer) => {
    handler ??= (await server.ssrLoadModule('/api/holdings.ts')).GET as (req: Request) => Promise<Response>
    return handler
  }
  return {
    name: 'bfmc-dev-api',
    apply: 'serve',
    configureServer(server) {
      // /lab -> lab/index.html and /lab/art -> lab/art/index.html, as on Vercel (vercel.json rewrites them there)
      server.middlewares.use((req, _res, next) => {
        for (const p of ['/lab/art', '/lab'])
          if (req.url === p || req.url?.startsWith(p + '?')) {
            req.url = p + '/' + req.url.slice(p.length)
            break
          }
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
        ...(withLab
          ? { lab: resolve(import.meta.dirname, 'lab/index.html'), labArt: resolve(import.meta.dirname, 'lab/art/index.html') }
          : {}),
      },
    },
  },
})
