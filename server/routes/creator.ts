import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { freeOpening, wholeStory } from '../../src/lib/text.ts';
import { formatShortDate, getNextThursdayDate, isLagosThursday, nairaToKobo, slugify } from '../../src/lib/walletEngine.ts';
import type { ArticleCategory, CreatorDashboardData, EditableArticle } from '../../src/types/mms.ts';
import { ARTICLE_CATEGORIES, IN_EDITORIAL_REVIEW, SUBMISSION_DECLARATIONS, type SubmissionDeclaration } from '../../src/types/mms.ts';
import { type AuthedRequest, requireRole, requireVerifiedEmail } from '../auth.ts';
import type { AppContext } from '../context.ts';
import { HttpError, makeId, naira, parse } from '../http.ts';
import { getCreatorBalance, requestWithdrawal, toWithdrawalDto, WITHDRAWAL_SELECT } from '../services/payouts.ts';
import { rateLimit } from '../services/guards.ts';
import { aiAvailable, assessSubmission } from '../services/ai.ts';
import { announceStory, emailStaff, emailUser } from '../services/mailer.ts';
import { creditCost, getSettings } from '../services/settings.ts';
import type { ArticleRow } from '../services/wallet.ts';
import { hostedEmbedUrl } from '../services/articles.ts';
import { countWords, runQualityCheck } from '../services/qualityCheck.ts';
import { loadAssetDto, publishMedia } from './media.ts';

const publishers = requireRole('creator', 'publisher', 'admin');

/** A full link, or a file the platform itself serves (the sample media in the preview). */
const mediaUrl = z.union([z.url().max(500), z.string().regex(/^\/media\/[a-z0-9/_.-]+$/i, 'Use a full https:// link.')]);

const articleBody = z.object({
  // Headlines and subtitles have no length rules: a writer may use as many or as few words as the
  // story needs. A draft saves with anything in it; what a submission must have is checked on submit.
  title: z.string().trim().default(''),
  subtitle: z.string().trim().default(''),
  category: z.enum(ARTICLE_CATEGORIES as [string, ...string[]], { message: 'Choose a valid category.' }),
  // An emptied box never stops a save: anything unusable becomes a sensible read time.
  readTimeMinutes: z.coerce
    .number()
    .catch(6)
    .transform((n) => Math.min(120, Math.max(1, Math.round(n) || 6))),
  previewContent: z.string().trim().max(5_000, 'Keep the free preview under 5,000 characters, about 800 words.').default(''),
  fullContent: z.string().trim().max(200_000, 'The story is too long to save in one piece. Split it into chapters.').default(''),
  coverImageUrl: z.union([mediaUrl, z.literal(''), z.null()]).optional(),
  contentType: z.enum(['article', 'photo', 'video', 'report']).default('article'),
  accessType: z.enum(['free', 'premium']).default('premium'),
  tags: z
    .array(z.string().trim().toLowerCase().min(2).max(32).regex(/^[\p{L}\p{N} &-]+$/u, 'Tags can use letters, numbers, spaces and hyphens.'))
    .max(8, 'Use at most 8 tags.')
    .default([]),
  sourceReferences: z.string().trim().max(4000).default(''),
  gallery: z
    .array(
      z.object({
        url: mediaUrl,
        caption: z.string().trim().max(300).default(''),
        alt: z.string().trim().max(300).default(''),
      })
    )
    .max(30, 'A photo story can have at most 30 images.')
    .default([]),
  video: z
    .object({
      source: z.enum(['upload', 'youtube', 'vimeo']),
      url: z.url().max(500).optional(),
      assetId: z.string().max(60).optional(),
      thumbnailUrl: z.union([mediaUrl, z.literal(''), z.null()]).optional(),
      durationSeconds: z.coerce.number().int().min(1).max(24 * 3600).nullable().optional(),
      captionsAssetId: z.string().max(60).nullable().optional(),
    })
    .nullable()
    .optional(),
  attachmentAssetId: z.string().max(60).nullable().optional(),
  /** The creator confirms they own, or have permission to publish, every image and video. */
  rightsDeclared: z.boolean().default(false),
  /** The submission form: a 100 to 200 word summary for the editors, the story format and the author declaration. */
  summary: z.string().trim().max(2_000).default(''),
  storyFormat: z.enum(['short', 'series', 'chapter', 'full']).nullable().default(null),
  isContinuation: z.boolean().default(false),
  chapterNumber: z.coerce.number().int().min(1, 'Chapter numbers start at 1.').max(999).nullable().default(null),
  declarations: z.array(z.enum(SUBMISSION_DECLARATIONS.map((d) => d.id) as [SubmissionDeclaration, ...SubmissionDeclaration[]])).max(5).default([]),
  /** draft = save only; submit = send for review (or publish straight away when review is off). */
  action: z.enum(['draft', 'submit']).default('submit'),
});
type ArticleBody = z.infer<typeof articleBody>;

/**
 * One story text. The free part is its first paragraphs (freeOpening), stored as the preview for cards and
 * search. A separate preview sent by an older editor is kept: put in front of the story when the
 * story does not already begin with it.
 */
function storyText(body: ArticleBody): ArticleBody {
  const fullContent = wholeStory(body.previewContent, body.fullContent);
  return { ...body, fullContent, previewContent: freeOpening(fullContent) };
}

export function createCreatorRouter(ctx: AppContext): Router {
  const router = Router();

  /** Checks a submission's media: formats need their media, assets must be the author's own, rights must be declared. */
  const checkMedia = async (userId: string, body: ArticleBody) => {
    if (body.video?.source !== 'upload' && body.video && !hostedEmbedUrl(body.video.source, body.video.url)) {
      throw new HttpError(400, `That does not look like a ${body.video.source === 'youtube' ? 'YouTube' : 'Vimeo'} video link.`);
    }
    if (body.video?.source === 'upload' && !body.video.assetId) throw new HttpError(400, 'Upload the video file first.');
    const assetIds = [body.video?.assetId, body.video?.captionsAssetId, body.attachmentAssetId].filter((x): x is string => Boolean(x));
    if (assetIds.length) {
      const owned = await ctx.db.query<{ id: string; kind: string }>('SELECT id, kind FROM media_assets WHERE id = ANY($1) AND owner_id = $2', [assetIds, userId]);
      if (owned.length !== new Set(assetIds).size) throw new HttpError(403, 'You can only attach media you uploaded.');
      const kindOf = new Map(owned.map((a) => [a.id, a.kind]));
      if (body.video?.assetId && kindOf.get(body.video.assetId) !== 'video') throw new HttpError(400, 'The video upload is not a video file.');
      if (body.attachmentAssetId && kindOf.get(body.attachmentAssetId) !== 'document') throw new HttpError(400, 'The report file must be a document.');
    }
    if (body.action !== 'submit') return;
    if (!body.title) throw new HttpError(400, 'Add a headline before you submit.');
    if (!body.fullContent) throw new HttpError(400, 'Write your story before you submit.');
    if (body.gallery.some((g) => !g.alt)) throw new HttpError(400, 'Every photo needs alt text describing it for readers who cannot see it.');
    if (body.contentType === 'photo' && body.gallery.length === 0) throw new HttpError(400, 'Add at least one photo to a photo story.');
    if (body.contentType === 'video' && !body.video) throw new HttpError(400, 'Add the video: upload a file or paste a YouTube or Vimeo link.');
    if (body.contentType === 'report' && !body.attachmentAssetId) throw new HttpError(400, 'Attach the report document (PDF) before submitting.');
    if ((body.gallery.length > 0 || body.video) && !body.rightsDeclared) {
      throw new HttpError(400, 'Confirm that you own the images and video, or have permission to publish them.');
    }
  };

  /** The submission form's own rules, checked when a story goes to the editors. */
  const checkSubmissionForm = (body: ArticleBody) => {
    const summaryWords = countWords(body.summary);
    if (summaryWords < 100 || summaryWords > 200) {
      throw new HttpError(400, `Your story summary is ${summaryWords} word${summaryWords === 1 ? '' : 's'}. Write between 100 and 200 words.`);
    }
    if (!body.storyFormat) throw new HttpError(400, 'Choose the story format: Short Story, Series, Chapter or Full-Length Story.');
    if ((body.storyFormat === 'chapter' || body.isContinuation) && !body.chapterNumber) throw new HttpError(400, 'Add the chapter number.');
    if (SUBMISSION_DECLARATIONS.some((d) => !body.declarations.includes(d.id))) {
      throw new HttpError(400, 'Tick every box in the author declaration before you submit.');
    }
  };

  const mediaColumns = (body: ArticleBody) => [
    body.contentType,
    body.accessType,
    body.tags,
    body.sourceReferences,
    JSON.stringify(body.gallery),
    body.video ? JSON.stringify({ ...body.video, thumbnailUrl: body.video.thumbnailUrl || null }) : null,
    body.attachmentAssetId || null,
    body.rightsDeclared || body.declarations.includes('ownership'),
    body.summary,
    body.storyFormat,
    body.isContinuation,
    body.storyFormat === 'chapter' || body.isContinuation ? body.chapterNumber : null,
    SUBMISSION_DECLARATIONS.every((d) => body.declarations.includes(d.id)),
  ];

  /** Stores the automated quality check for the editors. It never stops a submission. */
  const checkQuality = async (articleId: string, body: ArticleBody) => {
    try {
      const result = await runQualityCheck(ctx.db, { articleId, ...body, previewContent: '' });
      await ctx.db.query('UPDATE articles SET quality_check = $1::jsonb WHERE id = $2', [JSON.stringify(result), articleId]);
    } catch (err) {
      console.error('Quality check failed', err);
    }
  };

  /**
   * Premium writers' submissions also get the AI Editor's first assessment for the editors. It runs
   * after the response, so submitting stays quick, and a failure only means the editors read it unaided.
   */
  const queueAiAssessment = async (user: NonNullable<AuthedRequest['authUser']>, articleId: string) => {
    if (!user.premium || !(await aiAvailable(ctx))) return;
    await ctx.db.query('UPDATE articles SET ai_assessment = NULL WHERE id = $1', [articleId]);
    ctx.background(assessSubmission(ctx, articleId, null));
  };

  router.get('/creator/dashboard', publishers, async (req: AuthedRequest, res) => {
    const creatorId = req.authUser!.id;
    const settings = await getSettings(ctx.db);
    const balance = await getCreatorBalance(ctx.db, creatorId, settings);

    const agg = (await ctx.db.one<{ reads: number; credits: number; gross: number; creator: number; platform: number }>(
      `SELECT count(*)::int AS reads, COALESCE(SUM(u.credits_charged), 0)::int AS credits,
              COALESCE(SUM(e.gross_kobo), 0)::bigint AS gross, COALESCE(SUM(e.creator_share_kobo), 0)::bigint AS creator,
              COALESCE(SUM(e.platform_share_kobo), 0)::bigint AS platform
       FROM creator_earnings e JOIN article_unlocks u ON u.reading_tx_id = e.reading_tx_id
       WHERE e.creator_id = $1 AND e.status = 'available'`,
      [creatorId]
    ))!;

    const articles = await ctx.db.query<{
      id: string;
      slug: string;
      title: string;
      category: ArticleCategory;
      status: EditableArticle['status'];
      review_note: string | null;
      published_at: string | null;
      updated_at: string;
      reads: number;
      credits: number;
      gross: number;
      creator: number;
      content_type: EditableArticle['contentType'];
      access_type: EditableArticle['accessType'];
      price_credits: number | null;
      takedown_reason: string | null;
    }>(
      `SELECT a.id, a.slug, a.title, a.category, a.status, a.review_note, a.published_at, a.updated_at,
              a.content_type, a.access_type, a.price_credits, a.takedown_reason,
              count(e.id)::int AS reads, COALESCE(SUM(u.credits_charged), 0)::int AS credits,
              COALESCE(SUM(e.gross_kobo), 0)::bigint AS gross, COALESCE(SUM(e.creator_share_kobo), 0)::bigint AS creator
       FROM articles a
       LEFT JOIN creator_earnings e ON e.article_id = a.id AND e.status = 'available'
       LEFT JOIN article_unlocks u ON u.reading_tx_id = e.reading_tx_id
       WHERE a.author_id = $1
       GROUP BY a.id ORDER BY a.updated_at DESC`,
      [creatorId]
    );

    const earnings = await ctx.db.query<{
      id: string;
      earning_ref: string;
      reading_tx_id: string;
      article_title: string;
      gross_kobo: number;
      creator_share_kobo: number;
      platform_share_kobo: number;
      status: 'available' | 'reversed';
      created_at: string;
    }>(
      `SELECT e.id, e.earning_ref, e.reading_tx_id, a.title AS article_title, e.gross_kobo, e.creator_share_kobo,
              e.platform_share_kobo, e.status, e.created_at
       FROM creator_earnings e JOIN articles a ON a.id = e.article_id
       WHERE e.creator_id = $1 ORDER BY e.created_at DESC LIMIT 50`,
      [creatorId]
    );
    const withdrawals = await ctx.db.query(`${WITHDRAWAL_SELECT} WHERE w.creator_id = $1 ORDER BY w.requested_at DESC`, [creatorId]);

    // Audience: measured events, one per visitor per story per day (bots and refreshes excluded).
    const events = await ctx.db.query<{ article_id: string; kind: string; n: number; watch: number }>(
      `SELECT article_id, kind, count(*)::int AS n, COALESCE(SUM(watch_seconds), 0)::int AS watch
       FROM content_events WHERE creator_id = $1 AND article_id IS NOT NULL GROUP BY article_id, kind`,
      [creatorId]
    );
    const ev = new Map<string, Record<string, { n: number; watch: number }>>();
    for (const e of events) ev.set(e.article_id, { ...(ev.get(e.article_id) ?? {}), [e.kind]: { n: e.n, watch: e.watch } });
    const ratings = await ctx.db.query<{ article_id: string; average: number; count: number }>(
      `SELECT r.article_id, round(avg(r.rating)::numeric, 1)::float AS average, count(*)::int AS count
       FROM article_ratings r JOIN articles a ON a.id = r.article_id WHERE a.author_id = $1 GROUP BY r.article_id`,
      [creatorId]
    );
    const ratingOf = new Map(ratings.map((r) => [r.article_id, r]));
    const comments = await ctx.db.query<{ article_id: string; n: number }>(
      `SELECT c.article_id, count(*)::int AS n FROM comments c JOIN articles a ON a.id = c.article_id
       WHERE a.author_id = $1 AND c.status = 'visible' GROUP BY c.article_id`,
      [creatorId]
    );
    const commentsOf = new Map(comments.map((c) => [c.article_id, c.n]));
    const daily = await ctx.db.query<{ day: string; views: number; qualified: number; unlocks: number }>(
      `SELECT d::date::text AS day,
         (SELECT count(*)::int FROM content_events WHERE creator_id = $1 AND kind = 'open' AND day = d::date) AS views,
         (SELECT count(*)::int FROM content_events WHERE creator_id = $1 AND kind = 'qualified_read' AND day = d::date) AS qualified,
         (SELECT count(*)::int FROM creator_earnings WHERE creator_id = $1 AND status = 'available' AND created_at::date = d::date) AS unlocks
       FROM generate_series(CURRENT_DATE - 29, CURRENT_DATE, interval '1 day') AS d ORDER BY d`,
      [creatorId]
    );
    const followers = (await ctx.db.one<{ n: number }>('SELECT count(*)::int AS n FROM follows WHERE creator_id = $1', [creatorId]))!.n;
    const profileVisits = (await ctx.db.one<{ n: number }>(
      "SELECT count(*)::int AS n FROM content_events WHERE creator_id = $1 AND kind = 'profile_visit'",
      [creatorId]
    ))!.n;
    const sum = (kind: string, field: 'n' | 'watch' = 'n') => events.filter((e) => e.kind === kind).reduce((t, e) => t + e[field], 0);

    const now = ctx.now();
    const holdMs = settings.earningsHoldDays * 86_400_000;
    const data: CreatorDashboardData = {
      metrics: {
        totalReads: agg.reads,
        totalCreditsConsumed: agg.credits,
        grossMonetaryNaira: naira(agg.gross),
        creatorShareNaira: naira(agg.creator),
        platformShareNaira: naira(agg.platform),
        pendingEarningsNaira: naira(balance.onHoldKobo),
        withdrawableBalanceNaira: naira(balance.withdrawableKobo),
        totalWithdrawnNaira: naira(balance.paidKobo),
        minWithdrawalNaira: naira(settings.minWithdrawalKobo),
        withdrawalDay: settings.withdrawalDay,
        isWithdrawalDay: isLagosThursday(now),
        nextThursdayLabel: formatShortDate(getNextThursdayDate(now)),
        earningsHoldDays: settings.earningsHoldDays,
        followers,
        profileVisits,
        totalViews: sum('open'),
        totalQualifiedReads: sum('qualified_read'),
        totalVideoViews: sum('video_qualified'),
        totalWatchSeconds: sum('video_start', 'watch'),
        totalShares: sum('share'),
      },
      dailyAudience: daily.map((d) => ({ date: d.day, views: d.views, qualifiedReads: d.qualified, unlocks: d.unlocks })),
      articles: articles.map((a) => ({
        id: a.id,
        slug: a.slug,
        title: a.title,
        category: a.category,
        status: a.status,
        reviewNote: a.review_note,
        creditCost: a.access_type === 'free' ? 0 : creditCost(settings, a.category, a.price_credits),
        contentType: a.content_type,
        accessType: a.access_type,
        takedownReason: a.takedown_reason,
        views: ev.get(a.id)?.open?.n ?? 0,
        qualifiedReads: ev.get(a.id)?.qualified_read?.n ?? 0,
        videoViews: ev.get(a.id)?.video_qualified?.n ?? 0,
        watchSeconds: ev.get(a.id)?.video_start?.watch ?? 0,
        shares: ev.get(a.id)?.share?.n ?? 0,
        comments: commentsOf.get(a.id) ?? 0,
        ratingAverage: ratingOf.get(a.id)?.average ?? null,
        ratingCount: ratingOf.get(a.id)?.count ?? 0,
        readsCount: a.reads,
        creditsConsumed: a.credits,
        grossNaira: naira(a.gross),
        creatorShareNaira: naira(a.creator),
        publishedAt: a.published_at,
        updatedAt: a.updated_at,
      })),
      earningsHistory: earnings.map((e) => ({
        id: e.id,
        earningRef: e.earning_ref,
        readingTxId: e.reading_tx_id,
        articleTitle: e.article_title,
        grossNaira: naira(e.gross_kobo),
        creatorShareNaira: naira(e.creator_share_kobo),
        platformShareNaira: naira(e.platform_share_kobo),
        status:
          e.status === 'reversed' ? 'reversed' : now.getTime() - new Date(e.created_at).getTime() < holdMs ? 'pending' : 'available',
        createdAt: e.created_at,
      })),
      withdrawals: withdrawals.map((w) => toWithdrawalDto(w as never)),
    };
    res.json(data);
  });

  const loadOwnArticle = async (req: AuthedRequest): Promise<ArticleRow> => {
    const article = await ctx.db.one<ArticleRow>('SELECT * FROM articles WHERE id = $1', [String(req.params.id)]);
    if (!article) throw new HttpError(404, 'Article not found.');
    if (article.author_id !== req.authUser!.id && req.authUser!.role !== 'admin') {
      throw new HttpError(403, 'You can only manage your own articles.');
    }
    return article;
  };

  router.get('/creator/articles/:id', publishers, async (req: AuthedRequest, res) => {
    const a = await loadOwnArticle(req);
    const unlocks = await ctx.db.one('SELECT 1 FROM article_unlocks WHERE article_id = $1 LIMIT 1', [a.id]);
    const article: EditableArticle = {
      id: a.id,
      slug: a.slug,
      title: a.title,
      subtitle: a.subtitle,
      category: a.category,
      readTimeMinutes: a.read_time_minutes,
      previewContent: a.preview_content,
      fullContent: a.full_content,
      coverImageUrl: a.cover_image_url,
      status: a.status,
      reviewNote: a.review_note,
      hasUnlocks: Boolean(unlocks),
      contentType: a.content_type,
      accessType: a.access_type,
      tags: a.tags ?? [],
      sourceReferences: a.source_references ?? '',
      gallery: a.gallery ?? [],
      video: a.video,
      attachment: await loadAssetDto(ctx.db, a.attachment_asset_id),
      videoAsset: await loadAssetDto(ctx.db, a.video?.assetId),
      captionsAsset: await loadAssetDto(ctx.db, a.video?.captionsAssetId),
      rightsDeclared: Boolean(a.rights_declared_at),
      priceCredits: a.price_credits,
      takedownReason: a.takedown_reason,
      summary: a.summary ?? '',
      storyFormat: a.story_format ?? null,
      isContinuation: Boolean(a.is_continuation),
      chapterNumber: a.chapter_number ?? null,
      declarations: a.declarations_accepted_at ? SUBMISSION_DECLARATIONS.map((d) => d.id) : a.rights_declared_at ? ['ownership'] : [],
      submittedAt: a.submitted_at ?? null,
    };
    res.json({ article });
  });

  /** Where a submission goes: straight to the catalog when review is off, otherwise to the review queue. */
  const statusForSubmit = async (role: string) => {
    const settings = await getSettings(ctx.db);
    return !settings.requireArticleReview || role === 'admin' ? 'published' : 'pending_review';
  };

  /** Emails that follow a submission: the writer's receipt and the editors' queue alert, or the followers' announcement. */
  const afterSubmit = async (user: NonNullable<AuthedRequest['authUser']>, articleId: string, title: string, category: string, status: string, firstPublish: boolean) => {
    if (status === 'pending_review') {
      await emailUser(ctx, user.id, (u) => ({ template: 'story_submitted', name: u.name, title, link: '/studio' }));
      const queued = (await ctx.db.one<{ n: number }>("SELECT count(*)::int AS n FROM articles WHERE status IN ('pending_review', 'in_review')"))?.n ?? 1;
      await emailStaff(
        ctx,
        'moderation',
        {
          kind: 'review',
          title: `Ready for review: ${title}`,
          summary: `${user.name} submitted a story. ${queued === 1 ? 'It is the only story' : `There are ${queued} stories`} waiting in the review queue.`,
          details: [
            ['Story', title],
            ['Writer', user.name],
            ['Category', category],
          ],
          link: '/editorial',
        },
        { exclude: user.id }
      );
    } else if (status === 'published' && firstPublish) {
      await announceStory(ctx, articleId);
    }
  };

  router.post('/creator/articles', publishers, async (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const body = storyText(parse(articleBody, req.body));
    if (body.action === 'submit' && !user.emailVerified) {
      throw new HttpError(403, 'Please verify your email address before submitting stories.', { emailUnverified: true });
    }
    await rateLimit(ctx.db, `article-create:${user.id}`, 20, 60 * 60);
    const id = makeId('art');
    const slug = `${slugify(body.title) || 'story'}-${crypto.randomBytes(3).toString('hex')}`;
    await checkMedia(user.id, body);
    if (body.action === 'submit') checkSubmissionForm(body);
    const status = body.action === 'draft' ? 'draft' : await statusForSubmit(user.role);
    await ctx.db.query(
      `INSERT INTO articles (id, slug, title, subtitle, category, author_id, author_name, read_time_minutes,
         preview_content, full_content, cover_image_url, status, submitted_at, published_at,
         content_type, access_type, tags, source_references, gallery, video, attachment_asset_id, rights_declared_at,
         summary, story_format, is_continuation, chapter_number, declarations_accepted_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12,
         CASE WHEN $12 = 'draft' THEN NULL ELSE now() END,
         CASE WHEN $12 = 'published' THEN now() ELSE NULL END,
         $13, $14, $15, $16, $17::jsonb, $18::jsonb, $19, CASE WHEN $20 THEN now() ELSE NULL END,
         $21, $22, $23, $24, CASE WHEN $25 THEN now() ELSE NULL END)`,
      [id, slug, body.title, body.subtitle, body.category, user.id, user.byline, body.readTimeMinutes, body.previewContent,
        body.fullContent, body.coverImageUrl || null, status, ...mediaColumns(body)]
    );
    if (body.action === 'submit') await checkQuality(id, body);
    if (status === 'pending_review') await queueAiAssessment(user, id);
    if (status === 'published') await publishMedia(ctx.db, id);
    if (body.action === 'submit') await afterSubmit(user, id, body.title, body.category, status, true);
    res.status(201).json({ articleId: id, slug, status });
  });

  router.put('/creator/articles/:id', publishers, async (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const existing = await loadOwnArticle(req);
    const body = storyText(parse(articleBody, req.body));
    if (existing.status === 'archived') throw new HttpError(409, 'Restore this article before editing it.');
    if (existing.status === 'taken_down') throw new HttpError(409, 'This story was taken down. You can appeal the decision from your studio.');
    if (existing.status === 'declined') throw new HttpError(409, 'The editors did not accept this story. You can appeal the decision from your studio.');
    // Changing a story the editors approved sends it back to them.
    const action = existing.status === 'approved' ? 'submit' : body.action;
    await checkMedia(user.id, { ...body, action });
    // A live story was accepted already; only stories going to the editors need the submission form.
    const toEditors = action === 'submit' && existing.status !== 'published';
    if (toEditors) checkSubmissionForm(body);

    let status = existing.status;
    if (existing.status !== 'published') {
      if (action === 'submit') {
        if (!user.emailVerified) {
          throw new HttpError(403, 'Please verify your email address before submitting stories.', { emailUnverified: true });
        }
        status = await statusForSubmit(user.role);
      } else {
        status = IN_EDITORIAL_REVIEW.includes(existing.status) ? existing.status : 'draft';
      }
    }
    // Live articles stay live when edited; readers who paid keep access.
    await ctx.db.query(
      `UPDATE articles SET title = $1, subtitle = $2, category = $3, read_time_minutes = $4, preview_content = $5,
         full_content = $6, cover_image_url = $7, status = $8, updated_at = now(),
         review_note = CASE WHEN $8 = 'pending_review' THEN NULL ELSE review_note END,
         submitted_at = CASE WHEN $8 = 'pending_review' AND status <> 'pending_review' THEN now() ELSE submitted_at END,
         published_at = CASE WHEN $8 = 'published' THEN COALESCE(published_at, now()) ELSE published_at END,
         content_type = $10, access_type = $11, tags = $12, source_references = $13, gallery = $14::jsonb, video = $15::jsonb,
         attachment_asset_id = $16, rights_declared_at = CASE WHEN $17 THEN COALESCE(rights_declared_at, now()) ELSE NULL END,
         summary = $18, story_format = $19, is_continuation = $20, chapter_number = $21,
         declarations_accepted_at = CASE WHEN $22 THEN COALESCE(declarations_accepted_at, now()) ELSE NULL END
       WHERE id = $9`,
      [body.title, body.subtitle, body.category, body.readTimeMinutes, body.previewContent, body.fullContent,
        body.coverImageUrl || null, status, existing.id, ...mediaColumns(body)]
    );
    if (toEditors) await checkQuality(existing.id, body);
    if (toEditors && status === 'pending_review') await queueAiAssessment(user, existing.id);
    if (status === 'published') await publishMedia(ctx.db, existing.id);
    // Only a real change of state emails anyone; saving a story already in the queue stays quiet.
    if (action === 'submit' && status !== existing.status) {
      await afterSubmit(user, existing.id, body.title, body.category, status, !existing.published_at);
    }
    res.json({ articleId: existing.id, slug: existing.slug, status });
  });

  router.post('/creator/articles/:id/archive', publishers, async (req: AuthedRequest, res) => {
    const a = await loadOwnArticle(req);
    if (a.status === 'archived') {
      res.json({ status: 'archived' });
      return;
    }
    await ctx.db.query("UPDATE articles SET status = 'archived', updated_at = now() WHERE id = $1", [a.id]);
    res.json({ status: 'archived' });
  });

  router.post('/creator/articles/:id/restore', publishers, async (req: AuthedRequest, res) => {
    const a = await loadOwnArticle(req);
    if (a.status !== 'archived') throw new HttpError(409, 'Only archived articles can be restored.');
    // Previously approved work goes straight back; anything else re-enters review.
    const status = a.published_at ? 'published' : await statusForSubmit(req.authUser!.role);
    await ctx.db.query('UPDATE articles SET status = $1, updated_at = now() WHERE id = $2', [status, a.id]);
    res.json({ status });
  });

  router.delete('/creator/articles/:id', publishers, async (req: AuthedRequest, res) => {
    const a = await loadOwnArticle(req);
    const unlocks = await ctx.db.one('SELECT 1 FROM article_unlocks WHERE article_id = $1 LIMIT 1', [a.id]);
    if (unlocks) {
      throw new HttpError(409, 'Readers have paid for this article, so it cannot be deleted. Archive it instead.');
    }
    await ctx.db.query('DELETE FROM articles WHERE id = $1', [a.id]);
    res.json({ ok: true });
  });

  // Payouts
  router.get('/creator/banks', publishers, async (_req, res) => {
    if (!ctx.paystack.configured) {
      res.json({ banks: [], verificationAvailable: false });
      return;
    }
    res.json({ banks: await ctx.paystack.listBanks(), verificationAvailable: true });
  });

  router.post('/creator/resolve-account', publishers, async (req: AuthedRequest, res) => {
    const body = parse(
      z.object({ accountNumber: z.string().regex(/^\d{10}$/, 'Account number must be 10 digits.'), bankCode: z.string().min(2).max(20) }),
      req.body
    );
    await rateLimit(ctx.db, `resolve-acct:${req.authUser!.id}`, 15, 60 * 60);
    const result = await ctx.paystack.resolveAccount(body.accountNumber, body.bankCode);
    res.json(result);
  });

  router.post('/creator/withdrawals', publishers, requireVerifiedEmail, async (req: AuthedRequest, res) => {
    const body = parse(
      z.object({
        amountNaira: z.coerce.number().positive('Enter a valid amount.'),
        bankCode: z.string().min(2).max(20).nullish(),
        bankName: z.string().trim().min(2, 'Bank name is required.').max(120),
        accountNumber: z.string().trim().regex(/^\d{10}$/, 'Account number must be a 10-digit NUBAN.'),
        accountName: z.string().trim().min(3, 'Account holder name is required.').max(120),
      }),
      req.body
    );
    await rateLimit(ctx.db, `withdraw:${req.authUser!.id}`, 5, 60 * 60);
    const result = await requestWithdrawal(ctx, req.authUser!.id, {
      amountKobo: nairaToKobo(body.amountNaira),
      bankCode: body.bankCode ?? null,
      bankName: body.bankName,
      accountNumber: body.accountNumber,
      accountName: body.accountName,
    });
    const settings = await getSettings(ctx.db);
    const amount = `₦${body.amountNaira.toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;
    const thursday = formatShortDate(getNextThursdayDate(ctx.now()));
    const payoutDay = result.status === 'pending' ? `today, ${thursday}` : thursday;
    await emailUser(ctx, req.authUser!.id, (u) => ({
      template: 'withdrawal_requested',
      name: u.name,
      amount,
      bank: `${body.bankName} ••••${body.accountNumber.slice(-4)}`,
      payoutDay,
      reference: result.withdrawalRef,
    }));
    await emailStaff(ctx, 'finance', {
      kind: 'withdrawal',
      title: `Withdrawal requested: ${amount}`,
      summary: `${req.authUser!.name} asked to withdraw ${amount}. ${settings.autoPayoutsEnabled ? 'It will go out in the Thursday payout run.' : 'It needs approval before the Thursday payout run.'}`,
      details: [
        ['Reference', result.withdrawalRef],
        ['Amount', amount],
        ['Account', `${result.accountName} · ${body.bankName}`],
      ],
      link: '/admin?tab=payouts',
    });
    res.status(201).json(result);
  });

  return router;
}
