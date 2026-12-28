// The Bun runtime on Vercel does not trace npm dependencies into the function, so vercel.json lists them in
// includeFiles. This fails when a dependency of the function's packages is missing from that list.
import { describe, expect, it } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

const root = join(import.meta.dir, '..', '..');
const readJson = (p: string) => JSON.parse(readFileSync(p, 'utf8'));

/** the packages that api/ imports, straight from its source files */
const FUNCTION_IMPORTS = ['@utxorpc/sdk'];

/** package directory of `name`, found the way Node resolves it: nearest node_modules walking up from `from` */
function locate(name: string, from: string): string | null {
  for (let dir = from; ; dir = dirname(dir)) {
    const p = join(dir, 'node_modules', name);
    if (existsSync(join(p, 'package.json'))) return p;
    if (dirname(dir) === dir || dir === dirname(root)) return null;
  }
}

function closure(names: string[]): string[] {
  const seen = new Set<string>();
  const walk = (name: string, from: string) => {
    const dir = locate(name, from);
    if (!dir || seen.has(dir)) return;
    seen.add(dir);
    for (const dep of Object.keys(readJson(join(dir, 'package.json')).dependencies ?? {})) walk(dep, dir);
  };
  for (const n of names) walk(n, root);
  return [...seen].map((d) => relative(root, d));
}

/** `node_modules/{a,b}/**` -> ['a', 'b'] (the top-level directory names it covers) */
function covered(glob: string): Set<string> {
  const m = /^node_modules\/(?:\{([^}]+)\}|([^/{]+))\/\*\*$/.exec(glob);
  return new Set(m ? (m[1] ?? m[2]).split(',') : []);
}

describe('vercel.json includeFiles for api/holdings.ts', () => {
  it('covers every installed dependency of the packages the function imports', () => {
    const glob = readJson(join(root, 'vercel.json')).functions['api/holdings.ts'].includeFiles as string;
    const have = covered(glob);
    const missing = closure(FUNCTION_IMPORTS)
      .map((d) => d.replace(/^node_modules\//, ''))
      .filter((d) => !have.has(d.split('/')[0]));
    expect(missing).toEqual([]);
  });

  it('lists only packages that exist', () => {
    const glob = readJson(join(root, 'vercel.json')).functions['api/holdings.ts'].includeFiles as string;
    for (const name of covered(glob)) expect(existsSync(join(root, 'node_modules', name))).toBe(true);
  });

  it('imports of api/ are all in FUNCTION_IMPORTS', () => {
    const src = [join(import.meta.dir, 'holdings.ts'), join(import.meta.dir, 'utxorpc.ts'), join(root, 'api', 'holdings.ts')]
      .map((f) => readFileSync(f, 'utf8')).join('\n');
    const pkgs = [...src.matchAll(/from '((?:@[^/']+\/)?[^./'][^']*)'/g)].map((m) => m[1]).filter((n) => !n.startsWith('node:'));
    expect(pkgs.filter((n) => !FUNCTION_IMPORTS.includes(n))).toEqual([]);
  });
});
