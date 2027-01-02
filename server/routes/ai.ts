import { Router } from 'express';
import { z } from 'zod';
import { countryName } from '../../src/lib/businessValidation.ts';
import type { AdCopyResult, AiAdminData, AiAssistResult, AiCoverImage, AiEditorReview, BusinessBlurbResult } from '../../src/types/mms.ts';
import { AD_FORMATS, AD_OBJECTIVES, AI_ASSIST_ACTIONS, ARTICLE_CATEGORIES } from '../../src/types/mms.ts';
import { type AuthedRequest, requireAuth } from '../auth.ts';
import type { AppContext } from '../context.ts';
import { HttpError, clientIp, hashIp, makeId, parse } from '../http.ts';
import {
  AI_PRESETS,
  type AiProviderRow,
  MAX_ASSIST_PASSAGE,
  adCopy,
  assessSubmission,
  businessBlurb,
  checkBaseUrl,
  editorAssist,
  editorReview,
  listModels,
  presetFor,
  testProvider,
  toProviderDto,
} from '../services/ai.ts';
import { accountFor } from '../services/campaigns.ts';
import { COVER_IMAGES_PER_DAY, SITE_COVER_IMAGES_PER_DAY, coverImagesToday, createCoverImage } from '../services/coverImage.ts';
import { audit, rateLimit } from '../services/guards.ts';
import { aiUsedToday, assistDailyLimit, premiumPlan, reconcilePremiumPayments } from '../services/premium.ts';
import { adminAreaGuard } from '../services/roles.ts';
import { encryptSecret, decryptSecret, keyHint } from '../services/secrets.ts';
import { getSettings, setSetting } from '../services/settings.ts';

/**
 * AI settings for administrators (providers, keys, Premium prices) and the AI Editor
 * for Premium writers. Keys go in, never out: the dashboard only sees the last four characters.
 */
export function createAiRouter(ctx: AppContext): Router {
  const router = Router();
  router.use('/admin', adminAreaGuard);

  const log = (req: AuthedRequest, action: string, targetId: string, details?: Record<string, unknown>) =>
    audit(ctx.db, { adminId: req.authUser!.id, action, targetType: 'ai_provider', targetId, details, ipHash: hashIp(clientIp(req), ctx.config.ipHashSalt) });

  const loadProvider = async (id: string) => {
    const p = await ctx.db.one<AiProviderRow>('SELECT * FROM ai_providers WHERE id = $1', [id]);
    if (!p) throw new HttpError(404, 'AI provider not found.');
    return p;
  };

  // ------------------------------------------------------------ admin
  router.get('/admin/ai', async (_req, res) => {
    const settings = await getSettings(ctx.db);
    const providers = await ctx.db.query<AiProviderRow>('SELECT * FROM ai_providers ORDER BY is_active DESC, created_at');
    const totals = await ctx.db.one<{ total: number; ok: number; reviews: number; assists: number; ad_assists: number; covers: number; assessments: number; input: number | string; output: number | string; today: number }>(
      `SELECT count(*)::int AS total, count(*) FILTER (WHERE ok)::int AS ok,
         count(*) FILTER (WHERE feature = 'editor_review')::int AS reviews,
         count(*) FILTER (WHERE feature = 'editor_assist')::int AS assists,
         count(*) FILTER (WHERE feature = 'ad_assist')::int AS ad_assists,
         count(*) FILTER (WHERE feature = 'cover_image' AND ok)::int AS covers,
         count(*) FILTER (WHERE feature = 'editorial_assessment')::int AS assessments,
         COALESCE(SUM(input_tokens), 0) AS input, COALESCE(SUM(output_tokens), 0) AS output,
         count(*) FILTER (WHERE created_at > date_trunc('day', now()))::int AS today
       FROM ai_usage WHERE created_at > now() - interval '30 days'`
    );
    const recent = await ctx.db.query<{
      id: string;
      feature: string;
      user_name: string | null;
      provider_label: string;
      model: string;
      ok: boolean;
      error: string | null;
      duration_ms: number;
      created_at: string;
    }>(
      `SELECT u.id, u.feature, x.name AS user_name, u.provider_label, u.model, u.ok, u.error, u.duration_ms, u.created_at
       FROM ai_usage u LEFT JOIN users x ON x.id = u.user_id ORDER BY u.created_at DESC LIMIT 25`
    );
    const t = totals!;
    const data: AiAdminData = {
      providers: providers.map((p) => toProviderDto(p, ctx.config.settingsSecret)),
      presets: AI_PRESETS,
      plan: premiumPlan(settings),
      aiDailyLimit: settings.aiDailyLimit,
      usage: {
        last30: { total: t.total, ok: t.ok, failed: t.total - t.ok, editorReviews: t.reviews, assists: t.assists, adAssists: t.ad_assists, coverImages: t.covers, assessments: t.assessments, inputTokens: Number(t.input), outputTokens: Number(t.output) },
        today: t.today,
      },
      recent: recent.map((r) => ({
        id: r.id,
        feature: r.feature,
        userName: r.user_name,
        providerLabel: r.provider_label,
        model: r.model,
        ok: r.ok,
        error: r.error,
        durationMs: r.duration_ms,
        createdAt: r.created_at,
      })),
    };
    res.json(data);
  });

  router.post('/admin/ai/providers', async (req: AuthedRequest, res) => {
    const { preset } = parse(z.object({ preset: z.enum(AI_PRESETS.map((p) => p.preset) as [string, ...string[]]) }), req.body);
    const info = presetFor(preset);
    const id = makeId('aip');
    await ctx.db.query(
      'INSERT INTO ai_providers (id, preset, label, protocol, base_url, model, updated_by) VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [id, info.preset, info.label, info.protocol, info.baseUrl, info.model, req.authUser!.id]
    );
    await log(req, 'ai.provider_add', id, { preset });
    res.status(201).json({ provider: toProviderDto(await loadProvider(id), ctx.config.settingsSecret) });
  });

  router.patch('/admin/ai/providers/:id', async (req: AuthedRequest, res) => {
    const p = await loadProvider(String(req.params.id));
    const body = parse(
      z.object({
        label: z.string().trim().min(2).max(60).optional(),
        model: z.string().trim().max(120).regex(/^[\w./:@-]*$/, 'Model names use letters, numbers, dots, dashes, slashes and colons.').optional(),
        baseUrl: z.string().trim().max(300).optional(),
        /** A new key. Empty or missing keeps the saved one. */
        apiKey: z.string().max(500).optional(),
        clearKey: z.boolean().optional(),
      }),
      req.body
    );
    const preset = presetFor(p.preset);
    const sets: string[] = [];
    const vals: unknown[] = [];
    const set = (col: string, v: unknown) => {
      vals.push(v);
      sets.push(`${col} = $${vals.length}`);
    };
    const changed: string[] = [];
    if (body.label !== undefined && body.label !== p.label) (set('label', body.label), changed.push('label'));
    if (body.model !== undefined && body.model !== p.model) (set('model', body.model), changed.push('model'));
    if (body.baseUrl !== undefined && body.baseUrl !== p.base_url) {
      if (!preset.editableBaseUrl) throw new HttpError(400, `${preset.label} uses a fixed address.`);
      set('base_url', checkBaseUrl(body.baseUrl, ctx.config.isProduction));
      changed.push('base URL');
    }
    const key = body.apiKey?.trim();
    if (key) {
      if (key.length < 12 || /\s/.test(key)) throw new HttpError(400, 'That does not look like an API key. Paste the whole key, without spaces.');
      set('api_key_enc', encryptSecret(ctx.config.settingsSecret, key));
      set('key_hint', keyHint(key));
      set('key_updated_at', new Date().toISOString());
      changed.push('API key');
    } else if (body.clearKey) {
      if (p.is_active) throw new HttpError(409, 'Make another provider active before removing this key.');
      set('api_key_enc', null);
      set('key_hint', null);
      set('key_updated_at', null);
      changed.push('API key removed');
    }
    if (sets.length) {
      // Any change means the last test no longer proves anything.
      set('last_test_at', null);
      set('last_test_ok', null);
      set('last_test_message', null);
      set('updated_by', req.authUser!.id);
      vals.push(p.id);
      await ctx.db.query(`UPDATE ai_providers SET ${sets.join(', ')}, updated_at = now() WHERE id = $${vals.length}`, vals);
      // The audit log names what changed, never the key.
      await log(req, 'ai.provider_update', p.id, { provider: p.label, changed });
    }
    res.json({ provider: toProviderDto(await loadProvider(p.id), ctx.config.settingsSecret) });
  });

  router.post('/admin/ai/providers/:id/activate', async (req: AuthedRequest, res) => {
    const p = await loadProvider(String(req.params.id));
    if (!decryptSecret(ctx.config.settingsSecret, p.api_key_enc)) throw new HttpError(409, 'Add this provider’s API key before making it active.');
    if (!p.model) throw new HttpError(409, 'Choose a model before making this provider active.');
    await ctx.db.tx(async (q) => {
      await q.query('UPDATE ai_providers SET is_active = false WHERE is_active');
      await q.query('UPDATE ai_providers SET is_active = true, updated_at = now(), updated_by = $1 WHERE id = $2', [req.authUser!.id, p.id]);
    });
    await log(req, 'ai.provider_activate', p.id, { provider: p.label, model: p.model });
    res.json({ ok: true });
  });

  router.post('/admin/ai/providers/:id/test', async (req: AuthedRequest, res) => {
    const p = await loadProvider(String(req.params.id));
    await rateLimit(ctx.db, `ai-test:${req.authUser!.id}`, 20, 60 * 60);
    const result = await testProvider(ctx, p, req.authUser!.id);
    await ctx.db.query('UPDATE ai_providers SET last_test_at = now(), last_test_ok = $1, last_test_message = $2 WHERE id = $3', [result.ok, result.message.slice(0, 300), p.id]);
    res.json(result);
  });

  router.get('/admin/ai/providers/:id/models', async (req: AuthedRequest, res) => {
    const p = await loadProvider(String(req.params.id));
    const key = decryptSecret(ctx.config.settingsSecret, p.api_key_enc);
    if (!key) throw new HttpError(409, 'Save the API key first, then load the models.');
    if (!p.base_url) throw new HttpError(409, 'Enter the base URL first.');
    res.json({ models: await listModels(ctx, p, key) });
  });

  router.delete('/admin/ai/providers/:id', async (req: AuthedRequest, res) => {
    const p = await loadProvider(String(req.params.id));
    if (p.is_active) throw new HttpError(409, 'Make another provider active before removing this one.');
    await ctx.db.query('DELETE FROM ai_providers WHERE id = $1', [p.id]);
    await log(req, 'ai.provider_remove', p.id, { provider: p.label });
    res.json({ ok: true });
  });

  router.put('/admin/ai/settings', async (req: AuthedRequest, res) => {
    const body = parse(
      z
        .object({
          monthlyNaira: z.coerce.number().min(100, 'At least ₦100 a month.').max(1_000_000),
          monthlyUsd: z.coerce.number().min(0.5, 'At least $0.50 a month.').max(1000),
          minMonths: z.coerce.number().int().min(1).max(24),
          maxMonths: z.coerce.number().int().min(1).max(60),
          usdEnabled: z.boolean(),
          aiDailyLimit: z.coerce.number().int().min(1).max(500),
        })
        .refine((b) => b.maxMonths >= b.minMonths, { message: 'The longest plan must be at least the shortest.', path: ['maxMonths'] }),
      req.body
    );
    const before = premiumPlan(await getSettings(ctx.db));
    await ctx.db.tx(async (q) => {
      await setSetting(q, 'premium_price_kobo', String(Math.round(body.monthlyNaira * 100)));
      await setSetting(q, 'premium_price_usd_cents', String(Math.round(body.monthlyUsd * 100)));
      await setSetting(q, 'premium_min_months', String(body.minMonths));
      await setSetting(q, 'premium_max_months', String(body.maxMonths));
      await setSetting(q, 'premium_usd_enabled', String(body.usdEnabled));
      await setSetting(q, 'ai_daily_limit', String(body.aiDailyLimit));
    });
    await audit(ctx.db, {
      adminId: req.authUser!.id,
      action: 'premium.settings',
      targetType: 'settings',
      targetId: 'premium',
      details: { before, after: body },
      ipHash: hashIp(clientIp(req), ctx.config.ipHashSalt),
    });
    res.json({ ok: true });
  });

  /** Staff run (or re-run) the AI assessment of a Premium writer's submission. */
  router.post('/admin/articles/:id/ai-assessment', async (req: AuthedRequest, res) => {
    const a = await ctx.db.one<{ id: string; premium: boolean }>(
      'SELECT a.id, COALESCE(u.premium_until > now(), false) AS premium FROM articles a JOIN users u ON u.id = a.author_id WHERE a.id = $1',
      [String(req.params.id)]
    );
    if (!a) throw new HttpError(404, 'Story not found.');
    if (!a.premium) throw new HttpError(403, 'The AI assessment is part of Premium. This writer’s stories are reviewed by the editors only.');
    await rateLimit(ctx.db, `ai-assess:${req.authUser!.id}`, 60, 60 * 60);
    res.json({ assessment: await assessSubmission(ctx, a.id, req.authUser!.id) });
  });

  // ------------------------------------------------------------ the AI Editor (Premium writers)
  const storyBody = z.object({
    articleId: z.string().max(80).nullable().optional(),
    // A headline of any length is fine; the AI reads the first 1,000 characters.
    title: z.string().trim().default('').transform((t) => t.slice(0, 1000)),
    subtitle: z.string().trim().default('').transform((t) => t.slice(0, 1000)),
    summary: z.string().trim().max(2000).default(''),
    previewContent: z.string().max(20_000).default(''),
    fullContent: z.string().max(400_000).default(''),
    category: z.enum(ARTICLE_CATEGORIES as [string, ...string[]]).default('Single story'),
    contentType: z.enum(['article', 'photo', 'video', 'report']).default('article'),
    sourceReferences: z.string().max(5000).default(''),
    tags: z.array(z.string().max(60)).max(20).default([]),
  });

  /**
   * Every AI tool is part of Premium, for writers and advertisers alike. Someone who has just
   * paid is checked with Paystack before being turned away.
   */
  const requirePremium = async (user: NonNullable<AuthedRequest['authUser']>, what: string) => {
    if (!user.premium && !(await reconcilePremiumPayments(ctx, { userId: user.id, limit: 2 })).verified) {
      throw new HttpError(402, `${what} comes with Premium. Upgrade to use it.`, { needsPremium: true });
    }
  };
  /** Writers only, and Premium only. */
  const premiumWriter = async (req: AuthedRequest, what: string) => {
    const user = req.authUser!;
    if (!['creator', 'publisher', 'admin'].includes(user.role)) throw new HttpError(403, `${what} is for writers. Start creating first.`);
    await requirePremium(user, what);
    return user;
  };
  const ownStory = async (articleId: string | null | undefined, userId: string) => {
    if (!articleId) return;
    const own = await ctx.db.one<{ author_id: string }>('SELECT author_id FROM articles WHERE id = $1', [articleId]);
    if (!own || own.author_id !== userId) throw new HttpError(404, 'Story not found.');
  };
  const wordsIn = (t: string) => t.trim().split(/\s+/).filter(Boolean).length;

  router.post('/creator/ai/review', requireAuth, async (req: AuthedRequest, res) => {
    const user = await premiumWriter(req, 'The AI Editor');
    const body = parse(storyBody, req.body);
    const words = wordsIn(`${body.previewContent} ${body.fullContent}`);
    if (words < 60) throw new HttpError(400, 'Write at least 60 words before asking the AI Editor for a review.');
    await ownStory(body.articleId, user.id);
    const settings = await getSettings(ctx.db);
    const used = await aiUsedToday(ctx.db, user.id);
    if (used >= settings.aiDailyLimit) throw new HttpError(429, `You have used today’s ${settings.aiDailyLimit} AI Editor reviews. They reset at midnight.`);
    await rateLimit(ctx.db, `ai-review:${user.id}`, 6, 10 * 60);
    const review = await editorReview(ctx, user.id, body, body.articleId ?? null);
    const result: AiEditorReview = { ...review, remainingToday: Math.max(0, settings.aiDailyLimit - used - 1) };
    res.json({ review: result });
  });

  /**
   * Writing help beside the fields: headline, standfirst and summary ideas from the story,
   * or a rewrite of a passage (the selection, or the whole box). The writer decides what to keep.
   */
  router.post('/creator/ai/assist', requireAuth, async (req: AuthedRequest, res) => {
    const user = await premiumWriter(req, 'AI writing help');
    const body = parse(
      storyBody.extend({
        action: z.enum(AI_ASSIST_ACTIONS),
        /** The passage to rewrite; for continue, the text before the cursor. */
        passage: z.string().max(400_000).default(''),
      }),
      req.body
    );
    let passage = body.passage.trim();
    if (['headline', 'subtitle', 'summary'].includes(body.action)) {
      if (wordsIn(`${body.previewContent} ${body.fullContent}`) < 40) throw new HttpError(400, 'Write at least 40 words of your story first, so the AI has something to work from.');
    } else {
      if (wordsIn(passage) < 3) throw new HttpError(400, body.action === 'continue' ? 'Write the opening of this part first, then ask the AI to continue it.' : 'Select the passage you want help with, or write a few sentences first.');
      if (body.action === 'continue') passage = passage.slice(-MAX_ASSIST_PASSAGE);
      else if (passage.length > MAX_ASSIST_PASSAGE) throw new HttpError(400, 'That passage is too long for one go. Select up to about 2,000 words and try again.');
    }
    await ownStory(body.articleId, user.id);
    const allowance = assistDailyLimit((await getSettings(ctx.db)).aiDailyLimit);
    const used = await aiUsedToday(ctx.db, user.id, 'editor_assist');
    if (used >= allowance) throw new HttpError(429, `You have used today’s ${allowance} AI writing helps. They reset at midnight.`);
    await rateLimit(ctx.db, `ai-assist:${user.id}`, 30, 10 * 60);
    const out = await editorAssist(ctx, user.id, body.action, body, passage, body.articleId ?? null);
    const result: AiAssistResult = { action: body.action, ...out, remainingToday: Math.max(0, allowance - used - 1) };
    res.json({ assist: result });
  });

  /**
   * "Create with AI": a cover illustration drawn from the headline, or from what the writer
   * describes. Premium only; a few a day for each writer, and a cap for the whole site.
   */
  router.post('/creator/ai/cover-image', requireAuth, async (req: AuthedRequest, res) => {
    const user = await premiumWriter(req, 'AI pictures');
    const body = parse(
      z.object({
        articleId: z.string().max(80).nullish(),
        title: z.string().trim().default('').transform((t) => t.slice(0, 300)),
        subtitle: z.string().trim().default('').transform((t) => t.slice(0, 400)),
        category: z.string().trim().max(80).default(''),
        brief: z.string().trim().max(300, 'Describe the picture in 300 characters or fewer.').default(''),
      }),
      req.body
    );
    if (!body.title && wordsIn(body.brief) < 3) throw new HttpError(400, 'Add your headline first, or describe the picture you want.');
    await ownStory(body.articleId, user.id);
    const used = await aiUsedToday(ctx.db, user.id, 'cover_image');
    if (used >= COVER_IMAGES_PER_DAY) throw new HttpError(429, `You have made today’s ${COVER_IMAGES_PER_DAY} AI pictures. They reset at midnight; you can still upload your own.`);
    if ((await coverImagesToday(ctx)) >= SITE_COVER_IMAGES_PER_DAY) throw new HttpError(429, 'AI pictures have reached today’s limit for the whole site. Please try again tomorrow, or upload your own.');
    await rateLimit(ctx.db, `ai-cover:${user.id}`, 4, 10 * 60);
    const image = await createCoverImage(ctx, user.id, body, body.articleId ?? null);
    const result: AiCoverImage = { ...image, remainingToday: Math.max(0, COVER_IMAGES_PER_DAY - used - 1) };
    res.status(201).json({ image: result });
  });

  // ------------------------------------------------------------ AI for advertisers
  /**
   * Writing help for businesses: part of Premium, like every AI tool. Every business sees it;
   * anyone without Premium is asked to upgrade. It is counted on its own, with the same daily
   * allowance as writers' writing help.
   */
  const adAllowance = async (userId: string) => {
    const allowance = assistDailyLimit((await getSettings(ctx.db)).aiDailyLimit);
    const used = await aiUsedToday(ctx.db, userId, 'ad_assist');
    if (used >= allowance) throw new HttpError(429, `You have used today’s ${allowance} AI writing helps. They reset at midnight.`);
    await rateLimit(ctx.db, `ai-ad:${userId}`, 30, 10 * 60);
    return Math.max(0, allowance - used - 1);
  };

  /** Three ad options from the business details and what the advertiser wants to promote. */
  router.post('/ads/ai/copy', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const body = parse(
      z.object({
        accountId: z.string().max(60),
        objective: z.enum(AD_OBJECTIVES.map((o) => o.id) as [string, ...string[]]),
        format: z.enum(AD_FORMATS.map((f) => f.id) as [string, ...string[]]),
        brief: z.string().trim().max(600, 'Keep the brief under 600 characters.').default(''),
        headline: z.string().trim().max(200).default(''),
        body: z.string().trim().max(600).default(''),
        ctaLabel: z.string().trim().max(60).default(''),
        destinationUrl: z.string().trim().max(500).nullable().default(null),
        articleId: z.string().max(80).nullable().default(null),
      }),
      req.body
    );
    // Owners and managers write ads; viewers only see reports.
    const { account } = await accountFor(ctx.db, body.accountId, user.id, 'manager');
    if (account.kind !== 'business') throw new HttpError(400, 'AI ad writing is for business accounts.');
    if (account.verification_status === 'suspended') throw new HttpError(403, 'This business account is suspended, so it cannot prepare ads.');
    await requirePremium(user, 'AI ad writing');
    let story: { title: string; subtitle: string; summary: string } | null = null;
    if (body.format === 'sponsored_story') {
      if (!body.articleId) throw new HttpError(400, 'Choose the story to sponsor first, so the AI knows what the ad is about.');
      story = (await ctx.db.one<{ title: string; subtitle: string; summary: string }>("SELECT title, subtitle, summary FROM articles WHERE id = $1 AND status = 'published'", [body.articleId])) ?? null;
      if (!story) throw new HttpError(404, 'Story not found.');
    }
    let destination = '';
    try {
      if (body.destinationUrl) {
        const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(body.destinationUrl) ? body.destinationUrl : `https://${body.destinationUrl}`);
        destination = `${u.hostname}${u.pathname === '/' ? '' : u.pathname}`;
      }
    } catch {
      // An unfinished link is no reason to refuse the help.
    }
    const goal = AD_OBJECTIVES.find((o) => o.id === body.objective)!;
    const format = AD_FORMATS.find((f) => f.id === body.format)!;
    const remainingToday = await adAllowance(user.id);
    const out = await adCopy(ctx, user.id, {
      businessName: account.business_name,
      category: account.category === 'Other' ? account.category_other || 'Other' : account.category,
      about: account.description,
      website: account.website,
      objective: `${goal.label} (measured by ${goal.metric.toLowerCase()})`,
      format: `${format.label}: ${format.hint}`,
      brief: body.brief,
      headline: body.headline,
      body: body.body,
      ctaLabel: body.ctaLabel,
      destination,
      story,
    });
    const result: AdCopyResult = { ...out, remainingToday };
    res.json({ copy: result });
  });

  /** The "About the business" text, for the sign-up form and the business details. */
  router.post('/ads/ai/describe', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.authUser!;
    if (!user.emailVerified) throw new HttpError(403, 'Please verify your email address first.', { emailUnverified: true });
    // Asked to upgrade before anything else is checked, as in the story editor.
    await requirePremium(user, 'AI writing help');
    const b = parse(
      z.object({
        businessName: z.string().trim().max(200).default(''),
        category: z.string().trim().max(80).default(''),
        categoryOther: z.string().trim().max(80).default(''),
        website: z.string().trim().max(300).default(''),
        city: z.string().trim().max(80).default(''),
        country: z.string().trim().max(2).default(''),
        description: z.string().trim().max(1000).default(''),
      }),
      req.body
    );
    if (b.businessName.length < 2 || !b.category || (b.category === 'Other' && b.categoryOther.length < 3)) {
      throw new HttpError(400, 'Enter the business name and choose what it does first, so the AI has something to work from.');
    }
    const remainingToday = await adAllowance(user.id);
    const out = await businessBlurb(ctx, user.id, {
      businessName: b.businessName,
      category: b.category === 'Other' ? b.categoryOther : b.category,
      city: b.city,
      country: b.country ? countryName(b.country.toUpperCase()) : '',
      website: b.website,
      description: b.description,
    });
    const result: BusinessBlurbResult = { ...out, remainingToday };
    res.json({ blurb: result });
  });

  return router;
}
