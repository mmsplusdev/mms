import type { PaymentTransaction, WalletSummary } from '../../src/types/mms.ts';
import type { AppContext } from '../context.ts';
import type { Queryable } from '../db/index.ts';
import { HttpError, makeId, makeRef, naira } from '../http.ts';
import { recordFraudSignals } from './guards.ts';
import { coversPrice, type PaystackChannel, type PaystackTransaction } from './paystack.ts';
import { emailUser, lagosDate } from './mailer.ts';
import { getSettings } from './settings.ts';
import { getWalletSummary, grantVerifiedPayment, type GrantResult, type PaymentRow } from './wallet.ts';

/** What the reader picked in the UI, mapped to the Paystack channels shown at checkout. */
export const PAYMENT_METHODS: Record<string, { label: string; channels: PaystackChannel[] }> = {
  card: { label: 'Card', channels: ['card'] },
  bank_transfer: { label: 'Bank Transfer', channels: ['bank_transfer', 'bank'] },
  ussd: { label: 'USSD', channels: ['ussd'] },
  any: { label: 'Any method', channels: ['card', 'bank_transfer', 'bank', 'ussd', 'qr'] },
};

export function toPaymentDto(p: PaymentRow & { user_name?: string; gateway_channel?: string | null; failure_reason?: string | null }): PaymentTransaction {
  return {
    id: p.id,
    transactionRef: p.transaction_ref,
    userId: p.user_id,
    userName: p.user_name,
    packageId: p.package_id,
    packageName: p.package_name,
    amountNaira: naira(p.amount_kobo),
    creditsToGrant: p.credits_to_grant,
    bonusCreditsToGrant: p.bonus_credits_to_grant,
    paymentMethod: p.payment_method,
    status: p.status,
    gatewayReference: p.gateway_reference,
    gatewayChannel: p.gateway_channel ?? null,
    failureReason: p.failure_reason ?? null,
    createdAt: p.created_at,
    verifiedAt: p.verified_at,
  };
}

const PAYMENT_SELECT = `
  SELECT p.*, pkg.name AS package_name
  FROM payment_transactions p JOIN credit_packages pkg ON pkg.id = p.package_id`;

export async function initiatePurchase(
  ctx: AppContext,
  user: { id: string; email: string; name: string },
  packageId: string,
  method: string
): Promise<{ payment: PaymentTransaction; authorizationUrl: string; accessCode: string; reference: string }> {
  if (!ctx.paystack.configured) {
    throw new HttpError(503, 'Card and bank payments are not switched on yet. Please try again later.');
  }
  const pkg = await ctx.db.one<{ id: string; name: string; price_kobo: number; credits: number; bonus_credits: number }>(
    'SELECT id, name, price_kobo, credits, bonus_credits FROM credit_packages WHERE id = $1 AND is_active = true',
    [packageId]
  );
  if (!pkg) throw new HttpError(404, 'That credit package is no longer available.');
  const methodInfo = PAYMENT_METHODS[method] ?? PAYMENT_METHODS.any;

  const id = makeId('pay');
  const ref = makeRef('MMS-PAY');
  await ctx.db.query(
    `INSERT INTO payment_transactions (id, transaction_ref, user_id, package_id, amount_kobo, credits_to_grant,
       bonus_credits_to_grant, payment_method, provider, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'paystack', 'pending')`,
    [id, ref, user.id, pkg.id, pkg.price_kobo, pkg.credits, pkg.bonus_credits, methodInfo.label]
  );

  const velocity = await ctx.db.one<{ n: number }>(
    "SELECT count(*)::int AS n FROM payment_transactions WHERE user_id = $1 AND created_at >= now() - interval '10 minutes'",
    [user.id]
  );
  await recordFraudSignals(ctx.db, user.id, ref, { recentPurchasesLast10Min: velocity?.n ?? 0 });

  try {
    const init = await ctx.paystack.initializeTransaction({
      email: user.email,
      amountKobo: pkg.price_kobo,
      reference: ref,
      callbackUrl: `${ctx.config.appUrl}/payments/callback`,
      channels: methodInfo.channels,
      metadata: { userId: user.id, packageId: pkg.id, custom_fields: [{ display_name: 'Package', variable_name: 'package', value: pkg.name }] },
    });
    await ctx.db.query('UPDATE payment_transactions SET authorization_url = $1 WHERE id = $2', [init.authorizationUrl, id]);
    const row = (await ctx.db.one<PaymentRow>(`${PAYMENT_SELECT} WHERE p.id = $1`, [id]))!;
    return { payment: toPaymentDto(row), authorizationUrl: init.authorizationUrl, accessCode: init.accessCode, reference: ref };
  } catch (err) {
    await ctx.db.query(
      "UPDATE payment_transactions SET status = 'failed', failure_reason = $1 WHERE id = $2",
      [err instanceof Error ? err.message.slice(0, 300) : 'Could not start payment', id]
    );
    throw err;
  }
}

export interface SettleResult extends GrantResult {
  status: 'verified' | 'pending' | 'failed' | 'abandoned';
  message: string;
  payment: PaymentTransaction;
  wallet: WalletSummary;
  userId: string;
  /** True only on the call that actually added the credits (used to send one receipt). */
  newlyCredited: boolean;
}

/**
 * Confirms a payment with Paystack and credits the wallet if it succeeded.
 * Called from the browser callback and from the webhook; whichever arrives second is a no-op.
 */
export async function settlePayment(ctx: AppContext, reference: string, expectUserId?: string): Promise<SettleResult> {
  const existing = await ctx.db.one<PaymentRow>(`${PAYMENT_SELECT} WHERE p.transaction_ref = $1`, [reference]);
  if (!existing) throw new HttpError(404, 'Payment reference not found.');
  if (expectUserId && existing.user_id !== expectUserId) throw new HttpError(403, 'This payment belongs to another account.');

  // Already settled: skip the network call.
  let gateway: PaystackTransaction | null = null;
  if (existing.status !== 'verified') {
    gateway = await ctx.paystack.verifyTransaction(reference);
  }

  const outcome = await ctx.db.tx(async (q) => {
    const settings = await getSettings(q);
    const payment = (await q.one<PaymentRow>(`${PAYMENT_SELECT} WHERE p.transaction_ref = $1 FOR UPDATE OF p`, [reference]))!;
    if (payment.status === 'verified' || !gateway) {
      return { status: 'verified' as const, grant: { alreadyVerified: true } as GrantResult, payment };
    }

    if (gateway.status === 'success') {
      if (!coversPrice(gateway, Number(payment.amount_kobo), 'NGN')) {
        // Raise the alert once, not on every retry of the same reference.
        if (payment.status === 'failed' && payment.failure_reason?.startsWith('Amount mismatch')) {
          return { status: 'failed' as const, grant: { alreadyVerified: false } as GrantResult, payment };
        }
        await q.query(
          "UPDATE payment_transactions SET status = 'failed', gateway_status = $1, failure_reason = $2 WHERE id = $3",
          [gateway.status, `Amount mismatch: paid ${gateway.amount} ${gateway.currency}`, payment.id]
        );
        await recordFraudSignals(q, payment.user_id, reference, { amountMismatch: true });
        return { status: 'failed' as const, grant: { alreadyVerified: false } as GrantResult, payment };
      }
      const grant = await grantVerifiedPayment(
        q,
        payment,
        { reference: String(gateway.id), channel: gateway.channel, status: gateway.status },
        settings
      );
      return { status: 'verified' as const, grant, payment };
    }

    if (gateway.status === 'failed' || gateway.status === 'abandoned' || gateway.status === 'reversed') {
      const finalStatus: 'abandoned' | 'failed' = gateway.status === 'abandoned' ? 'abandoned' : 'failed';
      await q.query(
        'UPDATE payment_transactions SET status = $1, gateway_status = $2, gateway_channel = $3, failure_reason = $4 WHERE id = $5',
        [finalStatus, gateway.status, gateway.channel, gateway.gateway_response ?? gateway.status, payment.id]
      );
      // Asking again about a payment already marked failed raises no new alert.
      if (finalStatus === 'failed' && payment.status !== 'failed') {
        const failures = await q.one<{ n: number }>(
          "SELECT count(*)::int AS n FROM payment_transactions WHERE user_id = $1 AND status = 'failed' AND created_at >= now() - interval '30 minutes'",
          [payment.user_id]
        );
        await recordFraudSignals(q, payment.user_id, reference, { recentFailedPaymentsLast30Min: failures?.n ?? 0 });
      }
      return { status: finalStatus, grant: { alreadyVerified: false } as GrantResult, payment };
    }

    await q.query('UPDATE payment_transactions SET gateway_status = $1 WHERE id = $2', [gateway.status, payment.id]);
    return { status: 'pending' as const, grant: { alreadyVerified: false } as GrantResult, payment };
  });

  const fresh = (await ctx.db.one<PaymentRow>(`${PAYMENT_SELECT} WHERE p.transaction_ref = $1`, [reference]))!;
  const wallet = await getWalletSummary(ctx.db, fresh.user_id);
  const newlyCredited = outcome.status === 'verified' && !outcome.grant.alreadyVerified;
  const totalCredits = fresh.credits_to_grant + fresh.bonus_credits_to_grant;

  const message =
    outcome.status === 'verified'
      ? outcome.grant.alreadyVerified
        ? 'This payment was already confirmed. No extra credits were added.'
        : `${totalCredits} credits added to your wallet.`
      : outcome.status === 'pending'
        ? 'Your bank has not confirmed the payment yet. Credits will appear as soon as it does.'
        : outcome.status === 'abandoned'
          ? 'Paystack has no completed payment for this checkout yet. If you paid by bank transfer or USSD, it can take a few minutes: your credits will appear on their own, so please don’t pay twice.'
          : 'The payment did not go through. No credits were added.';

  return {
    status: outcome.status,
    alreadyVerified: outcome.grant.alreadyVerified,
    referralRewarded: outcome.grant.referralRewarded,
    message,
    payment: toPaymentDto(fresh),
    wallet,
    userId: fresh.user_id,
    newlyCredited,
  };
}

export async function sendReceipt(ctx: AppContext, result: SettleResult): Promise<void> {
  if (!result.newlyCredited) return;
  const user = await ctx.db.one<{ name: string; email: string }>('SELECT name, email FROM users WHERE id = $1', [result.userId]);
  if (!user) return;
  await ctx.email.send(user.email, {
    template: 'purchase_receipt',
    name: user.name,
    packageName: result.payment.packageName ?? 'credit',
    credits: result.payment.creditsToGrant + (result.payment.bonusCreditsToGrant ?? 0),
    bonusCredits: result.payment.bonusCreditsToGrant ?? 0,
    balance: result.wallet.totalCredits,
    date: lagosDate(),
    amount: `₦${result.payment.amountNaira.toLocaleString('en-NG')}`,
    reference: result.payment.transactionRef,
    link: `${ctx.config.appUrl}/wallet`,
  });
  // The first purchase by an invited reader rewards the person who invited them.
  const reward = result.referralRewarded;
  if (reward) {
    await emailUser(ctx, reward.referrerUserId, (u) => ({ template: 'referral_reward', name: u.name, friendName: user.name, credits: reward.bonusCredits }));
  }
}

/**
 * Asks Paystack again about credit purchases nobody confirmed: the buyer closed checkout before
 * the return page, paid by bank transfer, or the webhook never arrived. Paystack is the source of
 * truth, so a payment it reports as successful is credited, however it was marked before. A buyer's
 * own visit asks at most every two minutes; the half-hourly sweep asks less often as a payment
 * ages, least recently asked first, for three days after the purchase.
 */
export async function reconcileCreditPayments(ctx: AppContext, opts: { userId?: string; limit?: number } = {}): Promise<{ checked: number; verified: number }> {
  if (!ctx.paystack.configured) return { checked: 0, verified: 0 };
  const due = await ctx.db.query<{ ref: string }>(
    `UPDATE payment_transactions SET checked_at = now()
     WHERE id IN (
       SELECT id FROM payment_transactions
       WHERE status IN ('pending', 'abandoned', 'failed')
         AND created_at < now() - interval '2 minutes'
         AND created_at > now() - interval '3 days'
         -- The buyer's own visit asks every two minutes; the sweep asks less often as a payment ages.
         AND (checked_at IS NULL OR checked_at < now() - CASE
               WHEN $1::text IS NOT NULL OR created_at > now() - interval '1 hour' THEN interval '2 minutes'
               WHEN created_at > now() - interval '1 day' THEN interval '25 minutes'
               ELSE interval '3 hours' END)
         AND ($1::text IS NULL OR user_id = $1)
       ORDER BY checked_at ASC NULLS FIRST, created_at DESC
       LIMIT $2
       FOR UPDATE SKIP LOCKED
     )
     RETURNING transaction_ref AS ref`,
    [opts.userId ?? null, opts.limit ?? 50]
  );
  let verified = 0;
  for (const { ref } of due) {
    try {
      const result = await settlePayment(ctx, ref);
      await sendReceipt(ctx, result);
      if (result.newlyCredited) verified++;
    } catch (err) {
      console.error('[payments] could not check credit payment', ref, err instanceof Error ? err.message : err);
    }
  }
  if (verified) console.info('[payments] credits confirmed on a later check', { verified, checked: due.length });
  return { checked: due.length, verified };
}

/** Marks pending payments older than a day as abandoned (daily job). They are still rechecked for three days after purchase. */
export async function expireStalePayments(q: Queryable): Promise<number> {
  return q.run(
    `UPDATE payment_transactions SET status = 'abandoned', failure_reason = 'Expired without confirmation'
     WHERE status = 'pending' AND created_at < now() - interval '24 hours'`
  );
}
