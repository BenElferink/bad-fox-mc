// Mounting a fox on a guest bike, from the bike's rig anchors (data/traits/manifest.json bikes[id].rig.anchors).
// planMount is plain maths, shared by src/check.mjs (headless) and mountFox (three.js, poses a composed fox with two-bone IK).
// Bike space: metres, +Y up, the bike faces +Z, rider's left is +X. Anchors give the rider's left grip and peg; the right
// side mirrors them. seat is where the rider's pelvis sits, on the seat surface.

export const SEAT_DROP = 0.1;           // the pelvis joint sits this far above the seat surface
export const FOOT_ON_PEG = [0, 0.13, -0.06]; // ankle relative to the peg (ball of the foot on the peg)
export const WRIST_ON_GRIP = [0, 0.02, -0.05]; // wrist relative to the grip
export const REACH = { min: 0.45, max: 0.98, lean: [-5, 55] }; // a limb must reach between min and max of its length; torso lean in degrees

export function anchorPoints(a) {
  const m = p => [-p[0], p[1], p[2]];
  return { seat: a.seat, gripL: a.grip, gripR: m(a.grip), pegL: a.peg, pegR: m(a.peg) };
}
const add = (a, b) => a.map((v, i) => v + b[i]), sub = (a, b) => a.map((v, i) => v - b[i]), len = v => Math.hypot(...v);
// rotate v about the +X axis by deg (positive tips +Y toward +Z: leaning forward)
const tipX = (v, deg) => { const r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r); return [v[0], v[1] * c - v[2] * s, v[1] * s + v[2] * c]; };

// fox: rest-pose metrics of a 1.75 m fox, relative to its pelvis joint:
//   hip [x,y,z] (left), shoulder [x,y,z] (left upper-arm joint), spine [x,y,z] (where the torso bends), thigh, shin, upperArm, forearm (lengths)
export function planMount(anchors, fox) {
  const p = anchorPoints(anchors);
  const pelvis = add(p.seat, [0, SEAT_DROP, 0]);
  const hip = add(pelvis, fox.hip), ankle = add(p.pegL, FOOT_ON_PEG);
  const leg = fox.thigh + fox.shin, legNeed = len(sub(ankle, hip));
  const wrist = add(p.gripL, WRIST_ON_GRIP), arm = fox.upperArm + fox.forearm;
  // torso lean: the angle that puts the hands at 85 % of the arm's length from the shoulders, within the allowed range
  const spine = add(pelvis, fox.spine);
  const shoulderAt = deg => add(spine, tipX(sub(fox.shoulder, fox.spine), deg));
  let lean = 0, best = Infinity;
  for (let d = REACH.lean[0]; d <= REACH.lean[1]; d += 0.5) { const e = Math.abs(len(sub(wrist, shoulderAt(d))) - 0.85 * arm); if (e < best) { best = e; lean = d; } }
  const armNeed = len(sub(wrist, shoulderAt(lean)));
  const legs = +(legNeed / leg).toFixed(3), arms = +(armNeed / arm).toFixed(3);
  const problems = [];
  if (legs > REACH.max) problems.push(`feet do not reach the pegs (${(legNeed * 100).toFixed(0)} cm from the hips, legs are ${(leg * 100).toFixed(0)} cm)`);
  if (legs < REACH.min) problems.push(`pegs too close to the seat (${(legNeed * 100).toFixed(0)} cm)`);
  if (arms > REACH.max) problems.push(`hands do not reach the grips (${(armNeed * 100).toFixed(0)} cm, arms are ${(arm * 100).toFixed(0)} cm)`);
  if (arms < REACH.min) problems.push(`grips too close to the shoulders (${(armNeed * 100).toFixed(0)} cm)`);
  if (p.gripL[2] <= p.seat[2]) problems.push('grips are behind the seat');
  return { pelvis, lean, ankle, wrist, legs, arms, problems };
}

// Measure a composed fox (preview/compose.js) in its rest pose: the metrics planMount takes.
export function foxMetrics(fox, THREE) {
  const b = fox.userData.bones; fox.updateMatrixWorld(true);
  const w = k => b[k].getWorldPosition(new THREE.Vector3()).sub(fox.getWorldPosition(new THREE.Vector3())).toArray();
  const pel = w('Pelvis'), rel = k => sub(w(k), pel), d = (a, c) => len(sub(w(a), w(c)));
  const L = { thigh: b['L Calf'].parent, upper: b['L Forearm'].parent }; // male rigs name the left thigh "Bone": use the calf's parent
  const wpos = o => o.getWorldPosition(new THREE.Vector3()).toArray();
  return {
    hip: sub(wpos(L.thigh), w('Pelvis')), shoulder: rel('L UpperArm'), spine: rel('Spine'),
    thigh: len(sub(wpos(L.thigh), w('L Calf'))), shin: d('L Calf', 'L Foot'), upperArm: len(sub(wpos(L.upper), w('L Forearm'))), forearm: d('L Forearm', 'L Hand'),
    pelvisY: pel[1],
  };
}

// Put a composed fox (feet on the ground, pelvis on the axis) on the bike and pose it with two-bone IK.
// Returns the plan and the IK residuals in cm.
export function mountFox(fox, bike, THREE) {
  const { anchors, groundOffset } = bike.rig; const V = (a) => new THREE.Vector3(...a);
  const m = foxMetrics(fox, THREE); const plan = planMount(anchors, m);
  const lift = V([0, groundOffset, 0]);
  fox.position.set(plan.pelvis[0], plan.pelvis[1] - m.pelvisY, plan.pelvis[2]).add(lift); fox.updateMatrixWorld(true);
  const b = fox.userData.bones;
  const turn = (bone, from, to) => { // world-space rotation of a bone taking direction from onto to
    const dq = new THREE.Quaternion().setFromUnitVectors(from.clone().normalize(), to.clone().normalize());
    const bw = bone.getWorldQuaternion(new THREE.Quaternion()), pw = bone.parent.getWorldQuaternion(new THREE.Quaternion());
    bone.quaternion.copy(pw.invert().multiply(dq.multiply(bw))); bone.updateMatrixWorld(true);
  };
  const wp = o => o.getWorldPosition(new THREE.Vector3());
  const keep = bone => bone.getWorldQuaternion(new THREE.Quaternion());
  const restore = (bone, q) => { const pw = bone.parent.getWorldQuaternion(new THREE.Quaternion()); bone.quaternion.copy(pw.invert().multiply(q)); bone.updateMatrixWorld(true); };
  const twoBone = (a, bb, c, target, pole) => {
    const A = wp(a), B = wp(bb), C = wp(c); const l1 = A.distanceTo(B), l2 = B.distanceTo(C);
    const toT = target.clone().sub(A); const dist = Math.min(toT.length(), (l1 + l2) * 0.999); const dir = toT.normalize();
    const ang = Math.acos(Math.min(1, Math.max(-1, (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist))));
    const pv = pole.clone().sub(A); pv.sub(dir.clone().multiplyScalar(pv.dot(dir))).normalize();
    const B2 = A.clone().add(dir.clone().multiplyScalar(Math.cos(ang) * l1)).add(pv.multiplyScalar(Math.sin(ang) * l1));
    turn(a, B.clone().sub(A), B2.clone().sub(A));
    turn(bb, wp(c).sub(wp(bb)), A.clone().add(dir.clone().multiplyScalar(dist)).sub(wp(bb)));
    return wp(c).distanceTo(target) * 100;
  };
  // torso lean about the rider's left-right axis
  const spine = b.Spine; const sq = keep(spine);
  restore(spine, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), plan.lean * Math.PI / 180).multiply(sq));
  const res = {};
  for (const [s, sx] of [['L', 1], ['R', -1]]) {
    const foot = b[`${s} Foot`], hand = b[`${s} Hand`]; const fq = keep(foot), hq = keep(hand);
    const mir = p => [p[0] * sx, p[1], p[2]];
    const ankle = V(mir(plan.ankle)).add(lift), wrist = V(mir(plan.wrist)).add(lift);
    const hip = wp(b[`${s} Calf`].parent), sh = wp(b[`${s} Forearm`].parent);
    res[`foot${s}`] = twoBone(b[`${s} Calf`].parent, b[`${s} Calf`], foot, ankle, hip.clone().add(new THREE.Vector3(0.15 * sx, 0.2, 1)));
    res[`hand${s}`] = twoBone(b[`${s} Forearm`].parent, b[`${s} Forearm`], hand, wrist, sh.clone().add(new THREE.Vector3(0.6 * sx, -0.6, -0.4)));
    restore(foot, fq); restore(hand, hq); // feet and hands keep their rest orientation
  }
  const worst = Math.max(...Object.values(res));
  return { plan, ik: res, summary: `lean ${plan.lean}°, legs ${Math.round(plan.legs * 100)} %, arms ${Math.round(plan.arms * 100)} % of reach, IK miss ${worst.toFixed(1)} cm${plan.problems.length ? ' PROBLEMS: ' + plan.problems.join('; ') : ''}` };
}
