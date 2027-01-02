// The guest bikes (#22) in /play: ?ride=<bike>, e.g. /play?ride=hog. It only registers; the ride loads when asked for.
import { RIDES } from '../../ride/rides';
import { registerRide } from '../plug';

for (const id of RIDES) registerRide({ id, start: async (ctx) => (await import('../../ride/play')).startRide(ctx, id) });
