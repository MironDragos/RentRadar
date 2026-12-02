/**
 * Fixed conversion rates to EUR. Update by hand when rates drift a lot.
 * Price-change detection uses the original price + currency, so changing
 * these never creates fake price changes.
 */
export const EUR_PER_UNIT: Record<string, number> = {
  EUR: 1,
  USD: 1 / 1.17,
  MDL: 1 / 20,
};

export type Currency = "EUR" | "USD" | "MDL";

export function isCurrency(c: string): c is Currency {
  return c in EUR_PER_UNIT;
}

export function toEur(amount: number, currency: string): number {
  const rate = EUR_PER_UNIT[currency];
  if (rate === undefined) throw new Error(`Unknown currency: ${currency}`);
  return Math.round(amount * rate * 100) / 100;
}
