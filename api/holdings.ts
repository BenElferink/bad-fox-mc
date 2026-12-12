// Vercel function: GET /api/holdings?stake=stake1… (logic and tests in _lib/).
import { createHoldingsHandler } from './_lib/holdings.js';
import { createChainReader, demeterSearch } from './_lib/utxorpc.js';

const key = process.env.DEMETER_API_KEY;
const url = process.env.DEMETER_UTXORPC_URL;

const handler = createHoldingsHandler({
  // the key only ever goes to an https port URL
  reader: key && url?.startsWith('https://') ? createChainReader(demeterSearch(url, key)) : null,
});

export function GET(request: Request) {
  return handler(request);
}
