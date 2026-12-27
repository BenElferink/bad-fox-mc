// Saltmarsh Point (#23) in /play: ?district=saltmarsh. Its models and layout load only when it is asked for.
import { saltmarshViews } from '../../districts/saltmarsh/views';
import { registerDistrict } from '../plug';

registerDistrict({ id: 'saltmarsh', views: saltmarshViews, attach: async (ctx) => (await import('../../districts/saltmarsh')).attachSaltmarsh(ctx) });
