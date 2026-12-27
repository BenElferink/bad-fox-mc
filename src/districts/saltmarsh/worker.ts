import { redtail } from '../../engine/county/redtail';
import { serveDistrict } from '../layout/serve';
import { layout } from './layout';

serveDistrict(redtail(), layout);
