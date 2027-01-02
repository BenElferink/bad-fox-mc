// One fox and one bike, from hands to camera: reads the player's intent, feeds the physics, runs the rider's states, and
// tells the bike's view, the fox and the camera where to be. Everything it touches is behind a small interface, so the
// rules run in tests without three.js, Rapier or the animation runtime.
import { Floor, type County } from '../engine/physics/floor';
import type { Body as FreeBody, Physics, Vehicle } from '../engine/physics/client';
import type { Impact, Pose, Vec3, VehicleSpec, VehicleState, WheelState } from '../engine/physics/protocol';
import { otherVariant, RIDER_KG, variantOf, vehicleSpec, type GuestBike, type VariantName } from './bikes';
import { CAMERA_RADIUS, ChaseCamera, type ChaseFrame } from './camera';
import { CrashJudge, foxShare, KNOCKDOWN, RUN_OVER, struckBy, throwOff } from './crash';
import { BikeFeel, BOTTOM, HANDS_OFF, type Body, type FeelFrame, type RiderPose } from './feel';
import { feelOf } from './feels';
import { Approach, CAPSULE, OnFoot, standSpot, walk } from './foot';
import type { RideIntent } from './input';
import { Lie } from './lie';
import { add, ahead, blend, clamp, clamp01, damp, dot, leftOf, length, rotate, scale, sub, toward, yawOf, yawQuat } from './math';
import { driving, ON_FOOT, stepRider, type Face, type RiderEffect, type RiderState } from './rider';
import { NOSE, type Road } from './under';

// ---- what it drives ----------------------------------------------------------------------------------------------------

/** what the ride uses of the physics client (docs/game/engine.md) */
export type PhysicsHandle = Pick<Physics, 'addVehicle' | 'addBody' | 'addWalker' | 'remove' | 'probe' | 'on' | 'solids'>;

/** the bike you see (view.ts) */
export interface BikeView {
  /**
   * `pose`: the bike's place on the ground, its floor being the ground's own slope (lie.ts); `body` leans and bounces from there.
   * `rolled`: metres since the last frame, to turn the wheels. `fallen`: radians it lies over on its side, + left.
   * `bump`: how far the road between its tyres sticks up over that, metres.
   * Gives the road under it, for its rider's feet.
   */
  show(pose: Pose, body: Body, bars: number, rolled: number, fallen: number, bump?: number): Road;
  use(variant: VariantName): void;
}
/** the fox (fox.ts). Its origin is between its feet. */
export interface Actor {
  mount(): Promise<void>;
  dismount(): Promise<void>;
  /** `road`: what show() gave, for the foot on the inside of a lean (tuck.ts) */
  ride(pose: RiderPose, road: Road): void;
  /** leaves the bike, thrown */
  bail(): void;
  /** knocked off its feet */
  fall(): void;
  place(p: Vec3, q: Pose['q']): void;
  /** where it is now, wherever an animation has carried it */
  where(): { p: Vec3; yaw: number };
  walk(speed: number): void;
  knockdown(face: Face): void;
  getUp(face: Face): Promise<void>;
  update(dt: number): void;
  /** has no knockdown clip: it lies the way its body in the physics does */
  limp?: boolean;
}

export interface RideOptions {
  bike: GuestBike;
  variant?: VariantName;
  physics: PhysicsHandle;
  world: County & { height(x: number, z: number): number };
  view: BikeView;
  /** with its `core` clips loaded (anim.ready(['core'])) */
  actor: Actor;
  /** where the bike stands: its origin on the ground */
  at: Pose;
  /** prefers-reduced-motion */
  calm?: boolean;
}

// ---- tuning ------------------------------------------------------------------------------------------------------------

/** the fox in the air: a capsule this big, its middle this far above the feet */
const FOX = { radius: 0.26, halfHeight: 0.4, middle: 0.66 };
/** the lowest point of that capsule: the ground itself, once it lies there */
const lowest = (b: Pose) => b.p[1] - Math.abs(rotate(b.q, [0, 1, 0])[1]) * FOX.halfHeight - FOX.radius;
/** a fox put on its feet starts this far up, metres: on a slope the round end of its capsule would be in the ground */
const LIFT = 0.12;
/** how close to a bike you can get on it, metres, and how fast it may still be rolling */
const REACH = 2.6, STILL = 1;
/** the fox is not stood, nor walked to its bike, over a drop of more than this, metres: off the edge of a pier */
const DROP = 1;
/** the least between two spots to go back to, m */
const APART = 4;
/** how far over a dropped bike lies */
const ON_ITS_SIDE = 1.32;
const REMEMBER = 0.15;
/** this far under the ground, metres, it has fallen out of the world */
const UNDER = 4;
/** the ground, solid only round the fox, can be gone from under a bike this far from it, metres (175 at the least) */
const FAR = 150;
/** The physics' answer to a new vehicle or a teleport is about this many seconds away, and as good as always within the
 *  second; where an answer can be told from none it is waited for, up to the third */
const ROUND_TRIP = 2 / 60, LONG_TRIP = 0.15, LOST_TRIP = 1;
/** a bike sent this near to where it is now seen has arrived, metres */
const ARRIVED = 1;
/** what is left between the two when it lands somewhere else is eased out at this rate, unless it is this far, metres */
const MEND = 10, TOO_FAR = 4;

export class RideSession {
  readonly bike: GuestBike;
  readonly camera: ChaseCamera;
  variant: VariantName;
  rider: RiderState = ON_FOOT;
  vehicle: Vehicle;
  spec: VehicleSpec;
  /** the last frame's numbers, for dust, sound and the HUD */
  frame: FeelFrame | null = null;
  /** the fox's legs, while it uses them */
  feet: OnFoot | null = null;
  /** what is under a point: a bridge or a pier when on it, the land when under it */
  readonly ground: Floor;

  private o: RideOptions;
  private feel: BikeFeel;
  private lie = new Lie();
  private judge = new CrashJudge();
  private impacts: Impact[] = [];
  /** the hardest hit on the fox on foot since the last frame */
  private blow: Impact | null = null;
  private off: () => void;
  private approach: Approach | null = null;
  private flyer: FreeBody | null = null;
  private landing: { yaw: number; from: Pose['q']; t: number } | null = null;
  /** the bike this frame. `held` stands in for the physics until its answer to a swap or a teleport is back */
  private pose: Pose;
  private state: VehicleState = { speed: 0, steer: 0, lean: 0, airborne: false, rough: 0 };
  private held: { from: Pose; velocity: Vec3; state: VehicleState; t: number; swap: boolean; /** where it was sent, when that is somewhere else */ to?: Vec3 } | null = null;
  /** how far the bike you see still is from the physics' bike, and the way it faced when the physics took over again */
  private mend: { p: Vec3; q: Pose['q']; k: number } | null = null;
  private last: Vec3;
  private velocity: Vec3 = [0, 0, 0];
  /** recent velocities, so a throw uses the speed from before the hit */
  private past: { t: number; v: Vec3 }[] = [];
  private t = 0;
  private fallen = 0;
  private fallTo = 0;
  private fallV = 0;
  private waiting = 0;
  private done = false;
  /** nobody has seen it since hide() */
  private hidden = false;
  private failed = false;
  private clear = 1;
  private probing = false;
  /** counts the camera's jumps: a probe from before one says nothing about the view after it */
  private cuts = 0;
  private safe: [Pose, Pose];
  private safeAt = 0;
  /** where the bike was left, while nobody rides it */
  private parked: Pose;
  private settle = 0;

  constructor(o: RideOptions) {
    this.o = o;
    this.bike = o.bike;
    this.variant = o.variant ?? 'base';
    this.camera = new ChaseCamera(o.calm);
    this.ground = new Floor(o.world, o.physics);
    const ride = variantOf(o.bike, this.variant).ride;
    this.spec = vehicleSpec(o.bike, ride);
    this.feel = new BikeFeel(feelOf(o.bike.id, ride.class), this.spec, o.world.surfaces.surfaces);
    this.vehicle = o.physics.addVehicle(this.spec, o.at);
    this.last = o.at.p;
    this.pose = o.at;
    this.safe = [o.at, o.at];
    this.parked = o.at;
    this.off = o.physics.on('impact', (i) => this.felt(i));
    const spot = standSpot(o.at, o.bike.rig);
    this.stand(this.beside(spot.p), spot.yaw);
    o.view.use(this.variant);
  }

  dispose() {
    this.off();
    this.o.physics.remove(this.vehicle.id);
    if (this.flyer) this.o.physics.remove(this.flyer.id);
    this.feet?.remove();
    this.flyer = this.feet = null;
    this.waiting++;
    this.cuts++;
  }

  /**
   * The page is hidden: no frame comes until it shows again, while the physics runs on with the last it was told. So the
   * bike brakes and the fox stands still, and what hits them meanwhile is nobody's crash.
   */
  hide() {
    this.hidden = true;
    this.vehicle.input({ throttle: 0, brake: 1, steer: 0 });
    if (this.feet) this.feet.take({ vx: 0, vz: 0, yaw: this.feet.yaw, pace: 0 });
  }
  private shown(away: number) {
    this.hidden = false;
    this.velocity = scale(ahead(yawOf(this.pose.q)), this.state.speed);
    this.last = add(this.pose.p, this.velocity, -away);
    this.past = [];
    this.impacts = [];
    this.blow = null;
    this.judge.reset();
    this.camera.cut();
    this.newBody();
    this.clear = 1;
  }

  /** where the fox is: what the world should be built around */
  where(): Vec3 { return this.flyer?.pose().p ?? this.feet?.p ?? this.pose.p; }

  // ---- the ground --------------------------------------------------------------------------------------------------------

  /** the height of what it stands on or is over */
  private floor = (p: Vec3) => this.ground.height(...p);
  private water = (p: Vec3) => { const { water } = this.ground.at(...p); return !!water && p[1] < water.level - 0.5; };
  /** wading stops at the knees */
  private deep = (p: Vec3) => { const { y, water } = this.ground.at(...p); return !!water && y < water.level - 0.3; };

  // ---- the fox's legs ----------------------------------------------------------------------------------------------------

  /** puts the fox on its feet at `p`: no lower than the land, and as high as `p` on something built over it */
  private stand(p: Vec3, yaw: number) {
    this.feet?.remove();
    this.newBody();
    // where it would stand inside its bike it may walk out through it; everywhere else the bike is as solid as a wall
    const d = sub(p, this.pose.p), y = yawOf(this.pose.q), { body } = this.spec, gap = CAPSULE.radius + 0.05;
    const inside = body.kind === 'box' && Math.abs(dot(d, leftOf(y))) < body.half[0] + gap
      && Math.abs(dot(d, ahead(y)) - (body.at?.[2] ?? 0)) < body.half[2] + gap && Math.abs(d[1]) < 2;
    this.feet = new OnFoot(this.o.physics, [p[0], Math.max(this.floor(p), p[1]), p[2]], yaw, inside ? [this.vehicle.id] : undefined, LIFT);
  }

  /** nothing to stand on at `p`, as off the edge of a pier: deep water, or a drop */
  private gone = (p: Vec3) => this.deep(p) || this.floor(p) < p[1] - DROP;
  /** a spot by the bike for the fox to stand: `p`, on its left, or if nothing is there, as far on its right, or where the bike is */
  private beside(p: Vec3): Vec3 {
    const at = this.pose.p, l = leftOf(yawOf(this.pose.q)), d = sub(p, at);
    return length(d) > REACH ? p : ([p, add(p, l, -2 * dot(d, l)), at].find((q) => !this.gone(q)) ?? p);
  }

  /** the camera's probe on its way does not know to ignore a body made after it: its answer is dropped */
  private newBody() { this.cuts++; this.probing = false; }

  /** an impact from the physics: on the bike, or on the fox on foot */
  private felt(i: Impact) {
    if (this.hidden) return;
    const own = i.id === this.vehicle.id;
    // while the bike rides on over a fox it knocked down, what is left of that hit is old news
    if (own && !(this.held && i.hit.kind === 'walker')) this.impacts.push(i);
    if (!this.feet || i.hit.kind !== 'walker' || i.hit.id !== this.feet.id) return;
    // leaning on its own parked bike is not being run over
    if (own && Math.abs(this.state.speed) < 2) return;
    if (i.impulse > (this.blow?.impulse ?? KNOCKDOWN)) this.blow = i;
  }

  /**
   * A fox on foot stops a bike dead in the physics, as a post would. It is knocked down instead (by whoever plays it:
   * its own session's felt()), and the bike rides on with the speed that leaves it.
   */
  private rideOver() {
    const hit = this.impacts.find((i) => i.hit.kind === 'walker'), before = this.past[0]?.v ?? this.velocity;
    if (!hit || this.held || -dot(before, hit.normal) < RUN_OVER) return;
    const from = this.pose, velocity = scale(before, 1 - foxShare(this.spec.mass));
    this.vehicle.teleport({ p: add(from.p, velocity, ROUND_TRIP), q: from.q }, velocity);
    this.held = { from, velocity, state: { ...this.state, speed: dot(velocity, ahead(yawOf(from.q))) }, t: 0, swap: false };
    this.velocity = velocity;
  }

  // ---- the Champ's toggle ------------------------------------------------------------------------------------------------

  /** Swaps between the bike with and without its traits, mid-ride, keeping where it is and how fast it goes. */
  toggle(): VariantName {
    const to = otherVariant(this.bike, this.variant);
    // not while the fox is in the air: it passes through this very bike
    if (!to || this.flyer) return this.variant;
    const at = this.pose, ride = variantOf(this.bike, to).ride, { physics } = this.o;
    // the new vehicle starts where this one will be by the time it answers, and the bike rolls on there meanwhile
    const there: Pose = { p: add(at.p, this.velocity, ROUND_TRIP), q: at.q };
    this.variant = to;
    this.spec = vehicleSpec(this.bike, ride);
    this.feel.spec = this.spec; // the same bike underneath: its lean, slide and springs carry on
    physics.remove(this.vehicle.id);
    this.newBody();
    this.vehicle = physics.addVehicle(this.spec, there);
    this.vehicle.teleport(there, this.velocity);
    this.held = { from: at, velocity: this.velocity, state: this.state, t: 0, swap: true };
    this.impacts = [];
    this.judge.reset();
    // on foot inside the old bike, it may walk out through the new one too
    if (this.feet) {
      const { p, yaw, pace } = this.feet;
      this.stand(p, yaw);
      this.feet.pace = pace;
    }
    this.o.view.use(to);
    return to;
  }

  // ---- each frame --------------------------------------------------------------------------------------------------------

  /**
   * Once a frame, after the physics client has picked this frame's poses. `dt` may be capped, so that a hitch is no leap;
   * `real` is how long it really was since the last one: the bike has moved on for all of it.
   */
  update(i: RideIntent, dt: number, real = dt): ChaseFrame {
    this.t += dt;
    this.look(real);
    this.feet?.look(dt);
    if (this.hidden) this.shown(real);
    if (i.variant) this.toggle();
    const { pose, state } = this, wheels = this.vehicle.wheels(), yaw = yawOf(pose.q);
    this.track(pose, real);

    // the bike
    const on = driving(this.rider.mode), stopping = this.rider.mode === 'stopping' && !i.away;
    const hands = !on ? HANDS_OFF : stopping ? { ...HANDS_OFF, brake: 0.85, steer: i.steer } : i;
    const f = this.feel.step(hands, state, wheels, dt);
    this.frame = f;
    // nobody on it: a dropped bike scrapes to a stop, a parked one stays put
    this.vehicle.input(on ? f.input : { throttle: 0, brake: this.fallTo ? 0.5 : 1, steer: 0 });

    const verdict = this.judge.judge(this.impacts, this.spec.mass, yaw, this.feel.feel.tough, dt, on);
    if (on && verdict !== 'thrown') this.rideOver();
    this.impacts = [];
    if (verdict === 'wobble') this.feel.knock(this.judge.severity);
    if (on) this.remember(pose, wheels, f, dt); else this.park(pose);

    // the rider
    let arrived = false;
    if (this.rider.mode === 'approach' && this.approach && this.feet) {
      const a = this.approach.step(this.feet, pose, this.bike.rig, dt);
      // never off an edge: it gets on from as near as it came (`Approach` sees it stand still)
      this.feet.take(this.gone(add(this.feet.p, [a.vx, 0, a.vz], 0.3 / Math.max(Math.hypot(a.vx, a.vz), 1))) ? { ...a, vx: 0, vz: 0, pace: 0 } : a);
      arrived = a.arrived && Math.abs(this.fallen) < 0.02;
    }
    const flyer = this.flyer?.pose() ?? null, at = flyer?.p ?? this.feet?.p ?? pose.p, away = length(sub(at, pose.p));
    this.settle = Math.max(0, this.settle - dt);
    const next = stepRider(this.rider, {
      hop: i.hop, hopHeld: i.hopHeld, throttle: i.throttle, away: i.away, speed: state.speed,
      near: away < REACH && Math.abs(state.speed) < STILL,
      arrived, blocked: away > REACH * 2, done: this.done, failed: this.failed, verdict, struck: !!this.blow,
      // on the land, or come to rest on something built over it
      grounded: !!flyer && ((this.rider.t > 0.12 && flyer.p[1] - this.floor(flyer.p) < FOX.middle + 0.12) || (this.rider.t > 0.5 && this.flyer!.atRest())),
      faceDown: !!flyer && rotate(flyer.q, [0, 0, 1])[1] < 0,
      atRest: this.flyer?.atRest() ?? true,
      lost: i.recover || (this.settle === 0 && (this.water(at) || at[1] < this.floor(at) - UNDER)),
    }, dt);
    this.rider = next.state;
    for (const e of next.effects) this.apply(e, yaw);
    this.blow = null;
    this.fall(dt);
    // (a bike the physics has not answered for yet, or is not yet seen where it has it, has no wheels to ask)
    const lying = this.lie.step(this.pose, this.spec, this.held || this.mend || !wheels.length ? null : wheels, this.floor, dt);
    // (on its side it lies along the slope, whichever way it fell)
    const camber = lying.camber * (1 - Math.abs(this.fallen) / ON_ITS_SIDE);
    // the springs are the physics' and the feel's together, and bottom out like the feel's own
    const body = { ...f.body, lean: f.body.lean + camber, pitch: clamp(f.body.pitch + lying.pitch, -NOSE, NOSE), heave: Math.max(f.body.heave + lying.heave, BOTTOM * this.spec.suspension.travel) };
    const road = this.o.view.show(lying.pose, body, f.bars, state.speed * dt, this.fallen, this.fallen ? 0 : lying.bump);
    this.moveFox(i, f, road, dt);
    this.o.actor.update(dt);
    return this.shoot(i, f, verdict !== 'none' ? clamp01(this.judge.severity) : 0, dt);
  }

  /** where the bike is this frame, and how it moves */
  private look(dt: number) {
    const pose = this.vehicle.pose(), state = this.vehicle.state(), h = this.held;
    if (h) {
      h.t += dt;
      // a swapped bike answers when it reports its wheels or its speed, one put back when it is seen there; one that
      // rides on over a fox is simply given the time
      const answered = h.swap ? h.t > ROUND_TRIP && (this.vehicle.wheels().length > 0 || Math.abs(state.speed) > 0.01 || length(h.velocity) < 0.5)
        : h.t >= LONG_TRIP && (!h.to || length(sub(pose.p, h.to)) < ARRIVED);
      if (!answered && h.t < LOST_TRIP) {
        this.pose = { p: add(h.from.p, h.velocity, h.t), q: h.from.q };
        this.state = h.state;
        return;
      }
      this.held = null;
      const gap = sub(add(h.from.p, h.velocity, h.t), pose.p);
      this.mend = length(gap) < TOO_FAR ? { p: gap, q: h.from.q, k: 1 } : null;
    } else if (this.mend) {
      // (at speed never so fast that the bike is seen to stop or go back)
      const v = Math.abs(state.speed), gap = length(this.mend.p) * this.mend.k;
      this.mend.k = damp(this.mend.k, 0, v > 4 ? Math.min(MEND, (v * 0.5) / Math.max(gap, 0.01)) : MEND, dt);
      if (this.mend.k < 0.01) this.mend = null;
    }
    const m = this.mend;
    this.pose = m ? { p: add(pose.p, m.p, m.k), q: blend(pose.q, m.q, m.k) } : pose;
    this.state = state;
  }

  /** the bike's velocity, from where it has been: the physics reports only its speed along its own nose */
  private track(pose: Pose, dt: number) {
    if (dt > 0) {
      const v = sub(pose.p, this.last).map((d) => d / dt) as Vec3;
      // a teleport is not speed
      if (length(v) < 150) this.velocity = this.velocity.map((x, k) => damp(x, v[k], 30, dt)) as Vec3;
    }
    this.last = pose.p;
    this.past.push({ t: this.t, v: this.velocity });
    while (this.past.length > 1 && this.t - this.past[0].t > REMEMBER) this.past.shift();
  }

  /** keeps the last good spot on firm ground, half a second or more old */
  private remember(pose: Pose, wheels: WheelState[], f: FeelFrame, dt: number) {
    this.safeAt += dt;
    // where it stands still, or rocks to and fro, may be where it is stuck, against a wall
    if (Math.abs(this.state.speed) < STILL || length(sub(pose.p, this.safe[1].p)) < APART) return;
    if (this.safeAt < 0.5 || f.rider.airborne || wheels.some((w) => !w.contact) || this.ground.at(...pose.p).water) return;
    this.safeAt = 0;
    this.safe = [this.safe[1], { p: pose.p, q: yawQuat(yawOf(pose.q)) }];
  }

  /** the bike stands still somewhere else */
  private put(at: Pose) {
    this.vehicle.teleport(at, [0, 0, 0]);
    this.velocity = [0, 0, 0];
    this.past = [];
    this.last = at.p;
    this.pose = at;
    this.held = { from: at, velocity: [0, 0, 0], state: { speed: 0, steer: 0, lean: 0, airborne: false, rough: 0 }, t: 0, swap: false, to: at.p };
    this.judge.reset();
  }

  /**
   * The ground is only solid near the fox: a bike it walks far away from drops through. It goes back to where it was
   * left, as often as it takes, so it is there when the fox comes back.
   */
  private park(pose: Pose) {
    if (this.held) return;
    // far off, any drop is the ground missing, on a bridge too, and nothing it does there says where it was left
    const far = length(sub(this.where(), pose.p)) > FAR;
    if (pose.p[1] < (far ? this.parked.p[1] - 0.5 : this.floor(pose.p) - UNDER)) this.put(this.parked);
    else if (!far && this.velocity[1] > -0.5) this.parked = pose;
  }

  /** waits for an animation; a newer wait makes this one stale */
  private wait(p: Promise<void>) {
    const n = ++this.waiting;
    this.done = this.failed = false;
    p.then(() => { if (n === this.waiting) this.done = true; }, () => { if (n === this.waiting) this.failed = true; });
  }

  private apply(e: RiderEffect, yaw: number) {
    const { actor, physics } = this.o;
    switch (e.type) {
      case 'approach':
        this.approach = new Approach();
        this.fallTo = 0;
        break;
      case 'mount':
        this.approach = null;
        this.feet?.remove();
        this.feet = null;
        this.wait(actor.mount());
        break;
      case 'dismount':
        this.wait(actor.dismount());
        break;
      case 'throw': {
        const before = this.past[0]?.v ?? this.velocity, at = actor.where().p, l = leftOf(yaw);
        // jumping off by choice goes up and to the left; a crash goes on the way the bike was going
        const go = e.chosen ? { velocity: add(add([before[0] * 0.8, 0, before[2] * 0.8], l, 1.8), [0, 2.2, 0]), spin: [0, 0, 0] as Vec3 } : throwOff(before);
        this.heading = Math.hypot(before[0], before[2]) > 1 ? Math.atan2(before[0], before[2]) : yaw;
        actor.bail();
        this.newBody();
        this.flyer = physics.addBody({
          shape: { kind: 'capsule', radius: FOX.radius, halfHeight: FOX.halfHeight }, mass: RIDER_KG,
          at: { p: add(at, [0, FOX.middle + 0.3, 0]), q: yawQuat(yaw) }, ignore: [this.vehicle.id], ...go,
        });
        this.judge.reset();
        // it goes down on the side it was leaning to; a hover bike just sinks and waits
        this.fallTo = this.spec.hover ? 0 : ON_ITS_SIDE * (this.frame && this.frame.body.lean < 0 ? -1 : 1);
        break;
      }
      case 'struck': {
        const { feet, blow } = this;
        if (!feet || !blow) break;
        const hit = struckBy(blow);
        this.approach = null;
        this.heading = Math.atan2(hit[0], hit[2]);
        actor.fall();
        this.newBody();
        this.flyer = physics.addBody({
          shape: { kind: 'capsule', radius: FOX.radius, halfHeight: FOX.halfHeight }, mass: RIDER_KG,
          at: { p: add(feet.p, [0, FOX.middle + 0.05, 0]), q: yawQuat(feet.yaw) }, ignore: [blow.id], ...throwOff(hit),
        });
        feet.remove();
        this.feet = null;
        break;
      }
      case 'knockdown': {
        const b = this.flyer!.pose(), head = rotate(b.q, [0, 1, 0]), flat = Math.hypot(head[0], head[2]);
        // lying on its front its head is where it faces; on its back, behind it
        const side = e.face === 'front' ? 1 : -1;
        this.landing = { from: b.q, t: 0, yaw: flat > 0.35 ? Math.atan2(head[0] * side, head[2] * side) : yawOf(b.q) };
        actor.knockdown(e.face);
        break;
      }
      case 'getup':
        this.landed();
        this.wait(actor.getUp(e.face));
        break;
      case 'foot': {
        this.approach = null;
        if (this.feet) break;
        const at = actor.where();
        this.stand(this.beside(at.p), at.yaw);
        break;
      }
      case 'recover': {
        const at = this.safe[0];
        this.put(at);
        this.fallen = this.fallTo = this.fallV = 0;
        this.settle = 0.5;
        this.landing = null;
        if (this.flyer) physics.remove(this.flyer.id);
        const afoot = !!this.flyer || !!this.feet, spot = standSpot(at, this.bike.rig);
        this.flyer = null;
        this.approach = null;
        if (afoot) this.stand(this.beside(spot.p), spot.yaw);
        this.camera.cut();
        this.newBody();
        this.clear = 1;
        break;
      }
    }
  }

  /** the thrown fox has come to rest: it stands on its own feet again */
  private landed() {
    if (this.flyer) {
      const b = this.flyer.pose();
      this.o.physics.remove(this.flyer.id);
      this.stand([b.p[0], lowest(b), b.p[2]], this.landing?.yaw ?? yawOf(b.q));
    }
    this.flyer = null;
    this.landing = null;
  }

  /** the bike tips over like something heavy, and is stood up again while the fox walks to it */
  private fall(dt: number) {
    if (this.fallTo) {
      this.fallV += 9 * dt;
      this.fallen = toward(this.fallen, this.fallTo, this.fallV * dt);
    } else {
      this.fallV = 0;
      this.fallen = toward(this.fallen, 0, 1.9 * dt);
    }
  }

  private moveFox(i: RideIntent, f: FeelFrame, road: Road, dt: number) {
    const { actor } = this.o, m = this.rider.mode;
    if (driving(m)) actor.ride(f.rider, road);
    else if (this.feet && (m === 'foot' || m === 'approach' || m === 'rising')) {
      const w = this.feet;
      if (m === 'foot') w.take(walk(w, { forward: i.throttle - i.brake, left: i.steer, run: i.boost }, this.lookYaw, this.deep, dt));
      actor.place(w.p, yawQuat(w.yaw));
      if (m !== 'rising') actor.walk(w.speed);
    } else if (this.flyer) {
      const b = this.flyer.pose();
      if (m === 'thrown' || !this.landing || actor.limp) actor.place(sub(b.p, rotate(b.q, [0, FOX.middle, 0])), b.q);
      else {
        // from the tumble's angle to standing on the ground, where the knockdown clip takes over
        this.landing.t += dt;
        const k = clamp01(this.landing.t / 0.16), to = yawQuat(this.landing.yaw), a = this.landing.from;
        const feet = sub(b.p, rotate(b.q, [0, FOX.middle, 0])), y = Math.max(this.floor(b.p), lowest(b));
        actor.place([feet[0] + (b.p[0] - feet[0]) * k, feet[1] + (y - feet[1]) * k, feet[2] + (b.p[2] - feet[2]) * k], blend(a, to, k));
      }
    }
  }

  /** where the camera looked last frame: which way is forward on foot */
  private lookYaw = 0;
  /** which way the bike was going when the fox came off: the camera holds it through the fall */
  private heading = 0;

  private shoot(i: RideIntent, f: FeelFrame, hit: number, dt: number): ChaseFrame {
    const m = this.rider.mode, on = m === 'riding' || m === 'stopping' || m === 'mounting' || m === 'dismounting';
    const { pose } = this, b = this.flyer?.pose();
    const feet = this.feet ?? { p: pose.p, yaw: yawOf(pose.q), speed: 0 }, foot = ahead(feet.yaw), speed = feet.speed;
    const out = this.camera.step({
      at: b ? add(b.p, [0, -FOX.middle, 0]) : on ? pose.p : feet.p,
      yaw: b ? this.heading : on ? yawOf(pose.q) : feet.yaw,
      velocity: b ? [0, 0, 0] : on ? this.velocity : [foot[0] * speed, 0, foot[2] * speed],
      fast: on ? clamp01(Math.abs(f.rider.speed) / 45 + f.boost * 0.15) : 0,
      lean: on ? f.body.lean : 0,
      rough: on ? f.rider.rough : 0,
      slide: on ? f.slide : 0,
      jolt: Math.max(hit, on ? clamp01(f.landed / 9) : 0),
      look: i.look, lookBack: i.lookBack && on,
      near: m === 'foot' || m === 'approach' || m === 'rising',
    }, { height: (x, z) => this.o.world.height(x, z), clear: this.clear }, dt);
    this.lookYaw = Math.atan2(out.look[0] - out.pos[0], out.look[2] - out.pos[2]);
    if (!this.probing) {
      this.probing = true;
      const n = this.cuts, seen = (clear: number) => { if (n === this.cuts) { this.clear = clear; this.probing = false; } };
      const ignore = [this.vehicle.id, ...(this.flyer ? [this.flyer.id] : []), ...(this.feet ? [this.feet.id] : [])];
      this.o.physics.probe({ from: this.camera.focus, to: this.camera.wish, radius: CAMERA_RADIUS, ignore }).then(
        (h) => seen(h.hit ? h.t : 1), () => seen(1),
      );
    }
    return out;
  }
}
