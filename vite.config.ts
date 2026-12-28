import react from '@vitejs/plugin-react'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { resolve } from 'node:path'
import { defineConfig, type Plugin, type ViteDevServer } from 'vite'
import { PREVIEW_PAGES, withPreviewPages } from './vite.preview.ts'

// /lab, /lab/art and /play are preview-only, and fail closed (vite.preview.ts): production (the `release` branch,
// badfoxmc.com) never builds them.
const withPreview = withPreviewPages(process.env)
console.log(`[bfmc] /lab, /lab/art, /play ${withPreview ? 'included' : 'left out'} (VERCEL_ENV=${process.env.VERCEL_ENV ?? 'unset'})`)

/** /lab -> lab/index.html, /lab/art -> lab/art/index.html, /play -> play/index.html, as on Vercel (vercel.json) */
function pages(req: IncomingMessage, _res: ServerResponse, next: () => void) {
  for (const p of Object.keys(PREVIEW_PAGES))
    if (req.url === p || req.url?.startsWith(p + '?')) {
      req.url = p + '/' + req.url.slice(p.length)
      break
    }
  next()
}

/** `bun run dev` serves /lab and /api/holdings through the same function Vercel runs (503 without the Demeter env). */
function devApi(): Plugin {
  let handler: ((req: Request) => Promise<Response>) | null = null
  const load = async (server: ViteDevServer) => {
    handler ??= (await server.ssrLoadModule('/api/holdings.ts')).GET as (req: Request) => Promise<Response>
    return handler
  }
  return {
    name: 'bfmc-dev-api',
    apply: 'serve',
    // `bun run preview` serves the built pages under the same paths (without it /play?… falls back to the home page)
    configurePreviewServer(server) {
      server.middlewares.use(pages)
    },
    configureServer(server) {
      server.middlewares.use(pages)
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
        ...(withPreview
          ? {
              lab: resolve(import.meta.dirname, PREVIEW_PAGES['/lab']),
              labArt: resolve(import.meta.dirname, PREVIEW_PAGES['/lab/art']),
              play: resolve(import.meta.dirname, PREVIEW_PAGES['/play']),
            }
          : {}),
      },
    },
  },
})
