// Vercel function: GET /api/holdings?stake=stake1… (logic and tests in _lib/).
import { createHoldingsHandler } from './_lib/holdings.js';

const handler = createHoldingsHandler({
  apiKey: process.env.BLOCKFROST_API_KEY,
  apiUrl: process.env.BLOCKFROST_API_URL,
});

export function GET(request: Request) {
  return handler(request);
}

export function HEAD(request: Request) {
  return handler(request);
}
