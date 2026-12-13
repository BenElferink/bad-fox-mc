// Reads a county from its data and checks it: every reference resolves (road ends, road classes, surfaces, textures),
// every number the engine builds from is there and sane. A bad file fails here with the path of what's wrong, not as a
// broken world later.
import type { County, Rules, SurfaceTable } from './types';

export class CountyDataError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(`county data: ${problems.length} problem${problems.length === 1 ? '' : 's'}\n- ${problems.join('\n- ')}`);
    this.problems = problems;
  }
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isXZ = (v: unknown) => Array.isArray(v) && v.length === 2 && isNum(v[0]) && isNum(v[1]);

/** Checks the county, its rules and the surface table together. `textures`: the texture ids the art manifest has. */
export function checkCounty(county: County, rules: Rules, surfaces: SurfaceTable, textures?: Set<string>): County {
  const bad: string[] = [];
  const S = surfaces.surfaces;
  const surface = (where: string, id: unknown) => {
    if (typeof id !== 'string' || !S[id]) bad.push(`${where}: unknown surface ${JSON.stringify(id)}`);
  };

  for (const [id, s] of Object.entries(S)) {
    for (const k of ['grip', 'rolling', 'bumps', 'speed'] as const) if (!isNum(s[k]) || s[k] < 0) bad.push(`surfaces.${id}.${k}: must be a number ≥ 0`);
    if (isNum(s.grip) && (s.grip <= 0 || s.grip > 1.5)) bad.push(`surfaces.${id}.grip: ${s.grip} is outside (0, 1.5]`);
    if (!/^#[0-9a-f]{6}$/i.test(s.color)) bad.push(`surfaces.${id}.color: not a #rrggbb colour`);
    if (s.tex && textures && !textures.has(s.tex)) bad.push(`surfaces.${id}.tex: ${s.tex} is not in the art manifest`);
  }

  for (const [id, c] of Object.entries(rules.roadClasses)) {
    if (!isNum(c.topSpeed) || c.topSpeed <= 0) bad.push(`rules.roadClasses.${id}.topSpeed: must be > 0`);
    if (id === 'offroad') continue;
    if (!isNum(c.width) || c.width <= 0) bad.push(`rules.roadClasses.${id}.width: must be > 0`);
    if (!isNum(c.grade) || c.grade <= 0 || c.grade > 0.3) bad.push(`rules.roadClasses.${id}.grade: must be in (0, 0.3]`);
    surface(`rules.roadClasses.${id}.surface`, c.surface);
  }

  const L = county.light;
  if (!L || typeof L.sky !== 'string' || !L.sun || !isNum(L.sun.az) || !isNum(L.sun.el) || !isNum(L.exposure)) bad.push('county.light: needs sky, sun {az, el, color, i}, hemi, env, fog and exposure');
  const B = county.bounds;
  if (!B || !(B.minX < B.maxX && B.minZ < B.maxZ)) bad.push('county.bounds: min must be below max');

  for (const d of county.districts) {
    const at = `county.districts.${d.id}`;
    if (!Array.isArray(d.polygon) || d.polygon.length < 3 || !d.polygon.every(isXZ)) bad.push(`${at}.polygon: needs 3 or more [x, z] points`);
    surface(`${at}.offroad`, d.offroad);
    if (d.shore) {
      surface(`${at}.shore.surface`, d.shore.surface);
      if (!isNum(d.shore.width) || d.shore.width <= 0) bad.push(`${at}.shore.width: must be > 0`);
    }
    const t = d.terrain;
    if (!t || !isNum(t.base) || !isNum(t.relief) || !isNum(t.scale) || t.scale <= 0) bad.push(`${at}.terrain: needs base, relief and scale (> 0)`);
  }

  for (const w of county.water) {
    const at = `county.water.${w.id}`;
    if (w.polygon ? !w.polygon.every(isXZ) || w.polygon.length < 3 : !w.line?.every(isXZ) || (w.line?.length ?? 0) < 2 || !isNum(w.width)) bad.push(`${at}: needs a polygon, or a line and a width`);
    if (w.surface !== undefined) surface(`${at}.surface`, w.surface);
  }

  const nodes = new Set(county.nodes.map((n) => n.id));
  for (const n of county.nodes) if (!isNum(n.x) || !isNum(n.z)) bad.push(`county.nodes.${n.id}: needs x and z`);
  for (const r of county.roads) {
    const at = `county.roads.${r.id}`;
    if (!nodes.has(r.from)) bad.push(`${at}.from: unknown node ${r.from}`);
    if (!nodes.has(r.to)) bad.push(`${at}.to: unknown node ${r.to}`);
    if (!rules.roadClasses[r.class] || r.class === 'offroad') bad.push(`${at}.class: unknown road class ${r.class}`);
    if (r.via && !r.via.every(isXZ)) bad.push(`${at}.via: needs [x, z] points`);
  }
  if (bad.length) throw new CountyDataError(bad);
  return county;
}
