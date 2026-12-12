// The full Chrome tank badge (mark, wings, ribbon), built as named parts so the intro can animate them.
// Geometry follows the brand-kit prototype (brandkit.html) so the live badge matches the static kit.
import * as THREE from 'three';
import { Font } from 'three/addons/loaders/FontLoader.js';
import { TextGeometry } from 'three/addons/geometries/TextGeometry.js';
import antonRibbon from '../assets/anton-ribbon.typeface.json';
import { markMesh, markShapes, PALETTE } from './mark';

export interface Feather { mesh: THREE.Mesh; rz: number; }
export interface Wing { hinge: THREE.Group; feathers: Feather[]; }
export interface BadgeParts {
  root: THREE.Group;
  head: THREE.Group;
  wings: Wing[];
  ribbon: THREE.Group;
  text: THREE.Mesh;
  /** world-space points on the badge (at rest, unscaled) that sparks fly from */
  sparkPoints: { ribbonL: THREE.Vector3; ribbonR: THREE.Vector3; chin: THREE.Vector3 };
}

/** Fine brushing streaks, used as the colour and roughness of the badge's steel back. */
function brushedTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const x = c.getContext('2d')!;
  x.fillStyle = '#808080';
  x.fillRect(0, 0, 512, 512);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 2600; i++) {
    const v = 128 + (rnd() - 0.5) * 120;
    x.fillStyle = `rgba(${v},${v},${v},${0.25 + rnd() * 0.35})`;
    x.fillRect(rnd() * 512 - 128, rnd() * 512, 64 + rnd() * 448, rnd() < 0.8 ? 1 : 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1.5, 1.5);
  t.anisotropy = 4;
  return t;
}

export function materials() {
  const brushed = brushedTexture();
  return {
    chrome: new THREE.MeshStandardMaterial({ color: 0xf2f2f6, metalness: 1, roughness: 0.07 }),
    chromeDark: new THREE.MeshStandardMaterial({ color: 0xa4a4ad, metalness: 1, roughness: 0.18 }),
    enamelBlack: new THREE.MeshPhysicalMaterial({ color: 0x0b0a0d, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.12, envMapIntensity: 0.18 }),
    // the back of the badge: darker brushed steel, so it reads as a finished plate and not as a mirror of the studio
    steelBack: new THREE.MeshPhysicalMaterial({
      color: 0x8e8e98, metalness: 1, roughness: 0.42, roughnessMap: brushed, map: brushed,
      anisotropy: 0.7, envMapIntensity: 0.75,
    }),
    // the stamps on the back: darker blued steel, like a pressed maker's mark
    stamp: new THREE.MeshStandardMaterial({ color: 0x5a5c66, metalness: 1, roughness: 0.3, envMapIntensity: 0.9 }),
  };
}

const RIBBON_Y = -1.75;

/**
 * One wing feather: the kit's diamond blade, with its face cut into two facets along a centre ridge
 * so the chrome catches light on one side and shade on the other, like a pressed metal badge.
 */
function featherGeometry(len: number, w: number) {
  const back = -0.02, edge = 0.065, ridge = 0.09;
  const A = [0, 0], B = [len, w / 2], C = [len * 1.08, 0], D = [len, -w / 2];
  const f = (p: number[], z: number) => [p[0], p[1], z];
  const tris: number[][] = [];
  // front facets (ridge runs A to C), counter-clockwise seen from the front
  tris.push(f(A, ridge), f(C, ridge), f(B, edge), f(A, ridge), f(D, edge), f(C, ridge));
  // flat back
  tris.push(f(A, back), f(B, back), f(C, back), f(A, back), f(C, back), f(D, back));
  // sides, walking the outline counter-clockwise
  const ring: [number[], number][] = [[A, ridge], [D, edge], [C, ridge], [B, edge]];
  for (let k = 0; k < 4; k++) {
    const [P, pz] = ring[k], [Q, qz] = ring[(k + 1) % 4];
    tris.push(f(P, back), f(Q, back), f(Q, qz), f(P, back), f(Q, qz), f(P, pz));
  }
  const g = new THREE.BufferGeometry();
  const pos = tris.flat();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  // uv along the feather, so the back's brushing runs down its length
  const uv: number[] = [];
  for (let i = 0; i < pos.length; i += 3) uv.push(pos[i] / 2.5, pos[i + 1] / 2.5);
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  // material 0 = the chrome face and sides, 1 = the flat back
  g.addGroup(0, 6, 0);
  g.addGroup(6, 6, 1);
  g.addGroup(12, 24, 0);
  return g;
}

export function buildBadge(): BadgeParts {
  const { chrome, chromeDark, enamelBlack, steelBack, stamp: stampMetal } = materials();
  const font = new Font(antonRibbon as unknown as ConstructorParameters<typeof Font>[0]);
  const root = new THREE.Group();

  const head = new THREE.Group();
  const mark = markMesh({ depth: 0.12, metal: chrome, back: steelBack });
  mark.scale.setScalar(2.2);
  head.add(mark);
  // stamped on the back plate: a small polished fox mark, the way a maker's mark sits on the back of a badge
  const stamp = new THREE.Mesh(
    new THREE.ExtrudeGeometry(markShapes().head, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 2, curveSegments: 4 }),
    stampMetal,
  );
  stamp.rotation.y = Math.PI; // faces the back, and reads the right way round from behind
  stamp.scale.setScalar(0.34);
  stamp.position.set(0, 0.1, -0.04);
  mark.add(stamp);
  root.add(head);

  // wings: each side is mirrored; the hinge sits where the feathers meet the head so they can fold back
  const wings: Wing[] = [];
  for (const side of [-1, 1]) {
    const wingRoot = new THREE.Group();
    wingRoot.scale.x = side;
    wingRoot.position.set(0, 0.05, -0.14);
    const hinge = new THREE.Group();
    hinge.position.x = 0.9;
    wingRoot.add(hinge);
    root.add(wingRoot);
    const feathers: Feather[] = [];
    for (let i = 0; i < 6; i++) {
      const len = 2.5 - i * 0.3;
      const m = new THREE.Mesh(featherGeometry(len, 0.3 - i * 0.015), [i % 2 ? chromeDark : chrome, steelBack]);
      const rz = 0.42 - i * 0.15;
      m.position.set(0, 0.55 - i * 0.24, -i * 0.012);
      m.rotation.z = rz;
      hinge.add(m);
      feathers.push({ mesh: m, rz });
    }
    wings.push({ hinge, feathers });
  }

  // ribbon: black enamel plate on a chrome rim, chrome Anton lettering
  const ribbon = new THREE.Group();
  const s = new THREE.Shape();
  s.moveTo(-2.4, -0.32); s.lineTo(2.4, -0.32); s.lineTo(2.75, 0); s.lineTo(2.4, 0.32); s.lineTo(-2.4, 0.32); s.lineTo(-2.75, 0); s.closePath();
  const plate = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 0.08, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 3 }), enamelBlack);
  plate.position.z = 0.04;
  ribbon.add(plate);
  // the rim's back cap is steel like the rest of the back (ExtrudeGeometry groups: 0 = caps, 1 = sides)
  ribbon.add(new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: true, bevelSize: 0.07, bevelThickness: 0.02, bevelSegments: 4 }), [steelBack, chrome]));
  // the club name inlaid in black enamel on the back of the ribbon, reading the right way round from behind
  const backText = new TextGeometry('BAD FOX MC', { font, size: 0.26, depth: 0.01, curveSegments: 6, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.004, bevelSegments: 2 });
  backText.computeBoundingBox();
  const bb = backText.boundingBox!;
  backText.translate(-(bb.min.x + bb.max.x) / 2, -(bb.min.y + bb.max.y) / 2, 0);
  backText.rotateY(Math.PI);
  const backLabel = new THREE.Mesh(backText, enamelBlack);
  backLabel.position.z = -0.02;
  ribbon.add(backLabel);
  const tg = new TextGeometry('BAD FOX MC', { font, size: 0.36, depth: 0.05, curveSegments: 8, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.0072, bevelSegments: 3 });
  tg.computeBoundingBox();
  const b = tg.boundingBox!;
  tg.translate(-(b.min.x + b.max.x) / 2, -(b.min.y + b.max.y) / 2, 0);
  const text = new THREE.Mesh(tg, chrome);
  text.position.z = 0.16;
  ribbon.add(text);
  ribbon.position.set(0, RIBBON_Y, 0.06);
  root.add(ribbon);

  return {
    root, head, wings, ribbon, text,
    sparkPoints: {
      ribbonL: new THREE.Vector3(-2.75, RIBBON_Y, 0.2),
      ribbonR: new THREE.Vector3(2.75, RIBBON_Y, 0.2),
      chin: new THREE.Vector3(0, RIBBON_Y + 0.32, 0.25),
    },
  };
}

/** Product-shot studio for reflections: sky-to-ground gradient plus softbox strips, so chrome reads as chrome. */
export function studioEnvironment(renderer: THREE.WebGLRenderer) {
  const s = new THREE.Scene();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(40, 48, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: {
        top: { value: new THREE.Color(0x6d7380) },
        hor: { value: new THREE.Color(0xf4efe8).multiplyScalar(1.6) },
        low: { value: new THREE.Color(0x3a261c) },
        bot: { value: new THREE.Color(0x060506) },
      },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: 'uniform vec3 top,hor,low,bot; varying vec3 vP; void main(){ float y=vP.y; vec3 c = y>0. ? mix(hor, top, smoothstep(0.,.55,y)) : mix(low, bot, smoothstep(0.,.5,-y)); c = mix(c, hor, exp(-abs(y)*28.)*0.9); gl_FragColor=vec4(c,1.); }',
    }),
  );
  s.add(sky);
  const box = (w: number, h: number, col: number, k: number, pos: [number, number, number]) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(...pos);
    m.lookAt(0, 0, 0);
    s.add(m);
  };
  box(10, 1.4, 0xffffff, 6, [0, 8, 5]);
  box(1.4, 8, 0xffffff, 3.5, [-8, 1.5, 4]);
  box(1.4, 8, 0xffe0bd, 3, [8, 0.5, 5]);
  box(14, 3, PALETTE.orange, 1.4, [0, -7, 4]);
  box(5, 6, PALETTE.pink, 1.6, [-7, 3, -6]);
  box(4, 4, 0xffffff, 2, [4, 3, 10]);
  // the sweep strip: a hot vertical bar behind the camera's shoulder; rotating the environment drags it across the chrome
  box(0.9, 16, 0xffffff, 9, [-6, 0, -8]);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(s, 0.012).texture;
  pmrem.dispose();
  s.traverse((o) => {
    if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); }
  });
  return tex;
}

export { PALETTE };
