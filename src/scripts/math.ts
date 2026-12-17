export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** The remainder, never negative: where v is in a loop of length n. */
export const mod = (v: number, n: number) => ((v % n) + n) % n;
