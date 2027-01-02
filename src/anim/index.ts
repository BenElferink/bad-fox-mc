// Fox animation: the runtime API the game (bike physics #22, combat, the county) calls. See docs/animations.md.
//
//   const lib = createAnimLibrary(manifest)            // data/anim/manifest.json
//   const anim = new FoxAnimator(fox, lib)             // fox from src/fox/compose.ts
//   await anim.ready(['core'])
//   anim.locomote(speed)                               // idle / walk / run by ground speed, every frame on foot
//   const ride = new RideController(anim, bikeScene, rig, ride.class)
//   await ride.mount(); ride.set({ speed, lean, steer, throttle, brake }); await ride.dismount()
//   const weapon = new WeaponRig(anim, lib.weaponOf(backSlug)); await weapon.draw(); await weapon.attack('heavy')
//   anim.update(dt)                                    // once per frame, after the game moved the fox and the bike
//   anim.travel                                        // then: how far a knockdown moved the fox (the game moves it)
export { FoxAnimator, type AnimEvent, type PlayOptions } from './animator';
export { createAnimLibrary, type AnimLibrary, type AnimManifest, type ClipMeta, type WeaponMeta, type Blade } from './library';
export { RideController, RIDE_IDLE, SEAT_DROP, type BikeRig, type RideInput, type RideState } from './ride';
export { WeaponRig, CLASS_OF_BACK } from './weapons';
export { TailSpring, TAIL_DEFAULT, type TailTuning } from './secondary';
export { STYLE_OF_CLASS, WEAPON_CLASSES, classClips, type RideStyle, type WeaponClass, type SetName } from './clips';
export { canonical, BONES, type Gender } from './rig';
export { createLiveLibrary, foxSkeleton, toClip, type LiveLibrary } from './live';
export { foxFromRig } from './headless';
