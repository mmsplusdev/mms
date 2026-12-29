import crypto from 'node:crypto';
import { type Request, Router } from 'express';
import type { AppContext } from '../context.ts';
import { HttpError } from '../http.ts';
import { pruneRateLimits } from '../services/guards.ts';
import { expireStalePayments, sendReceipt, settlePayment } from '../services/payments.ts';
import { emailStaff } from '../services/mailer.ts';
import { runThursdayPayouts } from '../services/payouts.ts';
import { alertLowBalances, syncCampaigns } from '../services/campaigns.ts';
import { reconcilePremiumPayments, sendPremiumReminders } from '../services/premium.ts';
import { settleCampaignPayment } from './campaigns.ts';
import { expirePromoCredits, remindExpiringPromoCredits } from '../services/wallet.ts';

/**
 * Scheduled jobs, called by Vercel Schedules with `Authorization: Bearer $CRON_SECRET`.
 * Both jobs are safe to run more than once.
 */
/**
 * Payments nobody confirmed (no return visit, no webhook): ask Paystack about each, so people get
 * what they paid for without staff stepping in. Each settle is idempotent and checks with Paystack.
 */
export async function recheckOpenPayments(ctx: AppContext) {
  const premium = await reconcilePremiumPayments(ctx, { limit: 50 });
  let credits = 0;
  let ads = 0;
  if (ctx.paystack.configured) {
    const reads = await ctx.db.query<{ ref: string }>(
      `SELECT transaction_ref AS ref FROM payment_transactions
       WHERE status = 'pending' AND created_at < now() - interval '2 minutes' AND created_at > now() - interval '24 hours'
       ORDER BY created_at LIMIT 50`
    );
    for (const { ref } of reads) {
      try {
        const result = await settlePayment(ctx, ref);
        await sendReceipt(ctx, result);
        if (result.newlyCredited) credits++;
      } catch (err) {
        console.error('[cron] could not check credit payment', ref, err instanceof Error ? err.message : err);
      }
    }
    const adPayments = await ctx.db.query<{ ref: string }>(
      `SELECT payment_ref AS ref FROM campaign_payments
       WHERE status = 'pending' AND created_at < now() - interval '2 minutes' AND created_at > now() - interval '24 hours'
       ORDER BY created_at LIMIT 50`
    );
    for (const { ref } of adPayments) {
      try {
        await settleCampaignPayment(ctx, ref);
        const after = await ctx.db.one<{ status: string }>('SELECT status FROM campaign_payments WHERE payment_ref = $1', [ref]);
        if (after?.status === 'verified') ads++;
      } catch (err) {
        console.error('[cron] could not check ad payment', ref, err instanceof Error ? err.message : err);
      }
    }
  }
  return { premiumChecked: premium.checked, premiumConfirmed: premium.verified, creditsConfirmed: credits, adPaymentsConfirmed: ads };
}

export function createCronRouter(ctx: AppContext): Router {
  const router = Router();

  const authorize = (req: Request) => {
    const secret = ctx.config.cronSecret;
    if (!secret) throw new HttpError(503, 'CRON_SECRET is not configured.');
    const header = String(req.headers.authorization ?? '');
    const expected = `Bearer ${secret}`;
    const a = Buffer.from(header);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw new HttpError(401, 'Unauthorized.');
  };

  // Thursday: release scheduled requests into the queue and, if enabled, pay them via Paystack.
  router.all('/cron/thursday-payouts', async (req, res) => {
    authorize(req);
    const result = await runThursdayPayouts(ctx);
    console.info('[cron] thursday-payouts', result);
    if (!result.skipped) {
      const waiting = await ctx.db.one<{ n: number; total: number | string }>(
        "SELECT count(*)::int AS n, COALESCE(SUM(amount_kobo), 0) AS total FROM creator_withdrawals WHERE status = 'pending'"
      );
      const pending = waiting?.n ?? 0;
      if (result.released || result.attempted || pending) {
        const paid = result.attempted - result.failed;
        await emailStaff(ctx, 'finance', {
          kind: 'payout_run',
          title: `Thursday payouts: ${paid} sent${result.failed ? `, ${result.failed} failed` : ''}`,
          summary: pending
            ? `This week’s run has finished. ${pending === 1 ? 'One withdrawal still needs' : `${pending} withdrawals still need`} a manual payout or a closer look.`
            : 'This week’s run has finished and the queue is clear.',
          details: [
            ['Released from schedule', String(result.released)],
            ['Sent through Paystack', String(paid)],
            ['Failed', String(result.failed)],
            ['Still waiting', `${pending} (₦${(Number(waiting?.total ?? 0) / 100).toLocaleString('en-NG')})`],
          ],
          link: '/admin?tab=payouts',
        });
      }
    }
    res.json({ ok: true, ...result });
  });

  // Every half hour: confirm payments that neither the return page nor the webhook settled.
  router.all('/cron/payment-check', async (req, res) => {
    authorize(req);
    const result = await recheckOpenPayments(ctx);
    if (result.premiumConfirmed || result.creditsConfirmed || result.adPaymentsConfirmed) console.info('[cron] payment-check', result);
    res.json({ ok: true, ...result });
  });

  // Daily: expire abandoned checkouts and clear old rate-limit windows.
  router.all('/cron/maintenance', async (req, res) => {
    authorize(req);
    const rechecked = await recheckOpenPayments(ctx);
    const expiredPayments = await expireStalePayments(ctx.db);
    const prunedRateLimits = await pruneRateLimits(ctx.db);
    const prunedTokens = await ctx.db.run(
      "DELETE FROM email_tokens WHERE expires_at < now() - interval '7 days' OR used_at < now() - interval '7 days'"
    );
    const prunedWebhooks = await ctx.db.run("DELETE FROM webhook_events WHERE received_at < now() - interval '30 days'");
    const expiredCampaignPayments = await ctx.db.run(
      "UPDATE campaign_payments SET status = 'abandoned', failure_reason = 'Expired without confirmation' WHERE status = 'pending' AND created_at < now() - interval '24 hours'"
    );
    const promoExpiry = await expirePromoCredits(ctx.db);
    const promoReminders = await remindExpiringPromoCredits(ctx);
    const campaigns = await syncCampaigns(ctx.db, true, ctx);
    const lowBalanceAlerts = await alertLowBalances(ctx);
    const premiumReminders = await sendPremiumReminders(ctx);
    // Retention (see the Privacy Notice): measurement keeps its counts but loses the link to the visitor after 25 months;
    // resolved support conversations go after two years.
    const anonymisedEvents =
      (await ctx.db.run(
        "UPDATE content_events SET user_id = NULL, visitor_key = 'anon:' || id WHERE day < CURRENT_DATE - interval '25 months' AND visitor_key NOT LIKE 'anon:%'"
      )) +
      (await ctx.db.run("UPDATE ad_events SET viewer_key = 'anon:' || id WHERE day < CURRENT_DATE - interval '25 months' AND viewer_key NOT LIKE 'anon:%'"));
    const prunedTickets = await ctx.db.run("DELETE FROM support_tickets WHERE status = 'resolved' AND updated_at < now() - interval '2 years'");
    const result = {
      rechecked,
      expiredPayments,
      prunedRateLimits,
      prunedTokens,
      prunedWebhooks,
      expiredCampaignPayments,
      promoExpiry,
      promoReminders,
      campaigns,
      lowBalanceAlerts,
      premiumReminders,
      anonymisedEvents,
      prunedTickets,
    };
    console.info('[cron] maintenance', result);
    res.json({ ok: true, ...result });
  });

  return router;
}
