import crypto from 'node:crypto';
import { type Request, Router } from 'express';
import type { AppContext } from '../context.ts';
import { HttpError } from '../http.ts';
import { pruneRateLimits } from '../services/guards.ts';
import { expireStalePayments } from '../services/payments.ts';
import { emailStaff } from '../services/mailer.ts';
import { runThursdayPayouts } from '../services/payouts.ts';
import { alertLowBalances, syncCampaigns } from '../services/campaigns.ts';
import { sendPremiumReminders } from '../services/premium.ts';
import { expirePromoCredits, remindExpiringPromoCredits } from '../services/wallet.ts';

/**
 * Scheduled jobs, called by Vercel Schedules with `Authorization: Bearer $CRON_SECRET`.
 * Both jobs are safe to run more than once.
 */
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

  // Daily: expire abandoned checkouts and clear old rate-limit windows.
  router.all('/cron/maintenance', async (req, res) => {
    authorize(req);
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
