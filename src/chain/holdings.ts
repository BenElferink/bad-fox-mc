/** `GET /api/holdings?stake=stake1…` answers with this. */
export interface Holdings {
  stake: string;
  /** the ADA Handle held by the stake key (`$name`), display only; null when it holds none */
  handle: string | null;
  /** Bad Fox numbers (1…6000) held by any address of the stake key, ascending */
  foxes: number[];
  /** when the chain was read (ISO time) */
  readAt: string;
}

export interface HoldingsError {
  error: string;
}
