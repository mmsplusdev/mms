import type { ArticleCategory } from '../types/mms.ts';

/**
 * Pure business rules shared by the server and the browser.
 *
 * Money is handled in kobo (integer, 1 Naira = 100 kobo) so that sums and
 * revenue splits never drift. Convert to Naira only for display.
 */

export const OFFICIAL_DOMAIN = 'https://www.mmsplus.online';
export const PLATFORM_TIME_ZONE = 'Africa/Lagos';

export const KOBO_PER_NAIRA = 100;
export const DEFAULT_CREDIT_VALUE_KOBO = 10 * KOBO_PER_NAIRA; // ₦10 per credit
/** Writers keep 70% of every read; MMS PLUS keeps 30%. Change the split here: everything reads it. */
export const CREATOR_REVENUE_SHARE = 0.7;
export const PLATFORM_REVENUE_SHARE = 0.3;
export const CREATOR_SHARE_PCT = Math.round(CREATOR_REVENUE_SHARE * 100);
export const PLATFORM_SHARE_PCT = 100 - CREATOR_SHARE_PCT;
export const MIN_WITHDRAWAL_KOBO = 10_000 * KOBO_PER_NAIRA; // ₦10,000
export const DEFAULT_REFERRER_BONUS_CREDITS = 15;
export const DEFAULT_REFERRED_WELCOME_CREDITS = 10;
export const DEFAULT_EARNINGS_HOLD_DAYS = 3;
export const DEFAULT_REFUND_REQUEST_WINDOW_DAYS = 7;

export const DEFAULT_CATEGORY_CREDITS: Record<ArticleCategory, number> = {
  'Single story': 15,
  'Research/business intelligence': 30,
  'Special reports': 20,
  'Opinions': 15,
  'Conference papers': 50,
};

export function nairaToKobo(naira: number): number {
  return Math.round(naira * KOBO_PER_NAIRA);
}

export function koboToNaira(kobo: number): number {
  return Math.round(kobo) / KOBO_PER_NAIRA;
}

export interface RevenueSplitResult {
  grossKobo: number;
  creatorShareKobo: number;
  platformShareKobo: number;
}

/**
 * Exact creator / MMS PLUS split (70% / 30%) in whole kobo.
 * creatorShareKobo + platformShareKobo === grossKobo always holds.
 */
export function calculateRevenueSplit(grossKobo: number): RevenueSplitResult {
  if (!Number.isInteger(grossKobo) || grossKobo < 0) {
    throw new Error('Gross amount must be a non-negative whole number of kobo.');
  }
  const creatorShareKobo = Math.round(grossKobo * CREATOR_REVENUE_SHARE);
  return {
    grossKobo,
    creatorShareKobo,
    platformShareKobo: grossKobo - creatorShareKobo,
  };
}

export interface CreditConsumptionPlan {
  sufficient: boolean;
  totalAvailable: number;
  requiredCredits: number;
  shortfallCredits: number;
  purchasedCreditsUsed: number;
  promoCreditsUsed: number;
  remainingPurchasedCredits: number;
  remainingPromoCredits: number;
  monetaryValueKobo: number;
  revenueSplit: RevenueSplitResult;
}

/**
 * Plans an unlock: purchased credits are spent first, then promotional credits.
 * Never produces a negative balance. Only purchased credits carry money, so the
 * creator's share is computed from purchasedCreditsUsed × credit value.
 */
export function planCreditConsumption(
  purchasedCredits: number,
  promoCredits: number,
  requiredCredits: number,
  creditValueKobo: number
): CreditConsumptionPlan {
  if (purchasedCredits < 0 || promoCredits < 0) {
    throw new Error('Wallet balances cannot be negative.');
  }
  if (!Number.isInteger(requiredCredits) || requiredCredits <= 0) {
    throw new Error('Required credit cost must be a positive integer.');
  }
  if (!Number.isInteger(creditValueKobo) || creditValueKobo <= 0) {
    throw new Error('Credit value must be a positive whole number of kobo.');
  }

  const totalAvailable = purchasedCredits + promoCredits;
  if (totalAvailable < requiredCredits) {
    return {
      sufficient: false,
      totalAvailable,
      requiredCredits,
      shortfallCredits: requiredCredits - totalAvailable,
      purchasedCreditsUsed: 0,
      promoCreditsUsed: 0,
      remainingPurchasedCredits: purchasedCredits,
      remainingPromoCredits: promoCredits,
      monetaryValueKobo: 0,
      revenueSplit: calculateRevenueSplit(0),
    };
  }

  const purchasedCreditsUsed = Math.min(purchasedCredits, requiredCredits);
  const promoCreditsUsed = requiredCredits - purchasedCreditsUsed;
  const monetaryValueKobo = purchasedCreditsUsed * creditValueKobo;

  return {
    sufficient: true,
    totalAvailable,
    requiredCredits,
    shortfallCredits: 0,
    purchasedCreditsUsed,
    promoCreditsUsed,
    remainingPurchasedCredits: purchasedCredits - purchasedCreditsUsed,
    remainingPromoCredits: promoCredits - promoCreditsUsed,
    monetaryValueKobo,
    revenueSplit: calculateRevenueSplit(monetaryValueKobo),
  };
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Day of week (0 = Sunday) in Lagos time, regardless of the server's time zone. */
export function getLagosWeekday(date: Date): number {
  const name = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: PLATFORM_TIME_ZONE }).format(date);
  return WEEKDAYS.indexOf(name);
}

export function isLagosThursday(date: Date): boolean {
  return getLagosWeekday(date) === 4;
}

export function getNextThursdayDate(referenceDate: Date): Date {
  const day = getLagosWeekday(referenceDate);
  const daysUntilThursday = (4 - day + 7) % 7;
  return new Date(referenceDate.getTime() + daysUntilThursday * 24 * 60 * 60 * 1000);
}

export function formatShortDate(date: Date): string {
  return date.toLocaleDateString('en-NG', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    timeZone: PLATFORM_TIME_ZONE,
  });
}

export interface WithdrawalValidation {
  allowed: boolean;
  isThursday: boolean;
  payoutMode: 'immediate_thursday' | 'scheduled_thursday' | 'blocked';
  nextThursdayLabel: string;
  reason?: string;
}

/**
 * Checks a creator withdrawal against the minimum and the available balance.
 * Requests made on a Thursday (Lagos time) join that day's payout run;
 * requests made on other days wait for the next Thursday.
 */
export function validateWithdrawalRequest(
  withdrawableKobo: number,
  requestedKobo: number,
  minThresholdKobo: number = MIN_WITHDRAWAL_KOBO,
  referenceDate: Date = new Date()
): WithdrawalValidation {
  const isThursday = isLagosThursday(referenceDate);
  const nextThursdayLabel = formatShortDate(getNextThursdayDate(referenceDate));

  const blocked = (reason: string): WithdrawalValidation => ({
    allowed: false,
    isThursday,
    payoutMode: 'blocked',
    nextThursdayLabel,
    reason,
  });

  if (!Number.isInteger(requestedKobo) || requestedKobo <= 0) {
    return blocked('Enter a valid withdrawal amount in Naira.');
  }
  if (requestedKobo < minThresholdKobo) {
    return blocked(`Minimum creator withdrawal is ${formatNaira(koboToNaira(minThresholdKobo))}.`);
  }
  if (requestedKobo > withdrawableKobo) {
    return blocked(
      `Requested amount exceeds your withdrawable balance of ${formatNaira(koboToNaira(withdrawableKobo))}.`
    );
  }

  return {
    allowed: true,
    isThursday,
    payoutMode: isThursday ? 'immediate_thursday' : 'scheduled_thursday',
    nextThursdayLabel,
    reason: isThursday
      ? 'Eligible for today’s Thursday payout run.'
      : `Queued for the Thursday payout run (${nextThursdayLabel}).`,
  };
}

export interface FraudCheckInput {
  /** Paystack reported a different amount or currency than we charged. */
  amountMismatch?: boolean;
  /** A webhook arrived with a signature that does not match our secret. */
  invalidWebhookSignature?: boolean;
  recentPurchasesLast10Min?: number;
  recentFailedPaymentsLast30Min?: number;
  refundRequestsLast30Days?: number;
  /** The new account signed up from the same network as the person who referred it. */
  referralFromSameNetwork?: boolean;
}

export type FraudAlertType =
  | 'PAYMENT_AMOUNT_MISMATCH'
  | 'INVALID_WEBHOOK_SIGNATURE'
  | 'HIGH_VELOCITY_PURCHASES'
  | 'REPEATED_GATEWAY_FAILURES'
  | 'FREQUENT_REFUND_REQUESTS'
  | 'REFERRAL_SAME_NETWORK';

export interface FraudFlag {
  alertType: FraudAlertType;
  severity: 'low' | 'medium' | 'high';
  details: string;
}

export function evaluateFraudSignals(input: FraudCheckInput): FraudFlag[] {
  const flags: FraudFlag[] = [];

  if (input.amountMismatch) {
    flags.push({
      alertType: 'PAYMENT_AMOUNT_MISMATCH',
      severity: 'high',
      details: 'Gateway amount or currency did not match the order. No credits were added.',
    });
  }
  if (input.invalidWebhookSignature) {
    flags.push({
      alertType: 'INVALID_WEBHOOK_SIGNATURE',
      severity: 'high',
      details: 'A payment webhook with an invalid signature was rejected.',
    });
  }
  if ((input.recentPurchasesLast10Min ?? 0) >= 4) {
    flags.push({
      alertType: 'HIGH_VELOCITY_PURCHASES',
      severity: 'medium',
      details: `${input.recentPurchasesLast10Min} credit purchase attempts within 10 minutes.`,
    });
  }
  if ((input.recentFailedPaymentsLast30Min ?? 0) >= 3) {
    flags.push({
      alertType: 'REPEATED_GATEWAY_FAILURES',
      severity: 'high',
      details: `${input.recentFailedPaymentsLast30Min} failed payments within 30 minutes.`,
    });
  }
  if ((input.refundRequestsLast30Days ?? 0) >= 3) {
    flags.push({
      alertType: 'FREQUENT_REFUND_REQUESTS',
      severity: 'medium',
      details: `${input.refundRequestsLast30Days} refund requests within 30 days.`,
    });
  }
  if (input.referralFromSameNetwork) {
    flags.push({
      alertType: 'REFERRAL_SAME_NETWORK',
      severity: 'low',
      details: 'Referred account signed up from the same network as its referrer.',
    });
  }

  return flags;
}

export function formatNaira(amount: number): string {
  return `₦${amount.toLocaleString('en-NG', {
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function normalizeReferralCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
}

export function buildReferralUrl(referralCode: string, baseUrl: string = OFFICIAL_DOMAIN): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  return `${cleanBase}/?ref=${encodeURIComponent(normalizeReferralCode(referralCode))}`;
}

export function validateReferralAttribution(input: {
  referrerUserId: string | null;
  referrerEmail: string | null;
  newUserId: string;
  newUserEmail: string;
}): { valid: boolean; reason?: string } {
  if (!input.referrerUserId) {
    return { valid: false, reason: 'Referral code not found.' };
  }
  if (input.referrerUserId === input.newUserId) {
    return { valid: false, reason: 'You cannot refer your own account.' };
  }
  if (
    input.referrerEmail &&
    input.referrerEmail.trim().toLowerCase() === input.newUserEmail.trim().toLowerCase()
  ) {
    return { valid: false, reason: 'Self-referral using the same email address is not permitted.' };
  }
  return { valid: true };
}

export type SignupRole = 'reader' | 'publisher' | 'creator';

export function normalizeSignupRole(raw: unknown): SignupRole {
  if (raw === 'publisher') return 'publisher';
  if (raw === 'creator') return 'creator';
  return 'reader';
}

export function canPublish(role: string | undefined | null): boolean {
  return role === 'creator' || role === 'publisher' || role === 'admin';
}

export interface AccountRoleDisplay {
  role: 'reader' | 'publisher' | 'creator' | 'admin';
  accountLabel: string;
  shortLabel: string;
  tagline: string;
}

export function getAccountRoleDisplay(
  role: 'reader' | 'publisher' | 'creator' | 'admin'
): AccountRoleDisplay {
  switch (role) {
    case 'publisher':
      return {
        role: 'publisher',
        accountLabel: 'Publisher Account',
        shortLabel: 'Publisher',
        tagline: `Editorial Desk · Publish & ${CREATOR_SHARE_PCT}% Share`,
      };
    case 'creator':
      return {
        role: 'creator',
        accountLabel: 'Creator Account',
        shortLabel: 'Creator',
        tagline: `Independent Author · ${CREATOR_SHARE_PCT}% Revenue Share`,
      };
    case 'admin':
      return {
        role: 'admin',
        accountLabel: 'Administrator',
        shortLabel: 'Admin',
        tagline: 'Platform Governance & Controls',
      };
    case 'reader':
    default:
      return {
        role: 'reader',
        accountLabel: 'Reader Account',
        shortLabel: 'Reader',
        tagline: 'Prepaid Credit Wallet',
      };
  }
}

/** Builds a URL-safe slug from a headline. */
export function slugify(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 60);
}

/** Rough reading time from Markdown text at ~220 words per minute. */
export function estimateReadTimeMinutes(markdown: string): number {
  const words = markdown.replace(/[#*_>`\[\]()!-]/g, ' ').split(/\s+/).filter(Boolean).length;
  return Math.max(2, Math.min(45, Math.round(words / 220) || 2));
}
