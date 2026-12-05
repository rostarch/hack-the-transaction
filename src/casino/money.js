export class CasinoError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

// Leave headroom for concurrent balances and the gross returns from four doubled hands.
const maxEur = 1_000_000_000;

export function toCents(amount) {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0 ||
    amount > maxEur || Number(amount.toFixed(2)) !== amount) {
    throw new CasinoError('bad_amount', 'Enter a positive EUR amount with at most two decimal places');
  }
  return Math.round(amount * 100);
}

export const euro = (cents) => cents / 100;
