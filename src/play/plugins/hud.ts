// The Club Burner HUD (#30) in /play. It only registers; the HUD's code loads when /play mounts it.
// Until the engine writes a real HudState, the HUD shows the sample one (src/hud/fixture.ts):
//   ?hudscreen=<ride|junction|turf|alert|map|jobs|crew|burner|garage|pause>  picks the staged screen (default: ride)
//   ?hudinput=<kb|pad|touch>                                                 picks the prompt glyphs (default: by tier)
import { RIDE_LISTENING, registerHud, sendRideControl } from '../plug';
import type { HudHandle as Mounted } from '../../hud';
import type { Screen } from '../../hud/state';

registerHud({
  id: 'hud',
  mount(layer, ctx) {
    let mounted: Mounted | null = null, dead = false;
    // the ride (#22) may start listening after the HUD has spoken: `onRideControl` says so, and the HUD says it all again
    const again = () => mounted?.resend();
    layer.addEventListener(RIDE_LISTENING, again);
    // the district rocker's clock starts when the loading card is gone, not when the HUD mounts
    const seen = () => !document.querySelector('.play-loading:not([hidden])');
    const screen = (ctx.params.get('hudscreen') ?? 'ride') as Screen;
    const input = ctx.params.get('hudinput') as 'kb' | 'pad' | 'touch' | null;
    void import('../../hud').then(({ mountHud, stagedState, SCREENS }) => {
      if (dead) return;
      const s = SCREENS.includes(screen) ? screen : 'ride';
      mounted = mountHud(layer, { state: stagedState(s), screen: s, onControl: (c) => sendRideControl(layer, c),
        // until the engine renders foxes from the trait files, every portrait is the badge
        portrait: () => '/brand/bfmc-badge-1200.webp', input: input ?? (ctx.tier === 'phone' ? 'touch' : 'kb'), visible: seen });
    });
    return { dispose() { dead = true; layer.removeEventListener(RIDE_LISTENING, again); mounted?.destroy(); mounted = null; } };
  },
});
