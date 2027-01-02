import type { PremiumPaymentRecord, PremiumPlan, PremiumView } from '../../src/types/mms.ts';
import type { AppContext } from '../context.ts';
import type { Queryable } from '../db/index.ts';
import { HttpError } from '../http.ts';
import { aiAvailable } from './ai.ts';
import { emailUser, lagosDate } from './mailer.ts';
import { notify } from './notify.ts';
import { coversPrice } from './paystack.ts';
import { getSettings, type Settings } from './settings.ts';

/**
 * Premium: the verified badge and the AI Editor, bought by the month (₦2,000 or $2 a
 * month by default, at least 3 months). A purchase adds months on top of any time left,
 * so renewing early never loses days.
 */

export function premiumPlan(s: Settings): PremiumPlan {
  return {
    monthlyNaira: s.premiumPriceKobo / 100,
    monthlyUsd: s.premiumPriceUsdCents / 100,
    minMonths: s.premiumMinMonths,
    maxMonths: s.premiumMaxMonths,
    usdEnabled: s.premiumUsdEnabled,
  };
}

/** Kobo or cents for a purchase. */
export function premiumPrice(s: Settings, months: number, currency: 'NGN' | 'USD'): number {
  return months * (currency === 'USD' ? s.premiumPriceUsdCents : s.premiumPriceKobo);
}

export const isActive = (until: string | Date | null | undefined, now = new Date()) => Boolean(until && new Date(until).getTime() > now.getTime());

export function formatMoney(minor: number, currency: 'NGN' | 'USD'): string {
  const major = minor / 100;
  return currency === 'USD'
    ? `$${major.toLocaleString('en-US', { minimumFractionDigits: major % 1 ? 2 : 0, maximumFractionDigits: 2 })}`
    : `₦${major.toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;
}

/** Adds months after any time already left, and returns the period bought. */
export async function extendPremium(q: Queryable, userId: string, months: number): Promise<{ start: string; end: string }> {
  const cur = await q.one<{ start: string }>('SELECT GREATEST(COALESCE(premium_until, now()), now()) AS start FROM users WHERE id = $1 FOR UPDATE', [userId]);
  if (!cur) throw new HttpError(404, 'Account not found.');
  const row = (await q.one<{ end: string }>(
    `UPDATE users SET premium_until = $2::timestamptz + ($3::int * interval '1 month'), premium_reminded_for = NULL WHERE id = $1 RETURNING premium_until AS end`,
    [userId, cur.start, months]
  ))!;
  return { start: new Date(cur.start).toISOString(), end: new Date(row.end).toISOString() };
}

export interface PremiumPaymentRow {
  id: string;
  payment_ref: string;
  user_id: string;
  months: number;
  currency: 'NGN' | 'USD';
  amount_minor: number | string;
  source: 'paystack' | 'admin_grant';
  status: PremiumPaymentRecord['status'];
  gateway_channel: string | null;
  period_start: string | null;
  period_end: string | null;
  note: string | null;
  created_at: string;
  verified_at: string | null;
  failure_reason?: string | null;
  gateway_status?: string | null;
  gateway_message?: string | null;
  checked_at?: string | null;
}

export function toPremiumPaymentDto(p: PremiumPaymentRow): PremiumPaymentRecord {
  return {
    id: p.id,
    ref: p.payment_ref,
    months: p.months,
    currency: p.currency,
    amount: Number(p.amount_minor) / 100,
    source: p.source,
    status: p.status,
    periodStart: p.period_start,
    periodEnd: p.period_end,
    createdAt: p.created_at,
    verifiedAt: p.verified_at,
    note: p.note,
  };
}

export async function aiUsedToday(q: Queryable, userId: string, feature: 'editor_review' | 'editor_assist' | 'ad_assist' | 'cover_image' = 'editor_review'): Promise<number> {
  const r = await q.one<{ n: number }>(
    "SELECT count(*)::int AS n FROM ai_usage WHERE user_id = $1 AND feature = $2 AND ok AND created_at > date_trunc('day', now())",
    [userId, feature]
  );
  return r?.n ?? 0;
}

/** Writing help is small and frequent, so each member gets ten for every full review. */
export const assistDailyLimit = (reviewsPerDay: number) => reviewsPerDay * 10;

export async function premiumView(ctx: AppContext, userId: string): Promise<PremiumView> {
  const settings = await getSettings(ctx.db);
  const u = await ctx.db.one<{ premium_until: string | null }>('SELECT premium_until FROM users WHERE id = $1', [userId]);
  const until = u?.premium_until ? new Date(u.premium_until).toISOString() : null;
  const active = isActive(until, ctx.now());
  const payments = await ctx.db.query<PremiumPaymentRow>(
    "SELECT * FROM premium_payments WHERE user_id = $1 AND status <> 'abandoned' ORDER BY created_at DESC LIMIT 50",
    [userId]
  );
  return {
    plan: premiumPlan(settings),
    status: { active, until, daysLeft: active ? Math.ceil((new Date(until!).getTime() - ctx.now().getTime()) / 86_400_000) : 0 },
    ai: { available: await aiAvailable(ctx), dailyLimit: settings.aiDailyLimit, usedToday: await aiUsedToday(ctx.db, userId) },
    payments: payments.map(toPremiumPaymentDto),
  };
}

/**
 * Confirms a Premium payment with Paystack and adds the months. Safe to call from the
 * callback page and the webhook: the payment row is locked, so the months are added once.
 */
export async function settlePremiumPayment(ctx: AppContext, reference: string, expectUserId?: string) {
  const p = await ctx.db.one<PremiumPaymentRow>('SELECT * FROM premium_payments WHERE payment_ref = $1', [reference]);
  if (!p) throw new HttpError(404, 'Payment reference not found.');
  if (expectUserId && p.user_id !== expectUserId) throw new HttpError(403, 'This payment belongs to another account.');
  const gateway = p.status === 'verified' ? null : await ctx.paystack.verifyTransaction(reference);
  let period: { start: string; end: string } | null = null;
  const status = await ctx.db.tx(async (q) => {
    const row = (await q.one<PremiumPaymentRow>('SELECT * FROM premium_payments WHERE id = $1 FOR UPDATE', [p.id]))!;
    if (row.status === 'verified' || !gateway) return 'verified' as const;
    // Paystack's latest answer, for staff looking at a payment that is not through yet.
    await q.query('UPDATE premium_payments SET gateway_status = $1, gateway_message = $2, checked_at = now() WHERE id = $3', [
      gateway.status,
      gateway.gateway_response?.slice(0, 200) ?? null,
      row.id,
    ]);
    if (gateway.status === 'success') {
      if (!coversPrice(gateway, Number(row.amount_minor), row.currency)) {
        await q.query("UPDATE premium_payments SET status = 'failed', failure_reason = $1 WHERE id = $2", [`Amount mismatch: paid ${gateway.amount} ${gateway.currency}`, row.id]);
        return 'failed' as const;
      }
      period = await extendPremium(q, row.user_id, row.months);
      await q.query(
        "UPDATE premium_payments SET status = 'verified', gateway_reference = $1, gateway_channel = $2, verified_at = now(), period_start = $3, period_end = $4 WHERE id = $5",
        [String(gateway.id), gateway.channel, period.start, period.end, row.id]
      );
      await notify(q, row.user_id, 'premium', {
        title: 'Premium is on',
        body: `Your verified badge and the AI Editor are active until ${lagosDate(new Date(period.end))}.`,
        link: '/premium',
      });
      return 'verified' as const;
    }
    if (['failed', 'abandoned', 'reversed'].includes(gateway.status)) {
      const final = gateway.status === 'abandoned' ? 'abandoned' : 'failed';
      await q.query('UPDATE premium_payments SET status = $1, failure_reason = $2 WHERE id = $3', [final, gateway.gateway_response ?? gateway.status, row.id]);
      return final as 'failed' | 'abandoned';
    }
    return 'pending' as const;
  });
  if (period) {
    const paid = period as { start: string; end: string };
    await emailUser(ctx, p.user_id, (u) => ({
      template: 'premium_receipt',
      name: u.name,
      months: p.months,
      amount: formatMoney(Number(p.amount_minor), p.currency),
      reference,
      until: lagosDate(new Date(paid.end)),
      date: lagosDate(new Date()),
    }));
  }
  const fresh = (await ctx.db.one<{ premium_until: string | null }>('SELECT premium_until FROM users WHERE id = $1', [p.user_id]))!;
  return {
    status,
    message:
      status === 'verified'
        ? `Payment confirmed. Premium is active until ${lagosDate(new Date(fresh.premium_until!))}.`
        : status === 'pending'
          ? 'Your bank has not confirmed the payment yet.'
          : 'The payment did not go through. Nothing was charged.',
    until: fresh.premium_until ? new Date(fresh.premium_until).toISOString() : null,
  };
}

/**
 * Confirms Premium payments that neither the return page nor the webhook settled: the member
 * paid by bank transfer or USSD, closed the tab, or came back signed out. Paystack is the
 * judge, as on the return page. Each payment is asked about at most once every two minutes,
 * for a week if it is pending and two days if Paystack last called it abandoned (a transfer
 * can still arrive). Safe to run from anywhere, any number of times.
 */
export async function reconcilePremiumPayments(ctx: AppContext, opts: { userId?: string; limit?: number } = {}): Promise<{ checked: number; verified: number }> {
  if (!ctx.paystack.configured) return { checked: 0, verified: 0 };
  const due = await ctx.db.query<{ payment_ref: string }>(
    `UPDATE premium_payments SET checked_at = now()
     WHERE id IN (
       SELECT id FROM premium_payments
       WHERE source = 'paystack'
         AND ((status = 'pending' AND created_at > now() - interval '7 days')
           OR (status = 'abandoned' AND created_at > now() - interval '2 days')
           OR (status = 'failed' AND failure_reason LIKE 'Amount mismatch%' AND created_at > now() - interval '7 days'))
         AND (checked_at IS NULL OR checked_at < now() - interval '2 minutes')
         AND ($1::text IS NULL OR user_id = $1)
       ORDER BY created_at DESC
       LIMIT $2
       FOR UPDATE SKIP LOCKED
     )
     RETURNING payment_ref`,
    [opts.userId ?? null, opts.limit ?? 20]
  );
  let verified = 0;
  for (const { payment_ref } of due) {
    try {
      if ((await settlePremiumPayment(ctx, payment_ref)).status === 'verified') verified++;
    } catch (err) {
      console.error('[premium] could not check payment', payment_ref, err instanceof Error ? err.message : err);
    }
  }
  if (verified) console.info('[premium] confirmed on a later check', { verified, checked: due.length });
  return { checked: due.length, verified };
}

/** Daily: a reminder five days before Premium ends, and a note when it has ended. Each is sent once per period. */
export async function sendPremiumReminders(ctx: AppContext): Promise<{ expiring: number; expired: number }> {
  const soon = await ctx.db.query<{ id: string; premium_until: string }>(
    `SELECT id, premium_until FROM users WHERE status = 'active' AND premium_until > now() AND premium_until < now() + interval '5 days'
       AND (premium_reminded_for IS NULL OR premium_reminded_for <> premium_until)`
  );
  for (const u of soon) {
    await ctx.db.query('UPDATE users SET premium_reminded_for = premium_until WHERE id = $1', [u.id]);
    await emailUser(ctx, u.id, (x) => ({ template: 'premium_reminder', name: x.name, kind: 'expiring', until: lagosDate(new Date(u.premium_until)) }));
  }
  // Ended in the last week and not yet told (the reminder above marks the same period, so mark ended ones apart).
  const ended = await ctx.db.query<{ id: string; premium_until: string }>(
    `SELECT id, premium_until FROM users WHERE status = 'active' AND premium_until <= now() AND premium_until > now() - interval '7 days'
       AND (premium_reminded_for IS NULL OR premium_reminded_for < premium_until + interval '1 second')`
  );
  for (const u of ended) {
    await ctx.db.query("UPDATE users SET premium_reminded_for = premium_until + interval '1 day' WHERE id = $1", [u.id]);
    await emailUser(ctx, u.id, (x) => ({ template: 'premium_reminder', name: x.name, kind: 'expired', until: lagosDate(new Date(u.premium_until)) }));
  }
  return { expiring: soon.length, expired: ended.length };
}
