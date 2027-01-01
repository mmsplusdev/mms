import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import type { ArticleCategory } from '../../src/types/mms.ts';
import { type AuthedRequest, requireAuth } from '../auth.ts';
import type { AppContext } from '../context.ts';
import { HttpError, naira, parse, sha256 } from '../http.ts';
import { rateLimit, recordFraudSignals } from '../services/guards.ts';
import { initiatePurchase, reconcileCreditPayments, sendReceipt, settlePayment, toPaymentDto } from '../services/payments.ts';
import { settleTransfer } from '../services/payouts.ts';
import { settlePremiumPayment } from '../services/premium.ts';
import { settleCampaignPayment } from './campaigns.ts';
import { setSetting } from '../services/settings.ts';
import { getWalletSummary, type PaymentRow, transferCredits } from '../services/wallet.ts';
import { emailUser } from '../services/mailer.ts';

export function createPaymentsRouter(ctx: AppContext): Router {
  const router = Router();

  router.post('/payments/initiate', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.authUser!;
    await rateLimit(ctx.db, `pay-init:${user.id}`, 10, 10 * 60);
    const body = parse(z.object({ packageId: z.string().min(1).max(80), paymentMethod: z.string().max(40).default('any') }), req.body);
    const result = await initiatePurchase(ctx, user, body.packageId, body.paymentMethod);
    res.status(201).json(result);
  });

  /** Called by the browser after Paystack redirects back. The server asks Paystack itself; the browser's word is never trusted. */
  router.post('/payments/verify', requireAuth, async (req: AuthedRequest, res) => {
    const { reference } = parse(z.object({ reference: z.string().min(6).max(80) }), req.body);
    await rateLimit(ctx.db, `pay-verify:${req.authUser!.id}`, 30, 10 * 60);
    const result = await settlePayment(ctx, reference, req.authUser!.role === 'admin' ? undefined : req.authUser!.id);
    await sendReceipt(ctx, result);
    const httpStatus = result.status === 'verified' ? 200 : result.status === 'pending' ? 202 : 402;
    res.status(httpStatus).json({
      status: result.status,
      alreadyVerified: result.alreadyVerified,
      message: result.message,
      referralRewarded: result.referralRewarded,
      wallet: result.wallet,
      payment: result.payment,
      ...(httpStatus === 402 ? { error: result.message } : {}),
    });
  });

  router.get('/reader/dashboard', requireAuth, async (req: AuthedRequest, res) => {
    const userId = req.authUser!.id;
    // A purchase nobody confirmed yet is asked about again before the wallet is shown.
    const recheck = reconcileCreditPayments(ctx, { userId, limit: 3 }).catch(() => undefined);
    ctx.background(recheck);
    await Promise.race([recheck, new Promise((resolve) => setTimeout(resolve, 4000))]);
    const wallet = await getWalletSummary(ctx.db, userId);
    const purchases = await ctx.db.query<{
      id: string;
      transaction_ref: string;
      user_id: string;
      package_id: string | null;
      package_name: string | null;
      payment_tx_id: string | null;
      payment_method: string | null;
      credits_added: number;
      amount_kobo: number;
      credit_type: 'purchased' | 'promotional' | 'refund';
      status: 'completed' | 'refunded';
      created_at: string;
    }>(
      `SELECT ct.id, ct.transaction_ref, ct.user_id, ct.package_id, pkg.name AS package_name, ct.payment_tx_id,
              pt.payment_method, ct.credits_added, ct.amount_kobo, ct.credit_type, ct.status, ct.created_at
       FROM credit_transactions ct
       LEFT JOIN credit_packages pkg ON pkg.id = ct.package_id
       LEFT JOIN payment_transactions pt ON pt.id = ct.payment_tx_id
       WHERE ct.user_id = $1 ORDER BY ct.created_at DESC LIMIT 200`,
      [userId]
    );
    const payments = await ctx.db.query<PaymentRow>(
      `SELECT p.*, pkg.name AS package_name FROM payment_transactions p JOIN credit_packages pkg ON pkg.id = p.package_id
       WHERE p.user_id = $1 ORDER BY p.created_at DESC LIMIT 200`,
      [userId]
    );
    const unlocks = await ctx.db.query<{
      id: string;
      reading_tx_id: string;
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
      `SELECT u.id, u.reading_tx_id, u.article_id, a.slug AS article_slug, a.title AS article_title, a.category, a.author_name,
              u.credits_charged, u.purchased_credits_used, u.promo_credits_used, u.monetary_value_kobo, u.status, u.unlocked_at
       FROM article_unlocks u JOIN articles a ON a.id = u.article_id
       WHERE u.user_id = $1 ORDER BY u.unlocked_at DESC LIMIT 500`,
      [userId]
    );
    const ledger = await ctx.db.query<{
      id: string;
      entry_ref: string;
      user_id: string;
      delta_purchased: number;
      delta_promo: number;
      balance_purchased_after: number;
      balance_promo_after: number;
      entry_type: 'purchase' | 'promo_grant' | 'article_unlock' | 'refund_restore' | 'admin_adjustment';
      reference_id: string;
      description: string;
      created_at: string;
    }>('SELECT * FROM credit_ledger WHERE user_id = $1 ORDER BY created_at DESC LIMIT 500', [userId]);

    res.json({
      wallet,
      purchases: purchases.map((p) => ({
        id: p.id,
        transactionRef: p.transaction_ref,
        userId: p.user_id,
        packageId: p.package_id,
        packageName: p.package_name ?? undefined,
        paymentTxId: p.payment_tx_id,
        paymentMethod: p.payment_method ?? undefined,
        creditsAdded: p.credits_added,
        amountNaira: naira(p.amount_kobo),
        creditType: p.credit_type,
        status: p.status,
        createdAt: p.created_at,
      })),
      paymentHistory: payments.map(toPaymentDto),
      unlocks: unlocks.map((u) => ({
        id: u.id,
        readingTxId: u.reading_tx_id,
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
        deltaPurchased: l.delta_purchased,
        deltaPromo: l.delta_promo,
        balancePurchasedAfter: l.balance_purchased_after,
        balancePromoAfter: l.balance_promo_after,
        entryType: l.entry_type,
        referenceId: l.reference_id,
        description: l.description,
        createdAt: l.created_at,
      })),
    });
  });

  // ------------------------------------------------------------ sending credits to a friend
  /** "Amaka Nwosu" becomes "Amaka N.": enough to recognise a friend, not a full name to a stranger. */
  const shortName = (name: string) => {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1]![0]!.toUpperCase()}.` : (parts[0] ?? 'A reader');
  };
  const findRecipient = async (senderId: string, email: string) => {
    const r = await ctx.db.one<{ id: string; name: string; status: string }>('SELECT id, name, status FROM users WHERE email = $1', [email.trim().toLowerCase()]);
    if (r?.id === senderId) throw new HttpError(400, 'That is your own email address. Enter your friend’s email.');
    if (!r || r.status !== 'active') {
      throw new HttpError(404, 'We could not find an MMS PLUS account with that email address. Check it, or ask your friend to sign up first.');
    }
    return r;
  };
  const transferInput = z.object({
    email: z.email('Enter your friend’s email address.').max(200),
    credits: z.coerce.number().int('Send a whole number of credits.').min(1, 'Send at least 1 credit.').max(100_000, 'That is more than one transfer can carry.'),
  });

  /** Step one: who the credits would go to, so the sender can check the name before anything moves. */
  router.post('/wallet/transfers/check', requireAuth, async (req: AuthedRequest, res) => {
    const me = req.authUser!;
    const body = parse(transferInput, req.body);
    await rateLimit(ctx.db, `transfer-check:${me.id}`, 30, 60 * 60);
    const r = await findRecipient(me.id, body.email);
    const wallet = await getWalletSummary(ctx.db, me.id);
    if (wallet.purchasedCredits < body.credits) {
      throw new HttpError(
        400,
        wallet.purchasedCredits === 0
          ? 'You have no paid credits to send. Bonus credits cannot be sent; buy credits first.'
          : `You can send up to ${wallet.purchasedCredits} paid ${wallet.purchasedCredits === 1 ? 'credit' : 'credits'}. Bonus credits cannot be sent.`
      );
    }
    res.json({ recipient: { name: shortName(r.name) }, credits: body.credits, sendable: wallet.purchasedCredits });
  });

  /** Step two: send. The browser's key makes a retry safe; the same key never sends twice. */
  router.post('/wallet/transfers', requireAuth, async (req: AuthedRequest, res) => {
    const me = req.authUser!;
    if (!me.emailVerified) throw new HttpError(403, 'Confirm your email address before sending credits.', { emailUnverified: true });
    const body = parse(
      transferInput.extend({
        note: z.string().trim().max(200, 'Keep the message under 200 characters.').default(''),
        idempotencyKey: z.string().min(8).max(80),
      }),
      req.body
    );
    await rateLimit(ctx.db, `transfer:${me.id}`, 10, 60 * 60);
    const recent = await ctx.db.one<{ n: number }>(
      "SELECT count(*)::int AS n FROM credit_transfers WHERE sender_id = $1 AND created_at > now() - interval '24 hours' AND idempotency_key <> $2",
      [me.id, body.idempotencyKey]
    );
    if ((recent?.n ?? 0) >= 20) throw new HttpError(429, 'You have made 20 transfers in the last 24 hours. You can send more tomorrow.');
    const r = await findRecipient(me.id, body.email);
    const result = await transferCredits(ctx.db, {
      senderId: me.id,
      recipientId: r.id,
      credits: body.credits,
      note: body.note,
      idempotencyKey: body.idempotencyKey,
      senderName: shortName(me.name),
      recipientName: shortName(r.name),
    });
    if (!result.repeated) {
      const balance = (await getWalletSummary(ctx.db, r.id)).totalCredits;
      ctx.background(
        emailUser(ctx, r.id, (u) => ({
          template: 'credits_received',
          name: u.name,
          fromName: me.name,
          credits: result.credits,
          note: body.note || null,
          reference: result.reference,
          balance,
        }))
      );
    }
    res.status(result.repeated ? 200 : 201).json({
      transfer: { reference: result.reference, credits: result.credits, recipientName: shortName(r.name), createdAt: result.createdAt, repeated: result.repeated },
      wallet: await getWalletSummary(ctx.db, me.id),
    });
  });

  return router;
}

/**
 * Paystack webhook. Mounted with a raw body parser so the signature can be checked
 * against the exact bytes Paystack sent. Every event is re-verified with the API.
 */
export function paystackWebhookHandler(ctx: AppContext) {
  return async (req: Request, res: Response) => {
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
    const signature = req.headers['x-paystack-signature'];
    if (!ctx.paystack.verifyWebhookSignature(raw, typeof signature === 'string' ? signature : undefined)) {
      // Record the attempt against the account named in the payload, if any.
      try {
        const parsed = JSON.parse(raw.toString('utf8')) as { event?: unknown; data?: { reference?: string } };
        const ref = parsed.data?.reference;
        const payment = ref
          ? await ctx.db.one<{ user_id: string }>('SELECT user_id FROM payment_transactions WHERE transaction_ref = $1', [ref])
          : undefined;
        if (payment) await recordFraudSignals(ctx.db, payment.user_id, ref!, { invalidWebhookSignature: true });
        // Staff see when a payment notice was turned away (a Test-mode webhook against Live keys,
        // or a key that does not match). Only something shaped like a Paystack event counts.
        if (typeof parsed.event === 'string' && /^(charge|transfer|refund)\./.test(parsed.event) && typeof signature === 'string') {
          await setSetting(ctx.db, 'paystack_webhook_bad_signature_at', new Date().toISOString()).catch(() => undefined);
        }
      } catch {
        // unparseable body: nothing to attribute
      }
      throw new HttpError(401, 'Invalid signature.');
    }

    const event = JSON.parse(raw.toString('utf8')) as {
      event: string;
      data: { reference?: string; status?: string; reason?: string; gateway_response?: string };
    };
    const reference = event.data?.reference;

    // Paystack retries until it gets a 200; process each distinct body once.
    const inserted = await ctx.db.run(
      `INSERT INTO webhook_events (id, provider, event_type, reference) VALUES ($1, 'paystack', $2, $3) ON CONFLICT (id) DO NOTHING`,
      [sha256(raw.toString('utf8')), event.event, reference ?? null]
    );
    if (!inserted) {
      res.json({ ok: true, duplicate: true });
      return;
    }

    try {
      if (event.event === 'charge.success' && reference) {
        const exists = await ctx.db.one('SELECT 1 FROM payment_transactions WHERE transaction_ref = $1', [reference]);
        if (exists) {
          const result = await settlePayment(ctx, reference);
          await sendReceipt(ctx, result);
        } else if (await ctx.db.one('SELECT 1 FROM campaign_payments WHERE payment_ref = $1', [reference])) {
          // Advertising checkout: a separate ledger from reader credits.
          await settleCampaignPayment(ctx, reference);
        } else if (await ctx.db.one('SELECT 1 FROM premium_payments WHERE payment_ref = $1', [reference])) {
          await settlePremiumPayment(ctx, reference);
        }
      } else if (event.event === 'transfer.success' && reference) {
        await settleTransfer(ctx, reference, 'success', null);
      } else if ((event.event === 'transfer.failed' || event.event === 'transfer.reversed') && reference) {
        await settleTransfer(
          ctx,
          reference,
          event.event === 'transfer.failed' ? 'failed' : 'reversed',
          event.data.reason ?? event.data.gateway_response ?? null
        );
      }
    } catch (err) {
      // Let Paystack retry: forget that we saw this body.
      await ctx.db.query('DELETE FROM webhook_events WHERE id = $1', [sha256(raw.toString('utf8'))]);
      throw err;
    }
    res.json({ ok: true });
  };
}
