// The Bad Fox mark: an angular fox head with a notched ear and a claw scar.
import * as THREE from 'three';

const R = [[0, 50], [12, 56], [30, 98], [44, 60], [54, 44], [66, 24], [52, 22], [58, 6], [40, 4], [26, -14], [8, -30], [0, -36]];
// left half mirrored, with a V notch bitten out of the left ear's outer edge
const L = [[-8, -30], [-26, -14], [-40, 4], [-58, 6], [-52, 22], [-66, 24], [-54, 44], [-44, 60], [-38.8, 74], [-30.5, 77], [-35.2, 84], [-30, 98], [-12, 56]];
const OUT = [...R, ...L];
const EYE_R = [[9, 12], [31, 25], [27, 13]];
const EYE_L = EYE_R.map(([x, y]) => [-x, y]).reverse();
const MASK = [[0, 6], [20, 8], [36, 16], [52, 22], [58, 6], [40, 4], [26, -14], [8, -30], [0, -36], [-8, -30], [-26, -14], [-40, 4], [-58, 6], [-52, 22], [-36, 16], [-20, 8]];
const EAR_R = [[17, 61], [29, 87], [38, 63]];
const EAR_L = [[-17, 61], [-28.5, 86], [-34, 74], [-37, 64]];
const NOSE = [[-8, -23], [8, -23], [0, -33]];
// three claw slashes across the left eye
const SCARS = [0, 1, 2].map(k => { const x = -40 + k * 7, y = 40 - k * 1.5; return [[x, y], [x + 2.6, y + 1.2], [x + 20, y - 34], [x + 17.4, y - 35.2]]; });
const CY = 31; // vertical centre
const S = 1 / 100;
const pts = a => a.map(([x, y]) => new THREE.Vector2(x * S, (y - CY) * S));
const shape = a => new THREE.Shape(pts(a));

export function markShapes() {
  const head = shape(OUT);
  head.holes.push(new THREE.Path(pts([...EYE_R].reverse())), new THREE.Path(pts([...EYE_L].reverse())));
  return { head, mask: shape(MASK), ears: [shape(EAR_R), shape(EAR_L)], nose: shape(NOSE), scars: SCARS.map(shape), eyes: [shape(EYE_R), shape(EYE_L)] };
}
// closed polylines for neon tubes
export function markLines() {
  return { outline: pts(OUT), eyes: [pts(EYE_R), pts(EYE_L)], scars: SCARS.map(s => pts([s[0], s[2]])), nose: pts(NOSE) };
}
export const PALETTE = { orange: 0xF2672A, cream: 0xF2EBDD, black: 0x0E0D0C, amber: 0xFFCA67, pink: 0xFF5FA8, cyan: 0x7EE8F5 };

// a polished badge: extruded head, enamel inlays, recessed eyes
export function markMesh({ depth = 0.12, metal, enamel = true, flat = false } = {}) {
  const g = new THREE.Group(); const sh = markShapes();
  const ex = (s, d, bev = 0.012, mat) => {
    const geo = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: !flat, bevelThickness: bev, bevelSize: bev, bevelSegments: 3, curveSegments: 4 });
    return new THREE.Mesh(geo, mat);
  };
  const chrome = metal || new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.12 });
  const head = ex(sh.head, depth, 0.02, enamel ? new THREE.MeshPhysicalMaterial({ color: PALETTE.orange, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.08 }) : chrome);
  g.add(head);
  if (enamel) {
    const top = depth + 0.021;
    const cream = new THREE.MeshPhysicalMaterial({ color: PALETTE.cream, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08 });
    const black = new THREE.MeshPhysicalMaterial({ color: 0x141214, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.1 });
    const mask = ex(sh.mask, 0.012, 0.004, cream); mask.position.z = top - 0.006; g.add(mask);
    for (const e of sh.ears) { const m = ex(e, 0.012, 0.004, black); m.position.z = top - 0.006; g.add(m); }
    const nose = ex(sh.nose, 0.02, 0.006, black); nose.position.z = top; g.add(nose);
    for (const s of sh.scars) { const m = ex(s, 0.014, 0.003, black); m.position.z = top - 0.004; g.add(m); }
    // chrome rim
    const rim = new THREE.Mesh(new THREE.ExtrudeGeometry(sh.head, { depth: depth * 0.6, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.028, bevelSegments: 4, curveSegments: 4 }), chrome);
    rim.position.z = -0.03; g.add(rim);
  }
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}
