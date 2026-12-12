// Direction A: the Chop Shop. A garage on the edge of the county at dusk; listings are physical.
import { THREE, F, $, $$, esc, ada, plain, pad, DATA, LIST, MINE, byId, tier, canvasTex, noise, makeFox, makeBike, callouts, clearCallouts, drawCallouts, toast, confirmMock, fees, traitRows, spark, register, go, renderer, envTex, reduced, MOCK_LINE, BIKES } from './app.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { markMesh } from './brand.js';

const V3 = THREE.Vector3;
const ui = $('#ui-shop');
let scene, camera, composer, bloom, ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
const lot = []; // { f, obj, home, tag, hit, on }
const mine = []; // { f, obj, tag }
let table, tableTop, view = 'browse', sel = null, hover = null, pan = 0, panT = 0, spin = 0, filter = 'all';
const cam = { p: new V3(0, 3.4, 12), l: new V3(0, 1.3, -2), tp: new V3(), tl: new V3() };
const TABLE = new V3(0, 0, 3.5);

/* ---------- textures ---------- */
const concrete = () => canvasTex(1024, 1024, (g, w, h) => {
  g.fillStyle = '#4f4c49'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 60; i++) { const x = Math.random() * w, y = Math.random() * h, r = 30 + Math.random() * 160; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(${Math.random() < .3 ? '40,30,20' : '20,20,22'},${0.15 + Math.random() * 0.25})`); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
  noise(g, w, h, 16000, 0.18);
  g.strokeStyle = 'rgba(20,20,20,.5)'; g.lineWidth = 3; for (let x = 0; x <= w; x += 256) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); g.beginPath(); g.moveTo(0, x); g.lineTo(w, x); g.stroke(); }
}, [6, 5]);
const rust = () => canvasTex(512, 512, (g, w, h) => {
  g.fillStyle = '#8a8e93'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 90; i++) { const x = Math.random() * w, y = Math.random() * h, r = 8 + Math.random() * 60; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(${120 + Math.random() * 60},${50 + Math.random() * 30},20,.55)`); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
  for (let i = 0; i < 40; i++) { g.fillStyle = 'rgba(60,30,10,.25)'; g.fillRect(Math.random() * w, Math.random() * h * 0.3 + h * 0.7, 2, 40 + Math.random() * 120); }
  noise(g, w, h, 4000, 0.2);
}, [4, 1]);
function bayTex(n, mineBay) {
  return canvasTex(512, 512, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = mineBay ? 'rgba(242,235,221,.85)' : 'rgba(242,103,42,.9)'; g.lineWidth = 14; g.setLineDash(mineBay ? [40, 24] : []);
    g.strokeRect(20, 20, w - 40, h - 40); g.setLineDash([]);
    g.font = '120px Anton'; g.fillStyle = mineBay ? 'rgba(242,235,221,.8)' : 'rgba(242,235,221,.75)'; g.textAlign = 'center'; g.fillText(n, w / 2, h - 60);
    noise(g, w, h, 2500, 0.5);
  });
}
function tagCanvas(f, state = 'list') {
  const c = document.createElement('canvas'); c.width = 512; c.height = 320; const g = c.getContext('2d');
  const t = tier(f.rank || 9999);
  g.fillStyle = state === 'away' ? '#b9b2a4' : '#f3ead6'; g.beginPath(); g.moveTo(60, 0); g.lineTo(512, 0); g.lineTo(512, 320); g.lineTo(60, 320); g.lineTo(0, 160); g.closePath(); g.fill();
  noise(g, 512, 320, 1500, 0.08);
  g.fillStyle = '#2a2622'; g.beginPath(); g.arc(46, 160, 14, 0, 7); g.fill();
  g.fillStyle = t.color; g.fillRect(88, 0, 16, 320);
  g.fillStyle = '#1d1a17';
  if (state === 'away') { g.font = '58px "Permanent Marker"'; g.fillText('ON THE TABLE', 128, 190); }
  else if (state === 'sold') { g.font = '64px "Permanent Marker"'; g.fillText('#' + pad(f.id), 128, 96); g.save(); g.translate(300, 210); g.rotate(-0.18); g.strokeStyle = '#c4361b'; g.lineWidth = 8; g.strokeRect(-150, -56, 300, 100); g.fillStyle = '#c4361b'; g.font = '84px Anton'; g.textAlign = 'center'; g.fillText('SOLD', 0, 26); g.restore(); }
  else {
    g.font = '60px "Permanent Marker"'; g.fillText('#' + pad(f.id), 128, 92);
    g.font = '110px Anton'; g.fillText(state === 'mine' ? '₳' + Math.round(f.ask).toLocaleString('en-US') : '₳' + f.price.toLocaleString('en-US'), 124, 214);
    g.font = '600 38px "Barlow Condensed"'; g.fillStyle = '#5d564c'; g.fillText(state === 'mine' ? 'YOUR TAG · MOCK' : `RANK ${f.rank} · ${t.name.toUpperCase()}`, 128, 282);
  }
  return c;
}
function hangTag(f, state) {
  const tex = new THREE.CanvasTexture(tagCanvas(f, state)); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(0.78, 0.49), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.12 }));
  const g = new THREE.Group(); g.add(m); m.position.y = -0.3;
  const str = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.3), new THREE.MeshBasicMaterial({ color: 0x222222 })); str.position.y = -0.03; g.add(str);
  g.userData.set = s => { tex.image = tagCanvas(f, s); tex.needsUpdate = true; };
  g.userData.mat = m.material;
  return g;
}

/* ---------- scene ---------- */
async function build() {
  scene = new THREE.Scene(); scene.background = new THREE.Color(0x0d0c10); scene.fog = new THREE.Fog(0x3b2a36, 40, 160);
  scene.environment = envTex; scene.environmentIntensity = 0.22;
  camera = new THREE.PerspectiveCamera(42, 1, 0.1, 200);
  // floor
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(28, 22), new THREE.MeshStandardMaterial({ map: concrete(), roughness: 0.55, metalness: 0.05 }));
  floor.rotation.x = -Math.PI / 2; floor.position.z = -1; floor.receiveShadow = true; scene.add(floor);
  // corrugated walls
  const wallMat = new THREE.MeshStandardMaterial({ map: rust(), metalness: 0.6, roughness: 0.5, color: 0x6c7076 });
  const corr = (w, h) => { const geo = new THREE.PlaneGeometry(w, h, Math.round(w * 10), 1); const p = geo.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * Math.PI * 5) * 0.05); geo.computeVertexNormals(); return new THREE.Mesh(geo, wallMat); };
  const H = 7.2, BZ = -9.5, DW = 10, DH = 5.6;
  const wl = corr(13 - DW / 2 + 1, H); wl.position.set(-(DW / 2 + (13 - DW / 2 + 1) / 2) + 0.5, H / 2, BZ); scene.add(wl);
  const wr = wl.clone(); wr.position.x *= -1; scene.add(wr);
  const lintel = corr(DW, H - DH); lintel.position.set(0, DH + (H - DH) / 2, BZ); scene.add(lintel);
  for (const s of [-1, 1]) { const w = corr(22, H); w.rotation.y = -s * Math.PI / 2; w.position.set(s * 13.5, H / 2, -1); scene.add(w); }
  // roof trusses + strip lights
  const steel = new THREE.MeshStandardMaterial({ color: 0x2a2b2f, metalness: 0.8, roughness: 0.4 });
  for (let z = -8; z <= 6; z += 3.5) { const b = new THREE.Mesh(new THREE.BoxGeometry(27, 0.25, 0.25), steel); b.position.set(0, H - 0.2, z); scene.add(b); }
  const stripMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff1dc, emissiveIntensity: 3.2 });
  for (const [x, z] of [[-6, -4.5], [6, -4.5], [-6, 0.5], [6, 0.5], [0, -2]]) { const s = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.08, 0.16), stripMat); s.position.set(x, 5.6, z); scene.add(s); const l = new THREE.PointLight(0xffecd2, 7, 11, 1.5); l.position.set(x, 5.3, z); scene.add(l); }
  scene.add(new THREE.HemisphereLight(0x8d97ad, 0x22160e, 0.28));
  const key = new THREE.DirectionalLight(0xffe5c8, 0.7); key.position.set(5, 12, 10); key.castShadow = true;
  Object.assign(key.shadow.camera, { left: -14, right: 14, top: 12, bottom: -12, far: 40 }); key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; scene.add(key);
  // outside through the door: dusk sky, wet lot, trees, a lamp and the town
  const sky = new THREE.Mesh(new THREE.SphereGeometry(120, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 v;void main(){v=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'varying vec3 v;void main(){float h=clamp(v.y*2.2,0.,1.);vec3 a=vec3(1.0,.52,.25),b=vec3(.55,.33,.42),c=vec3(.07,.09,.16);vec3 col=mix(a,b,smoothstep(0.,.25,h));col=mix(col,c,smoothstep(.2,1.,h));gl_FragColor=vec4(col,1.);}' }));
  sky.position.z = -40; scene.add(sky);
  const lotMat = new THREE.MeshStandardMaterial({ color: 0x1b1a1e, roughness: 0.18, metalness: 0.2, envMapIntensity: 1.6 });
  const outside = new THREE.Mesh(new THREE.PlaneGeometry(120, 60), lotMat); outside.rotation.x = -Math.PI / 2; outside.position.set(0, -0.01, -40); outside.receiveShadow = true; scene.add(outside);
  const treeMat = new THREE.MeshStandardMaterial({ color: 0x141a16, roughness: 1 });
  for (let i = 0; i < 18; i++) { const x = (Math.random() < .5 ? -1 : 1) * (6 + Math.random() * 30), z = -20 - Math.random() * 30; const s = 1.6 + Math.random() * 2.4; const t = new THREE.Mesh(new THREE.ConeGeometry(s, s * 3.4, 7), treeMat); t.position.set(x, s * 1.7, z); scene.add(t); }
  const winTex = canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#121216'; g.fillRect(0, 0, w, h); for (let y = 10; y < h; y += 26) for (let x = 8; x < w; x += 22) if (Math.random() < 0.45) { g.fillStyle = Math.random() < 0.7 ? '#ffcf8a' : '#b9d6ff'; g.globalAlpha = 0.5 + Math.random() * 0.5; g.fillRect(x, y, 12, 14); } g.globalAlpha = 1; });
  for (let i = 0; i < 11; i++) { const w = 4 + Math.random() * 6, h = 3 + Math.random() * 7; const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 4), new THREE.MeshStandardMaterial({ color: 0x18181c, emissive: 0xffffff, emissiveMap: winTex, emissiveIntensity: 0.9 })); b.position.set(-40 + i * 8 + Math.random() * 2, h / 2, -70 - Math.random() * 10); scene.add(b); }
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 6), steel); pole.position.set(5.5, 3, -16); scene.add(pole);
  const lampHead = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.16, 0.36), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffb366, emissiveIntensity: 6 })); lampHead.position.set(5.1, 6, -16); scene.add(lampHead);
  const sodium = new THREE.PointLight(0xffa458, 60, 22, 1.6); sodium.position.set(5.1, 5.6, -15.5); scene.add(sodium);
  const dusk = new THREE.PointLight(0xff8a50, 30, 18, 1.5); dusk.position.set(0, 3.5, -12); scene.add(dusk);
  // rolled-up door drum
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, DW + 0.3, 24), new THREE.MeshStandardMaterial({ color: 0x5b5e63, metalness: 0.7, roughness: 0.4 })); drum.rotation.z = Math.PI / 2; drum.position.set(0, DH + 0.3, BZ + 0.4); scene.add(drum);
  // the club sign on the back wall: chrome badge + painted plate
  const sign = new THREE.Group(); sign.position.set(-9.9, 6.1, BZ + 0.16); scene.add(sign);
  const mark = markMesh({ depth: 0.1 }); mark.scale.setScalar(1.5); sign.add(mark);
  const plateTex = canvasTex(1024, 220, (g, w, h) => { g.fillStyle = '#121113'; g.fillRect(0, 0, w, h); g.strokeStyle = '#c9cbd1'; g.lineWidth = 10; g.strokeRect(8, 8, w - 16, h - 16); g.fillStyle = '#F2EBDD'; g.font = '128px Anton'; g.textAlign = 'center'; g.fillText('CHOP SHOP', w / 2, 158); });
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 0.78), new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.4, metalness: 0.3 })); plate.position.set(0, -1.32, 0.02); sign.add(plate);
  const signSpot = new THREE.SpotLight(0xfff1de, 22, 9, 0.6, 0.5, 1.2); signSpot.position.set(-9.9, 3.0, BZ + 3.4); signSpot.target = sign; scene.add(signSpot);
  // props
  const red = new THREE.MeshStandardMaterial({ color: 0xa8231a, metalness: 0.5, roughness: 0.35 });
  const chest = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.1, 0.7), red); chest.position.set(9.8, 0.55, BZ + 0.5); chest.castShadow = true; scene.add(chest);
  const chest2 = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.6, 0.65), red); chest2.position.set(9.8, 1.4, BZ + 0.5); scene.add(chest2);
  const tire = new THREE.TorusGeometry(0.36, 0.14, 12, 24), rub = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.9 });
  for (let i = 0; i < 4; i++) { const t = new THREE.Mesh(tire, rub); t.rotation.x = Math.PI / 2; t.position.set(-11.8, 0.14 + i * 0.27, -7.8); t.castShadow = true; scene.add(t); }
  for (let i = 0; i < 3; i++) { const t = new THREE.Mesh(tire, rub); t.rotation.x = Math.PI / 2; t.position.set(-10.9, 0.14 + i * 0.27, -8.3); scene.add(t); }
  const drumM = new THREE.MeshStandardMaterial({ color: 0x2f4a3c, metalness: 0.4, roughness: 0.5 });
  for (const [x, z] of [[5.6, -8.6], [6.4, -8.8], [6.0, -8.0]]) { const d = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.9, 20), drumM); d.position.set(x, 0.45, z); d.castShadow = true; scene.add(d); }
  // back-row stage
  const stage = new THREE.Mesh(new THREE.BoxGeometry(19, 0.45, 3.2), new THREE.MeshStandardMaterial({ color: 0x262529, metalness: 0.6, roughness: 0.35 })); stage.position.set(0, 0.225, -5.2); stage.receiveShadow = true; stage.castShadow = true; scene.add(stage);
  const edge = new THREE.Mesh(new THREE.BoxGeometry(19, 0.05, 0.05), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xF2672A, emissiveIntensity: 2.4 })); edge.position.set(0, 0.45, -3.6); scene.add(edge);
  // tag wires
  const wireM = new THREE.MeshBasicMaterial({ color: 0x1a1a1a });
  for (const [y, z] of [[2.95, -1.5], [3.95, -5]]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 22), wireM); w.rotation.z = Math.PI / 2; w.position.set(0, y, z); scene.add(w); }
  // turntable under a work lamp
  table = new THREE.Group(); table.position.copy(TABLE); scene.add(table);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.35, 0.14, 48), new THREE.MeshStandardMaterial({ color: 0x1c1c1f, metalness: 0.8, roughness: 0.3 })); base.position.y = 0.07; base.receiveShadow = true; table.add(base);
  tableTop = new THREE.Group(); tableTop.position.y = 0.15; table.add(tableTop);
  const plateM = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, 0.03, 48), new THREE.MeshStandardMaterial({ color: 0x8b8d93, metalness: 1, roughness: 0.25 })); plateM.receiveShadow = true; tableTop.add(plateM);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.27, 0.022, 8, 96), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xF2672A, emissiveIntensity: 1.3 })); ring.rotation.x = Math.PI / 2; ring.position.y = 0.14; table.add(ring);
  const shade = new THREE.Mesh(new THREE.ConeGeometry(0.55, 0.5, 24, 1, true), new THREE.MeshStandardMaterial({ color: 0x2b2c30, metalness: 0.7, roughness: 0.4, side: THREE.DoubleSide })); shade.position.set(0, 5.0, 0); table.add(shade);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.12), new THREE.MeshStandardMaterial({ emissive: 0xfff3e0, emissiveIntensity: 8 })); bulb.position.set(0, 4.82, 0); table.add(bulb);
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 1.6), wireM); cord.position.set(0, 6, 0); table.add(cord);
  const spot = new THREE.SpotLight(0xfff0dc, 70, 9, 0.42, 0.5, 1.3); spot.position.set(0, 4.8, 0); spot.target = base; spot.castShadow = true; spot.shadow.mapSize.set(1024, 1024); spot.shadow.bias = -0.0005; table.add(spot);
  // painted floor zones
  const zone = (txt, x, z, w, d, rot = 0) => { const t = canvasTex(1024, 256, (g, cw, ch) => { g.fillStyle = 'rgba(242,235,221,.75)'; g.font = '150px Anton'; g.textAlign = 'center'; g.fillText(txt, cw / 2, 190); noise(g, cw, ch, 3000, 0.6); }); const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.7, depthWrite: false })); m.rotation.set(-Math.PI / 2, 0, rot); m.position.set(x, 0.006, z); scene.add(m); };
  zone('DROP-OFF', -10.2, 6.3, 3.6, 0.9); zone('BIKE BAY', 10.6, 6.6, 3.6, 0.9);

  // listings: front row and the stage
  const front = LIST.slice(0, 9), back = LIST.slice(9, 18);
  const place = async (f, x, y, z, n) => {
    const bay = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.6), new THREE.MeshStandardMaterial({ map: bayTex(String(n).padStart(2, '0')), transparent: true, depthWrite: false, roughness: 0.8 }));
    bay.rotation.x = -Math.PI / 2; bay.position.set(x, y + 0.006, z + 0.1); scene.add(bay);
    const tag = hangTag(f); tag.position.set(x, y < 0.1 ? 2.95 : 3.95, z); scene.add(tag);
    const hit = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.2, 1.1), new THREE.MeshBasicMaterial({ visible: false })); hit.position.set(x, y + 1.1, z); scene.add(hit);
    const slot = { f, home: new V3(x, y, z), tag, hit, on: true, face: 0 }; hit.userData.slot = slot; lot.push(slot);
    const obj = await makeFox(f); obj.position.set(x, y, z); scene.add(obj); slot.obj = obj;
  };
  const jobs = [];
  front.forEach((f, i) => jobs.push(place(f, -8 + i * 2, 0, -1.5, i + 1)));
  back.forEach((f, i) => jobs.push(place(f, -7.2 + i * 1.8, 0.45, -5, i + 10)));
  // your foxes wait at the drop-off
  MINE.forEach((f, i) => jobs.push((async () => { const o = await makeFox(f); o.position.set(-11.4 + i * 1.15, 0, 4.4 + (i % 2) * 0.5); o.rotation.y = 0.5; scene.add(o); mine.push({ f, obj: o }); })()));
  // bike bay: two guest bikes on lifts, the collection under tarps
  const liftM = new THREE.MeshStandardMaterial({ color: 0xc9a227, metalness: 0.6, roughness: 0.4 });
  for (const [i, z] of [[0, 1.2], [1, 4.4]]) {
    const lift = new THREE.Group(); lift.position.set(10.8, 0, z); scene.add(lift);
    for (const dx of [-1.5, 1.5]) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.4, 0.18), liftM); post.position.set(dx, 1.2, -0.7); post.castShadow = true; lift.add(post); }
    const plat = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.1, 0.9), new THREE.MeshStandardMaterial({ color: 0x3a3b40, metalness: 0.8, roughness: 0.3 })); plat.position.y = 0.95; plat.castShadow = true; lift.add(plat);
    jobs.push(makeBike(BIKES[i].id, 2.3).then(b => { b.position.y = 1.0; lift.add(b); }));
  }
  const bayLamp = new THREE.SpotLight(0xffd9a8, 60, 16, 0.75, 0.5, 1.6); bayLamp.position.set(9.6, 6.6, 3.4); bayLamp.target.position.set(10.6, 0.8, 1.6); bayLamp.castShadow = true; scene.add(bayLamp, bayLamp.target);
  const tarpTex = canvasTex(512, 256, (g, w, h) => { g.fillStyle = '#3c4035'; g.fillRect(0, 0, w, h); noise(g, w, h, 5000, 0.3); g.fillStyle = 'rgba(242,235,221,.85)'; g.font = '64px Anton'; g.textAlign = 'center'; g.fillText('MINT PENDING', w / 2, 120); g.font = '600 34px "Barlow Condensed"'; g.fillText('3,000 BAD FOX BIKES', w / 2, 175); });
  const tarpM = new THREE.MeshStandardMaterial({ map: tarpTex, roughness: 0.95 });
  for (const [x, z] of [[10.6, -2.6], [10.9, -5.2], [8.6, -7.6]]) { const geo = new THREE.SphereGeometry(1, 24, 12); geo.scale(1.3, 0.62, 0.62); const p = geo.attributes.position; for (let i = 0; i < p.count; i++) { if (p.getY(i) < 0) p.setY(i, p.getY(i) * 0.15); p.setX(i, p.getX(i) + Math.sin(p.getY(i) * 9) * 0.03); } geo.computeVertexNormals(); const t = new THREE.Mesh(geo, tarpM); t.position.set(x, 0.08, z); t.rotation.y = Math.PI / 2 + (x < 9 ? Math.PI / 2 : 0); t.castShadow = true; scene.add(t); }
  await Promise.all(jobs); applyFilter();

  composer = new EffectComposer(renderer); composer.addPass(new RenderPass(scene, camera));
  bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.4, 0.45, 0.9); composer.addPass(bloom); composer.addPass(new OutputPass());
}

/* ---------- UI ---------- */
const PANEL = `
<aside class="chalk" id="s-board" aria-label="Tonight on the lot">
  <h2>Tonight on the lot</h2>
  <p class="stats"><b>${LIST.length}</b> on the floor · floor <b>${ada(DATA.floor)}</b> · 24 h <b>${ada(DATA.vol24)}</b></p>
  <div class="chips" role="group" aria-label="Filter the lot">
    ${[['all', 'Everything'], ['grail', 'Grails (top 100)'], ['cheap', 'Under ₳1,000'], ['F', 'Female'], ['M', 'Male']].map(([k, l]) => `<button class="chip" data-f="${k}" aria-pressed="${k === 'all'}">${l}</button>`).join('')}
  </div>
  <p class="count" id="s-count"></p>
  <div class="row"><button class="btn" data-go="list">Sell a fox</button><button class="btn ghost" data-go="bikes">Bike bay</button></div>
  <p class="mockline">Sample prices and sellers.</p>
</aside>
<p class="hint" id="s-hint">Click a fox to put it on the table · drag to look along the lot</p>
<div class="tip" id="s-tip" hidden></div>
<aside class="clip" id="s-clip" hidden></aside>
<div class="envelope" id="s-env" hidden></div>
<div class="bigtag" id="s-tag" hidden></div>
<aside class="baycard" id="s-bikes" hidden>
  <h2>Bike bay</h2>
  <p>The 3,000-bike collection mints later. When it does, listed bikes go up on these lifts, the same way foxes stand in the bays.</p>
  <ul><li><b>On the lifts</b> Hog and Lowrider: guest bikes, free to ride, never for sale.</li><li><b>Under the tarps</b> 3,000 Bad Fox bikes, mint pending.</li></ul>
  <div class="row"><button class="btn" id="s-notify">Tell me at the mint</button><button class="btn ghost" data-go="browse">Back to the lot</button></div>
</aside>`;

function clipHTML(f) {
  const t = tier(f.rank);
  return `<div class="clipper" aria-hidden="true"></div>
  <p class="eyebrow">Bad Fox</p><h2>#${pad(f.id)}</h2>
  <p class="meta"><span class="tier" style="color:${t.color}">${t.name}</span> Rank ${f.rank} of 6,000 · ${f.g === 'F' ? 'Female' : 'Male'}</p>
  <div class="price"><span class="marker">${ada(f.price)}</span><span>seller <b>${esc(f.seller)}</b> · on the lot ${f.listed} h · last sale ${ada(f.last)}</span></div>
  <div class="row"><button class="btn" id="s-buy">Buy ${ada(f.price)}</button><button class="btn dark" id="s-offer">Make an offer</button></div>
  <h3>Traits <small>rarity · trait floor</small></h3>
  <ul class="traits">${traitRows(f)}</ul>
  <h3>Price history <small>last 8 sales</small></h3>${spark(f.history)}
  <p class="mockline">Prices, seller and sales are sample data.</p>
  <button class="back" data-go="browse">← Back to the lot</button>`;
}
function envHTML(f) {
  return `<div class="flap" aria-hidden="true"></div><div class="body">
  <p class="to">To <span class="marker">${esc(f.seller)}</span></p>
  <p class="for">An offer for Bad Fox <b>#${pad(f.id)}</b> · asking ${ada(f.price)}</p>
  <label class="amt"><span>₳</span><input class="marker" id="s-amt" inputmode="numeric" value="${Math.round(f.price * 0.85 / 5) * 5}" aria-label="Offer amount in ADA"></label>
  <div class="chips" role="group" aria-label="Quick amounts">${[[0.9, '−10%'], [0.8, '−20%'], [f.last / f.price, 'Last sale']].map(([k, l]) => `<button class="chip" data-k="${k}">${l}</button>`).join('')}</div>
  <div class="chips" role="group" aria-label="Offer expires">${['24 h', '3 days', '7 days'].map((l, i) => `<button class="chip" data-x="${l}" aria-pressed="${i === 1}">${l}</button>`).join('')}</div>
  <div class="row"><button class="btn ghost" data-go="detail">Keep it</button><button class="btn" id="s-send">Slide it across</button></div>
  <p class="mockline">${MOCK_LINE}</p></div>`;
}
function tagHTML() {
  return `<div class="hole" aria-hidden="true"></div><h2>Hang a tag</h2>
  <p class="sub">Put one of your foxes on the lot. It walks to an empty bay with your price.</p>
  <div class="chips" role="group" aria-label="Your foxes">${MINE.map((f, i) => `<button class="chip" data-m="${i}" aria-pressed="${i === 0}">#${pad(f.id)} · rank ${f.rank}</button>`).join('')}</div>
  <label class="amt"><span>₳</span><input class="marker" id="s-ask" inputmode="numeric" aria-label="Asking price in ADA"></label>
  <p class="help" id="s-help"></p>
  <div class="chips" role="group" aria-label="Listing duration">${['1 day', '7 days', '30 days'].map((l, i) => `<button class="chip" data-d="${l}" aria-pressed="${i === 1}">${l}</button>`).join('')}</div>
  <dl class="fees" id="s-fees"></dl>
  <div class="row"><button class="btn ghost" data-go="browse">Not now</button><button class="btn" id="s-hang">Hang the tag</button></div>
  <p class="mockline">${MOCK_LINE}</p>`;
}
let mineSel = 0;
function updFees() {
  const p = +($('#s-ask').value.replace(/\D/g, '')) || 0; const fe = fees(p); const f = MINE[mineSel];
  $('#s-help').innerHTML = `Lot floor ${ada(DATA.floor)} · foxes ranked near ${f.rank} sold around ${ada(f.est)}`;
  $('#s-fees').innerHTML = `<div><dt>Club fee 2%</dt><dd>${ada(fe.club)}</dd></div><div><dt>Creator royalty 5%</dt><dd>${ada(fe.royalty)}</dd></div><div class="big"><dt>You get</dt><dd>${ada(fe.net)}</dd></div>`;
}

function applyFilter() {
  const ok = s => filter === 'all' || (filter === 'grail' && s.f.rank <= 100) || (filter === 'cheap' && s.f.price < 1000) || s.f.g === filter;
  let n = 0; for (const s of lot) { s.on = ok(s); if (s.on) n++; }
  $('#s-count').textContent = `Showing ${n} of ${lot.length} · the rest turn to the wall`;
}

function bind() {
  ui.innerHTML = PANEL;
  ui.addEventListener('click', e => {
    const g = e.target.closest('[data-go]'); if (g) { const v = g.dataset.go; go('shop', v, v === 'detail' || v === 'offer' ? sel?.f.id : null); return; }
    const fc = e.target.closest('[data-f]'); if (fc) { filter = fc.dataset.f; $$('[data-f]', ui).forEach(b => b.setAttribute('aria-pressed', b === fc)); applyFilter(); return; }
    const k = e.target.closest('[data-k]'); if (k) { $('#s-amt').value = Math.round(sel.f.price * +k.dataset.k / 5) * 5; return; }
    const x = e.target.closest('[data-x],[data-d]'); if (x) { $$(x.dataset.x ? '[data-x]' : '[data-d]', ui).forEach(b => b.setAttribute('aria-pressed', b === x)); return; }
    const m = e.target.closest('[data-m]'); if (m) { mineSel = +m.dataset.m; $$('[data-m]', ui).forEach(b => b.setAttribute('aria-pressed', b === m)); $('#s-ask').value = MINE[mineSel].est; updFees(); return; }
  });
  ui.addEventListener('input', e => { if (e.target.id === 's-ask') updFees(); });
  $('#s-notify').onclick = () => toast('Noted for the bike mint.<small>Mock: no sign-up happens.</small>');
  // pointer: hover, click, drag to pan or spin
  let down = null;
  const pickAt = e => { ptr.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); ray.setFromCamera(ptr, camera); const h = ray.intersectObjects(lot.map(s => s.hit))[0]; return h?.object.userData.slot; };
  const c = $('#c');
  c.addEventListener('pointerdown', e => { if (document.body.dataset.dir !== 'shop') return; down = { x: e.clientX, y: e.clientY, pan, spin, moved: false }; });
  addEventListener('pointerup', e => {
    if (document.body.dataset.dir !== 'shop' || !down) return; const d = down; down = null;
    if (d.moved || view !== 'browse') return; const s = pickAt(e); if (s?.on) go('shop', 'detail', s.f.id);
  });
  c.addEventListener('pointermove', e => {
    if (document.body.dataset.dir !== 'shop') return;
    if (down) { const dx = e.clientX - down.x; if (Math.abs(dx) > 6) down.moved = true; if (view === 'browse') panT = Math.max(-7, Math.min(7, down.pan - dx / 70)); else if (view === 'detail' || view === 'offer') spin = down.spin + dx / 120; return; }
    if (view !== 'browse') return;
    const s = pickAt(e); hover = s?.on ? s : null; c.style.cursor = hover ? 'pointer' : 'grab';
    const tip = $('#s-tip'); tip.hidden = !hover;
    if (hover) { tip.innerHTML = `<b>#${pad(hover.f.id)}</b> ${ada(hover.f.price)} <i>rank ${hover.f.rank} · ${esc(hover.f.seller)}</i>`; tip.style.left = e.clientX + 'px'; tip.style.top = e.clientY + 'px'; }
  });
  c.addEventListener('keydown', e => { if (document.body.dataset.dir === 'shop' && view === 'browse' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) panT = Math.max(-7, Math.min(7, panT + (e.key === 'ArrowLeft' ? -2 : 2))); });
}

/* ---------- views ---------- */
function onTable(slot) {
  for (const s of lot) if (s !== slot && s.obj.parent === tableTop) { tableTop.remove(s.obj); s.obj.position.copy(s.home); s.obj.rotation.y = 0; scene.add(s.obj); s.tag.userData.set('list'); }
  if (!slot) return;
  scene.remove(slot.obj); slot.obj.position.set(0, 0.02, 0); tableTop.add(slot.obj); slot.tag.userData.set('away'); spin = 0;
}
async function show(v, id) {
  view = v; const mob = innerWidth < 760;
  $('#s-board').hidden = v !== 'browse'; $('#s-hint').hidden = v !== 'browse'; $('#s-tip').hidden = true;
  $('#s-clip').hidden = v !== 'detail'; $('#s-env').hidden = v !== 'offer'; $('#s-tag').hidden = v !== 'list'; $('#s-bikes').hidden = v !== 'bikes';
  clearCallouts();
  if (v === 'detail' || v === 'offer') {
    const slot = lot.find(s => s.f.id === +id) || lot[0]; sel = slot; onTable(slot);
    if (v === 'detail') { const clip = $('#s-clip'); clip.innerHTML = clipHTML(slot.f); clip.scrollTop = 0; callouts(slot.obj);
      $('#s-buy').onclick = async () => { if (await confirmMock(`Buy Bad Fox #${pad(slot.f.id)}`, [['Seller', slot.f.seller], ['Price', ada(slot.f.price), 'big'], ['Club fee (paid by seller)', ada(fees(slot.f.price).club)]], 'Buy (mock)')) { slot.tag.userData.set('sold'); toast(`#${pad(slot.f.id)} is yours, in this mockup.<small>${MOCK_LINE}</small>`); } };
      $('#s-offer').onclick = () => go('shop', 'offer', slot.f.id); }
    else { const env = $('#s-env'); env.innerHTML = envHTML(slot.f); env.classList.remove('gone');
      $('#s-send').onclick = async () => { const amt = +$('#s-amt').value.replace(/\D/g, ''); if (!amt) return; const ex = $('[data-x][aria-pressed=true]', env).dataset.x;
        if (await confirmMock('Slide the envelope across', [['To', slot.f.seller], ['For', `Bad Fox #${pad(slot.f.id)}`], ['Your offer', ada(amt), 'big'], ['Expires', ex]], 'Slide it (mock)')) { env.classList.add('gone'); toast(`Envelope left on ${esc(slot.f.seller)}'s bench: ${ada(amt)} for #${pad(slot.f.id)}.<small>${MOCK_LINE}</small>`); setTimeout(() => go('shop', 'detail', slot.f.id), 900); } }; }
    cam.tp.set(mob ? 0 : 1.25, mob ? 1.5 : 1.5, mob ? 7.4 : 6.5); cam.tl.set(mob ? 0 : 0.95, mob ? 0.62 : 1.0, TABLE.z);
  } else {
    onTable(null); sel = null;
    if (v === 'list') { const tg = $('#s-tag'); tg.innerHTML = tagHTML(); $('#s-ask').value = MINE[mineSel].est; $$('[data-m]', tg).forEach((b, i) => b.setAttribute('aria-pressed', i === mineSel)); updFees();
      $('#s-hang').onclick = async () => { const p = +$('#s-ask').value.replace(/\D/g, ''); if (!p) return; const f = MINE[mineSel]; const d = $('[data-d][aria-pressed=true]', tg).dataset.d;
        if (await confirmMock(`List Bad Fox #${pad(f.id)}`, [['Asking', ada(p), 'big'], ['Duration', d], ['You get', ada(fees(p).net)]], 'Hang the tag (mock)')) {
          const m = mine[mineSel] || mine.find(x => x.f === f); if (m) { if (m.tag) scene.remove(m.tag); m.tag = hangTag({ ...f, ask: p }, 'mine'); m.tag.position.copy(m.obj.position).add(new V3(0, 2.75, 0)); scene.add(m.tag); }
          toast(`#${pad(f.id)} is on the lot at ${ada(p)}.<small>${MOCK_LINE}</small>`); } }; }
    if (v === 'list') { cam.tp.set(mob ? -9.4 : -6.6, 2.1, mob ? 11.2 : 9.6); cam.tl.set(mob ? -10.2 : -8.2, mob ? 0.6 : 1.1, 4.6); }
    else if (v === 'bikes') { cam.tp.set(mob ? 8.6 : 6.4, 3.6, mob ? 12 : 10.8); cam.tl.set(mob ? 10.6 : 9.2, mob ? 0.8 : 1.1, mob ? 1.4 : 0.6); }
    else { panT = 0; }
  }
}
function frame(t, dt) {
  const k = 1 - Math.exp(-dt * (reduced ? 30 : 3.2));
  pan += (panT - pan) * k;
  if (view === 'browse') { const mob = innerWidth / innerHeight < 0.9; cam.tp.set(pan, mob ? 2.8 : 2.9, mob ? 14.5 : 11.8); cam.tl.set(pan * 1.05, 1.55, -2.6); }
  cam.p.lerp(cam.tp, k); cam.l.lerp(cam.tl, k); camera.position.copy(cam.p); camera.lookAt(cam.l);
  for (const s of lot) {
    if (!s.obj) continue;
    const away = s.obj.parent === tableTop;
    if (!away) { const target = s.on ? 0 : Math.PI; s.face += (target - s.face) * k; s.obj.rotation.y = s.face; }
    F.idle(s.obj, t, F.POSES.stand, s.on ? 1 : 0.3);
    const hov = hover === s && view === 'browse';
    s.tag.rotation.z = Math.sin(t * 1.3 + s.f.id) * 0.04; s.tag.rotation.y = s.on ? Math.sin(t * 0.7 + s.f.id) * 0.12 : Math.PI;
    s.tag.position.y += ((s.home.y < 0.1 ? 2.95 : 3.95) + (hov ? 0.12 : 0) - s.tag.position.y) * k * 2;
    s.tag.userData.mat.emissiveIntensity = hov ? 0.5 : 0.12;
  }
  for (const m of mine) F.idle(m.obj, t, F.POSES.hips, 0.8);
  if (view === 'detail' || view === 'offer') { if (!reduced) spin += dt * 0.25; tableTop.rotation.y = spin; }
  composer.render();
  if (view === 'detail') drawCallouts(camera, innerWidth < 760 ? 110 : 170);
}
function resize(w, h) { camera.aspect = w / h; camera.updateProjectionMatrix(); composer.setSize(w, h); composer.setPixelRatio(renderer.getPixelRatio()); }

register('shop', {
  async init() { bind(); await Promise.all(['60px "Permanent Marker"', '60px Anton', '600 30px "Barlow Condensed"'].map(f => document.fonts.load(f))); await build(); },
  show, frame, resize,
  leave() { $('#s-tip').hidden = true; clearCallouts(); },
});
