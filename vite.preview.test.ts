import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'bun:test';
import { PREVIEW_PAGES, withPreviewPages } from './vite.preview.ts';

describe('preview-only pages', () => {
  it('are built for Vercel previews and plain local builds', () => {
    expect(withPreviewPages({ VERCEL: '1', VERCEL_ENV: 'preview' })).toBe(true);
    expect(withPreviewPages({})).toBe(true);
  });
  it('are left out of production, development deploys, CI and anything unrecognised', () => {
    expect(withPreviewPages({ VERCEL: '1', VERCEL_ENV: 'production' })).toBe(false);
    expect(withPreviewPages({ VERCEL: '1', VERCEL_ENV: 'development' })).toBe(false);
    expect(withPreviewPages({ VERCEL: '1' })).toBe(false);
    expect(withPreviewPages({ VERCEL_ENV: 'production' })).toBe(false);
    expect(withPreviewPages({ CI: 'true' })).toBe(false);
  });
  it('each have a rewrite on Vercel', () => {
    const rewrites = (JSON.parse(readFileSync('vercel.json', 'utf8')) as { rewrites: { source: string; destination: string }[] }).rewrites;
    for (const [path, file] of Object.entries(PREVIEW_PAGES)) expect(rewrites).toContainEqual({ source: path, destination: '/' + file });
  });
  it('all say noindex', () => {
    for (const file of Object.values(PREVIEW_PAGES) as string[]) expect(readFileSync(file, 'utf8')).toContain('noindex');
  });
});
