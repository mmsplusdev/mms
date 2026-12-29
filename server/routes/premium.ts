import { Router } from 'express';
import { z } from 'zod';
import type { AdminPremiumData, Receipt } from '../../src/types/mms.ts';
import { type AuthedRequest, requireAuth } from '../auth.ts';
import type { AppContext } from '../context.ts';
import { HttpError, clientIp, hashIp, makeId, makeRef, naira, parse } from '../http.ts';
import { audit, rateLimit } from '../services/guards.ts';
import { emailUser, lagosDate } from '../services/mailer.ts';
import { notify } from '../services/notify.ts';
import { extendPremium, formatMoney, isActive, premiumPlan, premiumPrice, premiumView, type PremiumPaymentRow, reconcilePremiumPayments, settlePremiumPayment, toPremiumPaymentDto } from '../services/premium.ts';
import { OFFICIAL_DOMAIN } from '../../src/lib/walletEngine.ts';
import { checkPaystackKeys } from '../services/paystack.ts';
import { adminAreaGuard, hasPermission, requirePermission } from '../services/roles.ts';
import { getSettings } from '../services/settings.ts';

/** Premium (verified badge and AI Editor), receipts for paid things, and the staff view of members. */
export function createPremiumRouter(ctx: AppContext): Router {
  const router = Router();

  router.get('/premium', requireAuth, async (req: AuthedRequest, res) => {
    await reconcilePremiumPayments(ctx, { userId: req.authUser!.id, limit: 3 });
    res.json(await premiumView(ctx, req.authUser!.id));
  });

  router.post('/premium/checkout', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.authUser!;
    if (!user.emailVerified) throw new HttpError(403, 'Please verify your email address first.', { emailUnverified: true });
    if (!ctx.paystack.configured) throw new HttpError(503, 'Card and bank payments are not switched on yet. Please try again later.');
    const settings = await getSettings(ctx.db);
    const body = parse(z.object({ months: z.coerce.number().int(), currency: z.enum(['NGN', 'USD']).default('NGN') }), req.body);
    if (body.months < settings.premiumMinMonths) throw new HttpError(400, `The shortest plan is ${settings.premiumMinMonths} months.`);
    if (body.months > settings.premiumMaxMonths) throw new HttpError(400, `The longest plan is ${settings.premiumMaxMonths} months.`);
    if (body.currency === 'USD' && !settings.premiumUsdEnabled) throw new HttpError(400, 'Payment in dollars is not available yet. Pay in naira instead.');
    await rateLimit(ctx.db, `premium-pay:${user.id}`, 10, 10 * 60);
    const amount = premiumPrice(settings, body.months, body.currency);
    const id = makeId('ppy');
    const ref = makeRef('MMS-PRM');
    await ctx.db.query('INSERT INTO premium_payments (id, payment_ref, user_id, months, currency, amount_minor) VALUES ($1, $2, $3, $4, $5, $6)', [
      id,
      ref,
      user.id,
      body.months,
      body.currency,
      amount,
    ]);
    try {
      const init = await ctx.paystack.initializeTransaction({
        email: user.email,
        amountKobo: amount,
        currency: body.currency,
        reference: ref,
        callbackUrl: `${ctx.config.appUrl}/premium/payment-callback`,
        channels: body.currency === 'USD' ? ['card'] : ['card', 'bank_transfer', 'bank', 'ussd'],
        metadata: { userId: user.id, purpose: 'premium', months: body.months },
      });
      await ctx.db.query('UPDATE premium_payments SET authorization_url = $1 WHERE id = $2', [init.authorizationUrl, id]);
      res.status(201).json({ reference: ref, authorizationUrl: init.authorizationUrl, accessCode: init.accessCode, amount: amount / 100, currency: body.currency });
    } catch (err) {
      await ctx.db.query("UPDATE premium_payments SET status = 'failed', failure_reason = $1 WHERE id = $2", [err instanceof Error ? err.message.slice(0, 300) : 'Could not start payment', id]);
      throw err;
    }
  });

  router.post('/premium/verify', requireAuth, async (req: AuthedRequest, res) => {
    const { reference } = parse(z.object({ reference: z.string().min(6).max(80) }), req.body);
    await rateLimit(ctx.db, `premium-verify:${req.authUser!.id}`, 30, 10 * 60);
    const result = await settlePremiumPayment(ctx, reference, req.authUser!.id);
    res.status(result.status === 'verified' ? 200 : result.status === 'pending' ? 202 : 402).json(result);
  });

  /** A printable receipt for a confirmed advertising or Premium payment. */
  router.get('/receipts/:ref', requireAuth, async (req: AuthedRequest, res) => {
    const ref = String(req.params.ref);
    const user = req.authUser!;
    const finance = hasPermission(req, 'finance');
    const premium = await ctx.db.one<PremiumPaymentRow & { name: string; email: string }>(
      'SELECT p.*, u.name, u.email FROM premium_payments p JOIN users u ON u.id = p.user_id WHERE p.payment_ref = $1',
      [ref]
    );
    let receipt: Receipt | null = null;
    if (premium && (premium.user_id === user.id || finance) && premium.status === 'verified') {
      const amount = formatMoney(Number(premium.amount_minor), premium.currency);
      receipt = {
        ref,
        kind: 'premium',
        title: 'MMS PLUS Premium',
        payerName: premium.name,
        payerEmail: premium.email,
        lines: [
          {
            label: `Premium membership, ${premium.months} month${premium.months === 1 ? '' : 's'}${premium.source === 'admin_grant' ? ' (complimentary)' : ''}`,
            amount,
          },
        ],
        total: amount,
        currency: premium.currency,
        channel: premium.source === 'admin_grant' ? 'Added by MMS PLUS' : premium.gateway_channel,
        paidAt: premium.verified_at ?? premium.created_at,
        details: [
          ['Covers', premium.period_start && premium.period_end ? `${lagosDate(premium.period_start)} to ${lagosDate(premium.period_end)}` : '—'],
          ['Includes', 'Verified badge and the AI Editor'],
        ],
      };
    }
    if (!receipt) {
      const ad = await ctx.db.one<{
        payment_ref: string;
        user_id: string;
        account_id: string;
        amount_kobo: number | string;
        status: string;
        gateway_channel: string | null;
        verified_at: string | null;
        created_at: string;
        campaign_name: string | null;
        kind: string;
        business_name: string;
        address: string;
        registration_number: string;
        name: string;
        email: string;
      }>(
        `SELECT p.*, c.name AS campaign_name, a.kind, a.business_name, a.address, a.registration_number, u.name, u.email
         FROM campaign_payments p JOIN ad_accounts a ON a.id = p.account_id JOIN users u ON u.id = p.user_id
         LEFT JOIN campaigns c ON c.id = p.campaign_id WHERE p.payment_ref = $1`,
        [ref]
      );
      const member = ad ? await ctx.db.one('SELECT 1 FROM ad_account_members WHERE account_id = $1 AND user_id = $2', [ad.account_id, user.id]) : null;
      if (ad && ad.status === 'verified' && (ad.user_id === user.id || member || finance)) {
        const amount = `₦${naira(Number(ad.amount_kobo)).toLocaleString('en-NG', { minimumFractionDigits: 2 })}`;
        const business = ad.kind === 'business';
        receipt = {
          ref,
          kind: 'advertising',
          title: business ? 'MMS PLUS advertising' : 'MMS PLUS story promotion',
          payerName: business ? ad.business_name : ad.name,
          payerEmail: ad.email,
          lines: [{ label: ad.campaign_name ? `Campaign budget: ${ad.campaign_name}` : 'Prepaid ad balance top-up', amount }],
          total: amount,
          currency: 'NGN',
          channel: ad.gateway_channel,
          paidAt: ad.verified_at ?? ad.created_at,
          details: [
            ...(business ? ([['Paid by', ad.name]] as Array<[string, string]>) : []),
            ...(business && ad.registration_number ? ([['Registration', ad.registration_number]] as Array<[string, string]>) : []),
            ...(business && ad.address ? ([['Address', ad.address]] as Array<[string, string]>) : []),
            ['Use', 'Prepaid: charged only for valid impressions. Unspent budget returns to the balance.'],
          ],
        };
      }
    }
    if (!receipt) throw new HttpError(404, 'Receipt not found.');
    res.json({ receipt });
  });

  // ------------------------------------------------------------ staff
  router.use('/admin', adminAreaGuard);

  router.get('/admin/premium', async (req, res) => {
    // Anything still waiting is checked with Paystack first, so staff never confirm payments by hand.
    await reconcilePremiumPayments(ctx, { limit: 5 });
    const hooks = (await ctx.db.one<{ last: string | null; week: number }>(
      "SELECT max(received_at) AS last, count(*) FILTER (WHERE received_at > now() - interval '7 days')::int AS week FROM webhook_events WHERE provider = 'paystack'"
    ))!;
    const rejected = await ctx.db.one<{ value: string }>("SELECT value FROM admin_settings WHERE key = 'paystack_webhook_bad_signature_at'");
    const settings = await getSettings(ctx.db);
    const totals = (await ctx.db.one<{
      active: number;
      soon: number;
      ngn: number | string;
      usd: number | string;
      ngn30: number | string;
      usd30: number | string;
    }>(
      `SELECT
         (SELECT count(*)::int FROM users WHERE premium_until > now()) AS active,
         (SELECT count(*)::int FROM users WHERE premium_until > now() AND premium_until < now() + interval '7 days') AS soon,
         COALESCE(SUM(amount_minor) FILTER (WHERE currency = 'NGN'), 0) AS ngn,
         COALESCE(SUM(amount_minor) FILTER (WHERE currency = 'USD'), 0) AS usd,
         COALESCE(SUM(amount_minor) FILTER (WHERE currency = 'NGN' AND verified_at > now() - interval '30 days'), 0) AS ngn30,
         COALESCE(SUM(amount_minor) FILTER (WHERE currency = 'USD' AND verified_at > now() - interval '30 days'), 0) AS usd30
       FROM premium_payments WHERE status = 'verified' AND source = 'paystack'`
    ))!;
    const members = await ctx.db.query<{ id: string; name: string; email: string; role: AdminPremiumData['members'][number]['role']; premium_until: string; since: string | null }>(
      `SELECT u.id, u.name, u.email, u.role, u.premium_until,
         (SELECT min(period_start) FROM premium_payments p WHERE p.user_id = u.id AND p.status = 'verified') AS since
       FROM users u WHERE u.premium_until > now() ORDER BY u.premium_until ASC LIMIT 300`
    );
    const payments = await ctx.db.query<PremiumPaymentRow & { user_name: string; user_email: string }>(
      `SELECT p.*, u.name AS user_name, u.email AS user_email FROM premium_payments p JOIN users u ON u.id = p.user_id
       WHERE p.status <> 'abandoned' ORDER BY p.created_at DESC LIMIT 100`
    );
    const data: AdminPremiumData = {
      plan: premiumPlan(settings),
      totals: {
        active: totals.active,
        expiringSoon: totals.soon,
        revenueNaira: Number(totals.ngn) / 100,
        revenueUsd: Number(totals.usd) / 100,
        last30Naira: Number(totals.ngn30) / 100,
        last30Usd: Number(totals.usd30) / 100,
      },
      members: members.map((m) => ({ userId: m.id, name: m.name, email: m.email, role: m.role, until: new Date(m.premium_until).toISOString(), since: m.since })),
      payments: payments.map((p) => ({
        ...toPremiumPaymentDto(p),
        userName: p.user_name,
        userEmail: p.user_email,
        failureReason: p.failure_reason ?? null,
        paystackStatus: p.gateway_status ?? null,
        paystackMessage: p.gateway_message ?? null,
        checkedAt: p.checked_at ? new Date(p.checked_at).toISOString() : null,
      })),
      webhook: {
        // The www address: the bare domain redirects, and Paystack does not follow redirects.
        url: `${ctx.config.isProduction ? OFFICIAL_DOMAIN : `${req.protocol}://${req.get('host')}`}/api/webhooks/paystack`,
        lastReceivedAt: hooks.last ? new Date(hooks.last).toISOString() : null,
        receivedThisWeek: hooks.week,
        lastRejectedAt: rejected?.value ?? null,
      },
      paystackMode: ctx.paystack.configured ? checkPaystackKeys(ctx.config.paystackSecretKey, ctx.config.paystackPublicKey).mode : null,
    };
    res.json(data);
  });

  const log = (req: AuthedRequest, action: string, targetId: string, details: Record<string, unknown>) =>
    audit(ctx.db, { adminId: req.authUser!.id, action, targetType: 'user', targetId, details, ipHash: hashIp(clientIp(req), ctx.config.ipHashSalt) });

  /** Asks Paystack about one payment now and applies the answer: confirms it if Paystack says it was paid. */
  router.post('/admin/premium/payments/:ref/check', requirePermission('finance'), async (req: AuthedRequest, res) => {
    const ref = String(req.params.ref);
    const row = await ctx.db.one<{ source: string }>('SELECT source FROM premium_payments WHERE payment_ref = $1', [ref]);
    if (!row) throw new HttpError(404, 'Payment not found.');
    if (row.source !== 'paystack') throw new HttpError(400, 'This was given by an admin; there is nothing to check with Paystack.');
    const result = await settlePremiumPayment(ctx, ref);
    const after = (await ctx.db.one<{ gateway_status: string | null; gateway_message: string | null }>(
      'SELECT gateway_status, gateway_message FROM premium_payments WHERE payment_ref = $1',
      [ref]
    ))!;
    await log(req, 'premium.check', ref, { status: result.status, paystack: after.gateway_status });
    res.json({ ...result, paystackStatus: after.gateway_status, paystackMessage: after.gateway_message });
  });

  /**
   * Verifies someone, or adds months to their verification: complimentary Premium for partners,
   * staff writers, notable voices or a goodwill fix. Months go on top of any time they have left.
   */
  router.post('/admin/premium/grant', requirePermission('admin'), async (req: AuthedRequest, res) => {
    const body = parse(
      z
        .object({
          userId: z.string().max(80).optional(),
          email: z.email('Enter the member’s email address.').toLowerCase().optional(),
          months: z.coerce.number().int().min(1, 'Add at least one month.').max(24, 'Add at most 24 months at a time.'),
          note: z.string().trim().min(5, 'Record why (at least 5 characters).').max(300),
        })
        .refine((b) => b.userId || b.email, 'Choose who to verify.'),
      req.body
    );
    const u = body.userId
      ? await ctx.db.one<{ id: string; name: string; premium_until: string | null }>("SELECT id, name, premium_until FROM users WHERE id = $1 AND status = 'active'", [body.userId])
      : await ctx.db.one<{ id: string; name: string; premium_until: string | null }>("SELECT id, name, premium_until FROM users WHERE email = $1 AND status = 'active'", [body.email]);
    if (!u) throw new HttpError(404, body.userId ? 'That account is not active.' : 'No active MMS PLUS account uses that email.');
    const extended = isActive(u.premium_until);
    const ref = makeRef('MMS-PRM');
    const period = await ctx.db.tx(async (q) => {
      const p = await extendPremium(q, u.id, body.months);
      await q.query(
        `INSERT INTO premium_payments (id, payment_ref, user_id, months, currency, amount_minor, source, status, note, granted_by, period_start, period_end, verified_at)
         VALUES ($1, $2, $3, $4, 'NGN', 0, 'admin_grant', 'verified', $5, $6, $7, $8, now())`,
        [makeId('ppy'), ref, u.id, body.months, body.note, req.authUser!.id, p.start, p.end]
      );
      return p;
    });
    await log(req, extended ? 'premium.extend' : 'premium.grant', u.id, { months: body.months, note: body.note, until: period.end });
    const until = lagosDate(new Date(period.end));
    const months = `${body.months} month${body.months === 1 ? '' : 's'}`;
    await notify(ctx.db, u.id, 'premium', {
      title: extended ? `${months} added to your verification` : 'You are now verified on MMS PLUS',
      body: `MMS PLUS added ${months} of Premium. Your verified badge and the AI Editor run until ${until}.`,
      link: '/premium',
    });
    await emailUser(ctx, u.id, (x) => ({
      template: 'premium_receipt',
      name: x.name,
      months: body.months,
      amount: 'Complimentary',
      reference: ref,
      until,
      date: lagosDate(new Date()),
      complimentary: true,
    }));
    res.status(201).json({ ok: true, until: period.end, extended });
  });

  router.post('/admin/premium/revoke', requirePermission('admin'), async (req: AuthedRequest, res) => {
    const body = parse(z.object({ userId: z.string().max(80), note: z.string().trim().min(5, 'Record why (at least 5 characters).').max(300) }), req.body);
    const u = await ctx.db.one<{ id: string; premium_until: string | null }>('SELECT id, premium_until FROM users WHERE id = $1', [body.userId]);
    if (!u?.premium_until || new Date(u.premium_until) <= new Date()) throw new HttpError(409, 'This account does not have active Premium.');
    await ctx.db.query('UPDATE users SET premium_until = now() WHERE id = $1', [u.id]);
    await notify(ctx.db, u.id, 'premium', { title: 'Your Premium was ended', body: body.note, link: '/premium' });
    await log(req, 'premium.revoke', u.id, { note: body.note, was: u.premium_until });
    res.json({ ok: true });
  });

  return router;
}
