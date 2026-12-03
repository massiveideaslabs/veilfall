import test from 'node:test';
import assert from 'node:assert/strict';
import { saleBreakdown, rewardCapacity } from '../src/economy-model.js';

test('escrow sale allocation conserves every quanta including rounding boundaries', () => {
  for (const price of [1000, 1019, 1020, 1021, 999999999, 1_000_000_000_000]) {
    const sale = saleBreakdown(price);
    assert.equal(sale.feeQuanta + sale.sellerQuanta, price);
    assert.equal(sale.feeQuanta, 0);
    assert.equal(sale.sellerQuanta, price);
  }
  for (const invalid of [0, 999, -1, 0.1, NaN, Infinity, 1_000_000_000_001]) assert.throws(() => saleBreakdown(invalid));
});

test('reward capacity cannot spend reserves, commitments or unrealized trading volume', () => {
  const funded = rewardCapacity({ openingTreasuryQuanta: 1000, settledFeesQuanta: 200,
    operatingCostsQuanta: 400, existingRewardCommitmentsQuanta: 300, minimumReserveQuanta: 350, refundReserveQuanta: 50 });
  assert.equal(funded.maxAdditionalRewardQuanta, 100);
  assert.equal(funded.rewardsEnabled, false);
  const stressed = rewardCapacity({ settledFeesQuanta: 40, operatingCostsQuanta: 100, minimumReserveQuanta: 10 });
  assert.equal(stressed.maxAdditionalRewardQuanta, 0);
  assert.equal(stressed.fundingGapQuanta, 70);
  assert.equal(rewardCapacity({ tradeVolumeQuanta: 10_000_000 }).maxAdditionalRewardQuanta, 0);
  assert.throws(() => rewardCapacity({ openingTreasuryQuanta: Number.MAX_SAFE_INTEGER, settledFeesQuanta: 1 }));
});
