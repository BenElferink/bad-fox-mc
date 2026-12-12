// The manifest's guest-bike entries (data/traits/manifest.json bikes[id]), built from src/bikes.json and the measured
// build/bikes/rig.json. Shared by src/publish.mjs (Blob URLs) and the previews and check (local files).
//   bikes[id] = { name, guest: true, full, lod, bytes, lodBytes, rig, ride }
// A bike with a traited variant also gets variants: { base, traited }, each { full, lod, bytes, lodBytes, traits, ride };
// base repeats the top level. traited.traits lists each trait (category, value, its node in the file and what it adds to
// the ride); traited.ride is the base ride plus every trait's ride.

const RANGES = { handling: [1, 10], offroadGrip: [0, 1] };
export function traitedRide(base, traits) {
  const ride = structuredClone(base);
  for (const t of traits) for (const [k, v] of Object.entries(t.ride ?? {})) if (typeof v === 'number') ride[k] = +((ride[k] ?? 0) + v).toFixed(2);
  for (const [k, [a, b]] of Object.entries(RANGES)) if (k in ride) ride[k] = Math.min(b, Math.max(a, ride[k]));
  return ride;
}

const NOT_RIG = ['tris', 'bytes', 'lodBytes', 'srcScale', 'traits'];
// file(fileId, kind) gives the URL of build/bikes/<kind>/<fileId>.glb as published
export function bikeEntries(conf, rigs, file) {
  const out = {};
  for (const [id, c] of Object.entries(conf.bikes)) {
    const r = rigs[id]; if (!r) continue;
    const rig = { ...Object.fromEntries(Object.entries(r).filter(([k]) => !NOT_RIG.includes(k))), anchors: c.anchors };
    const files = fid => ({ full: file(fid, 'full'), lod: file(fid, 'lod'), bytes: rigs[fid].bytes, lodBytes: rigs[fid].lodBytes });
    const e = { name: c.name, guest: true, ...files(id), rig, ride: c.ride };
    const t = c.traited, rt = rigs[`${id}_traited`];
    if (t && rt) {
      const traits = t.traits.map(x => ({ category: x.category, value: x.value, about: x.about, node: rt.traits.find(y => y.category === x.category)?.node ?? null, ride: x.ride }));
      e.variants = { base: { ...files(id), traits: [], ride: c.ride }, traited: { ...files(`${id}_traited`), traitsFrom: t.traitsFrom, traits, ride: traitedRide(c.ride, t.traits) } };
    }
    out[id] = e;
  }
  return out;
}
