// The guest bikes (#22) in /play: ?ride=<bike>, e.g. /play?ride=hog. It only registers; the ride loads when asked for.
import { registerRide } from '../plug';

/** the guest bikes of data/traits/manifest.json, which is too big to load just for their names (ride.test.ts checks them) */
export const RIDES = ['champ', 'chopper', 'dirt_bike', 'hog', 'hover_bike', 'lowrider', 'ninja', 'scrambler', 'steampunk', 'tron', 'vespa'];

for (const id of RIDES) registerRide({ id, start: async (ctx) => (await import('../../ride/play')).startRide(ctx, id) });
