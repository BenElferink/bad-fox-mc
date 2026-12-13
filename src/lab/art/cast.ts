// The people of a corner: real Bad Foxes composed from their on-chain traits, guest bikes parked at the curb, and one
// fox riding a loop through the intersection. Everything comes from the trait library on Vercel Blob.
import * as THREE from 'three/webgpu';
import { disposeFox, type Fox } from '../../fox/compose';
import { pose, POSES } from '../../fox/pose';
import { loadLibrary } from '../library';
import { bikeScene } from '../../engine/assets';
import { mountFox, type BikeRig } from './ride';

type Aim = [string, string, [number, number, number]];
const both = (l: Aim[]): Aim[] => l.flatMap(([b, c, d]) => [[`L ${b}`, `L ${c}`, d], [`R ${b}`, `R ${c}`, [-d[0], d[1], d[2]]]] as Aim[]);
const stand = POSES.stand as unknown as Aim[];
const POSE: Record<string, Aim[]> = {
  stand,
  hips: both([['UpperArm', 'Forearm', [0.8, -0.55, -0.12]], ['Forearm', 'Hand', [-0.72, -0.6, 0.28]]]),
  wave: [stand[0], stand[2], ['R UpperArm', 'R Forearm', [-0.55, 0.72, 0.25]], ['R Forearm', 'R Hand', [-0.12, 1, 0.12]]],
  point: [stand[0], stand[2], ['R UpperArm', 'R Forearm', [-0.25, -0.05, 1]], ['R Forearm', 'R Hand', [-0.08, 0.05, 1]]],
};
export type PoseName = keyof typeof POSE;

export interface CastSpec {
  /** `phone`: where a fox (or a parked bike) stands on a phone instead ([x, z, ry]): a portrait frame needs the cast closer together */
  foxes: { id: number; x: number; z: number; ry: number; pose?: PoseName; phone?: [number, number, number] }[];
  parked: { bike: string; x: number; z: number; ry: number; rider?: number; lean?: number; phone?: [number, number, number] }[];
  /** a rider looping from `from` to `to` (x, z), at `speed` m/s */
  rider?: { bike: string; fox: number; from: [number, number]; to: [number, number]; speed: number };
}

interface BikeEntry { name: string; full: string; rig: BikeRig }

export interface Cast {
  group: THREE.Group;
  /** advance the rider; t is seconds since the corner was built */
  update: (t: number) => void;
  ids: number[];
  bikes: string[];
  dispose: () => void;
}

function mark(o: THREE.Object3D, kind: 'fox' | 'bike') {
  o.traverse((m) => {
    if ((m as THREE.Mesh).isMesh) {
      m.userData.kind = kind;
      m.castShadow = true;
      m.receiveShadow = true;
    }
  });
}

async function bike(id: string) {
  const lib = await loadLibrary();
  const e = (lib.manifest as unknown as { bikes: Record<string, BikeEntry> }).bikes[id];
  if (!e) throw new Error(`no guest bike ${id}`);
  const g = await bikeScene(e.full);
  const scene = g.scene.clone(true);
  mark(scene, 'bike');
  const holder = new THREE.Group();
  holder.add(scene);
  holder.position.y = e.rig.groundOffset;
  holder.name = e.name;
  return { holder, scene, rig: e.rig };
}

async function fox(id: number, lod: boolean) {
  const lib = await loadLibrary();
  const f = await lib.composer.compose(id, { lod });
  mark(f, 'fox');
  return f;
}

export async function buildCast(spec: CastSpec, { lod = false, portrait = false } = {}): Promise<Cast> {
  const group = new THREE.Group();
  group.name = 'cast';
  const foxes: Fox[] = [];
  const jobs: Promise<void>[] = [];
  for (const s of spec.foxes)
    jobs.push(fox(s.id, lod).then((f) => {
      pose(f, POSE[s.pose ?? 'stand'] as never);
      const [x, z, ry] = portrait && s.phone ? s.phone : [s.x, s.z, s.ry];
      f.position.set(x, 0, z);
      f.rotation.y = ry;
      foxes.push(f);
      group.add(f);
    }));
  for (const p of spec.parked)
    jobs.push(bike(p.bike).then(async ({ holder, rig }) => {
      if (p.rider) {
        const f = await fox(p.rider, lod);
        mountFox(f, rig);
        holder.add(f);
        foxes.push(f);
      } else holder.rotation.z = -(p.lean ?? 0.13); // on its kickstand, leaning to its left
      const place = new THREE.Group();
      const [x, z, ry] = portrait && p.phone ? p.phone : [p.x, p.z, p.ry];
      place.position.set(x, 0, z);
      place.rotation.y = ry;
      place.add(holder);
      group.add(place);
    }));
  let update: Cast['update'] = () => {};
  if (spec.rider) {
    const r = spec.rider;
    jobs.push(Promise.all([bike(r.bike), fox(r.fox, lod)]).then(([{ holder, scene, rig }, f]) => {
      mountFox(f, rig);
      holder.add(f);
      foxes.push(f);
      const place = new THREE.Group();
      place.add(holder);
      group.add(place);
      const [x0, z0] = r.from, [x1, z1] = r.to;
      const L = Math.hypot(x1 - x0, z1 - z0), heading = Math.atan2(x1 - x0, z1 - z0);
      const wheels = [rig.wheels.front, rig.wheels.rear].map((w) => ({ node: scene.getObjectByName(w.node), r: w.radius }));
      update = (t) => {
        const d = (t * r.speed) % L, k = d / L;
        place.position.set(x0 + (x1 - x0) * k, 0, z0 + (z1 - z0) * k);
        place.rotation.y = heading;
        holder.rotation.z = Math.sin(t * 0.7) * 0.035; // a little weave
        for (const w of wheels) if (w.node) w.node.rotation.x = (t * r.speed) / w.r;
      };
      update(0);
    }));
  }
  await Promise.all(jobs);
  return {
    group,
    update: (t) => update(t),
    ids: [...spec.foxes.map((f) => f.id), ...spec.parked.flatMap((p) => (p.rider ? [p.rider] : [])), ...(spec.rider ? [spec.rider.fox] : [])],
    bikes: [...spec.parked.map((p) => p.bike), ...(spec.rider ? [spec.rider.bike] : [])],
    dispose: () => foxes.forEach(disposeFox),
  };
}
