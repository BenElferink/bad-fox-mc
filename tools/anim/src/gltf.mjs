// glTF I/O shared by the steps: one NodeIO with every extension and the meshopt codec.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
export const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

/** Reads a GLB from a URL (our own Blob store only) or a path. */
export async function readGLB(src) {
  if (/^https:\/\//.test(src)) {
    const r = await fetch(src);
    if (!r.ok) throw new Error(`GET ${src}: HTTP ${r.status}`);
    return io.readBinary(new Uint8Array(await r.arrayBuffer()));
  }
  return io.read(src);
}

/** Column-major 4x4 multiply (glTF order). */
export function mul(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}
export const apply = (m, [x, y, z]) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
