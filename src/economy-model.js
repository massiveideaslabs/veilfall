/** Planning model in integer test-XRGE quanta. No promise, emission or payout API. */
export const QUANTA = 1_000_000_000;
export const MARKET_FEE_BPS = 0;
export const MAX_PRICE_QUANTA = 1_000_000_000_000;

function amount(value, name) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`${name} must be a nonnegative safe integer.`);
  return BigInt(value);
}
function checked(value) {
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Accounting limit exceeded.');
  return Number(value);
}
export function saleBreakdown(priceQuanta) {
  const price = amount(priceQuanta, 'Price');
  if (price < 1000n || price > BigInt(MAX_PRICE_QUANTA)) throw new Error('Price is outside the testnet market limits.');
  return { priceQuanta, feeQuanta: 0, sellerQuanta: Number(price) };
}

/** Opening balance excludes this period's fees. Gas is paid separately by each signer. */
export function rewardCapacity({ openingTreasuryQuanta = 0, settledFeesQuanta = 0,
  operatingCostsQuanta = 0, refundReserveQuanta = 0,
  existingRewardCommitmentsQuanta = 0, minimumReserveQuanta = 0 } = {}) {
  const funds = amount(openingTreasuryQuanta, 'Opening treasury') + amount(settledFeesQuanta, 'Settled fees');
  const obligations = amount(operatingCostsQuanta, 'Operating costs') + amount(refundReserveQuanta, 'Refund reserve')
    + amount(existingRewardCommitmentsQuanta, 'Committed rewards') + amount(minimumReserveQuanta, 'Minimum reserve');
  return {
    fundedResourcesQuanta: checked(funds), obligationsQuanta: checked(obligations),
    maxAdditionalRewardQuanta: checked(funds > obligations ? funds - obligations : 0n),
    fundingGapQuanta: checked(obligations > funds ? obligations - funds : 0n),
    rewardsEnabled: false,
  };
}
