import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { nairaToKobo } from '../../src/lib/walletEngine.ts';
import type {
  AdBusinessCategory,
  AdminAdAnalytics,
  AdRiskSignal,
  AdTransactionRow,
  AppealRecord,
  CampaignStatus,
  ContentReportRow,
  MediaAssetDto,
  PrivacyRequestRow,
  StaffRole,
  SupportTicket,
} from '../../src/types/mms.ts';
import { AD_REJECTION_REASONS } from '../../src/types/mms.ts';
import { type AuthedRequest } from '../auth.ts';
import type { AppContext } from '../context.ts';
import { HttpError, clientIp, hashIp, makeId, naira, parse } from '../http.ts';
import {
  accountHistory,
  type AdAccountRow,
  type CampaignRow,
  closeCampaign,
  loadCampaignDtos,
  postLedger,
  type RefundRequestRow,
  toAccountDto,
  toRefundRequestDto,
} from '../services/campaigns.ts';
import { audit } from '../services/guards.ts';
import { emailUser, targetTitle } from '../services/mailer.ts';
import { notify } from '../services/notify.ts';
import { getCreatorBalance } from '../services/payouts.ts';
import { adminAreaGuard, hasPermission, requirePermission } from '../services/roles.ts';
import { getSettings } from '../services/settings.ts';
import { publishMedia } from './media.ts';
import { deliveryUrl, loadAsset, privateStoreMode } from '../services/media.ts';

/**
 * Staff operations added for the implementation document: reports and takedowns,
 * appeals, support, privacy requests, staff roles, per-item pricing, campaign and
 * advertiser review, ad billing adjustments and the media library. Mounted after
 * the admin area guard, so each path is already limited by permission.
 */
export function createAdminOpsRouter(ctx: AppContext): Router {
  const router = Router();
  router.use('/admin', adminAreaGuard);
  const superAdmin = requirePermission('admin');

  const log = (req: AuthedRequest, action: string, targetType: string, targetId: string, details?: Record<string, unknown>) =>
    audit(ctx.db, { adminId: req.authUser!.id, action, targetType, targetId, details, ipHash: hashIp(clientIp(req), ctx.config.ipHashSalt) });

  // ------------------------------------------------------------ reports and takedowns
  router.get('/admin/content-reports', async (req, res) => {
    const status = z.enum(['open', 'actioned', 'dismissed', 'all']).default('open').parse(req.query.status ?? 'open');
    const rows = await ctx.db.query<{
      id: string;
      target_type: ContentReportRow['targetType'];
      target_id: string;
      reason: ContentReportRow['reason'];
      details: string;
      evidence_url: string | null;
      claimant_name: string | null;
      claimant_email: string | null;
      reporter_name: string | null;
      status: ContentReportRow['status'];
      resolution_note: string | null;
      created_at: string;
      resolved_at: string | null;
      article_title: string | null;
      article_slug: string | null;
      article_status: string | null;
      comment_body: string | null;
      comment_status: string | null;
      comment_article_slug: string | null;
      campaign_name: string | null;
      campaign_status: string | null;
      related_open: number;
    }>(
      `SELECT r.*, u.name AS reporter_name,
         a.title AS article_title, a.slug AS article_slug, a.status AS article_status,
         c.body AS comment_body, c.status AS comment_status, ca.slug AS comment_article_slug,
         cm.name AS campaign_name, cm.status AS campaign_status,
         (SELECT count(*)::int FROM content_reports o WHERE o.target_type = r.target_type AND o.target_id = r.target_id AND o.status = 'open' AND o.id <> r.id) AS related_open
       FROM content_reports r
       LEFT JOIN users u ON u.id = r.reporter_id
       LEFT JOIN articles a ON r.target_type = 'article' AND a.id = r.target_id
       LEFT JOIN comments c ON r.target_type = 'comment' AND c.id = r.target_id
       LEFT JOIN articles ca ON ca.id = c.article_id
       LEFT JOIN campaigns cm ON r.target_type = 'campaign' AND cm.id = r.target_id
       WHERE $1 = 'all' OR r.status = $1
       ORDER BY (r.reason = 'copyright') DESC, r.created_at DESC LIMIT 200`,
      [status]
    );
    const reports: ContentReportRow[] = rows.map((r) => ({
      id: r.id,
      targetType: r.target_type,
      targetId: r.target_id,
      targetTitle: r.article_title ?? (r.comment_body ? `Comment: “${r.comment_body.slice(0, 80)}”` : null) ?? r.campaign_name ?? 'Removed item',
      targetLink: r.article_slug ? `/articles/${r.article_slug}` : r.comment_article_slug ? `/articles/${r.comment_article_slug}#comments` : null,
      targetStatus: r.article_status ?? r.comment_status ?? r.campaign_status,
      reason: r.reason,
      details: r.details,
      evidenceUrl: r.evidence_url,
      claimantName: r.claimant_name,
      claimantEmail: r.claimant_email,
      reporterName: r.reporter_name,
      status: r.status,
      resolutionNote: r.resolution_note,
      createdAt: r.created_at,
      resolvedAt: r.resolved_at,
      relatedOpen: r.related_open,
    }));
    res.json({ reports });
  });

  const takeDown = async (req: AuthedRequest, articleId: string, reason: string) => {
    const a = await ctx.db.one<{ id: string; title: string; author_id: string; status: string }>('SELECT id, title, author_id, status FROM articles WHERE id = $1', [articleId]);
    if (!a) throw new HttpError(404, 'Article not found.');
    if (a.status === 'taken_down') return a;
    await ctx.db.query("UPDATE articles SET status = 'taken_down', takedown_reason = $1, is_featured = false, updated_at = now() WHERE id = $2", [reason, a.id]);
    // Paid media stops being delivered straight away.
    await ctx.db.query(
      `UPDATE media_assets SET moderation_status = 'removed' WHERE id IN (
         SELECT unnest(ARRAY[attachment_asset_id, video->>'assetId', video->>'captionsAssetId']) FROM articles WHERE id = $1)`,
      [a.id]
    );
    // Promotions of the story stop too, with unspent budget returned.
    const promos = await ctx.db.query<{ id: string }>("SELECT id FROM campaigns WHERE article_id = $1 AND status IN ('active', 'scheduled', 'paused', 'under_review')", [a.id]);
    for (const p of promos) await ctx.db.tx((q) => closeCampaign(q, p.id, 'completed', 'story taken down', req.authUser!.id));
    await notify(ctx.db, a.author_id, 'content_taken_down', {
      title: `Taken down: ${a.title}`,
      body: `${reason} You can appeal from your studio if you think this is wrong.`,
      link: '/studio?tab=stories',
    });
    await emailUser(ctx, a.author_id, (u) => ({ template: 'story_taken_down', name: u.name, title: a.title, reason, link: '/studio' }));
    await log(req, 'article.takedown', 'article', a.id, { title: a.title, reason });
    return a;
  };

  router.post('/admin/content-reports/:id/resolve', async (req: AuthedRequest, res) => {
    const body = parse(
      z.object({ action: z.enum(['dismiss', 'takedown', 'hide_comment', 'stop_campaign']), note: z.string().trim().min(5, 'Add a short note for the record.').max(1000) }),
      req.body
    );
    const r = await ctx.db.one<{ id: string; target_type: string; target_id: string; reporter_id: string | null; status: string }>('SELECT * FROM content_reports WHERE id = $1', [
      String(req.params.id),
    ]);
    if (!r) throw new HttpError(404, 'Report not found.');
    if (r.status !== 'open') throw new HttpError(409, 'This report is already resolved.');
    if (body.action === 'takedown') {
      if (r.target_type !== 'article') throw new HttpError(400, 'Only stories can be taken down.');
      await takeDown(req, r.target_id, body.note);
    } else if (body.action === 'hide_comment') {
      if (r.target_type !== 'comment') throw new HttpError(400, 'That report is not about a comment.');
      await ctx.db.query("UPDATE comments SET status = 'hidden', updated_at = now() WHERE id = $1", [r.target_id]);
    } else if (body.action === 'stop_campaign') {
      if (r.target_type !== 'campaign') throw new HttpError(400, 'That report is not about a campaign.');
      await ctx.db.tx((q) => closeCampaign(q, r.target_id, 'completed', 'stopped after a report', req.authUser!.id));
    }
    const status = body.action === 'dismiss' ? 'dismissed' : 'actioned';
    // Resolving one report resolves every open report on the same item.
    await ctx.db.query(
      `UPDATE content_reports SET status = $1, resolution_note = $2, resolved_by = $3, resolved_at = now()
       WHERE status = 'open' AND target_type = $4 AND target_id = $5`,
      [status, body.note, req.authUser!.id, r.target_type, r.target_id]
    );
    if (r.reporter_id) {
      const target =
        r.target_type === 'article'
          ? (await ctx.db.one<{ t: string }>('SELECT title AS t FROM articles WHERE id = $1', [r.target_id]))?.t
          : r.target_type === 'campaign'
            ? (await ctx.db.one<{ t: string }>('SELECT name AS t FROM campaigns WHERE id = $1', [r.target_id]))?.t
            : null;
      await emailUser(ctx, r.reporter_id, (u) => ({
        template: 'report_update',
        name: u.name,
        title: target ?? (r.target_type === 'comment' ? 'a comment' : 'the item you reported'),
        outcome: status,
        note: status === 'actioned' ? null : body.note,
      }));
      await notify(ctx.db, r.reporter_id, 'report_resolved', {
        title: status === 'actioned' ? 'We acted on your report' : 'We reviewed your report',
        body: status === 'actioned' ? 'Thank you. The item broke our rules and we have dealt with it.' : 'We did not find a rule break this time.',
      });
    }
    await log(req, `report.${body.action}`, r.target_type, r.target_id, { reportId: r.id, note: body.note });
    res.json({ ok: true, status });
  });

  router.post('/admin/articles/:id/takedown', async (req: AuthedRequest, res) => {
    const { reason } = parse(z.object({ reason: z.string().trim().min(10, 'Give the reason the author will see.').max(1000) }), req.body);
    await takeDown(req, String(req.params.id), reason);
    res.json({ ok: true, status: 'taken_down' });
  });

  router.post('/admin/articles/:id/reinstate', async (req: AuthedRequest, res) => {
    const a = await ctx.db.one<{ id: string; title: string; author_id: string; status: string; slug: string }>('SELECT id, title, author_id, status, slug FROM articles WHERE id = $1', [
      String(req.params.id),
    ]);
    if (!a || a.status !== 'taken_down') throw new HttpError(409, 'Only taken-down stories can be reinstated.');
    await ctx.db.query("UPDATE articles SET status = 'published', takedown_reason = NULL, updated_at = now() WHERE id = $1", [a.id]);
    await ctx.db.query(
      `UPDATE media_assets SET moderation_status = 'approved' WHERE moderation_status = 'removed' AND id IN (
         SELECT unnest(ARRAY[attachment_asset_id, video->>'assetId', video->>'captionsAssetId']) FROM articles WHERE id = $1)`,
      [a.id]
    );
    await notify(ctx.db, a.author_id, 'content_approved', { title: `Reinstated: ${a.title}`, body: 'Your story is live again.', link: `/articles/${a.slug}` });
    await emailUser(ctx, a.author_id, (u) => ({ template: 'story_reinstated', name: u.name, title: a.title, link: `/articles/${a.slug}` }));
    await log(req, 'article.reinstate', 'article', a.id, { title: a.title });
    res.json({ ok: true, status: 'published' });
  });

  // ------------------------------------------------------------ appeals
  router.get('/admin/appeals', async (req, res) => {
    const status = z.enum(['open', 'upheld', 'overturned', 'all']).default('open').parse(req.query.status ?? 'open');
    const rows = await ctx.db.query<{
      id: string;
      target_type: AppealRecord['targetType'];
      target_id: string;
      message: string;
      status: AppealRecord['status'];
      admin_note: string | null;
      created_at: string;
      resolved_at: string | null;
      user_name: string;
      user_email: string;
      article_title: string | null;
      article_note: string | null;
      campaign_name: string | null;
      campaign_note: string | null;
      business_name: string | null;
      account_note: string | null;
    }>(
      `SELECT ap.*, u.name AS user_name, u.email AS user_email,
         a.title AS article_title, COALESCE(a.takedown_reason, a.review_note) AS article_note,
         c.name AS campaign_name, c.review_note AS campaign_note,
         acc.business_name, acc.verification_note AS account_note
       FROM appeals ap JOIN users u ON u.id = ap.user_id
       LEFT JOIN articles a ON ap.target_type = 'article' AND a.id = ap.target_id
       LEFT JOIN campaigns c ON ap.target_type = 'campaign' AND c.id = ap.target_id
       LEFT JOIN ad_accounts acc ON ap.target_type = 'ad_account' AND acc.id = ap.target_id
       WHERE $1 = 'all' OR ap.status = $1 ORDER BY ap.created_at DESC LIMIT 200`,
      [status]
    );
    const appeals: AppealRecord[] = rows.map((r) => ({
      id: r.id,
      targetType: r.target_type,
      targetId: r.target_id,
      message: r.message,
      status: r.status,
      adminNote: r.admin_note,
      createdAt: r.created_at,
      resolvedAt: r.resolved_at,
      targetTitle: r.article_title ?? r.campaign_name ?? r.business_name ?? 'Item',
      userName: r.user_name,
      userEmail: r.user_email,
      decisionNote: r.article_note ?? r.campaign_note ?? r.account_note,
    }));
    res.json({ appeals });
  });

  router.post('/admin/appeals/:id/resolve', async (req: AuthedRequest, res) => {
    const body = parse(z.object({ decision: z.enum(['upheld', 'overturned']), note: z.string().trim().min(5, 'Explain the decision.').max(1000) }), req.body);
    const ap = await ctx.db.one<{ id: string; user_id: string; target_type: string; target_id: string; status: string }>('SELECT * FROM appeals WHERE id = $1', [
      String(req.params.id),
    ]);
    if (!ap || ap.status !== 'open') throw new HttpError(409, 'This appeal is already decided.');
    // The person who made the original decision should not judge the appeal.
    const original = await ctx.db.one<{ admin_id: string }>(
      `SELECT admin_id FROM admin_audit_log WHERE target_id = $1 AND action IN ('article.reject', 'article.decline', 'article.takedown', 'campaign.reject', 'advertiser.reject', 'advertiser.suspend')
       ORDER BY created_at DESC LIMIT 1`,
      [ap.target_id]
    );
    if (original?.admin_id === req.authUser!.id && !hasPermission(req, 'admin')) {
      throw new HttpError(403, 'Another editor should review an appeal against your own decision.');
    }
    if (body.decision === 'overturned') {
      if (ap.target_type === 'article') {
        await ctx.db.query(
          `UPDATE articles SET status = CASE WHEN status = 'taken_down' THEN 'published' ELSE 'pending_review' END,
             takedown_reason = NULL, updated_at = now() WHERE id = $1`,
          [ap.target_id]
        );
        await publishMedia(ctx.db, ap.target_id);
        await ctx.db.query(
          `UPDATE media_assets SET moderation_status = 'approved' WHERE moderation_status = 'removed' AND id IN (
             SELECT unnest(ARRAY[attachment_asset_id, video->>'assetId', video->>'captionsAssetId']) FROM articles WHERE id = $1)`,
          [ap.target_id]
        );
      } else if (ap.target_type === 'campaign') {
        await ctx.db.query("UPDATE campaigns SET status = 'draft', review_note = NULL, updated_at = now() WHERE id = $1 AND status = 'rejected'", [ap.target_id]);
      } else {
        await ctx.db.query("UPDATE ad_accounts SET verification_status = 'verified', verification_note = NULL, verified_at = now(), verified_by = $1 WHERE id = $2", [
          req.authUser!.id,
          ap.target_id,
        ]);
      }
    }
    await ctx.db.query('UPDATE appeals SET status = $1, admin_note = $2, resolved_by = $3, resolved_at = now() WHERE id = $4', [
      body.decision,
      body.note,
      req.authUser!.id,
      ap.id,
    ]);
    const appealed = await targetTitle(ctx, ap.target_type, ap.target_id);
    await emailUser(ctx, ap.user_id, (u) => ({ template: 'appeal_resolved', name: u.name, targetTitle: appealed, upheld: body.decision === 'upheld', note: body.note }));
    await notify(ctx.db, ap.user_id, 'appeal_resolved', {
      title: body.decision === 'overturned' ? 'Your appeal was successful' : 'Your appeal was not successful',
      body: body.note,
      link: ap.target_type === 'article' ? '/studio' : '/ads',
    });
    await log(req, `appeal.${body.decision}`, ap.target_type, ap.target_id, { appealId: ap.id, note: body.note });
    res.json({ ok: true });
  });

  // ------------------------------------------------------------ support
  router.get('/admin/support', async (req, res) => {
    const status = z.enum(['open', 'awaiting_reader', 'resolved', 'all']).default('open').parse(req.query.status ?? 'open');
    const rows = await ctx.db.query<{
      id: string;
      ticket_ref: string;
      category: SupportTicket['category'];
      subject: string;
      reference: string | null;
      status: SupportTicket['status'];
      created_at: string;
      updated_at: string;
      user_name: string;
      user_email: string;
      messages: number;
    }>(
      `SELECT t.*, u.name AS user_name, u.email AS user_email, (SELECT count(*)::int FROM support_messages m WHERE m.ticket_id = t.id) AS messages
       FROM support_tickets t JOIN users u ON u.id = t.user_id
       WHERE $1 = 'all' OR t.status = $1 ORDER BY t.updated_at ASC LIMIT 200`,
      [status]
    );
    const tickets: SupportTicket[] = rows.map((t) => ({
      id: t.id,
      ref: t.ticket_ref,
      category: t.category,
      subject: t.subject,
      reference: t.reference,
      status: t.status,
      createdAt: t.created_at,
      updatedAt: t.updated_at,
      userName: t.user_name,
      userEmail: t.user_email,
      messageCount: t.messages,
    }));
    res.json({ tickets });
  });

  router.get('/admin/support/:id', async (req, res) => {
    const t = await ctx.db.one<{
      id: string;
      ticket_ref: string;
      user_id: string;
      category: SupportTicket['category'];
      subject: string;
      reference: string | null;
      status: SupportTicket['status'];
      created_at: string;
      updated_at: string;
      user_name: string;
      user_email: string;
    }>('SELECT t.*, u.name AS user_name, u.email AS user_email FROM support_tickets t JOIN users u ON u.id = t.user_id WHERE t.id = $1', [String(req.params.id)]);
    if (!t) throw new HttpError(404, 'Ticket not found.');
    const messages = await ctx.db.query<{ id: string; is_staff: boolean; body: string; created_at: string; author_name: string }>(
      'SELECT m.id, m.is_staff, m.body, m.created_at, u.name AS author_name FROM support_messages m JOIN users u ON u.id = m.author_id WHERE m.ticket_id = $1 ORDER BY m.created_at',
      [t.id]
    );
    // Context for the agent: the reader's recent payments and unlocks.
    const payments = await ctx.db.query<{ transaction_ref: string; amount_kobo: number; status: string; created_at: string }>(
      'SELECT transaction_ref, amount_kobo, status, created_at FROM payment_transactions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 8',
      [t.user_id]
    );
    const unlocks = await ctx.db.query<{ reading_tx_id: string; title: string; credits_charged: number; status: string; unlocked_at: string }>(
      `SELECT u.reading_tx_id, a.title, u.credits_charged, u.status, u.unlocked_at FROM article_unlocks u JOIN articles a ON a.id = u.article_id
       WHERE u.user_id = $1 ORDER BY u.unlocked_at DESC LIMIT 8`,
      [t.user_id]
    );
    res.json({
      ticket: {
        id: t.id,
        ref: t.ticket_ref,
        category: t.category,
        subject: t.subject,
        reference: t.reference,
        status: t.status,
        createdAt: t.created_at,
        updatedAt: t.updated_at,
        userName: t.user_name,
        userEmail: t.user_email,
        messages: messages.map((m) => ({ id: m.id, fromStaff: m.is_staff, authorName: m.is_staff ? `${m.author_name} (MMS PLUS)` : m.author_name, body: m.body, createdAt: m.created_at })),
      },
      context: {
        payments: payments.map((p) => ({ ref: p.transaction_ref, amountNaira: naira(p.amount_kobo), status: p.status, createdAt: p.created_at })),
        unlocks: unlocks.map((u) => ({ readingTxId: u.reading_tx_id, title: u.title, credits: u.credits_charged, status: u.status, unlockedAt: u.unlocked_at })),
      },
    });
  });

  router.post('/admin/support/:id/reply', async (req: AuthedRequest, res) => {
    const body = parse(z.object({ body: z.string().trim().min(2).max(5000), status: z.enum(['open', 'awaiting_reader', 'resolved']).default('awaiting_reader') }), req.body);
    const t = await ctx.db.one<{ id: string; user_id: string; ticket_ref: string; subject: string }>('SELECT id, user_id, ticket_ref, subject FROM support_tickets WHERE id = $1', [
      String(req.params.id),
    ]);
    if (!t) throw new HttpError(404, 'Ticket not found.');
    await ctx.db.query('INSERT INTO support_messages (id, ticket_id, author_id, is_staff, body) VALUES ($1, $2, $3, true, $4)', [makeId('smg'), t.id, req.authUser!.id, body.body]);
    await ctx.db.query('UPDATE support_tickets SET status = $1, updated_at = now() WHERE id = $2', [body.status, t.id]);
    await emailUser(ctx, t.user_id, (u) => ({
      template: 'support_reply',
      name: u.name,
      subject: t.subject,
      message: body.body.length > 1200 ? `${body.body.slice(0, 1197)}…` : body.body,
      link: `/support/${t.id}`,
      resolved: body.status === 'resolved',
    }));
    await notify(ctx.db, t.user_id, 'support_reply', {
      title: body.status === 'resolved' ? `Resolved: ${t.subject}` : `Support replied: ${t.subject}`,
      body: body.body.slice(0, 280),
      link: `/support/${t.id}`,
    });
    await log(req, 'support.reply', 'support_ticket', t.id, { status: body.status });
    res.json({ ok: true });
  });

  // ------------------------------------------------------------ privacy requests
  router.get('/admin/privacy-requests', superAdmin, async (req, res) => {
    const status = z.enum(['open', 'completed', 'rejected', 'cancelled', 'all']).default('open').parse(req.query.status ?? 'open');
    const settings = await getSettings(ctx.db);
    const rows = await ctx.db.query<{
      id: string;
      user_id: string;
      name: string;
      email: string;
      role: PrivacyRequestRow['userRole'];
      reason: string;
      status: PrivacyRequestRow['status'];
      admin_note: string | null;
      created_at: string;
      resolved_at: string | null;
      purchased: number;
      stories: number;
      ad_balance: number | string;
    }>(
      `SELECT d.*, u.name, u.email, u.role,
         COALESCE((SELECT purchased_credits FROM reader_wallets w WHERE w.user_id = u.id), 0) AS purchased,
         (SELECT count(*)::int FROM articles a WHERE a.author_id = u.id AND a.status = 'published') AS stories,
         COALESCE((SELECT SUM(balance_kobo) FROM ad_accounts x WHERE x.owner_id = u.id), 0) AS ad_balance
       FROM data_requests d JOIN users u ON u.id = d.user_id
       WHERE $1 = 'all' OR d.status = $1 ORDER BY d.created_at ASC`,
      [status]
    );
    const requests: PrivacyRequestRow[] = [];
    for (const r of rows) {
      const bal = await getCreatorBalance(ctx.db, r.user_id, settings);
      requests.push({
        id: r.id,
        userId: r.user_id,
        userName: r.name,
        userEmail: r.email,
        userRole: r.role,
        reason: r.reason,
        status: r.status,
        adminNote: r.admin_note,
        createdAt: r.created_at,
        resolvedAt: r.resolved_at,
        holdings: { purchasedCredits: r.purchased, withdrawableNaira: naira(bal.withdrawableKobo), publishedStories: r.stories, adBalanceNaira: naira(Number(r.ad_balance)) },
      });
    }
    res.json({ requests });
  });

  /**
   * Deletes an account: personal data is removed or anonymised, sessions end,
   * and financial records stay (without the name) for the legally required period.
   */
  router.post('/admin/privacy-requests/:id/complete', superAdmin, async (req: AuthedRequest, res) => {
    const { note } = parse(z.object({ note: z.string().trim().max(1000).default('') }), req.body);
    const d = await ctx.db.one<{ id: string; user_id: string; status: string }>('SELECT * FROM data_requests WHERE id = $1', [String(req.params.id)]);
    if (!d || d.status !== 'open') throw new HttpError(409, 'This request is not open.');
    const user = (await ctx.db.one<{ id: string; email: string; name: string; role: string }>('SELECT id, email, name, role FROM users WHERE id = $1', [d.user_id]))!;
    if (user.role === 'admin') throw new HttpError(400, 'Remove the super admin role before deleting this account.');
    const anon = `deleted-${crypto.randomBytes(6).toString('hex')}@deleted.mmsplus.invalid`;
    await ctx.db.tx(async (q) => {
      await q.query(
        `UPDATE users SET name = 'Deleted account', email = $1, password_hash = $2, bio = '', avatar_url = NULL, status = 'deleted',
           deleted_at = now(), session_version = session_version + 1, notification_prefs = '{}'::jsonb, signup_ip_hash = NULL
         WHERE id = $3`,
        [anon, `deleted:${crypto.randomBytes(16).toString('hex')}`, user.id]
      );
      await q.query('DELETE FROM bookmarks WHERE user_id = $1', [user.id]);
      await q.query('DELETE FROM follows WHERE follower_id = $1 OR creator_id = $1', [user.id]);
      await q.query('DELETE FROM notifications WHERE user_id = $1', [user.id]);
      await q.query('DELETE FROM user_roles WHERE user_id = $1', [user.id]);
      await q.query('DELETE FROM ad_account_members WHERE user_id = $1', [user.id]);
      await q.query('UPDATE content_events SET user_id = NULL WHERE user_id = $1', [user.id]);
      await q.query("UPDATE comments SET body = '[deleted]', status = 'hidden' WHERE user_id = $1", [user.id]);
      await q.query("UPDATE articles SET author_name = 'Former contributor' WHERE author_id = $1", [user.id]);
      await q.query("UPDATE data_requests SET status = 'completed', admin_note = NULLIF($1, ''), resolved_by = $2, resolved_at = now() WHERE id = $3", [
        note,
        req.authUser!.id,
        d.id,
      ]);
    });
    await log(req, 'privacy.delete_account', 'user', user.id, { requestId: d.id });
    // Sent to the address the account had; it no longer exists, so the email carries no account links.
    await ctx.email.send(user.email, { template: 'privacy_request', name: user.name, status: 'completed' });
    res.json({ ok: true });
  });

  router.post('/admin/privacy-requests/:id/reject', superAdmin, async (req: AuthedRequest, res) => {
    const { note } = parse(z.object({ note: z.string().trim().min(5, 'Explain why, for example an unpaid balance or open dispute.').max(1000) }), req.body);
    const d = await ctx.db.one<{ id: string; user_id: string; status: string }>('SELECT * FROM data_requests WHERE id = $1', [String(req.params.id)]);
    if (!d || d.status !== 'open') throw new HttpError(409, 'This request is not open.');
    await ctx.db.query("UPDATE data_requests SET status = 'rejected', admin_note = $1, resolved_by = $2, resolved_at = now() WHERE id = $3", [note, req.authUser!.id, d.id]);
    await notify(ctx.db, d.user_id, 'support_reply', { title: 'About your account deletion request', body: note, link: '/account#privacy' });
    await emailUser(ctx, d.user_id, (u) => ({ template: 'privacy_request', name: u.name, status: 'declined', note }));
    await log(req, 'privacy.reject', 'user', d.user_id, { requestId: d.id, note });
    res.json({ ok: true });
  });

  // ------------------------------------------------------------ staff roles and pricing (super admin)
  router.put('/admin/users/:id/staff-roles', superAdmin, async (req: AuthedRequest, res) => {
    const { roles } = parse(z.object({ roles: z.array(z.enum(['editor', 'finance', 'advertiser'])).max(3) }), req.body);
    const id = String(req.params.id);
    const user = await ctx.db.one<{ id: string; status: string }>('SELECT id, status FROM users WHERE id = $1', [id]);
    if (!user || user.status === 'deleted') throw new HttpError(404, 'User not found.');
    const before = (await ctx.db.query<{ role: StaffRole }>('SELECT role FROM user_roles WHERE user_id = $1', [id])).map((r) => r.role);
    await ctx.db.tx(async (q) => {
      await q.query('DELETE FROM user_roles WHERE user_id = $1', [id]);
      for (const r of new Set(roles)) await q.query('INSERT INTO user_roles (user_id, role, granted_by) VALUES ($1, $2, $3)', [id, r, req.authUser!.id]);
    });
    await log(req, 'user.staff_roles', 'user', id, { before, after: roles });
    const LABEL: Record<string, string> = { editor: 'Editor', finance: 'Finance' };
    const staffNow = [...new Set(roles)].filter((r) => LABEL[r]).sort();
    const staffBefore = before.filter((r) => LABEL[r]).sort();
    if (staffNow.join() !== staffBefore.join()) {
      await emailUser(ctx, id, (u) => ({ template: 'staff_access', name: u.name, roles: staffNow.map((r) => LABEL[r]) }));
    }
    res.json({ ok: true, roles });
  });

  router.patch('/admin/pricing/articles/:id', superAdmin, async (req: AuthedRequest, res) => {
    const body = parse(z.object({ priceCredits: z.coerce.number().int().min(1).max(10_000).nullable(), accessType: z.enum(['free', 'premium']).optional() }), req.body);
    const a = await ctx.db.one<{ id: string; title: string; price_credits: number | null; access_type: string }>('SELECT id, title, price_credits, access_type FROM articles WHERE id = $1', [
      String(req.params.id),
    ]);
    if (!a) throw new HttpError(404, 'Article not found.');
    await ctx.db.query('UPDATE articles SET price_credits = $1, access_type = COALESCE($2, access_type), updated_at = now() WHERE id = $3', [
      body.priceCredits,
      body.accessType ?? null,
      a.id,
    ]);
    await log(req, 'article.pricing', 'article', a.id, {
      title: a.title,
      before: { priceCredits: a.price_credits, accessType: a.access_type },
      after: { priceCredits: body.priceCredits, accessType: body.accessType ?? a.access_type },
    });
    res.json({ ok: true });
  });

  // ------------------------------------------------------------ campaigns review
  router.get('/admin/campaigns', async (req, res) => {
    const kind = z.enum(['promotion', 'ad']).optional().parse(req.query.kind || undefined);
    const status = z.string().max(40).optional().parse(req.query.status || undefined);
    const rows = await ctx.db.query<CampaignRow>(
      `SELECT * FROM campaigns WHERE ($1::text IS NULL OR kind = $1) AND ($2::text IS NULL OR status = $2 OR ($2 = 'live' AND status IN ('active', 'scheduled', 'paused')))
       ORDER BY CASE WHEN status = 'under_review' THEN 0 ELSE 1 END, submitted_at ASC NULLS LAST, created_at DESC LIMIT 200`,
      [kind ?? null, status ?? null]
    );
    res.json({ campaigns: await loadCampaignDtos(ctx.db, rows) });
  });

  router.post('/admin/campaigns/:id/approve', requirePermission('moderation'), async (req: AuthedRequest, res) => {
    const c = await ctx.db.one<CampaignRow & { owner_id: string }>(
      'SELECT c.*, a.owner_id FROM campaigns c JOIN ad_accounts a ON a.id = c.account_id WHERE c.id = $1',
      [String(req.params.id)]
    );
    if (!c || c.status !== 'under_review') throw new HttpError(409, 'Only campaigns in review can be approved.');
    if (c.article_id) {
      const art = await ctx.db.one<{ status: string }>('SELECT status FROM articles WHERE id = $1', [c.article_id]);
      if (art?.status !== 'published') throw new HttpError(409, 'The promoted story is no longer published.');
    }
    const status: CampaignStatus = c.starts_at && new Date(c.starts_at) > new Date() ? 'scheduled' : 'active';
    await ctx.db.query('UPDATE campaigns SET status = $1, review_note = NULL, reviewed_by = $2, reviewed_at = now(), updated_at = now() WHERE id = $3', [
      status,
      req.authUser!.id,
      c.id,
    ]);
    await notify(ctx.db, c.owner_id, 'campaign_status', {
      title: `Approved: ${c.name}`,
      body: status === 'active' ? 'Your campaign is running now.' : `It starts on ${new Date(c.starts_at!).toDateString()}.`,
      link: c.kind === 'promotion' ? '/studio?tab=promotions' : `/ads/campaigns/${c.id}`,
    });
    await emailUser(ctx, c.owner_id, (u) => ({
      template: 'campaign_decision',
      name: u.name,
      campaign: c.name,
      approved: true,
      note: status === 'scheduled' ? `It starts on ${new Date(c.starts_at!).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}.` : null,
      link: c.kind === 'promotion' ? '/studio' : `/ads/campaigns/${c.id}`,
    }));
    await log(req, 'campaign.approve', 'campaign', c.id, { name: c.name, kind: c.kind });
    res.json({ ok: true, status });
  });

  router.post('/admin/campaigns/:id/reject', requirePermission('moderation'), async (req: AuthedRequest, res) => {
    const { note } = parse(z.object({ note: z.string().trim().min(5, 'Tell the advertiser what to change.').max(1000) }), req.body);
    const c = await ctx.db.one<CampaignRow & { owner_id: string }>(
      'SELECT c.*, a.owner_id FROM campaigns c JOIN ad_accounts a ON a.id = c.account_id WHERE c.id = $1',
      [String(req.params.id)]
    );
    if (!c || !['under_review', 'active', 'scheduled', 'paused'].includes(c.status)) throw new HttpError(409, 'This campaign cannot be rejected now.');
    await ctx.db.tx(async (q) => {
      await closeCampaign(q, c.id, 'rejected', 'campaign rejected', req.authUser!.id);
      await q.query('UPDATE campaigns SET review_note = $1, reviewed_by = $2, reviewed_at = now() WHERE id = $3', [note, req.authUser!.id, c.id]);
    });
    await notify(ctx.db, c.owner_id, 'campaign_status', {
      title: `Not approved: ${c.name}`,
      body: `${note} The unspent budget is back on your balance. Edit and resubmit, or appeal.`,
      link: c.kind === 'promotion' ? '/studio?tab=promotions' : `/ads/campaigns/${c.id}`,
    });
    await emailUser(ctx, c.owner_id, (u) => ({
      template: 'campaign_decision',
      name: u.name,
      campaign: c.name,
      approved: false,
      note: `${note} The unspent budget is back on your balance.`,
      link: c.kind === 'promotion' ? '/studio' : `/ads/campaigns/${c.id}`,
    }));
    await log(req, 'campaign.reject', 'campaign', c.id, { name: c.name, note });
    res.json({ ok: true, status: 'rejected' });
  });

  // ------------------------------------------------------------ advertisers
  type AdvertiserRow = AdAccountRow & { owner_name: string; owner_email: string; campaigns: number; spent: number | string };
  const advertiserDto = (r: AdvertiserRow) =>
    toAccountDto(r, 'viewer', { ownerName: r.owner_name, ownerEmail: r.owner_email, campaignCount: r.campaigns, spentNaira: naira(Number(r.spent)) });
  const ADVERTISER_SQL = `SELECT a.*, u.name AS owner_name, u.email AS owner_email,
      (SELECT count(*)::int FROM campaigns c WHERE c.account_id = a.id) AS campaigns,
      (SELECT COALESCE(SUM(spent_kobo), 0) FROM campaigns c WHERE c.account_id = a.id) AS spent
    FROM ad_accounts a JOIN users u ON u.id = a.owner_id`;

  router.get('/admin/advertisers', async (req, res) => {
    const status = z.enum(['pending', 'verified', 'rejected', 'suspended', 'unverified', 'all']).default('pending').parse(req.query.status ?? 'pending');
    const q = z.string().trim().max(100).default('').parse(req.query.q ?? '');
    const rows = await ctx.db.query<AdvertiserRow>(
      `${ADVERTISER_SQL}
       WHERE a.kind = 'business' AND ($1 = 'all' OR a.verification_status = $1)
         AND ($2 = '' OR a.business_name ILIKE '%' || $2 || '%' OR u.email ILIKE '%' || $2 || '%' OR a.registration_number ILIKE '%' || $2 || '%')
       ORDER BY CASE WHEN a.verification_status = 'pending' THEN COALESCE(a.submitted_at, a.created_at) END ASC NULLS LAST, a.created_at DESC
       LIMIT 300`,
      [status, q]
    );
    const counts = await ctx.db.query<{ status: string; n: number }>(
      "SELECT verification_status AS status, count(*)::int AS n FROM ad_accounts WHERE kind = 'business' GROUP BY 1"
    );
    res.json({ accounts: rows.map(advertiserDto), counts: Object.fromEntries(counts.map((c) => [c.status, c.n])) });
  });

  /** Signals that a business may not be what it says, for the reviewer to weigh. */
  const riskSignals = async (a: AdAccountRow): Promise<AdRiskSignal[]> => {
    const out: AdRiskSignal[] = [];
    const host = (() => {
      try {
        return a.website ? new URL(a.website).hostname.replace(/^www\./, '') : '';
      } catch {
        return '';
      }
    })();
    const twins = await ctx.db.query<{ business_name: string; phone: boolean; reg: boolean; site: boolean; status: string }>(
      `SELECT business_name, verification_status AS status,
         (phone <> '' AND phone = $2) AS phone,
         (registration_number <> '' AND upper(registration_number) = upper($3)) AS reg,
         ($4 <> '' AND regexp_replace(lower(website), '^https?://(www\\.)?([^/]+).*$', '\\2') = $4) AS site
       FROM ad_accounts WHERE kind = 'business' AND id <> $1
         AND ((phone <> '' AND phone = $2) OR (registration_number <> '' AND upper(registration_number) = upper($3))
           OR ($4 <> '' AND regexp_replace(lower(website), '^https?://(www\\.)?([^/]+).*$', '\\2') = $4))
       LIMIT 10`,
      [a.id, a.phone, a.registration_number, host]
    );
    for (const t of twins) {
      const what = [t.reg && 'registration number', t.phone && 'phone number', t.site && 'website'].filter(Boolean).join(', ');
      out.push({ level: t.reg || t.status === 'suspended' ? 'high' : 'medium', label: `Same ${what} as ${t.business_name} (${t.status})` });
    }
    const history = (await ctx.db.one<{ rejected: number; refunds: number; spent: number | string; deposits: number | string }>(
      `SELECT (SELECT count(*)::int FROM campaigns WHERE account_id = $1 AND status = 'rejected') AS rejected,
         (SELECT count(*)::int FROM ad_refund_requests WHERE account_id = $1) AS refunds,
         (SELECT COALESCE(SUM(spent_kobo), 0) FROM campaigns WHERE account_id = $1) AS spent,
         (SELECT COALESCE(SUM(amount_kobo), 0) FROM campaign_ledger WHERE account_id = $1 AND entry_type = 'deposit') AS deposits`,
      [a.id]
    ))!;
    if (history.rejected >= 3) out.push({ level: 'medium', label: `${history.rejected} campaigns rejected` });
    if ((a.resubmissions ?? 0) >= 3) out.push({ level: 'medium', label: `Resubmitted ${a.resubmissions} times` });
    if (history.refunds > 0 && Number(history.spent) === 0 && Number(history.deposits) > 0) {
      out.push({ level: 'medium', label: 'Paid in and asked for a refund without running an ad' });
    }
    if (a.verification_status === 'pending' && !(a.documents ?? []).length) out.push({ level: 'medium', label: 'No documents uploaded' });
    if (a.country === 'NG' && !a.registration_number) out.push({ level: 'medium', label: 'No CAC registration number given' });
    return out;
  };

  router.get('/admin/advertisers/:id', async (req, res) => {
    const row = await ctx.db.one<AdvertiserRow>(`${ADVERTISER_SQL} WHERE a.id = $1 AND a.kind = 'business'`, [String(req.params.id)]);
    if (!row) throw new HttpError(404, 'Business not found.');
    const campaigns = await ctx.db.query<CampaignRow>('SELECT * FROM campaigns WHERE account_id = $1 ORDER BY created_at DESC LIMIT 20', [row.id]);
    res.json({
      account: advertiserDto(row),
      history: await accountHistory(ctx, row.id, true),
      risks: await riskSignals(row),
      campaigns: await loadCampaignDtos(ctx.db, campaigns),
    });
  });

  router.post('/admin/advertisers/:id/:decision', requirePermission('moderation'), async (req: AuthedRequest, res) => {
    const decision = z.enum(['verify', 'reject', 'suspend', 'reinstate']).parse(req.params.decision);
    const { note, reasons } = parse(
      z.object({
        note: z.string().trim().max(1000).default(''),
        reasons: z.array(z.enum(AD_REJECTION_REASONS.map((r) => r.id) as [string, ...string[]])).max(AD_REJECTION_REASONS.length).default([]),
      }),
      req.body
    );
    if (decision === 'reject' && !reasons.length && note.length < 5) throw new HttpError(400, 'Tick what needs fixing, or write a note the business will see.');
    if (decision === 'suspend' && note.length < 5) throw new HttpError(400, 'Give the reason the business will see.');
    const a = await ctx.db.one<AdAccountRow>("SELECT * FROM ad_accounts WHERE id = $1 AND kind = 'business'", [String(req.params.id)]);
    if (!a) throw new HttpError(404, 'Business not found.');
    if (decision === 'reinstate' && a.verification_status !== 'suspended') throw new HttpError(409, 'Only suspended businesses can be reinstated.');
    // A reinstated business that was verified before goes straight back to verified; otherwise it is checked again.
    const status =
      decision === 'verify' ? 'verified' : decision === 'reject' ? 'rejected' : decision === 'suspend' ? 'suspended' : a.verified_at ? 'verified' : 'pending';
    const kept = decision === 'reject' ? reasons : [];
    await ctx.db.query(
      `UPDATE ad_accounts SET verification_status = $1, verification_note = NULLIF($2, ''), rejection_reasons = $5,
         verified_at = CASE WHEN $1 = 'verified' THEN COALESCE(verified_at, now()) ELSE verified_at END, verified_by = $3
       WHERE id = $4`,
      [status, note, req.authUser!.id, a.id, kept]
    );
    await ctx.db.query('INSERT INTO ad_account_events (id, account_id, status, note, reasons, actor_id) VALUES ($1, $2, $3, $4, $5, $6)', [
      makeId('aev'),
      a.id,
      decision === 'reinstate' ? 'reinstated' : status,
      note || null,
      kept,
      req.authUser!.id,
    ]);
    if (status === 'suspended') {
      // Suspension stops every running campaign and returns unspent budget.
      const running = await ctx.db.query<{ id: string }>("SELECT id FROM campaigns WHERE account_id = $1 AND status IN ('active', 'scheduled', 'paused', 'under_review')", [a.id]);
      for (const c of running) await ctx.db.tx((q) => closeCampaign(q, c.id, 'completed', 'advertiser suspended', req.authUser!.id));
    }
    const labels = kept.map((id) => AD_REJECTION_REASONS.find((r) => r.id === id)?.label ?? id);
    const name = a.business_name || 'your business';
    await notify(ctx.db, a.owner_id, 'advertiser_verification', {
      title:
        decision === 'reinstate'
          ? `${name} can advertise again`
          : status === 'verified'
            ? `${name} is verified`
            : status === 'rejected'
              ? `Changes needed to verify ${name}`
              : `${name} is suspended`,
      body: status === 'verified' ? 'You can now submit ad campaigns.' : [labels.join('. '), note].filter(Boolean).join(' ') || 'Open Ads Manager for details.',
      link: '/ads',
    });
    await emailUser(ctx, a.owner_id, (u) => ({
      template: 'advertiser_verification',
      name: u.name,
      accountName: name,
      approved: status === 'verified',
      suspended: status === 'suspended',
      reinstated: decision === 'reinstate',
      note: note || null,
      reasons: labels,
    }));
    await log(req, `advertiser.${decision}`, 'ad_account', a.id, { business: a.business_name, note, reasons: kept });
    res.json({ ok: true, status });
  });

  /** Opens a business's verification document for the reviewer. */
  router.get('/admin/advertisers/:id/documents/:assetId', requirePermission('moderation'), async (req: AuthedRequest, res) => {
    const a = await ctx.db.one<AdAccountRow>("SELECT * FROM ad_accounts WHERE id = $1 AND kind = 'business'", [String(req.params.id)]);
    const doc = (a?.documents ?? []).find((d) => d.assetId === String(req.params.assetId));
    const asset = doc ? await loadAsset(ctx.db, doc.assetId) : null;
    if (!a || !asset) throw new HttpError(404, 'Document not found.');
    await log(req, 'advertiser.document_view', 'ad_account', a.id, { document: doc!.name });
    res.setHeader('Cache-Control', 'private, no-store');
    res.redirect(302, await deliveryUrl(ctx, asset, req.header('x-vercel-oidc-token') ?? undefined));
  });

  // ------------------------------------------------------------ business categories
  router.get('/admin/ad-categories', async (_req, res) => {
    const rows = await ctx.db.query<{ id: string; label: string; sort_order: number; active: boolean; accounts: number }>(
      `SELECT c.*, (SELECT count(*)::int FROM ad_accounts a WHERE a.kind = 'business' AND a.category = c.label) AS accounts
       FROM ad_business_categories c ORDER BY c.sort_order, c.label`
    );
    const other = await ctx.db.query<{ label: string; n: number }>(
      "SELECT category_other AS label, count(*)::int AS n FROM ad_accounts WHERE kind = 'business' AND category = 'Other' AND category_other <> '' GROUP BY 1 ORDER BY n DESC LIMIT 20"
    );
    const categories: AdBusinessCategory[] = rows.map((r) => ({ id: r.id, label: r.label, sortOrder: r.sort_order, active: r.active, accounts: r.accounts }));
    res.json({ categories, otherAnswers: other.map((o) => ({ label: o.label, count: o.n })) });
  });

  const categoryLabel = z.string().trim().min(3, 'Name the category.').max(80).refine((v) => v.toLowerCase() !== 'other', 'Other is always offered.');

  router.post('/admin/ad-categories', requirePermission('moderation'), async (req: AuthedRequest, res) => {
    const { label } = parse(z.object({ label: categoryLabel }), req.body);
    const id = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || makeId('cat');
    const max = (await ctx.db.one<{ m: number }>('SELECT COALESCE(MAX(sort_order), 0)::int AS m FROM ad_business_categories'))!.m;
    try {
      await ctx.db.query('INSERT INTO ad_business_categories (id, label, sort_order) VALUES ($1, $2, $3)', [id, label, max + 10]);
    } catch {
      throw new HttpError(409, 'That category already exists.');
    }
    await log(req, 'ad_category.create', 'ad_category', id, { label });
    res.status(201).json({ ok: true, id });
  });

  router.patch('/admin/ad-categories/:id', requirePermission('moderation'), async (req: AuthedRequest, res) => {
    const body = parse(z.object({ label: categoryLabel.optional(), active: z.boolean().optional(), sortOrder: z.coerce.number().int().min(0).max(10_000).optional() }), req.body);
    const c = await ctx.db.one<{ id: string; label: string }>('SELECT id, label FROM ad_business_categories WHERE id = $1', [String(req.params.id)]);
    if (!c) throw new HttpError(404, 'Category not found.');
    try {
      await ctx.db.tx(async (q) => {
        await q.query(
          'UPDATE ad_business_categories SET label = COALESCE($1, label), active = COALESCE($2, active), sort_order = COALESCE($3, sort_order) WHERE id = $4',
          [body.label ?? null, body.active ?? null, body.sortOrder ?? null, c.id]
        );
        // Businesses keep the category they chose under its new name.
        if (body.label && body.label !== c.label) await q.query("UPDATE ad_accounts SET category = $1 WHERE kind = 'business' AND category = $2", [body.label, c.label]);
      });
    } catch {
      throw new HttpError(409, 'Another category already has that name.');
    }
    await log(req, 'ad_category.update', 'ad_category', c.id, { before: c.label, ...body });
    res.json({ ok: true });
  });

  /** Removes a category nobody uses; one in use can only be hidden. */
  router.delete('/admin/ad-categories/:id', requirePermission('moderation'), async (req: AuthedRequest, res) => {
    const c = await ctx.db.one<{ id: string; label: string }>('SELECT id, label FROM ad_business_categories WHERE id = $1', [String(req.params.id)]);
    if (!c) throw new HttpError(404, 'Category not found.');
    const used = await ctx.db.one("SELECT 1 FROM ad_accounts WHERE kind = 'business' AND category = $1", [c.label]);
    if (used) throw new HttpError(409, 'Businesses use this category. Hide it instead, so new businesses cannot choose it.');
    await ctx.db.query('DELETE FROM ad_business_categories WHERE id = $1', [c.id]);
    await log(req, 'ad_category.delete', 'ad_category', c.id, { label: c.label });
    res.json({ ok: true });
  });

  // ------------------------------------------------------------ ad billing (finance)
  router.post('/admin/ad-accounts/:id/adjust', requirePermission('finance'), async (req: AuthedRequest, res) => {
    const body = parse(
      z.object({
        amountNaira: z.coerce.number().refine((v) => v !== 0, 'Enter an amount.').refine((v) => Math.abs(v) <= 50_000_000, 'That is too large.'),
        reason: z.string().trim().min(10, 'Record why (for example, an invoice paid by bank transfer).').max(500),
      }),
      req.body
    );
    const a = await ctx.db.one<AdAccountRow>('SELECT * FROM ad_accounts WHERE id = $1', [String(req.params.id)]);
    if (!a) throw new HttpError(404, 'Ad account not found.');
    const kobo = nairaToKobo(Math.abs(body.amountNaira)) * Math.sign(body.amountNaira);
    const balance = await ctx.db.tx((q) =>
      postLedger(q, { accountId: a.id, type: 'adjustment', amountKobo: kobo, balanceDelta: kobo, referenceId: `ADJ-${Date.now()}`, description: body.reason, actorId: req.authUser!.id })
    );
    await log(req, 'ad_account.adjust', 'ad_account', a.id, { amountNaira: body.amountNaira, reason: body.reason });
    await emailUser(ctx, a.owner_id, (u) => ({
      template: 'ad_account_credit',
      name: u.name,
      accountName: a.business_name || 'your ad account',
      amount: `${body.amountNaira < 0 ? '−' : '+'}₦${Math.abs(body.amountNaira).toLocaleString('en-NG')}`,
      kind: 'adjustment',
      note: body.reason,
    }));
    res.json({ ok: true, balanceNaira: naira(balance) });
  });

  router.post('/admin/ad-accounts/:id/refund', requirePermission('finance'), async (req: AuthedRequest, res) => {
    const body = parse(
      z.object({
        amountNaira: z.coerce.number().min(1).max(50_000_000),
        reference: z.string().trim().min(4, 'Enter the Paystack refund or bank transfer reference.').max(80),
        reason: z.string().trim().min(5).max(500),
      }),
      req.body
    );
    const a = await ctx.db.one<AdAccountRow>('SELECT * FROM ad_accounts WHERE id = $1', [String(req.params.id)]);
    if (!a) throw new HttpError(404, 'Ad account not found.');
    const kobo = nairaToKobo(body.amountNaira);
    const balance = await ctx.db.tx((q) =>
      postLedger(q, {
        accountId: a.id,
        type: 'refund',
        amountKobo: -kobo,
        balanceDelta: -kobo,
        referenceId: body.reference,
        description: `Refunded to advertiser: ${body.reason}`,
        actorId: req.authUser!.id,
      })
    );
    await log(req, 'ad_account.refund', 'ad_account', a.id, { amountNaira: body.amountNaira, reference: body.reference, reason: body.reason });
    await emailUser(ctx, a.owner_id, (u) => ({
      template: 'ad_account_credit',
      name: u.name,
      accountName: a.business_name || 'your ad account',
      amount: `₦${body.amountNaira.toLocaleString('en-NG')}`,
      kind: 'refund',
      note: `${body.reason} (reference ${body.reference})`,
    }));
    res.json({ ok: true, balanceNaira: naira(balance) });
  });

  /** Advertising revenue for the platform revenue ledger: what campaigns actually delivered. */
  router.get('/admin/campaign-ledger', requirePermission('finance'), async (_req, res) => {
    const totals = await ctx.db.query<{ kind: string; spent: number | string; deposits: number | string; balances: number | string; refunds: number | string }>(
      `SELECT a.kind,
         COALESCE((SELECT SUM(c.spent_kobo) FROM campaigns c JOIN ad_accounts x ON x.id = c.account_id WHERE x.kind = a.kind), 0) AS spent,
         COALESCE(SUM(l.amount_kobo) FILTER (WHERE l.entry_type = 'deposit'), 0) AS deposits,
         COALESCE((SELECT SUM(balance_kobo) FROM ad_accounts y WHERE y.kind = a.kind), 0) AS balances,
         COALESCE(-SUM(l.amount_kobo) FILTER (WHERE l.entry_type = 'refund'), 0) AS refunds
       FROM ad_accounts a LEFT JOIN campaign_ledger l ON l.account_id = a.id GROUP BY a.kind`
    );
    res.json({
      totals: totals.map((t) => ({
        kind: t.kind,
        revenueNaira: naira(Number(t.spent)),
        depositsNaira: naira(Number(t.deposits)),
        unusedBalanceNaira: naira(Number(t.balances)),
        refundsNaira: naira(Number(t.refunds)),
      })),
    });
  });

  /** Every advertising payment, newest first, with filters for status and a search over reference, account or email. */
  router.get('/admin/ad-transactions', requirePermission('finance'), async (req, res) => {
    const status = z.enum(['all', 'pending', 'verified', 'failed', 'abandoned']).default('all').parse(req.query.status ?? 'all');
    const q = z.string().trim().max(100).default('').parse(req.query.q ?? '');
    const days = z.coerce.number().int().min(1).max(365).default(90).parse(req.query.days ?? 90);
    const rows = await ctx.db.query<{
      id: string;
      payment_ref: string;
      account_id: string;
      kind: 'creator' | 'business';
      business_name: string;
      owner_name: string;
      owner_email: string;
      amount_kobo: number | string;
      status: AdTransactionRow['status'];
      channel: string | null;
      campaign_name: string | null;
      failure_reason: string | null;
      created_at: string;
      verified_at: string | null;
    }>(
      `SELECT p.id, p.payment_ref, p.account_id, a.kind, a.business_name, u.name AS owner_name, u.email AS owner_email, p.amount_kobo, p.status,
         p.gateway_channel AS channel, c.name AS campaign_name, p.failure_reason, p.created_at, p.verified_at
       FROM campaign_payments p JOIN ad_accounts a ON a.id = p.account_id JOIN users u ON u.id = a.owner_id
       LEFT JOIN campaigns c ON c.id = p.campaign_id
       WHERE p.created_at > now() - ($1 || ' days')::interval AND ($2 = 'all' OR p.status = $2)
         AND ($3 = '' OR p.payment_ref ILIKE '%' || $3 || '%' OR a.business_name ILIKE '%' || $3 || '%' OR u.email ILIKE '%' || $3 || '%')
       ORDER BY p.created_at DESC LIMIT 300`,
      [String(days), status, q]
    );
    const totals = (await ctx.db.one<{ verified: number | string; count: number; pending: number; failed: number }>(
      `SELECT COALESCE(SUM(amount_kobo) FILTER (WHERE status = 'verified'), 0)::bigint AS verified,
         count(*) FILTER (WHERE status = 'verified')::int AS count,
         count(*) FILTER (WHERE status = 'pending')::int AS pending,
         count(*) FILTER (WHERE status IN ('failed', 'abandoned'))::int AS failed
       FROM campaign_payments WHERE created_at > now() - ($1 || ' days')::interval`,
      [String(days)]
    ))!;
    const transactions: AdTransactionRow[] = rows.map((r) => ({
      id: r.id,
      ref: r.payment_ref,
      accountId: r.account_id,
      accountName: r.kind === 'business' ? r.business_name : `${r.owner_name} (story promotions)`,
      accountKind: r.kind,
      ownerEmail: r.owner_email,
      amountNaira: naira(Number(r.amount_kobo)),
      status: r.status,
      channel: r.channel,
      campaignName: r.campaign_name,
      failureReason: r.failure_reason,
      createdAt: r.created_at,
      verifiedAt: r.verified_at,
    }));
    res.json({
      transactions,
      totals: { paidNaira: naira(Number(totals.verified)), paidCount: totals.count, pending: totals.pending, failed: totals.failed },
    });
  });

  /** Delivery and quality across the ad network: valid and filtered traffic, reach, clicks and revenue. */
  router.get('/admin/ad-analytics', async (req, res) => {
    const days = z.coerce.number().int().min(1).max(180).default(30).parse(req.query.days ?? 30);
    const since = `CURRENT_DATE - ${days - 1}`;
    const t = (await ctx.db.one<{ imps: number; invalid: number; reach: number; clicks: number; revenue: number | string }>(
      `SELECT count(*) FILTER (WHERE event_type = 'impression' AND valid)::int AS imps,
         count(*) FILTER (WHERE event_type = 'impression' AND NOT valid)::int AS invalid,
         count(DISTINCT viewer_key) FILTER (WHERE event_type = 'impression' AND valid)::int AS reach,
         count(*) FILTER (WHERE event_type = 'click' AND valid)::int AS clicks,
         COALESCE(SUM(cost_kobo) FILTER (WHERE valid), 0)::bigint AS revenue
       FROM ad_events WHERE day >= ${since}`
    ))!;
    const live = (await ctx.db.one<{ active: number; advertisers: number }>(
      "SELECT count(*) FILTER (WHERE status = 'active')::int AS active, count(DISTINCT account_id) FILTER (WHERE status IN ('active', 'scheduled', 'paused'))::int AS advertisers FROM campaigns"
    ))!;
    const daily = await ctx.db.query<{ day: string; imps: number; invalid: number; clicks: number; revenue: number | string }>(
      `SELECT d::date::text AS day,
         count(e.id) FILTER (WHERE e.event_type = 'impression' AND e.valid)::int AS imps,
         count(e.id) FILTER (WHERE e.event_type = 'impression' AND NOT e.valid)::int AS invalid,
         count(e.id) FILTER (WHERE e.event_type = 'click' AND e.valid)::int AS clicks,
         COALESCE(SUM(e.cost_kobo) FILTER (WHERE e.valid), 0)::bigint AS revenue
       FROM generate_series(${since}, CURRENT_DATE, interval '1 day') d LEFT JOIN ad_events e ON e.day = d::date
       GROUP BY d ORDER BY d`
    );
    const reasons = await ctx.db.query<{ reason: string; count: number }>(
      `SELECT COALESCE(invalid_reason, 'unknown') AS reason, count(*)::int AS count FROM ad_events WHERE day >= ${since} AND NOT valid GROUP BY 1 ORDER BY count DESC`
    );
    const placements = await ctx.db.query<{ placement: string; impressions: number; clicks: number }>(
      `SELECT placement, count(*) FILTER (WHERE event_type = 'impression')::int AS impressions, count(*) FILTER (WHERE event_type = 'click')::int AS clicks
       FROM ad_events WHERE day >= ${since} AND valid GROUP BY 1 ORDER BY impressions DESC`
    );
    const devices = await ctx.db.query<{ device: string; impressions: number; clicks: number }>(
      `SELECT COALESCE(device, 'unknown') AS device, count(*) FILTER (WHERE event_type = 'impression')::int AS impressions,
         count(*) FILTER (WHERE event_type = 'click')::int AS clicks
       FROM ad_events WHERE day >= ${since} AND valid GROUP BY 1 ORDER BY impressions DESC`
    );
    const top = await ctx.db.query<{ id: string; name: string; kind: string; business_name: string; owner_name: string; imps: number; invalid: number; clicks: number; spent: number | string }>(
      `SELECT c.id, c.name, a.kind, a.business_name, u.name AS owner_name,
         count(e.id) FILTER (WHERE e.event_type = 'impression' AND e.valid)::int AS imps,
         count(e.id) FILTER (WHERE e.event_type = 'impression' AND NOT e.valid)::int AS invalid,
         count(e.id) FILTER (WHERE e.event_type = 'click' AND e.valid)::int AS clicks,
         COALESCE(SUM(e.cost_kobo) FILTER (WHERE e.valid), 0)::bigint AS spent
       FROM ad_events e JOIN campaigns c ON c.id = e.campaign_id JOIN ad_accounts a ON a.id = c.account_id JOIN users u ON u.id = a.owner_id
       WHERE e.day >= ${since}
       GROUP BY c.id, c.name, a.kind, a.business_name, u.name ORDER BY imps DESC LIMIT 15`
    );
    const rate = (bad: number, good: number) => (bad + good ? Math.round((bad / (bad + good)) * 1000) / 10 : 0);
    const data: AdminAdAnalytics = {
      days,
      totals: {
        impressions: t.imps,
        invalid: t.invalid,
        invalidRate: rate(t.invalid, t.imps),
        reach: t.reach,
        clicks: t.clicks,
        ctr: t.imps ? Math.round((t.clicks / t.imps) * 10000) / 100 : 0,
        revenueNaira: naira(Number(t.revenue)),
        activeCampaigns: live.active,
        advertisers: live.advertisers,
      },
      daily: daily.map((d) => ({ date: d.day, impressions: d.imps, invalid: d.invalid, clicks: d.clicks, revenueNaira: naira(Number(d.revenue)) })),
      invalidReasons: reasons,
      placements,
      devices,
      topCampaigns: top.map((r) => ({
        id: r.id,
        name: r.name,
        accountName: r.kind === 'business' ? r.business_name : r.owner_name,
        impressions: r.imps,
        clicks: r.clicks,
        spentNaira: naira(Number(r.spent)),
        invalidRate: rate(r.invalid, r.imps),
      })),
    };
    res.json(data);
  });

  // ------------------------------------------------------------ ad balance refund requests (finance)
  const REFUND_SQL = `SELECT r.*, CASE WHEN a.kind = 'business' THEN a.business_name ELSE 'Story promotions' END AS account_name,
      u.name AS owner_name, u.email AS owner_email, a.balance_kobo
    FROM ad_refund_requests r JOIN ad_accounts a ON a.id = r.account_id JOIN users u ON u.id = r.user_id`;

  router.get('/admin/ad-refund-requests', requirePermission('finance'), async (req, res) => {
    const status = z.enum(['open', 'paid', 'rejected', 'all']).default('open').parse(req.query.status ?? 'open');
    const rows = await ctx.db.query<RefundRequestRow>(`${REFUND_SQL} WHERE ($1 = 'all' OR r.status = $1) ORDER BY r.created_at ${status === 'open' ? 'ASC' : 'DESC'} LIMIT 200`, [status]);
    res.json({ requests: rows.map((r) => toRefundRequestDto(r, { staff: true })) });
  });

  /** Records the payout: the amount leaves the balance as a refund in the ledger, and the advertiser is told. */
  router.post('/admin/ad-refund-requests/:id/pay', requirePermission('finance'), async (req: AuthedRequest, res) => {
    const body = parse(
      z.object({
        payoutReference: z.string().trim().min(4, 'Enter the bank transfer or Paystack refund reference.').max(80),
        amountNaira: z.coerce.number().min(1).max(100_000_000).optional(),
        note: z.string().trim().max(500).default(''),
      }),
      req.body
    );
    const r = await ctx.db.one<RefundRequestRow & { owner_id: string }>(
      `${REFUND_SQL.replace('a.balance_kobo', 'a.balance_kobo, a.owner_id')} WHERE r.id = $1`,
      [String(req.params.id)]
    );
    if (!r) throw new HttpError(404, 'Request not found.');
    if (r.status !== 'open') throw new HttpError(409, 'This request has already been answered.');
    const kobo = body.amountNaira === undefined ? Number(r.amount_kobo) : nairaToKobo(body.amountNaira);
    if (kobo > Number(r.amount_kobo)) throw new HttpError(400, 'You cannot pay more than was asked for.');
    const balance = await ctx.db.tx(async (q) => {
      const claimed = await q.run("UPDATE ad_refund_requests SET status = 'paid', amount_kobo = $1, payout_reference = $2, admin_note = NULLIF($3, ''), resolved_by = $4, resolved_at = now() WHERE id = $5 AND status = 'open'", [
        kobo,
        body.payoutReference,
        body.note,
        req.authUser!.id,
        r.id,
      ]);
      if (!claimed) throw new HttpError(409, 'This request has already been answered.');
      return postLedger(q, {
        accountId: r.account_id,
        type: 'refund',
        amountKobo: -kobo,
        balanceDelta: -kobo,
        referenceId: body.payoutReference,
        description: `Unused balance refunded (${r.request_ref})`,
        actorId: req.authUser!.id,
      });
    });
    await log(req, 'ad_refund_request.pay', 'ad_account', r.account_id, { ref: r.request_ref, amountNaira: naira(kobo), payoutReference: body.payoutReference });
    await notify(ctx.db, r.user_id, 'ad_refund', {
      title: `Refund sent: ₦${naira(kobo).toLocaleString('en-NG')}`,
      body: `We paid your unused ad balance back (reference ${body.payoutReference}).`,
      link: '/ads?tab=billing',
    });
    await emailUser(ctx, r.user_id, (u) => ({
      template: 'ad_account_credit',
      name: u.name,
      accountName: r.account_name ?? 'your ad account',
      amount: `₦${naira(kobo).toLocaleString('en-NG')}`,
      kind: 'refund',
      note: `Unused balance paid back to you, reference ${body.payoutReference}.${body.note ? ` ${body.note}` : ''}`,
    }));
    res.json({ ok: true, balanceNaira: naira(balance) });
  });

  router.post('/admin/ad-refund-requests/:id/reject', requirePermission('finance'), async (req: AuthedRequest, res) => {
    const { note } = parse(z.object({ note: z.string().trim().min(5, 'Tell the advertiser why.').max(500) }), req.body);
    const r = await ctx.db.one<RefundRequestRow>(`${REFUND_SQL} WHERE r.id = $1`, [String(req.params.id)]);
    if (!r) throw new HttpError(404, 'Request not found.');
    const done = await ctx.db.run("UPDATE ad_refund_requests SET status = 'rejected', admin_note = $1, resolved_by = $2, resolved_at = now() WHERE id = $3 AND status = 'open'", [
      note,
      req.authUser!.id,
      r.id,
    ]);
    if (!done) throw new HttpError(409, 'This request has already been answered.');
    await log(req, 'ad_refund_request.reject', 'ad_account', r.account_id, { ref: r.request_ref, note });
    await notify(ctx.db, r.user_id, 'ad_refund', { title: 'Refund request declined', body: note, link: '/ads?tab=billing' });
    await emailUser(ctx, r.user_id, (u) => ({
      template: 'ad_refund_request',
      name: u.name,
      accountName: r.account_name ?? 'your ad account',
      amount: `₦${naira(Number(r.amount_kobo)).toLocaleString('en-NG')}`,
      reference: r.request_ref,
      status: 'declined',
      note,
    }));
    res.json({ ok: true });
  });

  // ------------------------------------------------------------ media library
  router.get('/admin/media', async (_req, res) => {
    const rows = await ctx.db.query<{
      id: string;
      kind: MediaAssetDto['kind'];
      access: MediaAssetDto['access'];
      original_name: string;
      content_type: string;
      size_bytes: number | string;
      duration_seconds: number | null;
      processing_status: MediaAssetDto['processingStatus'];
      moderation_status: MediaAssetDto['moderationStatus'];
      created_at: string;
      owner_name: string;
    }>('SELECT m.*, u.name AS owner_name FROM media_assets m JOIN users u ON u.id = m.owner_id ORDER BY m.created_at DESC LIMIT 300');
    res.json({
      assets: rows.map((m) => ({
        id: m.id,
        kind: m.kind,
        access: m.access,
        name: m.original_name,
        contentType: m.content_type,
        sizeBytes: Number(m.size_bytes),
        durationSeconds: m.duration_seconds,
        processingStatus: m.processing_status,
        moderationStatus: m.moderation_status,
        createdAt: m.created_at,
        ownerName: m.owner_name,
        usedIn: [],
      })),
      privateStore: privateStoreMode(ctx) !== null,
    });
  });

  router.post('/admin/media/:id/remove', async (req: AuthedRequest, res) => {
    const { reason } = parse(z.object({ reason: z.string().trim().min(5).max(500) }), req.body);
    const changed = await ctx.db.run("UPDATE media_assets SET moderation_status = 'removed' WHERE id = $1", [String(req.params.id)]);
    if (!changed) throw new HttpError(404, 'File not found.');
    await log(req, 'media.remove', 'media', String(req.params.id), { reason });
    res.json({ ok: true });
  });

  return router;
}
