import { Router } from 'express';
import { z } from 'zod';
import type { ArticleComment, AuthorProfile, UserRole } from '../../src/types/mms.ts';
import { ARTICLE_CATEGORIES } from '../../src/types/mms.ts';
import { type AuthedRequest, requireAuth } from '../auth.ts';
import type { AppContext } from '../context.ts';
import { HttpError, makeId, parse } from '../http.ts';
import { getArticleForViewer, listPublished, loadViewerState, toSummary, SUMMARY_COLUMNS, type MediaSigner } from '../services/articles.ts';
import { signedMediaPath } from '../services/media.ts';
import { notify } from '../services/notify.ts';
import { hasPermission } from '../services/roles.ts';
import { rateLimit, recordFraudSignals } from '../services/guards.ts';
import { emailStaff, emailUser } from '../services/mailer.ts';
import { getSettings } from '../services/settings.ts';
import { getWalletSummary, refundUnlock, unlockArticle, type ArticleRow } from '../services/wallet.ts';
import { bylineOf, readSocialLinks } from '../services/profile.ts';

const catalogQuery = z.object({
  q: z.string().trim().max(120).optional(),
  category: z.enum(ARTICLE_CATEGORIES as [string, ...string[]]).optional(),
  author: z.string().max(80).optional(),
  type: z.enum(['article', 'photo', 'video', 'report']).optional(),
  tag: z.string().trim().max(40).optional(),
  free: z.enum(['1', 'true']).optional(),
  following: z.enum(['1', 'true']).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(24),
  offset: z.coerce.number().int().min(0).default(0),
});

export function createArticlesRouter(ctx: AppContext): Router {
  const router = Router();
  const viewerOf = (req: AuthedRequest) =>
    req.authUser ? { id: req.authUser.id, role: req.authUser.role, moderator: hasPermission(req, 'moderation') } : null;
  const signerFor = (req: AuthedRequest): MediaSigner => ({ sign: (assetId) => signedMediaPath(ctx, assetId, req.authUser?.id ?? null) });

  router.get('/articles', async (req: AuthedRequest, res) => {
    const query = parse(catalogQuery, req.query);
    const settings = await getSettings(ctx.db);
    const result = await listPublished(ctx.db, settings, req.authUser?.id ?? null, {
      q: query.q || undefined,
      category: query.category as never,
      authorId: query.author,
      contentType: query.type,
      tag: query.tag || undefined,
      freeOnly: Boolean(query.free),
      followingOf: query.following ? (req.authUser?.id ?? '__nobody__') : undefined,
      limit: query.limit,
      offset: query.offset,
    });
    res.json({ ...result, limit: query.limit, offset: query.offset });
  });

  router.get('/articles/:idOrSlug', async (req: AuthedRequest, res) => {
    const settings = await getSettings(ctx.db);
    const viewer = viewerOf(req);
    const wallet = viewer ? await getWalletSummary(ctx.db, viewer.id, settings) : null;
    const article = await getArticleForViewer(ctx.db, settings, String(req.params.idOrSlug), viewer, wallet, signerFor(req));
    if (!article) throw new HttpError(404, 'Article not found.');
    res.json({ article });
  });

  router.post('/articles/:idOrSlug/unlock', requireAuth, async (req: AuthedRequest, res) => {
    const userId = req.authUser!.id;
    await rateLimit(ctx.db, `unlock:${userId}`, 30, 60);
    const outcome = await unlockArticle(ctx.db, userId, String(req.params.idOrSlug));
    const settings = await getSettings(ctx.db);
    let article: Awaited<ReturnType<typeof getArticleForViewer>>;
    try {
      article = await getArticleForViewer(ctx.db, settings, outcome.article.id, viewerOf(req), outcome.wallet, signerFor(req));
      if (!article || article.fullContent === null) throw new Error('Unlocked story did not load');
    } catch (err) {
      // A confirmed platform error after charging: give the credits straight back.
      if (outcome.kind === 'unlocked') {
        await ctx.db.tx((q) => refundUnlock(q, outcome.readingTxId, `Restored automatically: “${outcome.article.title}” failed to load`, 'platform_error_restore'));
        console.error('[unlock] story failed to load after charge; credits restored', outcome.readingTxId, err);
        throw new HttpError(503, 'The story failed to load, so your credits were returned. Please try again in a moment.');
      }
      throw err;
    }
    if (outcome.kind === 'unlocked') {
      await emailUser(ctx, userId, (u) => ({
        template: 'unlock_receipt',
        name: u.name,
        title: outcome.article.title,
        link: `/articles/${outcome.article.slug}`,
        credits: outcome.creditsCharged,
        balance: outcome.wallet.totalCredits,
        author: article?.authorName ?? 'MMS PLUS',
      }));
      await notify(ctx.db, userId, 'article_unlocked', {
        title: `Unlocked: ${outcome.article.title}`,
        body: `${outcome.creditsCharged} credits deducted. It stays in your library.`,
        link: `/articles/${outcome.article.slug}`,
      });
      if (outcome.wallet.isExhausted) {
        await emailUser(ctx, userId, (u) => ({ template: 'wallet_alert', name: u.name, kind: 'empty', balance: 0 }));
        await notify(ctx.db, userId, 'credits_exhausted', {
          title: 'You have used all your credits',
          body: 'Free previews stay open. Top up to unlock full stories.',
          link: '/wallet',
        });
      } else if (outcome.wallet.isLowBalance && outcome.wallet.totalCredits + outcome.creditsCharged > outcome.wallet.lowBalanceThreshold) {
        // Only when this unlock took the balance across the threshold, not on every unlock after.
        await emailUser(ctx, userId, (u) => ({ template: 'wallet_alert', name: u.name, kind: 'low', balance: outcome.wallet.totalCredits }));
        await notify(ctx.db, userId, 'low_balance', {
          title: `${outcome.wallet.totalCredits} credits left`,
          body: `Your balance is at or below ${outcome.wallet.lowBalanceThreshold} credits.`,
          link: '/wallet',
        });
      }
    }
    res.json({
      alreadyUnlocked: outcome.kind === 'already_unlocked',
      readingTxId: outcome.readingTxId,
      creditsCharged: outcome.kind === 'unlocked' ? outcome.creditsCharged : 0,
      wallet: outcome.wallet,
      article,
    });
  });

  /**
   * A reader who could not read what they paid for asks for a refund.
   * An admin reviews it; nothing is refunded automatically.
   */
  router.post('/articles/:idOrSlug/refund-request', requireAuth, async (req: AuthedRequest, res) => {
    const userId = req.authUser!.id;
    const { reason } = parse(
      z.object({ reason: z.string().trim().min(10, 'Please describe the problem in a sentence or two.').max(1000) }),
      req.body
    );
    await rateLimit(ctx.db, `refund-req:${userId}`, 5, 24 * 60 * 60);
    const settings = await getSettings(ctx.db);
    const unlock = await ctx.db.one<{ id: string; reading_tx_id: string; article_id: string; unlocked_at: string }>(
      `SELECT u.id, u.reading_tx_id, u.article_id, u.unlocked_at FROM article_unlocks u JOIN articles a ON a.id = u.article_id
       WHERE u.user_id = $1 AND (a.id = $2 OR a.slug = $2) AND u.status = 'unlocked'`,
      [userId, String(req.params.idOrSlug)]
    );
    if (!unlock) throw new HttpError(404, 'You have not unlocked this article.');
    const ageDays = (Date.now() - new Date(unlock.unlocked_at).getTime()) / 86_400_000;
    if (ageDays > settings.refundRequestWindowDays) {
      throw new HttpError(400, `Refunds can be requested within ${settings.refundRequestWindowDays} days of unlocking.`);
    }
    const existing = await ctx.db.one('SELECT id FROM refund_requests WHERE unlock_id = $1', [unlock.id]);
    if (existing) throw new HttpError(409, 'You have already asked for a refund on this article.');

    await ctx.db.query(
      `INSERT INTO refund_requests (id, unlock_id, reading_tx_id, user_id, article_id, reason)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [makeId('rfq'), unlock.id, unlock.reading_tx_id, userId, unlock.article_id, reason]
    );
    const recent = await ctx.db.one<{ n: number }>(
      "SELECT count(*)::int AS n FROM refund_requests WHERE user_id = $1 AND created_at >= now() - interval '30 days'",
      [userId]
    );
    await recordFraudSignals(ctx.db, userId, unlock.reading_tx_id, { refundRequestsLast30Days: recent?.n ?? 0 });
    const info = await ctx.db.one<{ title: string; credits: number }>(
      'SELECT a.title, u.credits_charged AS credits FROM article_unlocks u JOIN articles a ON a.id = u.article_id WHERE u.id = $1',
      [unlock.id]
    );
    if (info) {
      await emailUser(ctx, userId, (u) => ({ template: 'refund_requested', name: u.name, title: info.title, credits: info.credits }));
      await emailStaff(ctx, 'finance', {
        kind: 'refund',
        title: 'New refund request',
        summary: `${req.authUser!.name} asked for ${info.credits} credits back on “${info.title}”.`,
        details: [
          ['Story', info.title],
          ['Credits', String(info.credits)],
          ['Reason', reason.length > 160 ? `${reason.slice(0, 157)}…` : reason],
        ],
        link: '/admin?tab=refunds',
      });
    }
    res.status(201).json({ ok: true, message: 'Thanks. Our team will review your request and email you the outcome.' });
  });

  // Bookmarks
  router.get('/bookmarks', requireAuth, async (req: AuthedRequest, res) => {
    const settings = await getSettings(ctx.db);
    const rows = await ctx.db.query<ArticleRow>(
      `SELECT ${SUMMARY_COLUMNS} FROM bookmarks b JOIN articles a ON a.id = b.article_id
       WHERE b.user_id = $1 AND a.status IN ('published', 'archived') ORDER BY b.created_at DESC LIMIT 200`,
      [req.authUser!.id]
    );
    const viewer = await loadViewerState(ctx.db, req.authUser!.id, rows.map((r) => r.id));
    res.json({ articles: rows.map((r) => toSummary(r, settings, viewer)) });
  });

  router.put('/bookmarks/:articleId', requireAuth, async (req: AuthedRequest, res) => {
    const article = await ctx.db.one("SELECT id FROM articles WHERE id = $1 AND status = 'published'", [String(req.params.articleId)]);
    if (!article) throw new HttpError(404, 'Article not found.');
    await ctx.db.query('INSERT INTO bookmarks (user_id, article_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [
      req.authUser!.id,
      String(req.params.articleId),
    ]);
    res.json({ bookmarked: true });
  });

  router.delete('/bookmarks/:articleId', requireAuth, async (req: AuthedRequest, res) => {
    await ctx.db.query('DELETE FROM bookmarks WHERE user_id = $1 AND article_id = $2', [req.authUser!.id, String(req.params.articleId)]);
    res.json({ bookmarked: false });
  });

  // Comments
  router.get('/articles/:id/comments', async (req: AuthedRequest, res) => {
    const rows = await ctx.db.query<{
      id: string;
      article_id: string;
      user_id: string;
      user_name: string;
      user_role: UserRole;
      body: string;
      status: 'visible' | 'hidden';
      created_at: string;
    }>(
      `SELECT c.id, c.article_id, c.user_id, u.name AS user_name, u.role AS user_role, c.body, c.status, c.created_at
       FROM comments c JOIN users u ON u.id = c.user_id
       WHERE c.article_id = $1 AND c.status = 'visible' ORDER BY c.created_at ASC LIMIT 300`,
      [String(req.params.id)]
    );
    const comments: ArticleComment[] = rows.map((c) => ({
      id: c.id,
      articleId: c.article_id,
      userId: c.user_id,
      userName: c.user_name,
      userRole: c.user_role,
      body: c.body,
      status: c.status,
      createdAt: c.created_at,
      isOwn: c.user_id === req.authUser?.id,
    }));
    res.json({ comments });
  });

  router.post('/articles/:id/comments', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const { body } = parse(
      z.object({ body: z.string().trim().min(2, 'Write a little more before posting.').max(2000, 'Comments are limited to 2,000 characters.') }),
      req.body
    );
    const article = await ctx.db.one<{ id: string; author_id: string; status: string }>(
      'SELECT id, author_id, status FROM articles WHERE id = $1',
      [String(req.params.id)]
    );
    if (!article || article.status !== 'published') throw new HttpError(404, 'Article not found.');
    // Only people who have read the full story (or wrote it) can join the discussion.
    if (article.author_id !== user.id && user.role !== 'admin') {
      const unlocked = await ctx.db.one(
        "SELECT 1 FROM article_unlocks WHERE user_id = $1 AND article_id = $2 AND status = 'unlocked'",
        [user.id, article.id]
      );
      if (!unlocked) throw new HttpError(403, 'Unlock this article to join the discussion.');
    }
    await rateLimit(ctx.db, `comment:${user.id}`, 10, 10 * 60);
    const id = makeId('cmt');
    await ctx.db.query('INSERT INTO comments (id, article_id, user_id, body) VALUES ($1, $2, $3, $4)', [id, article.id, user.id, body]);
    if (article.author_id !== user.id) {
      const story = await ctx.db.one<{ title: string; slug: string }>('SELECT title, slug FROM articles WHERE id = $1', [article.id]);
      await emailUser(ctx, article.author_id, (u) =>
        story
          ? {
              template: 'new_comment',
              name: u.name,
              title: story.title,
              commenter: user.name,
              excerpt: body.length > 280 ? `${body.slice(0, 277)}…` : body,
              link: `/articles/${story.slug}#comments`,
            }
          : null
      );
    }
    const comment: ArticleComment = {
      id,
      articleId: article.id,
      userId: user.id,
      userName: user.name,
      userRole: user.role,
      body,
      status: 'visible',
      createdAt: new Date().toISOString(),
      isOwn: true,
    };
    res.status(201).json({ comment });
  });

  router.delete('/comments/:id', requireAuth, async (req: AuthedRequest, res) => {
    const deleted = await ctx.db.run('DELETE FROM comments WHERE id = $1 AND user_id = $2', [String(req.params.id), req.authUser!.id]);
    if (!deleted) throw new HttpError(404, 'Comment not found.');
    res.json({ ok: true });
  });

  // Author profiles
  router.get('/authors/:id', async (req: AuthedRequest, res) => {
    const author = await ctx.db.one<{
      id: string;
      name: string;
      bio: string;
      role: UserRole;
      avatar_url: string | null;
      created_at: string;
      followers: number;
      following: boolean;
      pen_name: string;
      headline: string;
      location: string;
      website_url: string | null;
      social_links: unknown;
      expertise: string[] | null;
      verified: boolean;
    }>(
      `SELECT id, name, bio, role, avatar_url, created_at, pen_name, headline, location, website_url, social_links, expertise,
         COALESCE(premium_until > now(), false) AS verified,
         (SELECT count(*)::int FROM follows WHERE creator_id = users.id) AS followers,
         EXISTS (SELECT 1 FROM follows WHERE creator_id = users.id AND follower_id = $2) AS following
       FROM users WHERE id = $1 AND role IN ('creator', 'publisher', 'admin') AND status = 'active'`,
      [String(req.params.id), req.authUser?.id ?? '']
    );
    if (!author) throw new HttpError(404, 'Author not found.');
    const settings = await getSettings(ctx.db);
    const { articles, total } = await listPublished(ctx.db, settings, req.authUser?.id ?? null, {
      authorId: author.id,
      limit: 50,
      offset: 0,
    });
    const profile: AuthorProfile = {
      id: author.id,
      name: bylineOf(author),
      bio: author.bio,
      role: author.role,
      avatarUrl: author.avatar_url,
      joinedAt: author.created_at,
      articleCount: total,
      followers: author.followers,
      following: author.following,
      headline: author.headline,
      location: author.location,
      websiteUrl: author.website_url,
      socialLinks: readSocialLinks(author.social_links),
      expertise: author.expertise ?? [],
      verified: Boolean(author.verified),
    };
    res.json({ author: profile, articles });
  });

  return router;
}
