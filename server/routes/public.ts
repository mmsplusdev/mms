import { Router } from 'express';
import { OFFICIAL_DOMAIN, buildReferralUrl, normalizeReferralCode } from '../../src/lib/walletEngine.ts';
import type { CreditPackage, ReferralDashboardData, UserRole } from '../../src/types/mms.ts';
import { type AuthedRequest, requireAuth } from '../auth.ts';
import type { AppContext } from '../context.ts';
import { HttpError, naira } from '../http.ts';
import { checkPaystackKeys } from '../services/paystack.ts';
import { getSettings } from '../services/settings.ts';
import { privateStoreMode } from '../services/media.ts';
import { aiAvailable } from '../services/ai.ts';
import { premiumPlan } from '../services/premium.ts';

export interface PackageRow {
  id: string;
  name: string;
  slug: string;
  price_kobo: number;
  credits: number;
  bonus_credits: number;
  description: string;
  is_active: boolean;
  sort_order: number;
}

export function toPackageDto(r: PackageRow): CreditPackage {
  return {
    id: r.id,
    name: r.name,
    slug: r.slug,
    priceNaira: naira(r.price_kobo),
    credits: r.credits,
    bonusCredits: r.bonus_credits,
    description: r.description,
    isActive: r.is_active,
    sortOrder: r.sort_order,
  };
}

export function createPublicRouter(ctx: AppContext): Router {
  const router = Router();

  router.get('/health', async (_req, res) => {
    try {
      await ctx.db.one('SELECT 1');
      res.json({ ok: true, database: 'up' });
    } catch (err) {
      console.error('[health] database check failed', err);
      res.status(503).json({ ok: false, database: 'down' });
    }
  });

  router.get('/settings/public', async (_req, res) => {
    const s = await getSettings(ctx.db);
    res.json({
      creditValueNaira: naira(s.creditValueKobo),
      categoryCredits: s.categoryCredits,
      minWithdrawalNaira: naira(s.minWithdrawalKobo),
      withdrawalDay: s.withdrawalDay,
      referrerBonusCredits: s.referrerBonusCredits,
      referredWelcomeCredits: s.referredWelcomeCredits,
      earningsHoldDays: s.earningsHoldDays,
      refundRequestWindowDays: s.refundRequestWindowDays,
      lowBalanceThresholdCredits: s.lowBalanceThresholdCredits,
      promoCreditExpiryDays: s.promoCreditExpiryDays,
      promotionCpmNaira: naira(s.promotionCpmKobo),
      adCpmNaira: naira(s.adCpmKobo),
      campaignMinBudgetNaira: naira(s.campaignMinBudgetKobo),
      adFrequencyCap: s.adFrequencyCap,
      maxVideoMb: s.maxVideoMb,
      maxDocumentMb: s.maxDocumentMb,
      privateMediaEnabled: privateStoreMode(ctx) !== null,
      privateUploadPresigned: privateStoreMode(ctx) === 'oidc',
      paymentsEnabled: ctx.paystack.configured,
      // The popup needs the public key; without one, checkout opens on Paystack's own page.
      paystackPublicKey: ctx.paystack.configured ? checkPaystackKeys(ctx.config.paystackSecretKey, ctx.config.paystackPublicKey).publicKey : null,
      paymentsTestMode: ctx.paystack.configured && checkPaystackKeys(ctx.config.paystackSecretKey, ctx.config.paystackPublicKey).mode === 'test',
      uploadsEnabled: Boolean(ctx.config.blobToken),
      premiumPlan: premiumPlan(s),
      aiEditorAvailable: await aiAvailable(ctx),
    });
  });

  router.get('/packages', async (_req, res) => {
    const rows = await ctx.db.query<PackageRow>(
      'SELECT * FROM credit_packages WHERE is_active = true ORDER BY sort_order ASC, price_kobo ASC'
    );
    res.json({ packages: rows.map(toPackageDto) });
  });

  router.get('/referrals/resolve/:code', async (req, res) => {
    const code = normalizeReferralCode(String(req.params.code ?? ''));
    if (!code) throw new HttpError(400, 'Referral code is required.');
    const referrer = await ctx.db.one<{ name: string; referral_code: string }>(
      "SELECT name, referral_code FROM users WHERE referral_code = $1 AND status = 'active'",
      [code]
    );
    if (!referrer) throw new HttpError(404, 'That referral code was not recognised.');
    const s = await getSettings(ctx.db);
    res.json({
      valid: true,
      referralCode: referrer.referral_code,
      referrerName: referrer.name,
      referrerBonusCredits: s.referrerBonusCredits,
      referredWelcomeCredits: s.referredWelcomeCredits,
      officialDomain: OFFICIAL_DOMAIN,
    });
  });

  router.get('/referrals/me', requireAuth, async (req: AuthedRequest, res) => {
    const userId = req.authUser!.id;
    const s = await getSettings(ctx.db);
    const me = (await ctx.db.one<{ referral_code: string }>('SELECT referral_code FROM users WHERE id = $1', [userId]))!;
    const rows = await ctx.db.query<{
      id: string;
      referral_ref: string;
      referred_user_id: string;
      referred_user_name: string;
      referred_user_role: UserRole;
      referral_code: string;
      referrer_bonus_credits: number;
      referred_bonus_credits: number;
      status: 'pending_purchase' | 'rewarded';
      created_at: string;
      rewarded_at: string | null;
    }>(
      `SELECT r.id, r.referral_ref, r.referred_user_id, u.name AS referred_user_name, u.role AS referred_user_role,
              r.referral_code, r.referrer_bonus_credits, r.referred_bonus_credits, r.status, r.created_at, r.rewarded_at
       FROM referrals r JOIN users u ON u.id = r.referred_user_id
       WHERE r.referrer_user_id = $1 ORDER BY r.created_at DESC`,
      [userId]
    );
    const data: ReferralDashboardData = {
      referralCode: me.referral_code,
      referralLink: buildReferralUrl(me.referral_code, ctx.config.appUrl),
      officialDomain: OFFICIAL_DOMAIN,
      referrerBonusCredits: s.referrerBonusCredits,
      referredWelcomeCredits: s.referredWelcomeCredits,
      stats: {
        totalInvited: rows.length,
        rewardedCount: rows.filter((r) => r.status === 'rewarded').length,
        pendingCount: rows.filter((r) => r.status === 'pending_purchase').length,
        totalCreditsEarned: rows.reduce((sum, r) => sum + r.referrer_bonus_credits, 0),
      },
      referrals: rows.map((r) => ({
        id: r.id,
        referralRef: r.referral_ref,
        referredUserId: r.referred_user_id,
        // Only first names are shown to the referrer.
        referredUserName: r.referred_user_name.split(' ')[0],
        referredUserRole: r.referred_user_role,
        referralCode: r.referral_code,
        referrerBonusCredits: r.referrer_bonus_credits,
        referredBonusCredits: r.referred_bonus_credits,
        status: r.status,
        createdAt: r.created_at,
        rewardedAt: r.rewarded_at,
      })),
    };
    res.json(data);
  });

  return router;
}
