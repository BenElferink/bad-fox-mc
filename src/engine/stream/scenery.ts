// The county's fixed scenery (its roads, water and the horizon's ground) built in the chunk worker and posted to the
// main thread as plain arrays, so the main thread never spends the seconds building it. A mesh goes over as its
// geometry's arrays (in world space), its Surface (a mark's pixel texture as its pixels) and its shadow flags, and comes
// back as the same mesh.
import * as THREE from 'three/webgpu';
import type { Surface } from '../look/surface';

type T = THREE.Texture;
interface TextureData {
  data: Uint8Array; width: number; height: number; wrapS: T['wrapS']; wrapT: T['wrapT']; minFilter: T['minFilter']; magFilter: T['magFilter'];
  mipmaps: boolean; colorSpace: T['colorSpace']; anisotropy: number; flipY: boolean;
  /** its placement on the uvs: a mark's texture is scaled to the road's width and dash and centred on it */
  repeat: [number, number]; offset: [number, number]; center: [number, number]; rotation: number;
}
type SurfaceData = Omit<Surface, 'map' | 'detail'> & { map?: TextureData; detail?: TextureData };

export interface MeshData {
  name: string;
  surface: SurfaceData;
  cast: boolean;
  receive: boolean;
  order: number;
  attributes: Record<string, { array: Float32Array; size: number }>;
  index?: Uint32Array;
}

function textureData(t: THREE.Texture, where: string): TextureData {
  // (only pixel textures can cross to another thread: a canvas would have to be drawn again there)
  const img = t.image as { data?: unknown; width: number; height: number };
  if (!(t as THREE.DataTexture).isDataTexture || !(img.data instanceof Uint8Array)) throw new Error(`${where}: only a pixel texture can be posted`);
  const { data, width, height } = img as { data: Uint8Array; width: number; height: number };
  return {
    // (a copy: the posting takes the buffer away, and the road markings' textures are kept and posted again with the
    // second part of the roads, county/mesh.ts's `markings`)
    data: data.slice(), width, height, wrapS: t.wrapS, wrapT: t.wrapT, minFilter: t.minFilter, magFilter: t.magFilter, mipmaps: t.generateMipmaps,
    colorSpace: t.colorSpace, anisotropy: t.anisotropy, flipY: t.flipY,
    repeat: [t.repeat.x, t.repeat.y], offset: [t.offset.x, t.offset.y], center: [t.center.x, t.center.y], rotation: t.rotation,
  };
}

/** every mesh under `roots` as plain arrays (the caller transfers `sceneryBuffers`; the meshes are spent after) */
export function sceneryData(roots: THREE.Object3D[]): MeshData[] {
  const out: MeshData[] = [];
  for (const root of roots) {
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      const m = o as THREE.Mesh, s = m.userData?.surface as Surface | undefined;
      if (!m.isMesh || !s) return;
      const g = m.geometry;
      if (!m.matrixWorld.equals(new THREE.Matrix4())) g.applyMatrix4(m.matrixWorld);
      const attributes: MeshData['attributes'] = {};
      for (const [name, a] of Object.entries(g.attributes)) {
        const b = a as THREE.BufferAttribute;
        if ((a as unknown as { isInterleavedBufferAttribute?: boolean }).isInterleavedBufferAttribute) throw new Error(`${m.name}: interleaved attributes can't be posted`);
        attributes[name] = { array: b.array instanceof Float32Array ? b.array : Float32Array.from(b.array as ArrayLike<number>), size: b.itemSize };
      }
      const { map, detail, ...rest } = s;
      out.push({
        name: m.name, cast: m.castShadow, receive: m.receiveShadow, order: m.renderOrder, attributes,
        surface: { ...rest, ...(map ? { map: textureData(map, s.key) } : {}), ...(detail ? { detail: textureData(detail, s.key) } : {}) },
        index: g.index ? Uint32Array.from(g.index.array as ArrayLike<number>) : undefined,
      });
    });
  }
  return out;
}

/** the buffers to transfer when posting scenery, each once */
export const sceneryBuffers = (meshes: MeshData[]) => [...new Set(meshes.flatMap((m) => [
  ...Object.values(m.attributes).map((a) => a.array.buffer),
  ...(m.index ? [m.index.buffer] : []),
  ...(m.surface.map ? [m.surface.map.data.buffer] : []),
  ...(m.surface.detail ? [m.surface.detail.data.buffer] : []),
]))] as ArrayBuffer[];

function texture(d: TextureData) {
  const t = new THREE.DataTexture(d.data, d.width, d.height, THREE.RGBAFormat);
  t.wrapS = d.wrapS;
  t.wrapT = d.wrapT;
  t.minFilter = d.minFilter;
  t.magFilter = d.magFilter;
  t.generateMipmaps = d.mipmaps;
  t.colorSpace = d.colorSpace;
  t.anisotropy = d.anisotropy;
  t.flipY = d.flipY;
  t.repeat.set(...d.repeat);
  t.offset.set(...d.offset);
  t.center.set(...d.center);
  t.rotation = d.rotation;
  t.needsUpdate = true;
  return t;
}

/** the meshes again, on the main thread; one Surface object per key, so a look makes one material per surface */
export function sceneryMeshes(meshes: MeshData[], surfaces = new Map<string, Surface>()) {
  return meshes.map((d) => {
    const g = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(d.attributes)) g.setAttribute(name, new THREE.BufferAttribute(a.array, a.size));
    if (d.index) g.setIndex(new THREE.BufferAttribute(d.index, 1));
    g.computeBoundingSphere();
    let s = surfaces.get(d.surface.key);
    if (!s) {
      const { map, detail, ...rest } = d.surface;
      surfaces.set(d.surface.key, (s = { ...rest, ...(map ? { map: texture(map) } : {}), ...(detail ? { detail: texture(detail) } : {}) }));
    }
    const m = new THREE.Mesh(g);
    m.name = d.name;
    m.userData.surface = s;
    m.castShadow = d.cast;
    m.receiveShadow = d.receive;
    m.renderOrder = d.order;
    return m;
  });
}
