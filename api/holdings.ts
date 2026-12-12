// Vercel function: GET /api/holdings?stake=stake1… (logic and tests in _lib/).
import { createHoldingsHandler } from './_lib/holdings.js';
import { configProblem, createChainReader, demeterSearch, portUrl } from './_lib/utxorpc.js';

const key = process.env.DEMETER_API_KEY;
const url = process.env.DEMETER_UTXORPC_URL;
const problem = configProblem(key, url);

const handler = createHoldingsHandler({
  // the key only ever goes to an https port URL (portUrl refuses anything else)
  reader: problem ? null : createChainReader(demeterSearch(portUrl(url)!, key!.trim())),
  problem: problem ?? undefined,
});

export function GET(request: Request) {
  return handler(request);
}
