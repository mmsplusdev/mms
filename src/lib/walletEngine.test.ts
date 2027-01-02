import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OFFICIAL_DOMAIN,
  buildReferralUrl,
  calculateRevenueSplit,
  estimateReadTimeMinutes,
  evaluateFraudSignals,
  getAccountRoleDisplay,
  getLagosWeekday,
  koboToNaira,
  nairaToKobo,
  normalizeReferralCode,
  normalizeSignupRole,
  planCreditConsumption,
  slugify,
  validateReferralAttribution,
  validateWithdrawalRequest,
} from './walletEngine.ts';

test('calculateRevenueSplit splits whole kobo 70/30 with no drift', () => {
  assert.deepEqual(calculateRevenueSplit(15_000), {
    grossKobo: 15_000,
    creatorShareKobo: 10_500,
    platformShareKobo: 4_500,
  });
  // Odd amounts: shares still add back up to the gross.
  for (const gross of [1, 3, 7, 999, 12_345]) {
    const split = calculateRevenueSplit(gross);
    assert.equal(split.creatorShareKobo + split.platformShareKobo, gross);
  }
  assert.throws(() => calculateRevenueSplit(10.5));
  assert.throws(() => calculateRevenueSplit(-1));
});

test('naira/kobo conversion round-trips', () => {
  assert.equal(nairaToKobo(10), 1000);
  assert.equal(nairaToKobo(0.1 + 0.2), 30);
  assert.equal(koboToNaira(12_345), 123.45);
});

test('planCreditConsumption spends purchased credits first and values only purchased credits', () => {
  const plan = planCreditConsumption(10, 20, 15, 1000);
  assert.equal(plan.sufficient, true);
  assert.equal(plan.purchasedCreditsUsed, 10);
  assert.equal(plan.promoCreditsUsed, 5);
  assert.equal(plan.remainingPurchasedCredits, 0);
  assert.equal(plan.remainingPromoCredits, 15);
  assert.equal(plan.monetaryValueKobo, 10_000);
  assert.equal(plan.revenueSplit.creatorShareKobo, 7_000);

  const promoOnly = planCreditConsumption(0, 30, 15, 1000);
  assert.equal(promoOnly.monetaryValueKobo, 0);
  assert.equal(promoOnly.revenueSplit.creatorShareKobo, 0);
});

test('planCreditConsumption blocks insufficient balances and never goes negative', () => {
  const plan = planCreditConsumption(5, 4, 15, 1000);
  assert.equal(plan.sufficient, false);
  assert.equal(plan.shortfallCredits, 6);
  assert.equal(plan.remainingPurchasedCredits, 5);
  assert.equal(plan.remainingPromoCredits, 4);

  const zero = planCreditConsumption(0, 0, 15, 1000);
  assert.equal(zero.sufficient, false);
  assert.equal(zero.totalAvailable, 0);

  assert.throws(() => planCreditConsumption(-1, 0, 15, 1000));
  assert.throws(() => planCreditConsumption(10, 0, 0, 1000));
});

test('Thursday checks use Lagos time, not the server clock', () => {
  // 23:30 UTC on Wednesday 23 Dec 2026 is 00:30 Thursday in Lagos (UTC+1).
  assert.equal(getLagosWeekday(new Date('2026-12-23T23:30:00Z')), 4);
  // 23:30 UTC on Thursday is already Friday in Lagos.
  assert.equal(getLagosWeekday(new Date('2026-12-24T23:30:00Z')), 5);
});

test('validateWithdrawalRequest enforces the minimum, the balance and the Thursday schedule', () => {
  const thursday = new Date('2026-12-24T10:00:00Z');
  const monday = new Date('2026-12-21T10:00:00Z');

  const tooSmall = validateWithdrawalRequest(5_000_000, 500_000, 1_000_000, thursday);
  assert.equal(tooSmall.allowed, false);
  assert.match(tooSmall.reason ?? '', /Minimum/);

  const tooMuch = validateWithdrawalRequest(1_200_000, 1_500_000, 1_000_000, thursday);
  assert.equal(tooMuch.allowed, false);
  assert.match(tooMuch.reason ?? '', /exceeds/);

  const onThursday = validateWithdrawalRequest(1_200_000, 1_000_000, 1_000_000, thursday);
  assert.equal(onThursday.allowed, true);
  assert.equal(onThursday.payoutMode, 'immediate_thursday');

  const onMonday = validateWithdrawalRequest(1_200_000, 1_000_000, 1_000_000, monday);
  assert.equal(onMonday.allowed, true);
  assert.equal(onMonday.payoutMode, 'scheduled_thursday');
  assert.match(onMonday.nextThursdayLabel, /Thursday/);

  assert.equal(validateWithdrawalRequest(1_200_000, 1_000_000.5, 1_000_000, monday).allowed, false);
});

test('evaluateFraudSignals raises each signal only past its threshold', () => {
  assert.deepEqual(evaluateFraudSignals({}), []);
  assert.deepEqual(
    evaluateFraudSignals({ recentPurchasesLast10Min: 3, recentFailedPaymentsLast30Min: 2, refundRequestsLast30Days: 2 }),
    []
  );
  const types = evaluateFraudSignals({
    amountMismatch: true,
    invalidWebhookSignature: true,
    recentPurchasesLast10Min: 4,
    recentFailedPaymentsLast30Min: 3,
    refundRequestsLast30Days: 3,
    referralFromSameNetwork: true,
  }).map((f) => f.alertType);
  assert.deepEqual(types, [
    'PAYMENT_AMOUNT_MISMATCH',
    'INVALID_WEBHOOK_SIGNATURE',
    'HIGH_VELOCITY_PURCHASES',
    'REPEATED_GATEWAY_FAILURES',
    'FREQUENT_REFUND_REQUESTS',
    'REFERRAL_SAME_NETWORK',
  ]);
});

test('referral links use the official domain and self-referral is blocked', () => {
  assert.equal(buildReferralUrl('mms-amaka45'), `${OFFICIAL_DOMAIN}/?ref=MMS-AMAKA45`);
  assert.equal(normalizeReferralCode(' mms amaka45! '), 'MMSAMAKA45');
  assert.equal(
    validateReferralAttribution({ referrerUserId: 'a', referrerEmail: 'x@y.ng', newUserId: 'a', newUserEmail: 'z@y.ng' }).valid,
    false
  );
  assert.equal(
    validateReferralAttribution({ referrerUserId: 'a', referrerEmail: 'X@y.ng', newUserId: 'b', newUserEmail: 'x@y.ng' }).valid,
    false
  );
  assert.equal(
    validateReferralAttribution({ referrerUserId: null, referrerEmail: null, newUserId: 'b', newUserEmail: 'x@y.ng' }).valid,
    false
  );
});

test('signup roles never allow admin', () => {
  assert.equal(normalizeSignupRole('publisher'), 'publisher');
  assert.equal(normalizeSignupRole('creator'), 'creator');
  assert.equal(normalizeSignupRole('admin'), 'reader');
  assert.equal(normalizeSignupRole(undefined), 'reader');
  assert.equal(getAccountRoleDisplay('publisher').accountLabel, 'Publisher Account');
});

test('slugify and read-time helpers', () => {
  assert.equal(slugify('  Lagos Ports: 2026 Review!  '), 'lagos-ports-2026-review');
  assert.equal(estimateReadTimeMinutes('word '.repeat(10)), 2);
  assert.equal(estimateReadTimeMinutes('word '.repeat(2200)), 10);
});
