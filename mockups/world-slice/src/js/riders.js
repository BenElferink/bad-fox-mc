// Guest bikes and foxes composed from traits (fox.js is the seed composer, unchanged).
import * as THREE from 'three';
import * as F from './fox.js';
import { loadGLB, V3 } from './lib.js';

export const BIKES = [
  { id: '0007', model: 'Hog', seat: 0.62 }, { id: '0004', model: 'Hover Bike', seat: 0.3, hover: true },
  { id: '0003', model: 'Dirt Bike', seat: 0.25 }, { id: '0005', model: 'Lowrider', seat: 0.5 }];
const BIKE_L = 2.3;
export const bikeGLB = i => loadGLB(`assets/bikes/moto${BIKES[i].id}.glb`);

export function makeBike(gltf, i) {
  const root = gltf.scene.clone(true);
  root.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } });
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root), c = box.getCenter(new V3()), size = box.getSize(new V3());
  let front = null, handle = null; const wheels = [];
  root.traverse(o => { const n = o.name.toLowerCase(); if (/front.?wheel/.test(n)) front = front || o; if (/wheel/.test(n)) wheels.push(o); if (!handle && /handle/.test(n)) handle = o; });
  const fp = new THREE.Box3().setFromObject(front || handle || root).getCenter(new V3());
  const sign = fp.x >= c.x ? 1 : -1, s = BIKE_L / size.x;
  root.scale.setScalar(s); root.position.set(-c.x * s, -box.min.y * s, -c.z * s);
  const inner = new THREE.Group(); inner.add(root); inner.rotation.y = sign > 0 ? Math.PI / 2 : -Math.PI / 2;
  const wrap = new THREE.Group(); wrap.add(inner); wrap.updateMatrixWorld(true);
  const pivots = [];
  for (const w of wheels.filter((w, k, a) => !a.some(o => o !== w && o.children.includes(w)))) {
    const wc = new THREE.Box3().setFromObject(w).getCenter(new V3());
    const pv = new THREE.Group(); w.parent.add(pv); pv.position.copy(w.parent.worldToLocal(wc.clone())); pv.attach(w); pivots.push(pv);
  }
  wrap.userData = { pivots, sign, h: size.y * s, hover: !!BIKES[i].hover, def: BIKES[i] };
  return wrap;
}
export const spinWheels = (bike, d) => { for (const p of bike.userData.pivots) p.rotation.z = -bike.userData.sign * d / 0.36; };
export async function bike(i) { return makeBike(await bikeGLB(i), i); }

function seat(fox, bike, bi) {
  fox.rotation.y = Math.PI; F.pose(fox, F.POSES.sit);
  const z = BIKES[bi].seat, rc = new THREE.Raycaster(); bike.updateMatrixWorld(true);
  let seatY = Infinity;
  for (let dz = -0.3; dz <= 0.001; dz += 0.05) { rc.set(new V3(0, 10, z + dz), new V3(0, -1, 0)); const h = rc.intersectObject(bike, true)[0]; if (h) seatY = Math.min(seatY, h.point.y); }
  if (!isFinite(seatY)) seatY = bike.userData.h * 0.6;
  fox.position.set(0, seatY + 0.1 - F.pelvisY(fox), z);
}
// a fox on its bike, as one group facing -Z
export async function rider(n, bi) {
  const [fox, b] = await Promise.all([F.composeFox(n), bike(bi)]);
  const g = new THREE.Group(); seat(fox, b, bi); g.add(b, fox);
  g.userData = { bike: b, fox, n, bi, mounted: true };
  return g;
}
// a fox standing beside its bike (right-hand side of the bike), group facing -Z
export async function parked(n, bi, poseName = 'stand') {
  const [fox, b] = await Promise.all([F.composeFox(n), bike(bi)]);
  const g = new THREE.Group(); g.add(b, fox);
  b.rotation.z = BIKES[bi].hover ? 0 : 0.12; // on its kickstand
  if (BIKES[bi].hover) b.position.y = 0.22;
  fox.position.set(1.05, 0, 0.25); fox.rotation.y = -Math.PI * 0.62;
  g.userData = { bike: b, fox, n, bi, pose: F.POSES[poseName] || F.POSES.stand, mounted: false };
  return g;
}
export function remount(g, mounted) {
  const { fox, bike: b, bi } = g.userData;
  if (mounted) { b.rotation.z = 0; b.position.y = 0; seat(fox, b, bi); }
  else { b.rotation.z = BIKES[bi].hover ? 0 : 0.12; b.position.y = BIKES[bi].hover ? 0.22 : 0; fox.position.set(1.05, 0, 0.25); fox.rotation.y = -Math.PI * 0.62; F.pose(fox, F.POSES.hips); }
  g.userData.mounted = mounted;
}
export { F };
