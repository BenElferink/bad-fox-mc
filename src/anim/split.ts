// Splitting one back mesh that holds two weapons (Samurai Swords, Lightsabers) into one per hand. The pair can hang
// crossed in an X, so no plane separates them. Each connected piece of the mesh (blade, guard, hilt) goes whole to the
// weapon whose line (handle to tip) it lies nearer. Shared by the bake (tools/anim/src/weapons.mjs) and the runtime.

type V3 = [number, number, number] | number[];

/** The connected piece of each vertex: triangles join their corners, and vertices at the same position are welded. */
export function pieces(pos: ArrayLike<number>, index: ArrayLike<number>): Int32Array {
  const n = pos.length / 3;
  const parent = new Int32Array(n).map((_, i) => i);
  const find = (x: number): number => {
    while (parent[x] !== x) x = parent[x] = parent[parent[x]];
    return x;
  };
  const join = (a: number, b: number) => { parent[find(a)] = find(b); };
  const at = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const k = `${pos[3 * i].toFixed(4)},${pos[3 * i + 1].toFixed(4)},${pos[3 * i + 2].toFixed(4)}`;
    const j = at.get(k);
    if (j === undefined) at.set(k, i);
    else join(i, j);
  }
  for (let t = 0; t + 2 < index.length; t += 3) { join(index[t], index[t + 1]); join(index[t], index[t + 2]); }
  return Int32Array.from({ length: n }, (_, i) => find(i));
}

/** Distance from p to the line through a with direction d (any length). */
export function lineDistance(p: V3, a: V3, d: V3) {
  const v = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const dd = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
  const t = (v[0] * d[0] + v[1] * d[1] + v[2] * d[2]) / dd;
  return Math.hypot(v[0] - t * d[0], v[1] - t * d[1], v[2] - t * d[2]);
}

/** For each piece, true when its vertices (pts, in the lines' space) lie nearer line A than line B on average. */
export function piecesNearA(pts: V3[], piece: Int32Array, a: { at: V3; dir: V3 }, b: { at: V3; dir: V3 }) {
  const sum = new Map<number, number>();
  pts.forEach((p, i) => sum.set(piece[i], (sum.get(piece[i]) ?? 0) + lineDistance(p, a.at, a.dir) - lineDistance(p, b.at, b.dir)));
  return new Map([...sum].map(([k, s]) => [k, s < 0]));
}
