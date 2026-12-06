/** Integer money helpers. Amounts are minor units (paisa); no floats touch money. */

export const BASIS_POINTS = 10_000;

/** `amount × bp / 10000`, rounded half up. Both inputs must be non-negative integers. */
export function applyBasisPoints(amountMinor: number, basisPoints: number): number {
  assertMinor(amountMinor);
  if (!Number.isInteger(basisPoints) || basisPoints < 0 || basisPoints > BASIS_POINTS) {
    throw new RangeError(`Invalid basis points: ${basisPoints}`);
  }
  return Math.floor((amountMinor * basisPoints + BASIS_POINTS / 2) / BASIS_POINTS);
}

export function assertMinor(amountMinor: number): void {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) {
    throw new RangeError(`Invalid minor amount: ${amountMinor}`);
  }
}
