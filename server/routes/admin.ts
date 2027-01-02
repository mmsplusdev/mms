import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { estimateReadTimeMinutes, nairaToKobo } from '../../src/lib/walletEngine.ts';
import { freeOpening, wholeStory } from '../../src/lib/text.ts';
import type {
  AdminArticleRow,
  AdminCommentRow,
  AdminOverviewData,
  AdminReport,
  AdminUserRow,
  ArticleCategory,
  AuditLogEntry,
  EditableStory,
  RefundRequestRecord,
  StaffRole,
  UserRole,
  UserStatus,
} from '../../src/types/mms.ts';
import { ARTICLE_CATEGORIES } from '../../src/types/mms.ts';
import type { AuthedRequest } from '../auth.ts';
import { checkPaystackKeys } from '../services/paystack.ts';
import { adminAreaGuard, hasPermission } from '../services/roles.ts';
import { publishMedia } from './media.ts';
import type { AppContext } from '../context.ts';
import { HttpError, clientIp, hashIp, naira, pagination, parse } from '../http.ts';
import { audit } from '../services/guards.ts';
import { sendReceipt, settlePayment, toPaymentDto } from '../services/payments.ts';
import { markPaidManually, payWithPaystack, rejectWithdrawal, toWithdrawalDto, WITHDRAWAL_SELECT } from '../services/payouts.ts';
import { announceStory, emailUser, lagosDate, loadStoryCard } from '../services/mailer.ts';
import { getSettings, setSetting, SOCIAL_KEYS, toAdminSettings } from '../services/settings.ts';
import { grantPromoCredits, refundUnlock, type PaymentRow } from '../services/wallet.ts';
import { toPackageDto, type PackageRow } from './public.ts';

interface UserListRow {
  user_id: string;
  name: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  referral_code: string;
  premium_until: string | null;
  purchased_credits: number;
  promo_credits: number;
  purchased_value_kobo: number | string;
  updated_at: string;
  staff_roles: StaffRole[];
}

const USER_LIST_SELECT = `SELECT u.id AS user_id, u.name, u.email, u.role, u.status, u.referral_code, u.premium_until,
         w.purchased_credits, w.promo_credits, w.purchased_value_kobo, w.updated_at,
         ARRAY(SELECT r.role FROM user_roles r WHERE r.user_id = u.id ORDER BY r.role) AS staff_roles
       FROM users u JOIN reader_wallets w ON w.user_id = u.id`;

function toUserListDto(w: UserListRow): AdminUserRow {
  const until = w.premium_until ? new Date(w.premium_until) : null;
  return {
    userId: w.user_id,
    name: w.name,
    email: w.email,
    role: w.role,
    status: w.status,
    referralCode: w.referral_code,
    purchasedCredits: w.purchased_credits,
    promoCredits: w.promo_credits,
    totalCredits: w.purchased_credits + w.promo_credits,
    unusedValueNaira: naira(Number(w.purchased_value_kobo)),
    updatedAt: w.updated_at,
    staffRoles: w.staff_roles ?? [],
    verifiedUntil: until && until.getTime() > Date.now() ? until.toISOString() : null,
  };
}

export function createAdminRouter(ctx: AppContext): Router {
  const router = Router();
  // Staff areas are checked by permission: editors moderate, finance handles money, super admins do everything.
  router.use('/admin', adminAreaGuard);

  const log = (req: AuthedRequest, action: string, targetType: string, targetId: string, details?: Record<string, unknown>) =>
    audit(ctx.db, {
      adminId: req.authUser!.id,
      action,
      targetType,
      targetId,
      details,
      ipHash: hashIp(clientIp(req), ctx.config.ipHashSalt),
    });

  router.get('/admin/overview', async (req: AuthedRequest, res) => {
    const settings = await getSettings(ctx.db);
    const credit = (await ctx.db.one<{ purchased: number; promo: number }>(
      `SELECT COALESCE(SUM(CASE WHEN credit_type = 'purchased' AND status = 'completed' THEN credits_added ELSE 0 END), 0)::bigint AS purchased,
              COALESCE(SUM(CASE WHEN credit_type = 'promotional' AND status = 'completed' THEN credits_added ELSE 0 END), 0)::bigint AS promo
       FROM credit_transactions`
    ))!;
    const consumed = (await ctx.db.one<{ n: number }>(
      "SELECT COALESCE(SUM(credits_charged), 0)::bigint AS n FROM article_unlocks WHERE status = 'unlocked'"
    ))!;
    // Unused purchased credits are a liability at the price readers paid, not today's rate.
    const walletAgg = (await ctx.db.one<{ unused: number; unused_value: number | string }>(
      "SELECT COALESCE(SUM(purchased_credits + promo_credits), 0)::bigint AS unused, COALESCE(SUM(purchased_value_kobo), 0)::bigint AS unused_value FROM reader_wallets WHERE user_id NOT IN (SELECT id FROM users WHERE status = 'deleted')"
    ))!;
    const rev = (await ctx.db.one<{ gross: number; platform: number; creator: number; bonus: number }>(
      // Reads paid with bonus credits: MMS PLUS pays the writer, so they add to what writers earn
      // but not to revenue, and the platform's share is net of that cost.
      `SELECT COALESCE(SUM(gross_kobo - promo_funded_kobo), 0)::bigint AS gross,
              COALESCE(SUM(platform_share_kobo - promo_funded_kobo), 0)::bigint AS platform,
              COALESCE(SUM(creator_share_kobo), 0)::bigint AS creator,
              COALESCE(SUM(promo_funded_kobo), 0)::bigint AS bonus
       FROM creator_earnings WHERE status = 'available'`
    ))!;
    const pay = (await ctx.db.one<{ failed: number; pending: number }>(
      `SELECT count(*) FILTER (WHERE status = 'failed')::int AS failed, count(*) FILTER (WHERE status = 'pending')::int AS pending
       FROM payment_transactions`
    ))!;
    const ref = (await ctx.db.one<{ total: number; rewarded: number }>(
      "SELECT count(*)::int AS total, count(*) FILTER (WHERE status = 'rewarded')::int AS rewarded FROM referrals"
    ))!;
    const queues = (await ctx.db.one<{ review: number; refunds: number; payouts: number }>(
      `SELECT (SELECT count(*)::int FROM articles WHERE status IN ('pending_review', 'in_review')) AS review,
              (SELECT count(*)::int FROM refund_requests WHERE status = 'open') AS refunds,
              (SELECT count(*)::int FROM creator_withdrawals WHERE status IN ('pending', 'scheduled_thursday', 'processing', 'failed')) AS payouts`
    ))!;

    const packages = await ctx.db.query<PackageRow>('SELECT * FROM credit_packages ORDER BY sort_order ASC, price_kobo ASC');
    const wallets = await ctx.db.query<UserListRow>(
      `${USER_LIST_SELECT} WHERE u.status <> 'deleted'
       ORDER BY (w.purchased_credits + w.promo_credits) DESC, u.created_at DESC LIMIT 300`
    );
    const payments = await ctx.db.query<PaymentRow & { user_name: string }>(
      `SELECT p.*, u.name AS user_name, pkg.name AS package_name FROM payment_transactions p
       JOIN users u ON u.id = p.user_id JOIN credit_packages pkg ON pkg.id = p.package_id
       ORDER BY p.created_at DESC LIMIT 60`
    );
    const unlocks = await ctx.db.query<{
      id: string;
      reading_tx_id: string;
      user_id: string;
      reader_name: string;
      reader_email: string;
      article_id: string;
      article_slug: string;
      article_title: string;
      category: ArticleCategory;
      author_name: string;
      credits_charged: number;
      purchased_credits_used: number;
      promo_credits_used: number;
      monetary_value_kobo: number;
      status: 'unlocked' | 'refunded';
      unlocked_at: string;
    }>(
      `SELECT unl.id, unl.reading_tx_id, unl.user_id, u.name AS reader_name, u.email AS reader_email, unl.article_id,
              a.slug AS article_slug, a.title AS article_title, a.category, a.author_name, unl.credits_charged,
              unl.purchased_credits_used, unl.promo_credits_used, unl.monetary_value_kobo, unl.status, unl.unlocked_at
       FROM article_unlocks unl JOIN users u ON u.id = unl.user_id JOIN articles a ON a.id = unl.article_id
       ORDER BY unl.unlocked_at DESC LIMIT 60`
    );
    const ledger = await ctx.db.query<{
      id: string;
      entry_ref: string;
      user_id: string;
      user_name: string;
      delta_purchased: number;
      delta_promo: number;
      balance_purchased_after: number;
      balance_promo_after: number;
      entry_type: AdminOverviewData['ledger'][number]['entryType'];
      reference_id: string;
      description: string;
      created_at: string;
    }>(
      `SELECT l.*, u.name AS user_name FROM credit_ledger l JOIN users u ON u.id = l.user_id
       ORDER BY l.created_at DESC LIMIT 80`
    );
    const alerts = await ctx.db.query<{
      id: string;
      user_id: string;
      user_name: string;
      alert_type: string;
      severity: 'low' | 'medium' | 'high';
      details: string;
      reference_id: string;
      status: 'open' | 'resolved';
      created_at: string;
    }>(
      `SELECT f.*, u.name AS user_name FROM fraud_alerts f JOIN users u ON u.id = f.user_id
       ORDER BY (f.status = 'open') DESC, f.created_at DESC LIMIT 60`
    );

    const opsQueues = (await ctx.db.one<{ reports: number; appeals: number; support: number; campaigns: number; advertisers: number; privacy: number; adRefunds: number }>(
      `SELECT (SELECT COUNT(*) FROM content_reports WHERE status = 'open')::int AS reports,
              (SELECT COUNT(*) FROM appeals WHERE status = 'open')::int AS appeals,
              (SELECT COUNT(*) FROM support_tickets WHERE status = 'open')::int AS support,
              (SELECT COUNT(*) FROM campaigns WHERE status = 'under_review')::int AS campaigns,
              (SELECT COUNT(*) FROM ad_accounts WHERE verification_status = 'pending')::int AS advertisers,
              (SELECT COUNT(*) FROM data_requests WHERE status = 'open' AND kind = 'deletion')::int AS privacy,
              (SELECT COUNT(*) FROM ad_refund_requests WHERE status = 'open')::int AS "adRefunds"`
    ))!;

    const paystackKeys = checkPaystackKeys(ctx.config.paystackSecretKey, ctx.config.paystackPublicKey);
    const data: AdminOverviewData = {
      settings: toAdminSettings(settings),
      integrations: {
        paystack: ctx.paystack.configured,
        paystackMode: paystackKeys.mode,
        paystackPopup: Boolean(paystackKeys.publicKey),
        paystackProblems: paystackKeys.problems,
        email: ctx.email.configured,
        uploads: Boolean(ctx.config.blobToken),
      },
      kpis: {
        totalCreditsPurchased: credit.purchased,
        totalPromoCreditsGranted: credit.promo,
        totalCreditsConsumed: consumed.n,
        totalUnusedCredits: walletAgg.unused,
        totalUnusedCreditValueNaira: naira(Number(walletAgg.unused_value)),
        totalUnlockedRevenueNaira: naira(rev.gross),
        platformCommissionNaira: naira(rev.platform),
        creatorEarningsNaira: naira(rev.creator),
        bonusReadsCostNaira: naira(rev.bonus),
        failedPaymentsCount: pay.failed,
        pendingPaymentsCount: pay.pending,
        totalReferrals: ref.total,
        rewardedReferrals: ref.rewarded,
        pendingReviewCount: queues.review,
        openRefundRequests: queues.refunds,
        payoutQueueCount: queues.payouts,
        openContentReports: opsQueues.reports,
        openAppeals: opsQueues.appeals,
        openSupportTickets: opsQueues.support,
        campaignsInReview: opsQueues.campaigns,
        advertisersPending: opsQueues.advertisers,
        openPrivacyRequests: opsQueues.privacy,
        adRefundRequests: opsQueues.adRefunds,
      },
      packages: packages.map(toPackageDto),
      wallets: wallets.map(toUserListDto),
      payments: payments.map(toPaymentDto),
      unlocks: unlocks.map((u) => ({
        id: u.id,
        readingTxId: u.reading_tx_id,
        userId: u.user_id,
        readerName: u.reader_name,
        readerEmail: u.reader_email,
        articleId: u.article_id,
        articleSlug: u.article_slug,
        articleTitle: u.article_title,
        category: u.category,
        authorName: u.author_name,
        creditsCharged: u.credits_charged,
        purchasedCreditsUsed: u.purchased_credits_used,
        promoCreditsUsed: u.promo_credits_used,
        monetaryValueNaira: naira(u.monetary_value_kobo),
        status: u.status,
        unlockedAt: u.unlocked_at,
      })),
      ledger: ledger.map((l) => ({
        id: l.id,
        entryRef: l.entry_ref,
        userId: l.user_id,
        userName: l.user_name,
        deltaPurchased: l.delta_purchased,
        deltaPromo: l.delta_promo,
        balancePurchasedAfter: l.balance_purchased_after,
        balancePromoAfter: l.balance_promo_after,
        entryType: l.entry_type,
        referenceId: l.reference_id,
        description: l.description,
        createdAt: l.created_at,
      })),
      fraudAlerts: alerts.map((f) => ({
        id: f.id,
        userId: f.user_id,
        userName: f.user_name,
        alertType: f.alert_type,
        severity: f.severity,
        details: f.details,
        referenceId: f.reference_id,
        status: f.status,
        createdAt: f.created_at,
      })),
    };
    // Editors and support staff see the work queues, not the money or the customer lists.
    if (!hasPermission(req, 'finance')) {
      for (const key of [
        'totalCreditsPurchased',
        'totalPromoCreditsGranted',
        'totalCreditsConsumed',
        'totalUnusedCredits',
        'totalUnusedCreditValueNaira',
        'totalUnlockedRevenueNaira',
        'platformCommissionNaira',
        'creatorEarningsNaira',
        'bonusReadsCostNaira',
        'failedPaymentsCount',
        'pendingPaymentsCount',
        'totalReferrals',
        'rewardedReferrals',
      ] as const)
        data.kpis[key] = 0;
      data.wallets = [];
      data.payments = [];
      data.unlocks = [];
      data.ledger = [];
      data.fraudAlerts = [];
    }
    res.json(data);
  });

  router.put('/admin/settings', async (req: AuthedRequest, res) => {
    const credits = z.coerce.number().int().min(0).max(500);
    const body = parse(
      z.object({
        creditValueNaira: z.coerce.number().min(1, 'Credit value must be at least ₦1.').max(1000, 'Credit value must be at most ₦1,000.').optional(),
        categoryCredits: z.record(z.string(), z.coerce.number().int().min(1).max(500)).optional(),
        referrerBonusCredits: credits.optional(),
        referredWelcomeCredits: credits.optional(),
        minWithdrawalNaira: z.coerce.number().min(100).max(10_000_000).optional(),
        requireArticleReview: z.boolean().optional(),
        earningsHoldDays: z.coerce.number().int().min(0).max(60).optional(),
        autoPayoutsEnabled: z.boolean().optional(),
        refundRequestWindowDays: z.coerce.number().int().min(1).max(90).optional(),
        lowBalanceThresholdCredits: z.coerce.number().int().min(0).max(1000).optional(),
        promoCreditExpiryDays: z.coerce.number().int().min(0).max(3650).optional(),
        promotionCpmNaira: z.coerce.number().min(10).max(1_000_000).optional(),
        adCpmNaira: z.coerce.number().min(10).max(1_000_000).optional(),
        campaignMinBudgetNaira: z.coerce.number().min(100).max(100_000_000).optional(),
        adFrequencyCap: z.coerce.number().int().min(1).max(50).optional(),
        maxVideoMb: z.coerce.number().int().min(5).max(5000).optional(),
        maxDocumentMb: z.coerce.number().int().min(1).max(500).optional(),
        socialLinks: z
          .object(Object.fromEntries(SOCIAL_KEYS.map((k) => [k, z.union([z.literal(''), z.url({ protocol: /^https$/, error: 'Social links must start with https://' }).max(300)]).optional()])))
          .optional(),
        emailFooterAddress: z.string().trim().max(160).optional(),
      }),
      req.body
    );
    const before = toAdminSettings(await getSettings(ctx.db));
    await ctx.db.tx(async (q) => {
      if (body.creditValueNaira !== undefined) await setSetting(q, 'credit_value_kobo', String(nairaToKobo(body.creditValueNaira)));
      if (body.referrerBonusCredits !== undefined) await setSetting(q, 'referral_referrer_bonus_credits', String(body.referrerBonusCredits));
      if (body.referredWelcomeCredits !== undefined) await setSetting(q, 'referral_referred_bonus_credits', String(body.referredWelcomeCredits));
      if (body.minWithdrawalNaira !== undefined) await setSetting(q, 'min_withdrawal_kobo', String(nairaToKobo(body.minWithdrawalNaira)));
      if (body.requireArticleReview !== undefined) await setSetting(q, 'require_article_review', String(body.requireArticleReview));
      if (body.earningsHoldDays !== undefined) await setSetting(q, 'earnings_hold_days', String(body.earningsHoldDays));
      if (body.autoPayoutsEnabled !== undefined) await setSetting(q, 'auto_payouts_enabled', String(body.autoPayoutsEnabled));
      if (body.refundRequestWindowDays !== undefined) await setSetting(q, 'refund_request_window_days', String(body.refundRequestWindowDays));
      if (body.lowBalanceThresholdCredits !== undefined) await setSetting(q, 'low_balance_threshold_credits', String(body.lowBalanceThresholdCredits));
      if (body.promoCreditExpiryDays !== undefined) await setSetting(q, 'promo_credit_expiry_days', String(body.promoCreditExpiryDays));
      if (body.promotionCpmNaira !== undefined) await setSetting(q, 'promotion_cpm_kobo', String(nairaToKobo(body.promotionCpmNaira)));
      if (body.adCpmNaira !== undefined) await setSetting(q, 'ad_cpm_kobo', String(nairaToKobo(body.adCpmNaira)));
      if (body.campaignMinBudgetNaira !== undefined) await setSetting(q, 'campaign_min_budget_kobo', String(nairaToKobo(body.campaignMinBudgetNaira)));
      if (body.adFrequencyCap !== undefined) await setSetting(q, 'ad_frequency_cap', String(body.adFrequencyCap));
      if (body.maxVideoMb !== undefined) await setSetting(q, 'max_video_mb', String(body.maxVideoMb));
      if (body.maxDocumentMb !== undefined) await setSetting(q, 'max_document_mb', String(body.maxDocumentMb));
      if (body.socialLinks) {
        const clean = Object.fromEntries(Object.entries(body.socialLinks).filter(([, v]) => typeof v === 'string' && v));
        await setSetting(q, 'social_links', JSON.stringify(clean));
      }
      if (body.emailFooterAddress !== undefined) await setSetting(q, 'email_footer_address', body.emailFooterAddress);
      if (body.categoryCredits) {
        const current = (await getSettings(q)).categoryCredits;
        for (const [cat, val] of Object.entries(body.categoryCredits)) {
          if (!ARTICLE_CATEGORIES.includes(cat as ArticleCategory)) throw new HttpError(400, `Unknown category "${cat}".`);
          current[cat as ArticleCategory] = val;
        }
        await setSetting(q, 'category_credits', JSON.stringify(current));
      }
    });
    const after = toAdminSettings(await getSettings(ctx.db));
    await log(req, 'settings.update', 'settings', 'platform', { before, after });
    res.json({ settings: after });
  });

  const packageBody = z.object({
    name: z.string().trim().min(2, 'Package name is required.').max(60),
    priceNaira: z.coerce.number().min(50, 'Price must be at least ₦50.').max(10_000_000),
    credits: z.coerce.number().int().min(1).max(1_000_000),
    bonusCredits: z.coerce.number().int().min(0).max(1_000_000).default(0),
    description: z.string().trim().max(300).default(''),
  });

  router.post('/admin/packages', async (req: AuthedRequest, res) => {
    const body = parse(packageBody, req.body);
    const id = `pkg-${crypto.randomBytes(5).toString('hex')}`;
    const slug = `${body.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${crypto.randomBytes(2).toString('hex')}`;
    await ctx.db.query(
      `INSERT INTO credit_packages (id, name, slug, price_kobo, credits, bonus_credits, description, is_active, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, true, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM credit_packages))`,
      [id, body.name, slug, nairaToKobo(body.priceNaira), body.credits, body.bonusCredits, body.description || 'Credit bundle.']
    );
    await log(req, 'package.create', 'credit_package', id, body);
    res.status(201).json({ id, slug });
  });

  router.put('/admin/packages/:id', async (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const body = parse(packageBody.partial().extend({ isActive: z.boolean().optional() }), req.body);
    const updated = await ctx.db.run(
      `UPDATE credit_packages SET name = COALESCE($1, name), price_kobo = COALESCE($2, price_kobo), credits = COALESCE($3, credits),
         bonus_credits = COALESCE($4, bonus_credits), description = COALESCE($5, description), is_active = COALESCE($6, is_active)
       WHERE id = $7`,
      [
        body.name ?? null,
        body.priceNaira !== undefined ? nairaToKobo(body.priceNaira) : null,
        body.credits ?? null,
        body.bonusCredits ?? null,
        body.description ?? null,
        body.isActive ?? null,
        id,
      ]
    );
    if (!updated) throw new HttpError(404, 'Credit package not found.');
    await log(req, 'package.update', 'credit_package', id, body);
    res.json({ ok: true });
  });

  router.post('/admin/bonus-credits', async (req: AuthedRequest, res) => {
    const body = parse(
      z.object({
        userId: z.string().min(1),
        credits: z.coerce.number().int().min(1, 'Enter at least 1 credit.').max(5000, 'At most 5,000 credits per grant.'),
        reason: z.string().trim().min(3, 'Give a reason for the grant.').max(200),
      }),
      req.body
    );
    const user = await ctx.db.one('SELECT id FROM users WHERE id = $1', [body.userId]);
    if (!user) throw new HttpError(404, 'User not found.');
    const result = await ctx.db.tx((q) => grantPromoCredits(q, body.userId, body.credits, `Promotional grant: ${body.reason}`));
    await log(req, 'credits.grant_promo', 'user', body.userId, { credits: body.credits, reason: body.reason, reference: result.reference });
    const expiryDays = (await getSettings(ctx.db)).promoCreditExpiryDays;
    await emailUser(ctx, body.userId, (u) => ({
      template: 'bonus_credits',
      name: u.name,
      credits: body.credits,
      reason: body.reason,
      expiresOn: expiryDays > 0 ? lagosDate(new Date(Date.now() + expiryDays * 86_400_000)) : null,
    }));
    res.json({ ok: true, ...result });
  });

  router.post('/admin/refunds', async (req: AuthedRequest, res) => {
    const body = parse(z.object({ readingTxId: z.string().min(1), reason: z.string().trim().max(300).default('') }), req.body);
    const result = await ctx.db.tx(async (q) => {
      const r = await refundUnlock(
        q,
        body.readingTxId,
        body.reason ? `Admin refund (${body.readingTxId}): ${body.reason}` : `Admin refund (${body.readingTxId})`
      );
      // Close any open request for the same unlock.
      await q.query(
        "UPDATE refund_requests SET status = 'approved', admin_note = $1, resolved_at = now(), resolved_by = $2 WHERE reading_tx_id = $3 AND status = 'open'",
        [body.reason || 'Refunded by admin', req.authUser!.id, body.readingTxId]
      );
      return r;
    });
    await log(req, 'unlock.refund', 'article_unlock', body.readingTxId, { reason: body.reason, credits: result.credits });
    res.json({ ok: true, restoredCredits: result.credits });
  });

  /**
   * Asks Paystack about one credit purchase now and credits the buyer if Paystack says it was paid.
   * Safe to press more than once: a payment is only ever credited once.
   */
  router.post('/admin/payments/:ref/check', async (req: AuthedRequest, res) => {
    const ref = String(req.params.ref).slice(0, 80);
    const result = await settlePayment(ctx, ref);
    await sendReceipt(ctx, result);
    await log(req, 'payment.check', 'payment', ref, { status: result.status, credited: result.newlyCredited });
    res.json({ status: result.status, credited: result.newlyCredited, message: result.message });
  });

  /** Finds any account by name, email or referral code, beyond the 300 the overview lists. */
  router.get('/admin/users', async (req, res) => {
    const q = String(req.query.q ?? '').trim().slice(0, 100);
    if (q.length < 2) return void res.json({ users: [] });
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const rows = await ctx.db.query<UserListRow>(
      `${USER_LIST_SELECT} WHERE u.status <> 'deleted' AND (u.name ILIKE $1 OR u.email ILIKE $1 OR u.referral_code ILIKE $1)
       ORDER BY u.created_at DESC LIMIT 50`,
      [like]
    );
    res.json({ users: rows.map(toUserListDto) });
  });

  router.patch('/admin/users/:id/status', async (req: AuthedRequest, res) => {
    const targetId = String(req.params.id);
    const { status } = parse(z.object({ status: z.enum(['active', 'suspended']) }), req.body);
    if (targetId === req.authUser!.id && status === 'suspended') throw new HttpError(400, 'You cannot suspend your own account.');
    // Suspending also signs the user out everywhere.
    const changed = await ctx.db.run(
      `UPDATE users SET status = $1, session_version = session_version + CASE WHEN $1 = 'suspended' THEN 1 ELSE 0 END WHERE id = $2`,
      [status, targetId]
    );
    if (!changed) throw new HttpError(404, 'User not found.');
    await log(req, status === 'suspended' ? 'user.suspend' : 'user.restore', 'user', targetId);
    await emailUser(ctx, targetId, (u) => ({ template: 'account_status', name: u.name, status }));
    res.json({ ok: true, status });
  });

  router.patch('/admin/users/:id/role', async (req: AuthedRequest, res) => {
    const targetId = String(req.params.id);
    const { role } = parse(z.object({ role: z.enum(['reader', 'creator', 'publisher']) }), req.body);
    if (targetId === req.authUser!.id) throw new HttpError(400, 'You cannot change your own role.');
    const target = await ctx.db.one<{ role: UserRole }>('SELECT role FROM users WHERE id = $1', [targetId]);
    if (!target) throw new HttpError(404, 'User not found.');
    if (target.role === 'admin') throw new HttpError(400, 'Admin accounts are managed with the admin:create script.');
    await ctx.db.query('UPDATE users SET role = $1 WHERE id = $2', [role, targetId]);
    await log(req, 'user.change_role', 'user', targetId, { from: target.role, to: role });
    if (target.role !== role) await emailUser(ctx, targetId, (u) => ({ template: 'role_changed', name: u.name, role }));
    res.json({ ok: true, role });
  });

  router.patch('/admin/fraud-alerts/:id', async (req: AuthedRequest, res) => {
    const { status } = parse(z.object({ status: z.enum(['open', 'resolved']) }), req.body);
    const changed = await ctx.db.run(
      `UPDATE fraud_alerts SET status = $1, resolved_at = CASE WHEN $1 = 'resolved' THEN now() ELSE NULL END,
         resolved_by = CASE WHEN $1 = 'resolved' THEN $2 ELSE NULL END WHERE id = $3`,
      [status, req.authUser!.id, String(req.params.id)]
    );
    if (!changed) throw new HttpError(404, 'Alert not found.');
    await log(req, `fraud_alert.${status}`, 'fraud_alert', String(req.params.id));
    res.json({ ok: true });
  });

  // Content moderation
  /** How many stories sit at each step of the editorial process, for the editorial desk. */
  router.get('/admin/articles/counts', async (_req, res) => {
    const rows = await ctx.db.query<{ status: string; n: number }>("SELECT status, count(*)::int AS n FROM articles WHERE status <> 'draft' GROUP BY status");
    res.json({ counts: Object.fromEntries(rows.map((r) => [r.status, r.n])) as Record<string, number> });
  });

  router.get('/admin/articles', async (req, res) => {
    const query = parse(
      pagination.extend({
        status: z
          .enum(['queue', 'draft', 'pending_review', 'in_review', 'approved', 'published', 'rejected', 'declined', 'archived', 'taken_down', 'all'])
          .default('queue'),
      }),
      req.query
    );
    const rows = await ctx.db.query<{
      id: string;
      slug: string;
      title: string;
      subtitle: string;
      category: ArticleCategory;
      author_id: string;
      author_name: string;
      status: AdminArticleRow['status'];
      review_note: string | null;
      is_featured: boolean;
      featured_rank: number;
      submitted_at: string | null;
      published_at: string | null;
      updated_at: string;
      reads: number;
      content_type: AdminArticleRow['contentType'];
      access_type: AdminArticleRow['accessType'];
      price_credits: number | null;
      takedown_reason: string | null;
      rights_declared_at: string | null;
      open_reports: number;
      summary: string;
      story_format: AdminArticleRow['storyFormat'];
      is_continuation: boolean;
      chapter_number: number | null;
      declarations_accepted_at: string | null;
      quality_check: AdminArticleRow['qualityCheck'];
      author_email: string;
      author_phone: string;
      author_full_name: string;
      author_premium: boolean;
      ai_assessment: AdminArticleRow['aiAssessment'];
    }>(
      `SELECT a.id, a.slug, a.title, a.subtitle, a.category, a.author_id, a.author_name, a.status, a.review_note,
              a.is_featured, a.featured_rank, a.submitted_at, a.published_at, a.updated_at,
              a.content_type, a.access_type, a.price_credits, a.takedown_reason, a.rights_declared_at,
              a.summary, a.story_format, a.is_continuation, a.chapter_number, a.declarations_accepted_at, a.quality_check,
              u.email AS author_email, u.phone AS author_phone, u.name AS author_full_name,
              COALESCE(u.premium_until > now(), false) AS author_premium, a.ai_assessment,
              (SELECT count(*)::int FROM content_reports r WHERE r.target_type = 'article' AND r.target_id = a.id AND r.status = 'open') AS open_reports,
              (SELECT count(*)::int FROM article_unlocks u WHERE u.article_id = a.id AND u.status = 'unlocked') AS reads
       FROM articles a JOIN users u ON u.id = a.author_id
       WHERE ($1 = 'all' AND a.status <> 'draft') OR ($1 = 'queue' AND a.status IN ('pending_review', 'in_review', 'approved')) OR a.status = $1
       ORDER BY CASE WHEN a.status IN ('pending_review', 'in_review', 'approved') THEN a.submitted_at END ASC NULLS LAST, a.updated_at DESC
       LIMIT $2 OFFSET $3`,
      [query.status, query.limit, query.offset]
    );
    const articles: AdminArticleRow[] = rows.map((a) => ({
      id: a.id,
      slug: a.slug,
      title: a.title,
      subtitle: a.subtitle,
      category: a.category,
      authorId: a.author_id,
      authorName: a.author_name,
      status: a.status,
      reviewNote: a.review_note,
      isFeatured: a.is_featured,
      featuredRank: a.featured_rank,
      submittedAt: a.submitted_at,
      publishedAt: a.published_at,
      updatedAt: a.updated_at,
      readsCount: a.reads,
      contentType: a.content_type,
      accessType: a.access_type,
      priceCredits: a.price_credits,
      takedownReason: a.takedown_reason,
      rightsDeclared: Boolean(a.rights_declared_at),
      openReports: a.open_reports,
      summary: a.summary,
      storyFormat: a.story_format,
      isContinuation: a.is_continuation,
      chapterNumber: a.chapter_number,
      declarationsAccepted: Boolean(a.declarations_accepted_at),
      qualityCheck: a.quality_check,
      authorEmail: a.author_email,
      authorPhone: a.author_phone,
      authorFullName: a.author_full_name,
      authorPremium: a.author_premium,
      aiAssessment: a.ai_assessment ?? null,
    }));
    res.json({ articles });
  });

  const loadArticleWithAuthor = async (id: string, req?: AuthedRequest) => {
    const a = await ctx.db.one<{ id: string; slug: string; title: string; status: string; author_id: string; author_email: string; author_name: string }>(
      `SELECT a.id, a.slug, a.title, a.status, a.author_id, u.email AS author_email, u.name AS author_name
       FROM articles a JOIN users u ON u.id = a.author_id WHERE a.id = $1`,
      [id]
    );
    if (!a) throw new HttpError(404, 'Article not found.');
    // An editor who also writes never reviews, edits or decides on their own story; another editor does.
    if (req && a.author_id === req.authUser!.id && !hasPermission(req, 'admin')) {
      throw new HttpError(403, 'This is your own story. Another editor needs to review it.');
    }
    return a;
  };

  /** The text an editor can change, with an older story's separate opening put back in front. */
  router.get('/admin/articles/:id/content', async (req: AuthedRequest, res) => {
    const a = await loadArticleWithAuthor(String(req.params.id), req);
    const row = (await ctx.db.one<{ title: string; subtitle: string; summary: string; preview_content: string; full_content: string; category: ArticleCategory }>(
      'SELECT title, subtitle, summary, preview_content, full_content, category FROM articles WHERE id = $1',
      [a.id]
    ))!;
    const story: EditableStory = { title: row.title, subtitle: row.subtitle, summary: row.summary, fullContent: wholeStory(row.preview_content, row.full_content), category: row.category };
    res.json({ story });
  });

  /**
   * Editors' changes to a submission (or a live story): headline, subtitle, summary, text and
   * section. The free opening paragraphs follow the text. Every change is in the audit log.
   */
  router.patch('/admin/articles/:id/content', async (req: AuthedRequest, res) => {
    const body = parse(
      z.object({
        title: z.string().trim().min(1, 'The story needs a headline.'),
        subtitle: z.string().trim().default(''),
        summary: z.string().trim().max(5000).default(''),
        fullContent: z.string().trim().min(1, 'The story needs its text.').max(200_000),
        category: z.enum(ARTICLE_CATEGORIES as [ArticleCategory, ...ArticleCategory[]]),
        note: z.string().trim().max(500).default(''),
      }),
      req.body
    );
    const a = await loadArticleWithAuthor(String(req.params.id), req);
    if (!['pending_review', 'in_review', 'approved', 'rejected', 'published'].includes(a.status)) {
      throw new HttpError(409, `This story is ${a.status.replace('_', ' ')} and cannot be edited here.`);
    }
    const before = (await ctx.db.one<{ title: string; subtitle: string; summary: string; preview_content: string; full_content: string; category: string }>(
      'SELECT title, subtitle, summary, preview_content, full_content, category FROM articles WHERE id = $1',
      [a.id]
    ))!;
    const changed = [
      before.title !== body.title && 'headline',
      before.subtitle !== body.subtitle && 'subtitle',
      before.summary !== body.summary && 'summary',
      wholeStory(before.preview_content, before.full_content) !== body.fullContent && 'story text',
      before.category !== body.category && 'section',
    ].filter(Boolean) as string[];
    if (!changed.length) {
      res.json({ ok: true, changed });
      return;
    }
    await ctx.db.query(
      `UPDATE articles SET title = $1, subtitle = $2, summary = $3, full_content = $4, preview_content = $5, category = $6,
         read_time_minutes = $7, updated_at = now() WHERE id = $8`,
      [body.title, body.subtitle, body.summary, body.fullContent, freeOpening(body.fullContent), body.category, estimateReadTimeMinutes(body.fullContent), a.id]
    );
    await log(req, 'article.edit', 'article', a.id, { title: body.title, changed, note: body.note || undefined });
    res.json({ ok: true, changed });
  });

  /** Submitted → Under review: an editor has picked the story up. The writer sees the change in the studio. */
  router.post('/admin/articles/:id/start-review', async (req: AuthedRequest, res) => {
    const a = await loadArticleWithAuthor(String(req.params.id), req);
    if (a.status !== 'pending_review') throw new HttpError(409, 'Only submitted stories can be picked up for review.');
    await ctx.db.query("UPDATE articles SET status = 'in_review', reviewed_by = $1, updated_at = now() WHERE id = $2", [req.authUser!.id, a.id]);
    await log(req, 'article.start_review', 'article', a.id, { title: a.title });
    res.json({ ok: true, status: 'in_review' });
  });

  /** Approve and publish now (the default), or approve and leave publishing for later. */
  router.post('/admin/articles/:id/approve', async (req: AuthedRequest, res) => {
    const { publish } = parse(z.object({ publish: z.boolean().default(true) }), req.body ?? {});
    const a = await loadArticleWithAuthor(String(req.params.id), req);
    if (!['pending_review', 'in_review', 'approved', 'rejected'].includes(a.status)) throw new HttpError(409, `This article is ${a.status.replace('_', ' ')}.`);
    if (!publish) {
      if (a.status === 'approved') throw new HttpError(409, 'This story is already approved.');
      await ctx.db.query(
        "UPDATE articles SET status = 'approved', review_note = NULL, reviewed_at = now(), reviewed_by = $1, updated_at = now() WHERE id = $2",
        [req.authUser!.id, a.id]
      );
      await log(req, 'article.approve', 'article', a.id, { title: a.title, publish: false });
      res.json({ ok: true, status: 'approved' });
      return;
    }
    const wasPublishedBefore = Boolean((await ctx.db.one<{ p: string | null }>('SELECT published_at AS p FROM articles WHERE id = $1', [a.id]))?.p);
    await ctx.db.query(
      `UPDATE articles SET status = 'published', review_note = NULL, reviewed_at = now(), reviewed_by = $1,
         published_at = COALESCE(published_at, now()), updated_at = now() WHERE id = $2`,
      [req.authUser!.id, a.id]
    );
    await log(req, 'article.approve', 'article', a.id, { title: a.title });
    await publishMedia(ctx.db, a.id);
    if (!wasPublishedBefore) await announceStory(ctx, a.id);
    const story = await loadStoryCard(ctx, a.id);
    await ctx.email.send(a.author_email, {
      template: 'article_approved',
      name: a.author_name,
      title: a.title,
      link: `/articles/${a.slug}`,
      category: story?.category,
      excerpt: story?.subtitle,
      coverUrl: story?.coverUrl,
      price: story && !story.free ? story.price : undefined,
    });
    res.json({ ok: true, status: 'published' });
  });

  /** Revision required: back to the writer with a note. They can edit and resubmit. */
  router.post('/admin/articles/:id/reject', async (req: AuthedRequest, res) => {
    const { note } = parse(z.object({ note: z.string().trim().min(5, 'Tell the author what to change.').max(1000) }), req.body);
    const a = await loadArticleWithAuthor(String(req.params.id), req);
    if (!['pending_review', 'in_review', 'approved'].includes(a.status)) throw new HttpError(409, 'Only stories with the editors can be sent back.');
    await ctx.db.query(
      "UPDATE articles SET status = 'rejected', review_note = $1, reviewed_at = now(), reviewed_by = $2, updated_at = now() WHERE id = $3",
      [note, req.authUser!.id, a.id]
    );
    await log(req, 'article.reject', 'article', a.id, { title: a.title, note });
    await ctx.email.send(a.author_email, {
      template: 'article_rejected',
      name: a.author_name,
      title: a.title,
      note,
      link: `${ctx.config.appUrl}/studio/articles/${a.id}/edit`,
    });
    res.json({ ok: true, status: 'rejected' });
  });

  /** Rejected: the editors will not publish it. Final, but the writer can appeal. */
  router.post('/admin/articles/:id/decline', async (req: AuthedRequest, res) => {
    const { note } = parse(z.object({ note: z.string().trim().min(5, 'Tell the author why.').max(1000) }), req.body);
    const a = await loadArticleWithAuthor(String(req.params.id), req);
    if (!['pending_review', 'in_review', 'approved', 'rejected'].includes(a.status)) throw new HttpError(409, 'Only stories with the editors can be rejected.');
    await ctx.db.query(
      "UPDATE articles SET status = 'declined', review_note = $1, reviewed_at = now(), reviewed_by = $2, updated_at = now() WHERE id = $3",
      [note, req.authUser!.id, a.id]
    );
    await log(req, 'article.decline', 'article', a.id, { title: a.title, note });
    await ctx.email.send(a.author_email, { template: 'article_declined', name: a.author_name, title: a.title, note, link: `${ctx.config.appUrl}/studio?tab=stories` });
    res.json({ ok: true, status: 'declined' });
  });

  router.post('/admin/articles/:id/archive', async (req: AuthedRequest, res) => {
    const { reason } = parse(z.object({ reason: z.string().trim().max(500).default('') }), req.body);
    const a = await loadArticleWithAuthor(String(req.params.id));
    await ctx.db.query("UPDATE articles SET status = 'archived', review_note = NULLIF($1, ''), updated_at = now() WHERE id = $2", [
      reason,
      a.id,
    ]);
    await log(req, 'article.archive', 'article', a.id, { title: a.title, reason });
    res.json({ ok: true, status: 'archived' });
  });

  router.post('/admin/articles/:id/restore', async (req: AuthedRequest, res) => {
    const a = await loadArticleWithAuthor(String(req.params.id));
    if (a.status !== 'archived') throw new HttpError(409, 'Only archived articles can be restored.');
    await ctx.db.query(
      "UPDATE articles SET status = 'published', published_at = COALESCE(published_at, now()), updated_at = now() WHERE id = $1",
      [a.id]
    );
    await log(req, 'article.restore', 'article', a.id, { title: a.title });
    res.json({ ok: true, status: 'published' });
  });

  router.patch('/admin/articles/:id/feature', async (req: AuthedRequest, res) => {
    const body = parse(z.object({ isFeatured: z.boolean(), featuredRank: z.coerce.number().int().min(1).max(99).default(10) }), req.body);
    const changed = await ctx.db.run('UPDATE articles SET is_featured = $1, featured_rank = $2 WHERE id = $3', [
      body.isFeatured,
      body.featuredRank,
      String(req.params.id),
    ]);
    if (!changed) throw new HttpError(404, 'Article not found.');
    await log(req, body.isFeatured ? 'article.feature' : 'article.unfeature', 'article', String(req.params.id), body);
    res.json({ ok: true });
  });

  registerAdminQueues(router, ctx, log);
  return router;
}

type LogFn = (req: AuthedRequest, action: string, targetType: string, targetId: string, details?: Record<string, unknown>) => Promise<void>;

/** Payout queue, refund requests, comments, audit log, reports and CSV exports. */
function registerAdminQueues(router: Router, ctx: AppContext, log: LogFn) {
  router.get('/admin/withdrawals', async (req, res) => {
    const query = parse(
      pagination.extend({ status: z.enum(['open', 'scheduled_thursday', 'pending', 'processing', 'paid', 'rejected', 'failed', 'all']).default('open') }),
      req.query
    );
    const filter =
      query.status === 'open'
        ? "w.status IN ('scheduled_thursday', 'pending', 'processing', 'failed')"
        : query.status === 'all'
          ? 'true'
          : 'w.status = $3';
    const params: unknown[] = [query.limit, query.offset];
    if (!['open', 'all'].includes(query.status)) params.push(query.status);
    const rows = await ctx.db.query(`${WITHDRAWAL_SELECT} WHERE ${filter} ORDER BY w.requested_at ASC LIMIT $1 OFFSET $2`, params);
    res.json({ withdrawals: rows.map((w) => toWithdrawalDto(w as never)), paystackEnabled: ctx.paystack.configured });
  });

  router.post('/admin/withdrawals/:id/pay', async (req: AuthedRequest, res) => {
    const withdrawal = await payWithPaystack(ctx, String(req.params.id), req.authUser!.id);
    await log(req, 'withdrawal.pay_paystack', 'withdrawal', withdrawal.id, { ref: withdrawal.withdrawalRef, amountNaira: withdrawal.amountNaira });
    res.json({ withdrawal });
  });

  router.post('/admin/withdrawals/:id/mark-paid', async (req: AuthedRequest, res) => {
    const { note } = parse(z.object({ note: z.string().trim().min(3, 'Add the bank transfer reference.').max(300) }), req.body);
    await markPaidManually(ctx, String(req.params.id), req.authUser!.id, note);
    await log(req, 'withdrawal.mark_paid', 'withdrawal', String(req.params.id), { note });
    res.json({ ok: true });
  });

  router.post('/admin/withdrawals/:id/reject', async (req: AuthedRequest, res) => {
    const { reason } = parse(z.object({ reason: z.string().trim().min(5, 'Explain why the payout is rejected.').max(500) }), req.body);
    await rejectWithdrawal(ctx, String(req.params.id), req.authUser!.id, reason);
    await log(req, 'withdrawal.reject', 'withdrawal', String(req.params.id), { reason });
    res.json({ ok: true });
  });

  router.get('/admin/refund-requests', async (req, res) => {
    const query = parse(pagination.extend({ status: z.enum(['open', 'approved', 'rejected', 'all']).default('open') }), req.query);
    const rows = await ctx.db.query<{
      id: string;
      reading_tx_id: string;
      user_id: string;
      user_name: string;
      user_email: string;
      article_id: string;
      article_title: string;
      credits_charged: number;
      reason: string;
      status: RefundRequestRecord['status'];
      admin_note: string | null;
      created_at: string;
      resolved_at: string | null;
    }>(
      `SELECT rr.id, rr.reading_tx_id, rr.user_id, u.name AS user_name, u.email AS user_email, rr.article_id,
              a.title AS article_title, un.credits_charged, rr.reason, rr.status, rr.admin_note, rr.created_at, rr.resolved_at
       FROM refund_requests rr
       JOIN users u ON u.id = rr.user_id JOIN articles a ON a.id = rr.article_id JOIN article_unlocks un ON un.id = rr.unlock_id
       WHERE $1 = 'all' OR rr.status = $1
       ORDER BY rr.created_at ASC LIMIT $2 OFFSET $3`,
      [query.status, query.limit, query.offset]
    );
    const requests: RefundRequestRecord[] = rows.map((r) => ({
      id: r.id,
      readingTxId: r.reading_tx_id,
      userId: r.user_id,
      userName: r.user_name,
      userEmail: r.user_email,
      articleId: r.article_id,
      articleTitle: r.article_title,
      creditsCharged: r.credits_charged,
      reason: r.reason,
      status: r.status,
      adminNote: r.admin_note,
      createdAt: r.created_at,
      resolvedAt: r.resolved_at,
    }));
    res.json({ requests });
  });

  const resolveRefundRequest = async (req: AuthedRequest, approve: boolean) => {
    const { note } = parse(z.object({ note: z.string().trim().max(500).default('') }), req.body);
    const id = String(req.params.id);
    const outcome = await ctx.db.tx(async (q) => {
      const rr = await q.one<{ id: string; reading_tx_id: string; user_id: string; article_id: string; status: string }>(
        'SELECT * FROM refund_requests WHERE id = $1 FOR UPDATE',
        [id]
      );
      if (!rr) throw new HttpError(404, 'Refund request not found.');
      if (rr.status !== 'open') throw new HttpError(409, 'This request has already been resolved.');
      let credits = 0;
      if (approve) {
        credits = (await refundUnlock(q, rr.reading_tx_id, `Refund approved (${rr.reading_tx_id})${note ? `: ${note}` : ''}`)).credits;
      }
      await q.query('UPDATE refund_requests SET status = $1, admin_note = NULLIF($2, \'\'), resolved_at = now(), resolved_by = $3 WHERE id = $4', [
        approve ? 'approved' : 'rejected',
        note,
        req.authUser!.id,
        id,
      ]);
      return { rr, credits };
    });
    await log(req, approve ? 'refund_request.approve' : 'refund_request.reject', 'refund_request', id, {
      readingTxId: outcome.rr.reading_tx_id,
      note,
      credits: outcome.credits,
    });
    const info = await ctx.db.one<{ name: string; email: string; title: string }>(
      'SELECT u.name, u.email, a.title FROM users u, articles a WHERE u.id = $1 AND a.id = $2',
      [outcome.rr.user_id, outcome.rr.article_id]
    );
    if (info) {
      await ctx.email.send(info.email, {
        template: 'refund_resolved',
        name: info.name,
        title: info.title,
        approved: approve,
        credits: outcome.credits,
        note: note || null,
      });
    }
    return outcome.credits;
  };

  router.post('/admin/refund-requests/:id/approve', async (req: AuthedRequest, res) => {
    const credits = await resolveRefundRequest(req, true);
    res.json({ ok: true, restoredCredits: credits });
  });

  router.post('/admin/refund-requests/:id/reject', async (req: AuthedRequest, res) => {
    await resolveRefundRequest(req, false);
    res.json({ ok: true });
  });

  router.get('/admin/comments', async (req, res) => {
    const query = parse(pagination.extend({ status: z.enum(['visible', 'hidden', 'all']).default('all') }), req.query);
    const rows = await ctx.db.query<{
      id: string;
      article_id: string;
      article_title: string;
      user_id: string;
      user_name: string;
      body: string;
      status: 'visible' | 'hidden';
      created_at: string;
    }>(
      `SELECT c.id, c.article_id, a.title AS article_title, c.user_id, u.name AS user_name, c.body, c.status, c.created_at
       FROM comments c JOIN users u ON u.id = c.user_id JOIN articles a ON a.id = c.article_id
       WHERE $1 = 'all' OR c.status = $1 ORDER BY c.created_at DESC LIMIT $2 OFFSET $3`,
      [query.status, query.limit, query.offset]
    );
    const comments: AdminCommentRow[] = rows.map((c) => ({
      id: c.id,
      articleId: c.article_id,
      articleTitle: c.article_title,
      userId: c.user_id,
      userName: c.user_name,
      body: c.body,
      status: c.status,
      createdAt: c.created_at,
    }));
    res.json({ comments });
  });

  router.patch('/admin/comments/:id', async (req: AuthedRequest, res) => {
    const { status } = parse(z.object({ status: z.enum(['visible', 'hidden']) }), req.body);
    const changed = await ctx.db.run('UPDATE comments SET status = $1, updated_at = now() WHERE id = $2', [status, String(req.params.id)]);
    if (!changed) throw new HttpError(404, 'Comment not found.');
    await log(req, status === 'hidden' ? 'comment.hide' : 'comment.show', 'comment', String(req.params.id));
    res.json({ ok: true });
  });

  router.get('/admin/audit-log', async (req, res) => {
    const query = parse(pagination, req.query);
    const rows = await ctx.db.query<{
      id: string;
      admin_id: string;
      admin_name: string;
      action: string;
      target_type: string;
      target_id: string;
      details: Record<string, unknown>;
      created_at: string;
    }>(
      `SELECT l.id, l.admin_id, u.name AS admin_name, l.action, l.target_type, l.target_id, l.details, l.created_at
       FROM admin_audit_log l JOIN users u ON u.id = l.admin_id ORDER BY l.created_at DESC LIMIT $1 OFFSET $2`,
      [query.limit, query.offset]
    );
    const entries: AuditLogEntry[] = rows.map((r) => ({
      id: r.id,
      adminId: r.admin_id,
      adminName: r.admin_name,
      action: r.action,
      targetType: r.target_type,
      targetId: r.target_id,
      details: r.details,
      createdAt: r.created_at,
    }));
    res.json({ entries });
  });

  const range = z.object({
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD dates.').optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD dates.').optional(),
  });
  const resolveRange = (input: { from?: string; to?: string }) => {
    const to = input.to ?? new Date().toISOString().slice(0, 10);
    const from = input.from ?? new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10);
    if (from > to) throw new HttpError(400, 'The start date must be before the end date.');
    // Inclusive range in Lagos days.
    return { from, to, fromTs: `${from}T00:00:00+01:00`, toTs: `${to}T23:59:59.999+01:00` };
  };

  router.get('/admin/reports', async (req, res) => {
    const r = resolveRange(parse(range, req.query));
    const p = [r.fromTs, r.toTs];
    const totals = (await ctx.db.one<{
      payments: number;
      payments_count: number;
      unlocks: number;
      gross: number;
      creator: number;
      platform: number;
      paid_out: number;
      new_users: number;
    }>(
      `SELECT
         (SELECT COALESCE(SUM(amount_kobo), 0)::bigint FROM payment_transactions WHERE status = 'verified' AND verified_at BETWEEN $1 AND $2) AS payments,
         (SELECT count(*)::int FROM payment_transactions WHERE status = 'verified' AND verified_at BETWEEN $1 AND $2) AS payments_count,
         (SELECT count(*)::int FROM article_unlocks WHERE status = 'unlocked' AND unlocked_at BETWEEN $1 AND $2) AS unlocks,
         (SELECT COALESCE(SUM(gross_kobo - promo_funded_kobo), 0)::bigint FROM creator_earnings WHERE status = 'available' AND created_at BETWEEN $1 AND $2) AS gross,
         (SELECT COALESCE(SUM(creator_share_kobo), 0)::bigint FROM creator_earnings WHERE status = 'available' AND created_at BETWEEN $1 AND $2) AS creator,
         (SELECT COALESCE(SUM(platform_share_kobo - promo_funded_kobo), 0)::bigint FROM creator_earnings WHERE status = 'available' AND created_at BETWEEN $1 AND $2) AS platform,
         (SELECT COALESCE(SUM(amount_kobo), 0)::bigint FROM creator_withdrawals WHERE status = 'paid' AND processed_at BETWEEN $1 AND $2) AS paid_out,
         (SELECT count(*)::int FROM users WHERE created_at BETWEEN $1 AND $2) AS new_users`,
      p
    ))!;
    const daily = await ctx.db.query<{ day: string; payments: number; unlocks: number; gross: number; platform: number }>(
      `WITH days AS (
         SELECT generate_series($1::timestamptz AT TIME ZONE 'Africa/Lagos', $2::timestamptz AT TIME ZONE 'Africa/Lagos', interval '1 day')::date AS day
       )
       SELECT to_char(d.day, 'YYYY-MM-DD') AS day,
         (SELECT COALESCE(SUM(amount_kobo), 0)::bigint FROM payment_transactions WHERE status = 'verified' AND (verified_at AT TIME ZONE 'Africa/Lagos')::date = d.day) AS payments,
         (SELECT count(*)::int FROM article_unlocks WHERE status = 'unlocked' AND (unlocked_at AT TIME ZONE 'Africa/Lagos')::date = d.day) AS unlocks,
         (SELECT COALESCE(SUM(gross_kobo - promo_funded_kobo), 0)::bigint FROM creator_earnings WHERE status = 'available' AND (created_at AT TIME ZONE 'Africa/Lagos')::date = d.day) AS gross,
         (SELECT COALESCE(SUM(platform_share_kobo - promo_funded_kobo), 0)::bigint FROM creator_earnings WHERE status = 'available' AND (created_at AT TIME ZONE 'Africa/Lagos')::date = d.day) AS platform
       FROM days d ORDER BY d.day`,
      p
    );
    const topArticles = await ctx.db.query<{ id: string; title: string; author_name: string; reads: number; gross: number }>(
      `SELECT a.id, a.title, a.author_name, count(*)::int AS reads, COALESCE(SUM(e.gross_kobo), 0)::bigint AS gross
       FROM article_unlocks u JOIN articles a ON a.id = u.article_id
       LEFT JOIN creator_earnings e ON e.reading_tx_id = u.reading_tx_id AND e.status = 'available'
       WHERE u.status = 'unlocked' AND u.unlocked_at BETWEEN $1 AND $2
       GROUP BY a.id ORDER BY reads DESC, gross DESC LIMIT 10`,
      p
    );
    const topCreators = await ctx.db.query<{ id: string; name: string; reads: number; creator: number }>(
      `SELECT u.id, u.name, count(*)::int AS reads, COALESCE(SUM(e.creator_share_kobo), 0)::bigint AS creator
       FROM creator_earnings e JOIN users u ON u.id = e.creator_id
       WHERE e.status = 'available' AND e.created_at BETWEEN $1 AND $2
       GROUP BY u.id ORDER BY creator DESC LIMIT 10`,
      p
    );
    const report: AdminReport = {
      from: r.from,
      to: r.to,
      totals: {
        paymentsNaira: naira(totals.payments),
        paymentsCount: totals.payments_count,
        unlocksCount: totals.unlocks,
        grossReadsNaira: naira(totals.gross),
        creatorShareNaira: naira(totals.creator),
        platformShareNaira: naira(totals.platform),
        paidOutNaira: naira(totals.paid_out),
        newUsers: totals.new_users,
      },
      daily: daily.map((d) => ({
        date: d.day,
        paymentsNaira: naira(d.payments),
        unlocks: d.unlocks,
        grossReadsNaira: naira(d.gross),
        platformShareNaira: naira(d.platform),
      })),
      topArticles: topArticles.map((a) => ({ id: a.id, title: a.title, authorName: a.author_name, reads: a.reads, grossNaira: naira(a.gross) })),
      topCreators: topCreators.map((c) => ({ id: c.id, name: c.name, reads: c.reads, creatorShareNaira: naira(c.creator) })),
    };
    res.json(report);
  });

  /** CSV exports for accounting. Money columns are in Naira. */
  const EXPORTS: Record<string, { sql: string; dateColumn: string }> = {
    payments: {
      sql: `SELECT p.transaction_ref, p.created_at, p.verified_at, u.email, pkg.name AS package, p.amount_kobo / 100.0 AS amount_naira,
                   p.credits_to_grant, p.bonus_credits_to_grant, p.payment_method, p.gateway_channel, p.status, p.gateway_reference, p.failure_reason
            FROM payment_transactions p JOIN users u ON u.id = p.user_id JOIN credit_packages pkg ON pkg.id = p.package_id`,
      dateColumn: 'p.created_at',
    },
    unlocks: {
      sql: `SELECT un.reading_tx_id, un.unlocked_at, u.email AS reader_email, a.title, a.author_name, un.credits_charged,
                   un.purchased_credits_used, un.promo_credits_used, un.monetary_value_kobo / 100.0 AS value_naira, un.status
            FROM article_unlocks un JOIN users u ON u.id = un.user_id JOIN articles a ON a.id = un.article_id`,
      dateColumn: 'un.unlocked_at',
    },
    earnings: {
      sql: `SELECT e.earning_ref, e.reading_tx_id, e.created_at, u.name AS creator, u.email AS creator_email, a.title,
                   e.gross_kobo / 100.0 AS gross_naira, e.creator_share_kobo / 100.0 AS creator_naira, e.platform_share_kobo / 100.0 AS platform_naira, e.status
            FROM creator_earnings e JOIN users u ON u.id = e.creator_id JOIN articles a ON a.id = e.article_id`,
      dateColumn: 'e.created_at',
    },
    withdrawals: {
      sql: `SELECT w.withdrawal_ref, w.requested_at, w.processed_at, u.name AS creator, u.email AS creator_email, w.amount_kobo / 100.0 AS amount_naira,
                   w.bank_name, w.account_number, w.account_name, w.account_verified, w.status, w.payout_method, w.provider_reference, w.admin_note, w.failure_reason
            FROM creator_withdrawals w JOIN users u ON u.id = w.creator_id`,
      dateColumn: 'w.requested_at',
    },
    ledger: {
      sql: `SELECT l.entry_ref, l.created_at, u.email, l.entry_type, l.delta_purchased, l.delta_promo, l.balance_purchased_after,
                   l.balance_promo_after, l.reference_id, l.description
            FROM credit_ledger l JOIN users u ON u.id = l.user_id`,
      dateColumn: 'l.created_at',
    },
    users: {
      sql: `SELECT u.id, u.name, u.email, u.role, u.status, u.email_verified_at IS NOT NULL AS email_verified, u.referral_code, u.created_at,
                   w.purchased_credits, w.promo_credits
            FROM users u LEFT JOIN reader_wallets w ON w.user_id = u.id`,
      dateColumn: 'u.created_at',
    },
  };

  router.get('/admin/exports/:type', async (req: AuthedRequest, res) => {
    const type = String(req.params.type).replace(/\.csv$/, '');
    const def = EXPORTS[type];
    if (!def) throw new HttpError(404, 'Unknown export.');
    const r = resolveRange(parse(range, req.query));
    const rows = await ctx.db.query<Record<string, unknown>>(
      `${def.sql} WHERE ${def.dateColumn} BETWEEN $1 AND $2 ORDER BY ${def.dateColumn} DESC LIMIT 50000`,
      [r.fromTs, r.toTs]
    );
    await log(req, 'export.download', 'export', type, { from: r.from, to: r.to, rows: rows.length });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="mmsplus-${type}-${r.from}-to-${r.to}.csv"`);
    res.send(toCsv(rows));
  });
}

export function toCsv(rows: Array<Record<string, unknown>>): string {
  if (rows.length === 0) return '';
  const headers = Object.keys(rows[0]);
  const cell = (v: unknown) => {
    if (v === null || v === undefined) return '';
    let s = typeof v === 'object' ? JSON.stringify(v) : String(v);
    // Stop spreadsheet apps from treating cell text as a formula.
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.join(','), ...rows.map((row) => headers.map((h) => cell(row[h])).join(','))].join('\r\n');
}
