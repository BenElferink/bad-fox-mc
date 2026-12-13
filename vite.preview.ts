// Which builds carry the preview-only pages (/lab, /lab/art, /play). Fails closed: only Vercel preview deployments
// and plain local builds (no VERCEL, VERCEL_ENV or CI) get them; production (the `release` branch, badfoxmc.com),
// CI and anything unrecognised are left without them.
export interface BuildEnv { VERCEL?: string; VERCEL_ENV?: string; CI?: string }

export function withPreviewPages(env: BuildEnv): boolean {
  if (env.VERCEL_ENV === 'preview') return true;
  return !env.VERCEL && !env.VERCEL_ENV && !env.CI;
}

/** the preview-only pages: URL path -> its HTML entry, relative to the repo root */
export const PREVIEW_PAGES = {
  '/lab/art': 'lab/art/index.html',
  '/lab': 'lab/index.html',
  '/play': 'play/index.html',
} as const;
