import { type Request, Router } from 'express';
import { z } from 'zod';
import type {
  AppealRecord,
  ArticleSummary,
  FollowedCreator,
  NotificationItem,
  NotificationPrefs,
  PrivacyStatus,
  ReadingHistoryItem,
  SupportTicket,
  SupportTicketDetail,
} from '../../src/types/mms.ts';
import { type AuthedRequest, requireAuth } from '../auth.ts';
import type { AppContext } from '../context.ts';
import { HttpError, clientIp, makeId, makeRef, parse, sha256 } from '../http.ts';
import { loadViewerState, SUMMARY_COLUMNS, toSummary } from '../services/articles.ts';
import { rateLimit } from '../services/guards.ts';
import { emailStaff, emailUser, targetTitle } from '../services/mailer.ts';
import { readPrefs } from '../services/notify.ts';
import { getSettings } from '../services/settings.ts';
import type { ArticleRow } from '../services/wallet.ts';

/** Crawlers, link previews and scripted clients. Their events are never counted. */
export const BOT_UA = /bot|crawl|spider|slurp|facebookexternalhit|whatsapp|telegram|preview|headless|lighthouse|pingdom|curl|wget|python-requests|node-fetch|axios|okhttp|go-http/i;

export function isBot(req: Request): boolean {
  const ua = String(req.headers['user-agent'] ?? '');
  return ua.length < 10 || BOT_UA.test(ua);
}

/**
 * Who is looking, for de-duplication only: the account for signed-in readers,
 * otherwise a daily-rotating hash of address and browser (no cookie is set).
 */
export function visitorKey(req: AuthedRequest, salt: string): string {
  if (req.authUser) return `u:${req.authUser.id}`;
  const day = new Date().toISOString().slice(0, 10);
  return `a:${sha256(`${salt}|${clientIp(req)}|${req.headers['user-agent'] ?? ''}|${day}`).slice(0, 24)}`;
}

const TICKET_CATEGORIES = ['failed_payment', 'missing_credits', 'duplicate_deduction', 'access_problem', 'ad_dispute', 'payout_delay', 'account', 'other'] as const;
const REPORT_REASONS = ['copyright', 'misleading', 'hate', 'harassment', 'illegal', 'sexual', 'spam', 'privacy', 'other'] as const;

export function createEngagementRouter(ctx: AppContext): Router {
  const router = Router();

  /**
   * Measurement. A view is a story open; a qualified read is 30+ seconds on the page
   * with at least half the readable text scrolled; a qualified video view is 30+
   * seconds watched (or half of a shorter video). One of each per visitor per day.
   */
  router.post('/events', async (req: AuthedRequest, res) => {
    const body = parse(
      z.object({
        kind: z.enum(['open', 'qualified_read', 'video_start', 'video_qualified', 'share', 'profile_visit']),
        articleId: z.string().max(80).optional(),
        creatorId: z.string().max(80).optional(),
        watchSeconds: z.coerce.number().int().min(0).max(24 * 3600).optional(),
      }),
      req.body
    );
    if (isBot(req)) {
      res.json({ counted: false, reason: 'bot' });
      return;
    }
    const key = visitorKey(req, ctx.config.ipHashSalt);
    await rateLimit(ctx.db, `events:${key}`, 240, 60 * 60);

    let articleId: string | null = null;
    let creatorId: string;
    if (body.kind === 'profile_visit') {
      const creator = await ctx.db.one<{ id: string }>("SELECT id FROM users WHERE id = $1 AND status = 'active'", [body.creatorId ?? '']);
      if (!creator) throw new HttpError(404, 'Creator not found.');
      creatorId = creator.id;
    } else {
      const article = await ctx.db.one<{ id: string; author_id: string }>(
        "SELECT id, author_id FROM articles WHERE (id = $1 OR slug = $1) AND status = 'published'",
        [body.articleId ?? '']
      );
      if (!article) throw new HttpError(404, 'Article not found.');
      articleId = article.id;
      creatorId = article.author_id;
    }
    // Creators reading their own work are not an audience.
    if (req.authUser?.id === creatorId) {
      res.json({ counted: false, reason: 'owner' });
      return;
    }
    const subject = articleId ?? `profile:${creatorId}`;
    const watch = body.watchSeconds ?? 0;
    const inserted = await ctx.db.run(
      `INSERT INTO content_events (id, subject, article_id, creator_id, user_id, visitor_key, kind, watch_seconds)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (subject, visitor_key, kind, day) DO UPDATE
         SET watch_seconds = GREATEST(content_events.watch_seconds, EXCLUDED.watch_seconds), updated_at = now()`,
      [makeId('evt'), subject, articleId, creatorId, req.authUser?.id ?? null, key, body.kind, watch]
    );
    res.json({ counted: inserted > 0 });
  });

  // Reading history (signed-in readers): most recent open per story.
  router.get('/me/history', requireAuth, async (req: AuthedRequest, res) => {
    const userId = req.authUser!.id;
    const settings = await getSettings(ctx.db);
    const rows = await ctx.db.query<ArticleRow & { last_read_at: string }>(
      `SELECT ${SUMMARY_COLUMNS}, h.last_read_at FROM (
         SELECT article_id, max(updated_at) AS last_read_at FROM content_events
         WHERE user_id = $1 AND kind = 'open' AND article_id IS NOT NULL GROUP BY article_id
       ) h JOIN articles a ON a.id = h.article_id
       WHERE a.status IN ('published', 'archived')
       ORDER BY h.last_read_at DESC LIMIT 100`,
      [userId]
    );
    const viewer = await loadViewerState(ctx.db, userId, rows.map((r) => r.id));
    const items: ReadingHistoryItem[] = rows.map((r) => ({ article: toSummary(r, settings, viewer), lastReadAt: r.last_read_at }));
    res.json({ items });
  });

  router.delete('/me/history', requireAuth, async (req: AuthedRequest, res) => {
    // Keeps the aggregate counts for creators but forgets who read what.
    await ctx.db.query("UPDATE content_events SET user_id = NULL WHERE user_id = $1", [req.authUser!.id]);
    res.json({ ok: true });
  });

  // Following creators
  router.put('/follows/:creatorId', requireAuth, async (req: AuthedRequest, res) => {
    const creatorId = String(req.params.creatorId);
    if (creatorId === req.authUser!.id) throw new HttpError(400, 'You cannot follow yourself.');
    const creator = await ctx.db.one(
      "SELECT 1 FROM users WHERE id = $1 AND role IN ('creator', 'publisher', 'admin') AND status = 'active'",
      [creatorId]
    );
    if (!creator) throw new HttpError(404, 'Creator not found.');
    await rateLimit(ctx.db, `follow:${req.authUser!.id}`, 60, 60 * 60);
    const added = await ctx.db.run('INSERT INTO follows (follower_id, creator_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [req.authUser!.id, creatorId]);
    if (added) {
      // One email per follower a day at most, so unfollowing and following again cannot flood the writer.
      const fresh = await rateLimit(ctx.db, `follow-email:${req.authUser!.id}:${creatorId}`, 1, 24 * 60 * 60).then(
        () => true,
        () => false
      );
      if (fresh) {
        const total = (await ctx.db.one<{ n: number }>('SELECT count(*)::int AS n FROM follows WHERE creator_id = $1', [creatorId]))?.n ?? 1;
        await emailUser(ctx, creatorId, (u) => ({ template: 'new_follower', name: u.name, followerName: req.authUser!.name, total }));
      }
    }
    res.json({ following: true });
  });

  router.delete('/follows/:creatorId', requireAuth, async (req: AuthedRequest, res) => {
    await ctx.db.query('DELETE FROM follows WHERE follower_id = $1 AND creator_id = $2', [req.authUser!.id, String(req.params.creatorId)]);
    res.json({ following: false });
  });

  router.get('/me/following', requireAuth, async (req: AuthedRequest, res) => {
    const rows = await ctx.db.query<{
      id: string;
      name: string;
      bio: string;
      avatar_url: string | null;
      followed_at: string;
      stories: number;
      latest_at: string | null;
    }>(
      `SELECT u.id, u.name, u.bio, u.avatar_url, f.created_at AS followed_at,
         (SELECT count(*)::int FROM articles a WHERE a.author_id = u.id AND a.status = 'published') AS stories,
         (SELECT max(published_at) FROM articles a WHERE a.author_id = u.id AND a.status = 'published') AS latest_at
       FROM follows f JOIN users u ON u.id = f.creator_id
       WHERE f.follower_id = $1 AND u.status = 'active' ORDER BY f.created_at DESC`,
      [req.authUser!.id]
    );
    const creators: FollowedCreator[] = rows.map((r) => ({
      id: r.id,
      name: r.name,
      bio: r.bio,
      avatarUrl: r.avatar_url,
      followedAt: r.followed_at,
      stories: r.stories,
      latestAt: r.latest_at,
    }));
    res.json({ creators });
  });

  // Ratings: readers who can read the full story may rate it once (and change it).
  router.put('/articles/:id/rating', requireAuth, async (req: AuthedRequest, res) => {
    const { rating } = parse(z.object({ rating: z.coerce.number().int().min(1).max(5) }), req.body);
    const userId = req.authUser!.id;
    const article = await ctx.db.one<{ id: string; author_id: string; access_type: string }>(
      "SELECT id, author_id, access_type FROM articles WHERE (id = $1 OR slug = $1) AND status = 'published'",
      [String(req.params.id)]
    );
    if (!article) throw new HttpError(404, 'Article not found.');
    if (article.author_id === userId) throw new HttpError(400, 'You cannot rate your own story.');
    if (article.access_type !== 'free') {
      const unlocked = await ctx.db.one("SELECT 1 FROM article_unlocks WHERE user_id = $1 AND article_id = $2 AND status = 'unlocked'", [userId, article.id]);
      if (!unlocked) throw new HttpError(403, 'Unlock the story before rating it.');
    }
    await ctx.db.query(
      `INSERT INTO article_ratings (user_id, article_id, rating) VALUES ($1, $2, $3)
       ON CONFLICT (user_id, article_id) DO UPDATE SET rating = EXCLUDED.rating, updated_at = now()`,
      [userId, article.id, rating]
    );
    const agg = await ctx.db.one<{ average: number; count: number }>(
      'SELECT round(avg(rating)::numeric, 1)::float AS average, count(*)::int AS count FROM article_ratings WHERE article_id = $1',
      [article.id]
    );
    res.json({ rating: { average: agg?.average ?? null, count: agg?.count ?? 0, mine: rating } });
  });

  // Reporting content, comments and ads. Copyright claims may come from people without an account.
  router.post('/reports', async (req: AuthedRequest, res) => {
    const body = parse(
      z.object({
        targetType: z.enum(['article', 'comment', 'campaign']),
        targetId: z.string().min(1).max(80),
        reason: z.enum(REPORT_REASONS),
        details: z.string().trim().max(3000).default(''),
        evidenceUrl: z.union([z.url().max(500), z.literal('')]).optional(),
        claimantName: z.string().trim().max(120).optional(),
        claimantEmail: z.union([z.email().max(200), z.literal('')]).optional(),
      }),
      req.body
    );
    await rateLimit(ctx.db, `report:${visitorKey(req, ctx.config.ipHashSalt)}`, 10, 60 * 60);
    if (!req.authUser && body.reason !== 'copyright') throw new HttpError(401, 'Please sign in to report this. Copyright owners can report without an account.');
    if (body.reason === 'copyright') {
      if (!body.evidenceUrl) throw new HttpError(400, 'Link to the original work so we can check the claim.');
      if (!req.authUser && (!body.claimantName || !body.claimantEmail)) throw new HttpError(400, 'Give your name and email so we can reply to the claim.');
      if (body.details.length < 20) throw new HttpError(400, 'Describe what was copied and confirm you own the rights (at least 20 characters).');
    }
    const exists =
      body.targetType === 'article'
        ? await ctx.db.one('SELECT 1 FROM articles WHERE id = $1 OR slug = $1', [body.targetId])
        : body.targetType === 'comment'
          ? await ctx.db.one('SELECT 1 FROM comments WHERE id = $1', [body.targetId])
          : await ctx.db.one('SELECT 1 FROM campaigns WHERE id = $1', [body.targetId]);
    if (!exists) throw new HttpError(404, 'We could not find what you are reporting.');
    const targetId =
      body.targetType === 'article'
        ? (await ctx.db.one<{ id: string }>('SELECT id FROM articles WHERE id = $1 OR slug = $1', [body.targetId]))!.id
        : body.targetId;
    await ctx.db.query(
      `INSERT INTO content_reports (id, target_type, target_id, reporter_id, reason, details, evidence_url, claimant_name, claimant_email)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        makeId('rpt'),
        body.targetType,
        targetId,
        req.authUser?.id ?? null,
        body.reason,
        body.details,
        body.evidenceUrl || null,
        body.claimantName || req.authUser?.name || null,
        body.claimantEmail || req.authUser?.email || null,
      ]
    );
    const what = await targetTitle(ctx, body.targetType, targetId);
    await emailStaff(ctx, 'moderation', {
      kind: 'report',
      title: body.reason === 'copyright' ? 'Copyright claim filed' : 'New content report',
      summary: `${req.authUser?.name ?? body.claimantName ?? 'A visitor'} reported ${body.targetType === 'comment' ? 'a comment' : `“${what}”`}.`,
      details: [
        ['Reason', body.reason.replace(/_/g, ' ')],
        ['About', body.targetType === 'comment' ? 'A comment' : what],
        ...(body.details ? ([['Details', body.details.length > 200 ? `${body.details.slice(0, 197)}…` : body.details]] as Array<[string, string]>) : []),
      ],
      link: '/admin?tab=flags',
    });
    res.status(201).json({ ok: true, message: 'Thank you. An editor will review your report.' });
  });

  // Notifications
  router.get('/notifications', requireAuth, async (req: AuthedRequest, res) => {
    const rows = await ctx.db.query<{ id: string; kind: string; title: string; body: string; link: string | null; read_at: string | null; created_at: string }>(
      'SELECT id, kind, title, body, link, read_at, created_at FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 60',
      [req.authUser!.id]
    );
    const unread = await ctx.db.one<{ n: number }>('SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL', [req.authUser!.id]);
    const items: NotificationItem[] = rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      title: r.title,
      body: r.body,
      link: r.link,
      read: Boolean(r.read_at),
      createdAt: r.created_at,
    }));
    res.json({ items, unread: unread?.n ?? 0 });
  });

  router.get('/notifications/unread-count', requireAuth, async (req: AuthedRequest, res) => {
    const unread = await ctx.db.one<{ n: number }>('SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL', [req.authUser!.id]);
    res.json({ unread: unread?.n ?? 0 });
  });

  router.post('/notifications/read', requireAuth, async (req: AuthedRequest, res) => {
    const { ids } = parse(z.object({ ids: z.array(z.string().max(60)).max(100).optional() }), req.body);
    if (ids?.length) {
      await ctx.db.query('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND id = ANY($2) AND read_at IS NULL', [req.authUser!.id, ids]);
    } else {
      await ctx.db.query('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [req.authUser!.id]);
    }
    res.json({ ok: true });
  });

  router.patch('/me/notification-prefs', requireAuth, async (req: AuthedRequest, res) => {
    const body = parse(
      z.object({
        lowBalance: z.boolean().optional(),
        unlockReceipts: z.boolean().optional(),
        followedCreators: z.boolean().optional(),
        campaignUpdates: z.boolean().optional(),
        productNews: z.boolean().optional(),
        emailWallet: z.boolean().optional(),
        emailUnlocks: z.boolean().optional(),
        emailFollowing: z.boolean().optional(),
        emailWriterActivity: z.boolean().optional(),
        emailCampaigns: z.boolean().optional(),
        emailStaff: z.boolean().optional(),
        emailOptionalOff: z.boolean().optional(),
      }),
      req.body
    );
    const row = await ctx.db.one<{ notification_prefs: unknown }>('SELECT notification_prefs FROM users WHERE id = $1', [req.authUser!.id]);
    const next: NotificationPrefs = { ...readPrefs(row?.notification_prefs), ...body };
    await ctx.db.query('UPDATE users SET notification_prefs = $1::jsonb WHERE id = $2', [JSON.stringify(next), req.authUser!.id]);
    res.json({ prefs: next });
  });

  // Support tickets
  const ticketDto = (t: {
    id: string;
    ticket_ref: string;
    category: SupportTicket['category'];
    subject: string;
    reference: string | null;
    status: SupportTicket['status'];
    created_at: string;
    updated_at: string;
    user_name?: string;
    user_email?: string;
    messages?: number;
  }): SupportTicket => ({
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
  });

  router.get('/support/tickets', requireAuth, async (req: AuthedRequest, res) => {
    const rows = await ctx.db.query<Parameters<typeof ticketDto>[0]>(
      `SELECT t.*, (SELECT count(*)::int FROM support_messages m WHERE m.ticket_id = t.id) AS messages
       FROM support_tickets t WHERE t.user_id = $1 ORDER BY t.updated_at DESC`,
      [req.authUser!.id]
    );
    res.json({ tickets: rows.map(ticketDto) });
  });

  router.post('/support/tickets', requireAuth, async (req: AuthedRequest, res) => {
    const body = parse(
      z.object({
        category: z.enum(TICKET_CATEGORIES),
        subject: z.string().trim().min(5, 'Add a short subject.').max(160),
        reference: z.string().trim().max(80).optional(),
        message: z.string().trim().min(15, 'Tell us what happened in a sentence or two.').max(5000),
      }),
      req.body
    );
    await rateLimit(ctx.db, `ticket:${req.authUser!.id}`, 8, 24 * 60 * 60);
    const id = makeId('tkt');
    const ref = makeRef('SUP');
    await ctx.db.tx(async (q) => {
      await q.query(
        'INSERT INTO support_tickets (id, ticket_ref, user_id, category, subject, reference) VALUES ($1, $2, $3, $4, $5, $6)',
        [id, ref, req.authUser!.id, body.category, body.subject, body.reference || null]
      );
      await q.query('INSERT INTO support_messages (id, ticket_id, author_id, is_staff, body) VALUES ($1, $2, $3, false, $4)', [
        makeId('smg'),
        id,
        req.authUser!.id,
        body.message,
      ]);
    });
    await emailUser(ctx, req.authUser!.id, (u) => ({ template: 'support_received', name: u.name, subject: body.subject, reference: ref, link: `/support/${id}` }));
    await emailStaff(ctx, 'support', {
      kind: 'support',
      title: `New ticket: ${body.subject}`,
      summary: `${req.authUser!.name} opened a ${body.category.replace(/_/g, ' ')} ticket.`,
      details: [
        ['Ticket', ref],
        ['Category', body.category.replace(/_/g, ' ')],
        ['Message', body.message.length > 240 ? `${body.message.slice(0, 237)}…` : body.message],
      ],
      link: '/admin?tab=support',
    });
    res.status(201).json({ ticketId: id, ref });
  });

  const loadTicket = async (id: string, userId: string | null): Promise<SupportTicketDetail> => {
    const t = await ctx.db.one<Parameters<typeof ticketDto>[0] & { user_id: string }>(
      `SELECT t.*, u.name AS user_name, u.email AS user_email FROM support_tickets t JOIN users u ON u.id = t.user_id WHERE t.id = $1`,
      [id]
    );
    if (!t || (userId && t.user_id !== userId)) throw new HttpError(404, 'Ticket not found.');
    const messages = await ctx.db.query<{ id: string; is_staff: boolean; body: string; created_at: string; author_name: string }>(
      `SELECT m.id, m.is_staff, m.body, m.created_at, u.name AS author_name FROM support_messages m JOIN users u ON u.id = m.author_id
       WHERE m.ticket_id = $1 ORDER BY m.created_at`,
      [id]
    );
    return {
      ...ticketDto(t),
      messages: messages.map((m) => ({ id: m.id, fromStaff: m.is_staff, authorName: m.is_staff ? 'MMS PLUS support' : m.author_name, body: m.body, createdAt: m.created_at })),
    };
  };

  router.get('/support/tickets/:id', requireAuth, async (req: AuthedRequest, res) => {
    res.json({ ticket: await loadTicket(String(req.params.id), req.authUser!.id) });
  });

  router.post('/support/tickets/:id/messages', requireAuth, async (req: AuthedRequest, res) => {
    const { body } = parse(z.object({ body: z.string().trim().min(2).max(5000) }), req.body);
    const ticket = await loadTicket(String(req.params.id), req.authUser!.id);
    await rateLimit(ctx.db, `ticket-msg:${req.authUser!.id}`, 30, 60 * 60);
    await ctx.db.query('INSERT INTO support_messages (id, ticket_id, author_id, is_staff, body) VALUES ($1, $2, $3, false, $4)', [
      makeId('smg'),
      ticket.id,
      req.authUser!.id,
      body,
    ]);
    // A reply from the reader reopens a resolved or waiting ticket.
    await ctx.db.query("UPDATE support_tickets SET status = 'open', updated_at = now() WHERE id = $1", [ticket.id]);
    await emailStaff(ctx, 'support', {
      kind: 'support',
      title: `Reply on ticket: ${ticket.subject}`,
      summary: `${req.authUser!.name} replied to their support ticket.`,
      details: [
        ['Ticket', ticket.ref],
        ['Message', body.length > 240 ? `${body.slice(0, 237)}…` : body],
      ],
      link: '/admin?tab=support',
    });
    res.status(201).json({ ticket: await loadTicket(ticket.id, req.authUser!.id) });
  });

  // Appeals against moderation decisions
  router.get('/appeals', requireAuth, async (req: AuthedRequest, res) => {
    const rows = await ctx.db.query<{
      id: string;
      target_type: AppealRecord['targetType'];
      target_id: string;
      message: string;
      status: AppealRecord['status'];
      admin_note: string | null;
      created_at: string;
      resolved_at: string | null;
      target_title: string | null;
    }>(
      `SELECT ap.*, COALESCE(ar.title, c.name, acc.business_name) AS target_title
       FROM appeals ap
       LEFT JOIN articles ar ON ap.target_type = 'article' AND ar.id = ap.target_id
       LEFT JOIN campaigns c ON ap.target_type = 'campaign' AND c.id = ap.target_id
       LEFT JOIN ad_accounts acc ON ap.target_type = 'ad_account' AND acc.id = ap.target_id
       WHERE ap.user_id = $1 ORDER BY ap.created_at DESC`,
      [req.authUser!.id]
    );
    const appeals: AppealRecord[] = rows.map((a) => ({
      id: a.id,
      targetType: a.target_type,
      targetId: a.target_id,
      message: a.message,
      status: a.status,
      adminNote: a.admin_note,
      createdAt: a.created_at,
      resolvedAt: a.resolved_at,
      targetTitle: a.target_title ?? undefined,
    }));
    res.json({ appeals });
  });

  router.post('/appeals', requireAuth, async (req: AuthedRequest, res) => {
    const body = parse(
      z.object({
        targetType: z.enum(['article', 'campaign', 'ad_account']),
        targetId: z.string().min(1).max(80),
        message: z.string().trim().min(20, 'Explain why the decision should change (at least 20 characters).').max(4000),
      }),
      req.body
    );
    const userId = req.authUser!.id;
    const eligible =
      body.targetType === 'article'
        ? await ctx.db.one("SELECT 1 FROM articles WHERE id = $1 AND author_id = $2 AND status IN ('rejected', 'declined', 'taken_down')", [body.targetId, userId])
        : body.targetType === 'campaign'
          ? await ctx.db.one(
              `SELECT 1 FROM campaigns c JOIN ad_accounts a ON a.id = c.account_id
               WHERE c.id = $1 AND a.owner_id = $2 AND c.status = 'rejected'`,
              [body.targetId, userId]
            )
          : await ctx.db.one("SELECT 1 FROM ad_accounts WHERE id = $1 AND owner_id = $2 AND verification_status IN ('rejected', 'suspended')", [
              body.targetId,
              userId,
            ]);
    if (!eligible) throw new HttpError(400, 'Only rejected or removed items you own can be appealed.');
    try {
      await ctx.db.query('INSERT INTO appeals (id, user_id, target_type, target_id, message) VALUES ($1, $2, $3, $4, $5)', [
        makeId('apl'),
        userId,
        body.targetType,
        body.targetId,
        body.message,
      ]);
    } catch {
      throw new HttpError(409, 'An appeal for this is already open.');
    }
    const appealed = await targetTitle(ctx, body.targetType, body.targetId);
    await emailUser(ctx, userId, (u) => ({ template: 'appeal_received', name: u.name, targetTitle: appealed }));
    await emailStaff(
      ctx,
      'moderation',
      {
        kind: 'appeal',
        title: `New appeal: ${appealed}`,
        summary: `${req.authUser!.name} appealed a decision. It needs an editor who did not make the original call.`,
        details: [
          ['About', appealed],
          ['Type', body.targetType.replace(/_/g, ' ')],
          ['Message', body.message.length > 240 ? `${body.message.slice(0, 237)}…` : body.message],
        ],
        link: '/admin?tab=appeals',
      },
      { exclude: userId }
    );
    res.status(201).json({ ok: true, message: 'Appeal sent. An editor who did not make the original decision will review it.' });
  });

  // Privacy: download my data, ask for my account to be deleted.
  router.get('/me/privacy', requireAuth, async (req: AuthedRequest, res) => {
    const reqRow = await ctx.db.one<{ id: string; status: string; created_at: string; admin_note: string | null }>(
      "SELECT id, status, created_at, admin_note FROM data_requests WHERE user_id = $1 AND kind = 'deletion' ORDER BY created_at DESC LIMIT 1",
      [req.authUser!.id]
    );
    const status: PrivacyStatus = {
      deletionRequest: reqRow ? { id: reqRow.id, status: reqRow.status as never, createdAt: reqRow.created_at, note: reqRow.admin_note } : null,
    };
    res.json(status);
  });

  router.get('/me/export', requireAuth, async (req: AuthedRequest, res) => {
    const userId = req.authUser!.id;
    await rateLimit(ctx.db, `export:${userId}`, 5, 60 * 60);
    const one = (sql: string) => ctx.db.one(sql, [userId]);
    const all = (sql: string) => ctx.db.query(sql, [userId]);
    const data = {
      exportedAt: new Date().toISOString(),
      notice: 'Your MMS PLUS data. Financial records are kept for the period the law requires even after account deletion.',
      profile: await one(
        'SELECT id, name, email, role, status, bio, avatar_url, referral_code, email_verified_at, terms_accepted_at, notification_prefs, created_at, last_login_at FROM users WHERE id = $1'
      ),
      staffRoles: await all('SELECT role, granted_at FROM user_roles WHERE user_id = $1'),
      wallet: await one('SELECT purchased_credits, promo_credits, purchased_value_kobo, updated_at FROM reader_wallets WHERE user_id = $1'),
      creditLedger: await all('SELECT entry_ref, entry_type, delta_purchased, delta_promo, value_kobo, description, created_at FROM credit_ledger WHERE user_id = $1 ORDER BY created_at'),
      payments: await all('SELECT transaction_ref, amount_kobo, credits_to_grant, status, payment_method, created_at, verified_at FROM payment_transactions WHERE user_id = $1 ORDER BY created_at'),
      unlocks: await all(
        'SELECT u.reading_tx_id, a.title, u.credits_charged, u.status, u.unlocked_at FROM article_unlocks u JOIN articles a ON a.id = u.article_id WHERE u.user_id = $1 ORDER BY u.unlocked_at'
      ),
      refundRequests: await all('SELECT reason, status, admin_note, created_at FROM refund_requests WHERE user_id = $1'),
      bookmarks: await all('SELECT a.title, b.created_at FROM bookmarks b JOIN articles a ON a.id = b.article_id WHERE b.user_id = $1'),
      readingHistory: await all(
        "SELECT a.title, e.day, e.kind FROM content_events e JOIN articles a ON a.id = e.article_id WHERE e.user_id = $1 ORDER BY e.day"
      ),
      comments: await all('SELECT c.body, a.title, c.created_at FROM comments c JOIN articles a ON a.id = c.article_id WHERE c.user_id = $1'),
      ratings: await all('SELECT a.title, r.rating, r.updated_at FROM article_ratings r JOIN articles a ON a.id = r.article_id WHERE r.user_id = $1'),
      following: await all('SELECT u.name, f.created_at FROM follows f JOIN users u ON u.id = f.creator_id WHERE f.follower_id = $1'),
      articles: await all('SELECT title, status, content_type, access_type, created_at, published_at FROM articles WHERE author_id = $1'),
      earnings: await all('SELECT earning_ref, gross_kobo, creator_share_kobo, status, created_at FROM creator_earnings WHERE creator_id = $1'),
      withdrawals: await all('SELECT withdrawal_ref, amount_kobo, bank_name, status, requested_at, processed_at FROM creator_withdrawals WHERE creator_id = $1'),
      adAccounts: await all('SELECT kind, business_name, verification_status, balance_kobo, created_at FROM ad_accounts WHERE owner_id = $1'),
      supportTickets: await all('SELECT ticket_ref, category, subject, status, created_at FROM support_tickets WHERE user_id = $1'),
      notifications: await all('SELECT title, body, created_at, read_at FROM notifications WHERE user_id = $1 ORDER BY created_at'),
    };
    res.setHeader('Content-Disposition', `attachment; filename="mmsplus-data-${new Date().toISOString().slice(0, 10)}.json"`);
    res.json(data);
  });

  router.post('/me/deletion-request', requireAuth, async (req: AuthedRequest, res) => {
    const { reason } = parse(z.object({ reason: z.string().trim().max(1000).default('') }), req.body);
    if (req.authUser!.role === 'admin') throw new HttpError(400, 'Super admin accounts cannot be deleted from here. Ask another super admin.');
    try {
      await ctx.db.query("INSERT INTO data_requests (id, user_id, kind, reason) VALUES ($1, $2, 'deletion', $3)", [makeId('dsr'), req.authUser!.id, reason]);
    } catch {
      throw new HttpError(409, 'You already have a deletion request open.');
    }
    await emailUser(ctx, req.authUser!.id, (u) => ({ template: 'privacy_request', name: u.name, status: 'received' }));
    await emailStaff(ctx, 'admin', {
      kind: 'privacy',
      title: 'Account deletion requested',
      summary: `${req.authUser!.name} asked us to delete their account and personal data. Check for unpaid earnings or open disputes first.`,
      details: [['Account', req.authUser!.name], ...(reason ? ([['Reason', reason.slice(0, 240)]] as Array<[string, string]>) : [])],
      link: '/admin?tab=privacy',
    });
    res.status(201).json({ ok: true, message: 'We have your request. We will confirm by email once your account is deleted, within 30 days.' });
  });

  router.delete('/me/deletion-request', requireAuth, async (req: AuthedRequest, res) => {
    await ctx.db.query("UPDATE data_requests SET status = 'cancelled', resolved_at = now() WHERE user_id = $1 AND status = 'open'", [req.authUser!.id]);
    res.json({ ok: true });
  });

  return router;
}

export type { ArticleSummary };
