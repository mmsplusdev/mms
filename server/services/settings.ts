import {
  DEFAULT_CATEGORY_CREDITS,
  DEFAULT_CREDIT_VALUE_KOBO,
  DEFAULT_EARNINGS_HOLD_DAYS,
  DEFAULT_REFERRED_WELCOME_CREDITS,
  DEFAULT_REFERRER_BONUS_CREDITS,
  DEFAULT_REFUND_REQUEST_WINDOW_DAYS,
  MIN_WITHDRAWAL_KOBO,
} from '../../src/lib/walletEngine.ts';
import type { AdminSettings, ArticleCategory, SocialLinks } from '../../src/types/mms.ts';
import type { Queryable } from '../db/index.ts';
import { naira } from '../http.ts';

export interface Settings {
  creditValueKobo: number;
  categoryCredits: Record<ArticleCategory, number>;
  minWithdrawalKobo: number;
  withdrawalDay: string;
  referrerBonusCredits: number;
  referredWelcomeCredits: number;
  requireArticleReview: boolean;
  earningsHoldDays: number;
  autoPayoutsEnabled: boolean;
  refundRequestWindowDays: number;
  lowBalanceThresholdCredits: number;
  /** 0 means promotional credits never expire. Purchased credits never expire. */
  promoCreditExpiryDays: number;
  promotionCpmKobo: number;
  adCpmKobo: number;
  campaignMinBudgetKobo: number;
  adFrequencyCap: number;
  maxVideoMb: number;
  maxDocumentMb: number;
  /** Public profiles shown as icons in email footers and the site footer. */
  socialLinks: SocialLinks;
  /** Postal line at the bottom of every email. */
  emailFooterAddress: string;
  /** Premium (verified badge and AI Editor): price per month and the months a purchase may cover. */
  premiumPriceKobo: number;
  premiumPriceUsdCents: number;
  premiumMinMonths: number;
  premiumMaxMonths: number;
  /** Paystack charges in USD only when the merchant account has USD switched on. */
  premiumUsdEnabled: boolean;
  /** AI Editor reviews one Premium member may run per day. */
  aiDailyLimit: number;
}

export const SOCIAL_KEYS = ['x', 'linkedin', 'facebook', 'instagram', 'youtube', 'whatsapp'] as const;

function readSocial(raw: string | undefined): SocialLinks {
  try {
    const o = JSON.parse(raw ?? '{}') as Record<string, unknown>;
    const out: SocialLinks = {};
    for (const k of SOCIAL_KEYS) if (typeof o[k] === 'string' && /^https:\/\//.test(o[k] as string)) out[k] = o[k] as string;
    return out;
  } catch {
    return {};
  }
}

function num(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export async function getSettings(q: Queryable): Promise<Settings> {
  const rows = await q.query<{ key: string; value: string }>('SELECT key, value FROM admin_settings');
  const map = new Map(rows.map((r) => [r.key, r.value]));
  let categoryCredits = { ...DEFAULT_CATEGORY_CREDITS };
  try {
    categoryCredits = { ...DEFAULT_CATEGORY_CREDITS, ...JSON.parse(map.get('category_credits') ?? '{}') };
  } catch {
    // keep defaults
  }
  return {
    creditValueKobo: num(map.get('credit_value_kobo'), DEFAULT_CREDIT_VALUE_KOBO),
    categoryCredits,
    minWithdrawalKobo: num(map.get('min_withdrawal_kobo'), MIN_WITHDRAWAL_KOBO),
    withdrawalDay: map.get('withdrawal_day') ?? 'Thursday',
    referrerBonusCredits: num(map.get('referral_referrer_bonus_credits'), DEFAULT_REFERRER_BONUS_CREDITS),
    referredWelcomeCredits: num(map.get('referral_referred_bonus_credits'), DEFAULT_REFERRED_WELCOME_CREDITS),
    requireArticleReview: (map.get('require_article_review') ?? 'true') === 'true',
    earningsHoldDays: num(map.get('earnings_hold_days'), DEFAULT_EARNINGS_HOLD_DAYS),
    autoPayoutsEnabled: map.get('auto_payouts_enabled') === 'true',
    refundRequestWindowDays: num(map.get('refund_request_window_days'), DEFAULT_REFUND_REQUEST_WINDOW_DAYS),
    lowBalanceThresholdCredits: num(map.get('low_balance_threshold_credits'), 15),
    promoCreditExpiryDays: num(map.get('promo_credit_expiry_days'), 0),
    promotionCpmKobo: num(map.get('promotion_cpm_kobo'), 150000),
    adCpmKobo: num(map.get('ad_cpm_kobo'), 250000),
    campaignMinBudgetKobo: num(map.get('campaign_min_budget_kobo'), 500000),
    adFrequencyCap: num(map.get('ad_frequency_cap'), 3),
    maxVideoMb: num(map.get('max_video_mb'), 200),
    maxDocumentMb: num(map.get('max_document_mb'), 25),
    socialLinks: readSocial(map.get('social_links')),
    emailFooterAddress: map.get('email_footer_address') ?? 'Lagos, Nigeria',
    premiumPriceKobo: num(map.get('premium_price_kobo'), 200000),
    premiumPriceUsdCents: num(map.get('premium_price_usd_cents'), 200),
    premiumMinMonths: num(map.get('premium_min_months'), 3),
    premiumMaxMonths: num(map.get('premium_max_months'), 24),
    premiumUsdEnabled: map.get('premium_usd_enabled') === 'true',
    aiDailyLimit: num(map.get('ai_daily_limit'), 20),
  };
}

export async function setSetting(q: Queryable, key: string, value: string): Promise<void> {
  await q.query(
    `INSERT INTO admin_settings (key, value, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [key, value]
  );
}

/** Credits to unlock an item: its own price if an admin set one, otherwise its category price. */
export function creditCost(settings: Settings, category: ArticleCategory, priceOverride?: number | null): number {
  if (priceOverride && priceOverride > 0) return priceOverride;
  return settings.categoryCredits[category] ?? 15;
}

/** The admin/API view of settings, in Naira. */
export function toAdminSettings(s: Settings): AdminSettings {
  return {
    creditValueNaira: naira(s.creditValueKobo),
    categoryCredits: s.categoryCredits,
    minWithdrawalNaira: naira(s.minWithdrawalKobo),
    withdrawalDay: s.withdrawalDay,
    referrerBonusCredits: s.referrerBonusCredits,
    referredWelcomeCredits: s.referredWelcomeCredits,
    requireArticleReview: s.requireArticleReview,
    earningsHoldDays: s.earningsHoldDays,
    autoPayoutsEnabled: s.autoPayoutsEnabled,
    refundRequestWindowDays: s.refundRequestWindowDays,
    lowBalanceThresholdCredits: s.lowBalanceThresholdCredits,
    promoCreditExpiryDays: s.promoCreditExpiryDays,
    promotionCpmNaira: naira(s.promotionCpmKobo),
    adCpmNaira: naira(s.adCpmKobo),
    campaignMinBudgetNaira: naira(s.campaignMinBudgetKobo),
    adFrequencyCap: s.adFrequencyCap,
    maxVideoMb: s.maxVideoMb,
    maxDocumentMb: s.maxDocumentMb,
    socialLinks: s.socialLinks,
    emailFooterAddress: s.emailFooterAddress,
  };
}
