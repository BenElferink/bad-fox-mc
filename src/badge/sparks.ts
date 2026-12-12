// Grinder sparks and drifting embers: additive point sprites, no post-processing needed.
import * as THREE from 'three';

const vert = /* glsl */ `
  attribute float aLife;
  attribute float aSize;
  uniform float uPx;
  varying float vLife;
  void main() {
    vLife = aLife;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * uPx * (0.35 + 0.65 * aLife) / -mv.z;
  }
`;
const frag = /* glsl */ `
  varying float vLife;
  uniform float uHeat;
  void main() {
    if (vLife <= 0.0) discard;
    vec2 p = gl_PointCoord - 0.5;
    float d = length(p) * 2.0;
    float core = smoothstep(0.45, 0.0, d);
    float halo = smoothstep(1.0, 0.0, d) * 0.45;
    // white-hot when fresh, cooling through amber to deep orange
    vec3 hot = vec3(1.0, 0.95, 0.82);
    vec3 warm = vec3(1.0, 0.62, 0.22);
    vec3 cool = vec3(0.95, 0.28, 0.08);
    float h = clamp(vLife * uHeat, 0.0, 1.0);
    vec3 c = mix(cool, mix(warm, hot, smoothstep(0.55, 1.0, h)), smoothstep(0.0, 0.55, h));
    float a = (core + halo) * smoothstep(0.0, 0.25, vLife);
    gl_FragColor = vec4(c * a * 2.6, a);
  }
`;

function material(heat: number) {
  return new THREE.ShaderMaterial({
    vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    uniforms: { uPx: { value: 300 }, uHeat: { value: heat } },
  });
}

export class Sparks {
  readonly points: THREE.Points;
  private pos: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private decay: Float32Array;
  private size: Float32Array;
  private next = 0;
  private live = 0;
  private readonly n: number;

  constructor(n = 420) {
    this.n = n;
    this.pos = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.life = new Float32Array(n);
    this.decay = new Float32Array(n);
    this.size = new Float32Array(n);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aLife', new THREE.BufferAttribute(this.life, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    this.points = new THREE.Points(g, material(1.15));
    this.points.frustumCulled = false;
  }

  setPixelScale(px: number) { (this.points.material as THREE.ShaderMaterial).uniforms.uPx.value = px; }

  /** spray `count` sparks from `o`, mostly along `dir`, with `spread` radians of scatter */
  burst(o: THREE.Vector3, count: number, dir: THREE.Vector3, speed: number, spread: number) {
    const v = new THREE.Vector3();
    for (let k = 0; k < count; k++) {
      const i = this.next; this.next = (this.next + 1) % this.n;
      v.copy(dir).normalize();
      v.x += (Math.random() - 0.5) * spread; v.y += (Math.random() - 0.5) * spread; v.z += (Math.random() - 0.3) * spread * 0.6;
      v.normalize().multiplyScalar(speed * (0.35 + Math.random() * 0.9));
      this.pos.set([o.x, o.y, o.z], i * 3);
      this.vel.set([v.x, v.y, v.z], i * 3);
      this.life[i] = 1;
      this.decay[i] = 0.7 + Math.random() * 1.3;
      this.size[i] = 0.07 + Math.random() * 0.11;
    }
    this.live = this.n;
    (this.points.geometry.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
  }

  update(dt: number) {
    if (!this.live) return;
    let alive = 0;
    const drag = Math.exp(-1.6 * dt);
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue;
      alive++;
      const j = i * 3;
      this.vel[j] *= drag; this.vel[j + 1] = this.vel[j + 1] * drag - 9 * dt; this.vel[j + 2] *= drag;
      this.pos[j] += this.vel[j] * dt; this.pos[j + 1] += this.vel[j + 1] * dt; this.pos[j + 2] += this.vel[j + 2] * dt;
      this.life[i] = Math.max(0, this.life[i] - this.decay[i] * dt);
    }
    this.live = alive;
    const g = this.points.geometry;
    (g.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (g.getAttribute('aLife') as THREE.BufferAttribute).needsUpdate = true;
  }
}

/** slow embers rising through the dark behind the badge */
export class Embers {
  readonly points: THREE.Points;
  private pos: Float32Array;
  private life: Float32Array;
  private seed: Float32Array;
  private t = 0;
  private readonly n: number;
  private readonly w: number;
  private readonly h: number;
  constructor(n = 70, w = 14, h = 9) {
    this.n = n; this.w = w; this.h = h;
    this.pos = new Float32Array(n * 3);
    this.life = new Float32Array(n);
    this.seed = new Float32Array(n);
    const size = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      this.seed[i] = Math.random() * 100;
      this.pos.set([(Math.random() - 0.5) * w, (Math.random() - 0.5) * h, -1.5 - Math.random() * 4], i * 3);
      size[i] = 0.035 + Math.random() * 0.05;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aLife', new THREE.BufferAttribute(this.life, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    this.points = new THREE.Points(g, material(0.55));
    this.points.frustumCulled = false;
  }
  setPixelScale(px: number) { (this.points.material as THREE.ShaderMaterial).uniforms.uPx.value = px; }
  /** `level` 0..1 fades the whole field in */
  update(dt: number, level: number) {
    this.t += dt;
    for (let i = 0; i < this.n; i++) {
      const j = i * 3, s = this.seed[i];
      this.pos[j + 1] += dt * (0.18 + (s % 1) * 0.25);
      this.pos[j] += Math.sin(this.t * 0.7 + s) * dt * 0.12;
      if (this.pos[j + 1] > this.h / 2) { this.pos[j + 1] = -this.h / 2; this.pos[j] = (Math.random() - 0.5) * this.w; }
      const edge = 1 - Math.abs(this.pos[j + 1] / (this.h / 2));
      const flicker = 0.6 + 0.4 * Math.sin(this.t * (2 + (s % 3)) + s * 7);
      this.life[i] = level * Math.min(1, edge * 3) * flicker * 0.8;
    }
    const g = this.points.geometry;
    (g.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (g.getAttribute('aLife') as THREE.BufferAttribute).needsUpdate = true;
  }
}

/** soft light rays fanning out from behind the badge, slowly turning */
export class Rays {
  readonly mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;
  constructor(radius = 18) {
    // pure additive light: adds colour, leaves the canvas alpha alone so the page shows through
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, toneMapped: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      uniforms: { uTurn: { value: 0 }, uLevel: { value: 0 }, uR: { value: radius } },
      vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        varying vec2 vP;
        uniform float uTurn, uLevel, uR;
        void main() {
          float r = length(vP) / uR;
          float a = atan(vP.y, vP.x) / 6.2831853 + uTurn;
          float band = fract(a * 28.0);
          float ray = smoothstep(0.0, 0.06, band) * smoothstep(0.33, 0.25, band);
          float fall = 1.0 - smoothstep(0.02, 1.0, r);
          float k = ray * fall * fall * uLevel * 0.08;
          gl_FragColor = vec4(vec3(1.0, 0.77, 0.51) * k, 0.0);
        }
      `,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), this.mat);
    this.mesh.position.z = -2.5;
    this.mesh.renderOrder = -1;
    this.mesh.frustumCulled = false;
  }
  update(t: number, level: number) {
    this.mat.uniforms.uTurn.value = t / 120;
    this.mat.uniforms.uLevel.value = level;
  }
}
