import { Router } from 'express';
import { z } from 'zod';
import { nairaToKobo } from '../../src/lib/walletEngine.ts';
import type { AdBilling, AdSlot, ArticleCategory, CampaignReport, Placement } from '../../src/types/mms.ts';
import { ARTICLE_CATEGORIES } from '../../src/types/mms.ts';
import { type AuthedRequest, requireAuth } from '../auth.ts';
import type { AppContext } from '../context.ts';
import { HttpError, makeId, makeRef, naira, parse } from '../http.ts';
import { loadViewerState, SUMMARY_COLUMNS, toSummary } from '../services/articles.ts';
import {
  accountFor,
  accountName,
  allocateAndSubmit,
  type AdAccountRow,
  type CampaignRow,
  closeCampaign,
  ensureCreatorAccount,
  loadCampaignDtos,
  pickCampaign,
  postLedger,
  priceFor,
  recordClick,
  recordImpression,
  signSlotToken,
  toAccountDto,
  toCampaignPaymentDto,
  toLedgerDto,
} from '../services/campaigns.ts';
import { rateLimit } from '../services/guards.ts';
import { emailStaff, emailUser, lagosDate } from '../services/mailer.ts';
import { notify } from '../services/notify.ts';
import { hasPermission } from '../services/roles.ts';
import { getSettings } from '../services/settings.ts';
import type { ArticleRow } from '../services/wallet.ts';
import { isBot, visitorKey } from './engagement.ts';

const PLACEMENT_IDS = ['home_feed', 'category_feed', 'article_page', 'video_discovery'] as const;
const httpsUrl = z
  .url()
  .max(500)
  .refine((u) => /^https:\/\//i.test(u), 'Links must start with https://');
/** Creative images may also be files the platform serves itself (the sample media in the preview). */
const creativeUrl = z.union([httpsUrl, z.string().regex(/^\/media\/[a-z0-9/_.-]+$/i, 'Use a full https:// link.')]);

const campaignInput = z.object({
  kind: z.enum(['promotion', 'ad']),
  accountId: z.string().max(60).optional(),
  name: z.string().trim().min(3, 'Name the campaign.').max(120),
  objective: z.enum(['reads', 'video_views', 'engagement', 'profile_visits', 'external_traffic', 'awareness', 'website_visits', 'leads', 'messages']),
  format: z.enum(['sponsored_story', 'image', 'video', 'carousel', 'text', 'profile']),
  articleId: z.string().max(80).nullable().optional(),
  placements: z.array(z.enum(PLACEMENT_IDS)).min(1, 'Choose at least one placement.').max(4),
  targetCategories: z.array(z.enum(ARTICLE_CATEGORIES as [string, ...string[]])).max(5).default([]),
  targetCountries: z.array(z.string().regex(/^[A-Z]{2}$/)).max(20).default([]),
  budgetNaira: z.coerce.number().min(1).max(100_000_000),
  dailyCapNaira: z.coerce.number().min(100).max(100_000_000).nullable().default(null),
  startsAt: z.iso.datetime({ offset: true }).nullable().default(null),
  endsAt: z.iso.datetime({ offset: true }).nullable().default(null),
  headline: z.string().trim().max(90).default(''),
  body: z.string().trim().max(240).default(''),
  imageUrl: z.union([creativeUrl, z.null()]).default(null),
  videoUrl: z.union([creativeUrl, z.null()]).default(null),
  ctaLabel: z.string().trim().max(24).default('Learn more'),
  destinationUrl: z.union([httpsUrl, z.null()]).default(null),
  cards: z.array(z.object({ imageUrl: creativeUrl, headline: z.string().trim().min(2).max(60), destinationUrl: httpsUrl })).max(6).default([]),
  utm: z.object({ source: z.string().max(40).optional(), medium: z.string().max(40).optional(), campaign: z.string().max(60).optional() }).default({}),
});
type CampaignInputBody = z.infer<typeof campaignInput>;

const LOCKED: string[] = ['active', 'scheduled', 'under_review', 'awaiting_payment', 'completed', 'refunded'];

export function createCampaignsRouter(ctx: AppContext): Router {
  const router = Router();

  // ------------------------------------------------------------------ accounts
  router.get('/ads/accounts', requireAuth, async (req: AuthedRequest, res) => {
    const userId = req.authUser!.id;
    const rows = await ctx.db.query<AdAccountRow & { role: 'owner' | 'manager' | 'viewer' }>(
      `SELECT a.*, 'owner' AS role FROM ad_accounts a WHERE a.owner_id = $1
       UNION ALL
       SELECT a.*, m.role FROM ad_accounts a JOIN ad_account_members m ON m.account_id = a.id WHERE m.user_id = $1
       ORDER BY created_at`,
      [userId]
    );
    res.json({ accounts: rows.map((r) => toAccountDto(r, r.role)) });
  });

  const businessBody = z.object({
    businessName: z.string().trim().min(2, 'Enter the business name.').max(120),
    category: z.string().trim().min(2, 'Choose what the business does.').max(80),
    website: z.union([httpsUrl, z.literal('')]).default(''),
    phone: z.string().trim().min(7, 'Enter a phone number we can reach.').max(30),
    registrationNumber: z.string().trim().max(40).default(''),
    address: z.string().trim().min(5, 'Enter the business address.').max(300),
    acceptTerms: z.boolean({ error: 'Accept the advertising terms to continue.' }).refine((v) => v === true, 'Accept the advertising terms to continue.'),
  });

  /** A business signs up for the Ads Manager. Campaigns run only after an editor verifies it. */
  router.post('/ads/accounts', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const body = parse(businessBody, req.body);
    if (!user.emailVerified) throw new HttpError(403, 'Please verify your email address first.', { emailUnverified: true });
    const existing = await ctx.db.one("SELECT 1 FROM ad_accounts WHERE owner_id = $1 AND kind = 'business'", [user.id]);
    if (existing) throw new HttpError(409, 'You already have a business account.');
    const id = makeId('adb');
    await ctx.db.tx(async (q) => {
      await q.query(
        `INSERT INTO ad_accounts (id, owner_id, kind, business_name, category, website, phone, registration_number, address, verification_status, terms_accepted_at)
         VALUES ($1, $2, 'business', $3, $4, $5, $6, $7, $8, 'pending', now())`,
        [id, user.id, body.businessName, body.category, body.website, body.phone, body.registrationNumber, body.address]
      );
      await q.query("INSERT INTO user_roles (user_id, role) VALUES ($1, 'advertiser') ON CONFLICT DO NOTHING", [user.id]);
    });
    const { account } = await accountFor(ctx.db, id, user.id);
    await emailStaff(ctx, 'moderation', {
      kind: 'advertiser',
      title: `Business to verify: ${body.businessName}`,
      summary: `${user.name} opened a business ad account. It needs verifying before its ads can run.`,
      details: [
        ['Business', body.businessName],
        ['Category', body.category || 'Not given'],
        ...(body.website ? ([['Website', body.website]] as Array<[string, string]>) : []),
        ...(body.registrationNumber ? ([['CAC number', body.registrationNumber]] as Array<[string, string]>) : []),
      ],
      link: '/admin?tab=advertisers',
    });
    res.status(201).json({ account: toAccountDto(account, 'owner') });
  });

  router.patch('/ads/accounts/:id', requireAuth, async (req: AuthedRequest, res) => {
    const { account } = await accountFor(ctx.db, String(req.params.id), req.authUser!.id, 'owner');
    if (account.kind !== 'business') throw new HttpError(400, 'Only business accounts have a profile.');
    const body = parse(businessBody, req.body);
    // Changing verified details sends the account back for verification.
    await ctx.db.query(
      `UPDATE ad_accounts SET business_name = $1, category = $2, website = $3, phone = $4, registration_number = $5, address = $6,
         verification_status = CASE WHEN verification_status = 'suspended' THEN 'suspended' ELSE 'pending' END, verification_note = NULL
       WHERE id = $7`,
      [body.businessName, body.category, body.website, body.phone, body.registrationNumber, body.address, account.id]
    );
    const fresh = await accountFor(ctx.db, account.id, req.authUser!.id);
    res.json({ account: toAccountDto(fresh.account, fresh.role) });
  });

  router.get('/ads/accounts/:id/team', requireAuth, async (req: AuthedRequest, res) => {
    const { account, role } = await accountFor(ctx.db, String(req.params.id), req.authUser!.id);
    const members = await ctx.db.query<{ user_id: string; name: string; email: string; role: 'manager' | 'viewer' }>(
      'SELECT m.user_id, u.name, u.email, m.role FROM ad_account_members m JOIN users u ON u.id = m.user_id WHERE m.account_id = $1 ORDER BY m.added_at',
      [account.id]
    );
    const owner = (await ctx.db.one<{ name: string; email: string }>('SELECT name, email FROM users WHERE id = $1', [account.owner_id]))!;
    res.json({
      account: toAccountDto(account, role, {
        ownerName: owner.name,
        ownerEmail: owner.email,
        members: members.map((m) => ({ userId: m.user_id, name: m.name, email: m.email, role: m.role })),
      }),
    });
  });

  router.post('/ads/accounts/:id/members', requireAuth, async (req: AuthedRequest, res) => {
    const { account } = await accountFor(ctx.db, String(req.params.id), req.authUser!.id, 'owner');
    if (account.kind !== 'business') throw new HttpError(400, 'Team access is for business accounts.');
    const body = parse(z.object({ email: z.email().toLowerCase(), role: z.enum(['manager', 'viewer']) }), req.body);
    const member = await ctx.db.one<{ id: string }>("SELECT id FROM users WHERE email = $1 AND status = 'active'", [body.email]);
    if (!member) throw new HttpError(404, 'No MMS PLUS account uses that email. Ask them to sign up first.');
    if (member.id === account.owner_id) throw new HttpError(400, 'That is the account owner.');
    await ctx.db.query(
      `INSERT INTO ad_account_members (account_id, user_id, role) VALUES ($1, $2, $3)
       ON CONFLICT (account_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
      [account.id, member.id, body.role]
    );
    await ctx.db.query("INSERT INTO user_roles (user_id, role) VALUES ($1, 'advertiser') ON CONFLICT DO NOTHING", [member.id]);
    await emailUser(ctx, member.id, (u) => ({
      template: 'ad_account_invite',
      name: u.name,
      accountName: account.business_name || 'a business account',
      inviter: req.authUser!.name,
      role: body.role,
    }));
    res.status(201).json({ ok: true });
  });

  router.delete('/ads/accounts/:id/members/:userId', requireAuth, async (req: AuthedRequest, res) => {
    const { account } = await accountFor(ctx.db, String(req.params.id), req.authUser!.id, 'owner');
    await ctx.db.query('DELETE FROM ad_account_members WHERE account_id = $1 AND user_id = $2', [account.id, String(req.params.userId)]);
    res.json({ ok: true });
  });

  router.get('/ads/accounts/:id/billing', requireAuth, async (req: AuthedRequest, res) => {
    const { account, role } = await accountFor(ctx.db, String(req.params.id), req.authUser!.id, 'viewer', hasPermission(req, 'finance'));
    const ledger = await ctx.db.query<Parameters<typeof toLedgerDto>[0]>(
      `SELECT l.*, c.name AS campaign_name FROM campaign_ledger l LEFT JOIN campaigns c ON c.id = l.campaign_id
       WHERE l.account_id = $1 ORDER BY l.created_at DESC LIMIT 200`,
      [account.id]
    );
    const payments = await ctx.db.query<Parameters<typeof toCampaignPaymentDto>[0]>(
      'SELECT * FROM campaign_payments WHERE account_id = $1 ORDER BY created_at DESC LIMIT 100',
      [account.id]
    );
    const data: AdBilling = { account: toAccountDto(account, role), ledger: ledger.map(toLedgerDto), payments: payments.map(toCampaignPaymentDto) };
    res.json(data);
  });

  // ------------------------------------------------------------------ payments
  const startCheckout = async (req: AuthedRequest, accountId: string, amountKobo: number, campaignId: string | null) => {
    if (!ctx.paystack.configured) throw new HttpError(503, 'Card and bank payments are not switched on yet. Contact us to pay by invoice.');
    const user = req.authUser!;
    await rateLimit(ctx.db, `ad-pay:${user.id}`, 10, 10 * 60);
    const id = makeId('cpy');
    const ref = makeRef('MMS-ADS');
    await ctx.db.query(
      'INSERT INTO campaign_payments (id, payment_ref, account_id, user_id, campaign_id, amount_kobo) VALUES ($1, $2, $3, $4, $5, $6)',
      [id, ref, accountId, user.id, campaignId, amountKobo]
    );
    try {
      const init = await ctx.paystack.initializeTransaction({
        email: user.email,
        amountKobo,
        reference: ref,
        callbackUrl: `${ctx.config.appUrl}/ads/payment-callback`,
        channels: ['card', 'bank_transfer', 'bank', 'ussd'],
        metadata: { userId: user.id, adAccountId: accountId, campaignId, purpose: 'advertising' },
      });
      await ctx.db.query('UPDATE campaign_payments SET authorization_url = $1 WHERE id = $2', [init.authorizationUrl, id]);
      return { reference: ref, authorizationUrl: init.authorizationUrl, accessCode: init.accessCode };
    } catch (err) {
      await ctx.db.query("UPDATE campaign_payments SET status = 'failed', failure_reason = $1 WHERE id = $2", [
        err instanceof Error ? err.message.slice(0, 300) : 'Could not start payment',
        id,
      ]);
      throw err;
    }
  };

  router.post('/ads/accounts/:id/topup', requireAuth, async (req: AuthedRequest, res) => {
    const { account } = await accountFor(ctx.db, String(req.params.id), req.authUser!.id, 'manager');
    const { amountNaira } = parse(z.object({ amountNaira: z.coerce.number().min(1000, 'Top up at least ₦1,000.').max(50_000_000) }), req.body);
    res.status(201).json(await startCheckout(req, account.id, nairaToKobo(amountNaira), null));
  });

  router.post('/ads/payments/verify', requireAuth, async (req: AuthedRequest, res) => {
    const { reference } = parse(z.object({ reference: z.string().min(6).max(80) }), req.body);
    await rateLimit(ctx.db, `ad-pay-verify:${req.authUser!.id}`, 30, 10 * 60);
    const result = await settleCampaignPayment(ctx, reference, req.authUser!.id);
    res.status(result.status === 'verified' ? 200 : result.status === 'pending' ? 202 : 402).json(result);
  });

  // ------------------------------------------------------------------ campaigns
  const loadOwn = async (req: AuthedRequest, need: 'viewer' | 'manager' | 'owner' = 'viewer') => {
    const c = await ctx.db.one<CampaignRow>('SELECT * FROM campaigns WHERE id = $1', [String(req.params.id)]);
    if (!c) throw new HttpError(404, 'Campaign not found.');
    await accountFor(ctx.db, c.account_id, req.authUser!.id, need, hasPermission(req, 'moderation', 'finance') && need === 'viewer');
    return c;
  };

  const validate = async (req: AuthedRequest, body: CampaignInputBody) => {
    const settings = await getSettings(ctx.db);
    const min = settings.campaignMinBudgetKobo;
    if (nairaToKobo(body.budgetNaira) < min) throw new HttpError(400, `The minimum budget is ₦${naira(min).toLocaleString('en-NG')}.`);
    if (body.dailyCapNaira !== null && body.dailyCapNaira > body.budgetNaira) throw new HttpError(400, 'The daily limit cannot be more than the total budget.');
    if (body.startsAt && body.endsAt && new Date(body.endsAt) <= new Date(body.startsAt)) throw new HttpError(400, 'The end date must be after the start date.');
    if (body.endsAt && new Date(body.endsAt) <= new Date()) throw new HttpError(400, 'The end date must be in the future.');

    if (body.kind === 'promotion') {
      if (!['creator', 'publisher', 'admin'].includes(req.authUser!.role)) throw new HttpError(403, 'Only creators can promote stories.');
      if (!['reads', 'video_views', 'engagement', 'profile_visits'].includes(body.objective)) throw new HttpError(400, 'Choose a promotion objective.');
      if (body.format !== 'sponsored_story') throw new HttpError(400, 'Promotions use the sponsored story format.');
      const article = await ctx.db.one<{ id: string; author_id: string; status: string; content_type: string }>(
        'SELECT id, author_id, status, content_type FROM articles WHERE id = $1',
        [body.articleId ?? '']
      );
      if (!article || article.author_id !== req.authUser!.id) throw new HttpError(403, 'You can only promote your own stories.');
      if (article.status !== 'published') throw new HttpError(400, 'Only published stories can be promoted. Drafts and stories under review cannot.');
      if (body.objective === 'video_views' && article.content_type !== 'video') throw new HttpError(400, 'Choose a video story for the video views objective.');
      return { settings, account: await ensureCreatorAccount(ctx.db, req.authUser!.id) };
    }

    if (!body.accountId) throw new HttpError(400, 'Choose the business account.');
    const { account } = await accountFor(ctx.db, body.accountId, req.authUser!.id, 'manager');
    if (account.kind !== 'business') throw new HttpError(400, 'Ads run from a business account.');
    if (!['awareness', 'website_visits', 'leads', 'messages'].includes(body.objective)) throw new HttpError(400, 'Choose an ad objective.');
    if (body.format === 'sponsored_story') throw new HttpError(400, 'Choose an ad format.');
    if (!body.headline) throw new HttpError(400, 'Add a headline.');
    if (body.format !== 'profile' && body.format !== 'carousel' && !body.destinationUrl) throw new HttpError(400, 'Add the link readers go to.');
    if (body.format === 'image' && !body.imageUrl) throw new HttpError(400, 'Add the ad image.');
    if (body.format === 'video' && !body.videoUrl) throw new HttpError(400, 'Add the video link.');
    if (body.format === 'carousel' && body.cards.length < 2) throw new HttpError(400, 'A carousel needs at least 2 cards.');
    return { settings, account };
  };

  const creativeSnapshot = (b: CampaignInputBody) => ({
    headline: b.headline,
    body: b.body,
    imageUrl: b.imageUrl,
    videoUrl: b.videoUrl,
    ctaLabel: b.ctaLabel,
    destinationUrl: b.destinationUrl,
    cards: b.cards,
    articleId: b.articleId ?? null,
  });

  router.get('/ads/campaigns', requireAuth, async (req: AuthedRequest, res) => {
    const kind = req.query.kind === 'promotion' ? 'promotion' : req.query.kind === 'ad' ? 'ad' : null;
    const accountId = typeof req.query.account === 'string' ? req.query.account : null;
    const rows = await ctx.db.query<CampaignRow>(
      `SELECT c.* FROM campaigns c JOIN ad_accounts a ON a.id = c.account_id
       WHERE (a.owner_id = $1 OR EXISTS (SELECT 1 FROM ad_account_members m WHERE m.account_id = a.id AND m.user_id = $1))
         AND ($2::text IS NULL OR c.kind = $2) AND ($3::text IS NULL OR c.account_id = $3)
       ORDER BY c.created_at DESC LIMIT 200`,
      [req.authUser!.id, kind, accountId]
    );
    res.json({ campaigns: await loadCampaignDtos(ctx.db, rows) });
  });

  router.post('/ads/campaigns', requireAuth, async (req: AuthedRequest, res) => {
    const body = parse(campaignInput, req.body);
    await rateLimit(ctx.db, `campaign-create:${req.authUser!.id}`, 30, 60 * 60);
    const { settings, account } = await validate(req, body);
    const id = makeId('cmp');
    await ctx.db.tx(async (q) => {
      await q.query(
        `INSERT INTO campaigns (id, campaign_ref, account_id, created_by, kind, name, objective, format, article_id, placements,
           target_categories, target_countries, budget_kobo, daily_cap_kobo, cpm_kobo, frequency_cap, starts_at, ends_at,
           headline, body, image_url, video_url, cta_label, destination_url, cards, utm)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25::jsonb, $26::jsonb)`,
        [
          id,
          makeRef('CMP'),
          account.id,
          req.authUser!.id,
          body.kind,
          body.name,
          body.objective,
          body.format,
          body.kind === 'promotion' ? body.articleId : null,
          body.placements,
          body.targetCategories,
          body.targetCountries,
          nairaToKobo(body.budgetNaira),
          body.dailyCapNaira === null ? null : nairaToKobo(body.dailyCapNaira),
          priceFor(settings, body.kind),
          settings.adFrequencyCap,
          body.startsAt,
          body.endsAt,
          body.headline,
          body.body,
          body.imageUrl,
          body.videoUrl,
          body.ctaLabel || 'Learn more',
          body.destinationUrl,
          JSON.stringify(body.cards),
          JSON.stringify(body.utm),
        ]
      );
      await q.query('INSERT INTO campaign_creative_versions (id, campaign_id, version, snapshot, created_by) VALUES ($1, $2, 1, $3::jsonb, $4)', [
        makeId('ccv'),
        id,
        JSON.stringify(creativeSnapshot(body)),
        req.authUser!.id,
      ]);
    });
    const [dto] = await loadCampaignDtos(ctx.db, [(await ctx.db.one<CampaignRow>('SELECT * FROM campaigns WHERE id = $1', [id]))!]);
    res.status(201).json({ campaign: dto });
  });

  router.get('/ads/campaigns/:id', requireAuth, async (req: AuthedRequest, res) => {
    const c = await loadOwn(req);
    const [campaign] = await loadCampaignDtos(ctx.db, [c]);
    res.json({ campaign, report: await campaignReport(c.id) });
  });

  const campaignReport = async (id: string): Promise<CampaignReport> => {
    const daily = await ctx.db.query<{ day: string; impressions: number; clicks: number; spend: number | string }>(
      `SELECT d::date::text AS day,
         count(e.id) FILTER (WHERE e.event_type = 'impression' AND e.valid)::int AS impressions,
         count(e.id) FILTER (WHERE e.event_type = 'click' AND e.valid)::int AS clicks,
         COALESCE(SUM(e.cost_kobo) FILTER (WHERE e.valid), 0)::bigint AS spend
       FROM generate_series(CURRENT_DATE - 13, CURRENT_DATE, interval '1 day') d
       LEFT JOIN ad_events e ON e.campaign_id = $1 AND e.day = d::date
       GROUP BY d ORDER BY d`,
      [id]
    );
    const placements = await ctx.db.query<{ placement: Placement; impressions: number; clicks: number }>(
      `SELECT placement, count(*) FILTER (WHERE event_type = 'impression')::int AS impressions, count(*) FILTER (WHERE event_type = 'click')::int AS clicks
       FROM ad_events WHERE campaign_id = $1 AND valid GROUP BY placement ORDER BY impressions DESC`,
      [id]
    );
    const invalid = await ctx.db.query<{ reason: string; count: number }>(
      'SELECT invalid_reason AS reason, count(*)::int AS count FROM ad_events WHERE campaign_id = $1 AND NOT valid GROUP BY invalid_reason ORDER BY count DESC',
      [id]
    );
    const versions = await ctx.db.query<{ version: number; created_at: string; headline: string }>(
      "SELECT version, created_at, snapshot->>'headline' AS headline FROM campaign_creative_versions WHERE campaign_id = $1 ORDER BY version DESC",
      [id]
    );
    return {
      daily: daily.map((d) => ({ date: d.day, impressions: d.impressions, clicks: d.clicks, spendNaira: naira(Number(d.spend)) })),
      placements,
      invalid,
      versions: versions.map((v) => ({ version: v.version, createdAt: v.created_at, headline: v.headline ?? '' })),
    };
  };

  router.put('/ads/campaigns/:id', requireAuth, async (req: AuthedRequest, res) => {
    const c = await loadOwn(req, 'manager');
    if (LOCKED.includes(c.status)) throw new HttpError(409, c.status === 'active' ? 'Pause the campaign before editing it.' : 'This campaign cannot be edited now.');
    const body = parse(campaignInput, { ...req.body, kind: c.kind, accountId: c.account_id });
    await validate(req, body);
    if (c.status === 'paused' && nairaToKobo(body.budgetNaira) !== Number(c.budget_kobo)) {
      throw new HttpError(409, 'The budget of a paid campaign cannot change. End it and start a new one.');
    }
    const snapshot = creativeSnapshot(body);
    const changedCreative =
      JSON.stringify(snapshot) !==
      JSON.stringify({
        headline: c.headline,
        body: c.body,
        imageUrl: c.image_url,
        videoUrl: c.video_url,
        ctaLabel: c.cta_label,
        destinationUrl: c.destination_url,
        cards: c.cards,
        articleId: c.article_id,
      });
    // A paused campaign with a new creative goes back to review before it can run again.
    const nextStatus = c.status === 'rejected' ? 'draft' : c.status === 'paused' && changedCreative ? 'under_review' : c.status;
    await ctx.db.tx(async (q) => {
      await q.query(
        `UPDATE campaigns SET name = $1, objective = $2, format = $3, article_id = $4, placements = $5, target_categories = $6,
           target_countries = $7, budget_kobo = $8, daily_cap_kobo = $9, starts_at = $10, ends_at = $11, headline = $12, body = $13,
           image_url = $14, video_url = $15, cta_label = $16, destination_url = $17, cards = $18::jsonb, utm = $19::jsonb,
           status = $20, creative_version = creative_version + $21, review_note = CASE WHEN $20 = 'draft' THEN NULL ELSE review_note END,
           updated_at = now()
         WHERE id = $22`,
        [
          body.name,
          body.objective,
          body.format,
          c.kind === 'promotion' ? body.articleId : null,
          body.placements,
          body.targetCategories,
          body.targetCountries,
          nairaToKobo(body.budgetNaira),
          body.dailyCapNaira === null ? null : nairaToKobo(body.dailyCapNaira),
          body.startsAt,
          body.endsAt,
          body.headline,
          body.body,
          body.imageUrl,
          body.videoUrl,
          body.ctaLabel || 'Learn more',
          body.destinationUrl,
          JSON.stringify(body.cards),
          JSON.stringify(body.utm),
          nextStatus,
          changedCreative ? 1 : 0,
          c.id,
        ]
      );
      if (changedCreative) {
        await q.query('INSERT INTO campaign_creative_versions (id, campaign_id, version, snapshot, created_by) VALUES ($1, $2, $3, $4::jsonb, $5)', [
          makeId('ccv'),
          c.id,
          c.creative_version + 1,
          JSON.stringify(snapshot),
          req.authUser!.id,
        ]);
      }
    });
    const [campaign] = await loadCampaignDtos(ctx.db, [(await ctx.db.one<CampaignRow>('SELECT * FROM campaigns WHERE id = $1', [c.id]))!]);
    res.json({ campaign });
  });

  /** Submit for review, paying for the budget from the account balance. Asks for checkout when the balance is short. */
  router.post('/ads/campaigns/:id/submit', requireAuth, async (req: AuthedRequest, res) => {
    const c = await loadOwn(req, 'manager');
    if (!['draft', 'awaiting_payment'].includes(c.status)) throw new HttpError(409, 'This campaign has already been submitted.');
    const account = (await ctx.db.one<AdAccountRow>('SELECT * FROM ad_accounts WHERE id = $1', [c.account_id]))!;
    if (account.kind === 'business' && account.verification_status !== 'verified') {
      throw new HttpError(403, 'Your business must be verified before ads can run. We will email you when it is.');
    }
    const shortfall = Number(c.budget_kobo) - Number(c.allocated_kobo) - Number(account.balance_kobo);
    if (shortfall > 0) {
      res.status(402).json({ error: 'Pay for the campaign budget to submit it.', needsPayment: true, shortfallNaira: naira(shortfall) });
      return;
    }
    await ctx.db.tx((q) => allocateAndSubmit(q, c.id, req.authUser!.id));
    await campaignSubmittedEmails(ctx, c.id, req.authUser!.id);
    const [campaign] = await loadCampaignDtos(ctx.db, [(await ctx.db.one<CampaignRow>('SELECT * FROM campaigns WHERE id = $1', [c.id]))!]);
    res.json({ campaign });
  });

  /** Separate advertising checkout for whatever the balance does not cover. */
  router.post('/ads/campaigns/:id/checkout', requireAuth, async (req: AuthedRequest, res) => {
    const c = await loadOwn(req, 'manager');
    if (!['draft', 'awaiting_payment'].includes(c.status)) throw new HttpError(409, 'This campaign is already paid for.');
    const account = (await ctx.db.one<AdAccountRow>('SELECT * FROM ad_accounts WHERE id = $1', [c.account_id]))!;
    if (account.kind === 'business' && account.verification_status !== 'verified') {
      throw new HttpError(403, 'Your business must be verified before ads can run.');
    }
    const shortfall = Number(c.budget_kobo) - Number(c.allocated_kobo) - Number(account.balance_kobo);
    if (shortfall <= 0) throw new HttpError(400, 'Your balance already covers this budget. Submit the campaign instead.');
    const result = await startCheckout(req, account.id, shortfall, c.id);
    await ctx.db.query("UPDATE campaigns SET status = 'awaiting_payment', updated_at = now() WHERE id = $1", [c.id]);
    res.status(201).json(result);
  });

  router.post('/ads/campaigns/:id/pause', requireAuth, async (req: AuthedRequest, res) => {
    const c = await loadOwn(req, 'manager');
    if (!['active', 'scheduled'].includes(c.status)) throw new HttpError(409, 'Only running or scheduled campaigns can be paused.');
    await ctx.db.query("UPDATE campaigns SET status = 'paused', updated_at = now() WHERE id = $1", [c.id]);
    res.json({ status: 'paused' });
  });

  router.post('/ads/campaigns/:id/resume', requireAuth, async (req: AuthedRequest, res) => {
    const c = await loadOwn(req, 'manager');
    if (c.status !== 'paused') throw new HttpError(409, 'Only paused campaigns can be resumed.');
    if (!c.reviewed_at) throw new HttpError(409, 'This campaign has not been approved yet.');
    const status = c.starts_at && new Date(c.starts_at) > new Date() ? 'scheduled' : 'active';
    await ctx.db.query('UPDATE campaigns SET status = $1, updated_at = now() WHERE id = $2', [status, c.id]);
    res.json({ status });
  });

  router.post('/ads/campaigns/:id/end', requireAuth, async (req: AuthedRequest, res) => {
    const c = await loadOwn(req, 'manager');
    if (c.status === 'draft' || c.status === 'awaiting_payment') {
      await ctx.db.query("DELETE FROM campaigns WHERE id = $1 AND allocated_kobo = 0 AND NOT EXISTS (SELECT 1 FROM campaign_payments WHERE campaign_id = $1)", [c.id]);
      await ctx.db.query("UPDATE campaigns SET status = 'completed', completed_at = now() WHERE id = $1", [c.id]);
      res.json({ status: 'completed' });
      return;
    }
    if (!['active', 'scheduled', 'paused', 'under_review'].includes(c.status)) throw new HttpError(409, 'This campaign has already ended.');
    await ctx.db.tx((q) => closeCampaign(q, c.id, 'completed', 'ended by advertiser', req.authUser!.id));
    res.json({ status: 'completed' });
  });

  router.post('/ads/campaigns/:id/duplicate', requireAuth, async (req: AuthedRequest, res) => {
    const c = await loadOwn(req, 'manager');
    const id = makeId('cmp');
    await ctx.db.query(
      `INSERT INTO campaigns (id, campaign_ref, account_id, created_by, kind, name, objective, format, article_id, placements, target_categories,
         target_countries, budget_kobo, daily_cap_kobo, cpm_kobo, frequency_cap, headline, body, image_url, video_url, cta_label, destination_url, cards, utm)
       SELECT $1, $2, account_id, $3, kind, left(name || ' (copy)', 120), objective, format, article_id, placements, target_categories,
         target_countries, budget_kobo, daily_cap_kobo, $4, frequency_cap, headline, body, image_url, video_url, cta_label, destination_url, cards, utm
       FROM campaigns WHERE id = $5`,
      [id, makeRef('CMP'), req.authUser!.id, priceFor(await getSettings(ctx.db), c.kind), c.id]
    );
    await ctx.db.query(
      `INSERT INTO campaign_creative_versions (id, campaign_id, version, snapshot, created_by)
       SELECT $1, $2, 1, snapshot, $3 FROM campaign_creative_versions WHERE campaign_id = $4 ORDER BY version DESC LIMIT 1`,
      [makeId('ccv'), id, req.authUser!.id, c.id]
    );
    res.status(201).json({ campaignId: id });
  });

  // ------------------------------------------------------------------ delivery
  /** One labelled slot for a placement, or null. Never shows readers their own campaigns. */
  router.get('/ads/serve', async (req: AuthedRequest, res) => {
    const q = parse(
      z.object({
        placement: z.enum(PLACEMENT_IDS),
        kind: z.enum(['promotion', 'ad']).optional(),
        category: z.enum(ARTICLE_CATEGORIES as [string, ...string[]]).optional(),
        articleId: z.string().max(80).optional(),
      }),
      req.query
    );
    res.setHeader('Cache-Control', 'private, no-store');
    if (isBot(req)) {
      res.json({ slot: null });
      return;
    }
    const key = visitorKey(req, ctx.config.ipHashSalt);
    const country = typeof req.headers['x-vercel-ip-country'] === 'string' ? req.headers['x-vercel-ip-country'] : null;
    const c = await pickCampaign(ctx.db, {
      placement: q.placement,
      kind: q.kind,
      category: q.category as ArticleCategory | undefined,
      country,
      viewerKey: key,
      viewerUserId: req.authUser?.id ?? null,
      excludeArticleId: q.articleId,
    }, ctx);
    if (!c) {
      res.json({ slot: null });
      return;
    }
    const token = signSlotToken(ctx.config.sessionSecret, { c: c.id, v: key, p: q.placement });
    const click = (i?: number) => `/api/ads/click?t=${encodeURIComponent(token)}${i === undefined ? '' : `&card=${i}`}`;
    const account = (await ctx.db.one<AdAccountRow & { owner_name: string }>(
      'SELECT a.*, u.name AS owner_name FROM ad_accounts a JOIN users u ON u.id = a.owner_id WHERE a.id = $1',
      [c.account_id]
    ))!;
    let article: AdSlot['article'] = null;
    if (c.article_id) {
      const row = await ctx.db.one<ArticleRow>(`SELECT ${SUMMARY_COLUMNS} FROM articles a WHERE a.id = $1`, [c.article_id]);
      if (row) {
        const settings = await getSettings(ctx.db);
        article = toSummary(row, settings, await loadViewerState(ctx.db, req.authUser?.id ?? null, [row.id]));
      }
    }
    const slot: AdSlot = {
      token,
      campaignId: c.id,
      kind: c.kind,
      label: c.kind === 'promotion' ? 'Sponsored' : 'Advertisement',
      format: c.format,
      headline: c.headline || article?.title || '',
      body: c.body || article?.subtitle || '',
      imageUrl: c.image_url ?? article?.coverImageUrl ?? null,
      videoUrl: c.video_url,
      ctaLabel: c.cta_label,
      clickUrl: click(),
      cards: (c.cards ?? []).map((card, i) => ({ imageUrl: card.imageUrl, headline: card.headline, clickUrl: click(i) })),
      advertiserName: c.kind === 'promotion' ? account.owner_name : accountName(account),
      article,
    };
    res.json({ slot });
  });

  router.post('/ads/impression', async (req: AuthedRequest, res) => {
    const { token } = parse(z.object({ token: z.string().min(20).max(1000) }), req.body);
    const key = visitorKey(req, ctx.config.ipHashSalt);
    await rateLimit(ctx.db, `ad-imp:${key}`, 300, 60 * 60);
    const outcome = await recordImpression(ctx, token, { key, userId: req.authUser?.id ?? null, bot: isBot(req) });
    res.json(outcome);
  });

  router.get('/ads/click', async (req: AuthedRequest, res) => {
    const token = String(req.query.t ?? '');
    const card = req.query.card === undefined ? null : Number(req.query.card);
    const { destination } = await recordClick(
      ctx,
      token,
      { key: visitorKey(req, ctx.config.ipHashSalt), bot: isBot(req) },
      Number.isInteger(card) && card! >= 0 && card! < 6 ? card : null
    );
    res.setHeader('Cache-Control', 'no-store');
    res.redirect(302, destination);
  });

  return router;
}

/**
 * Confirms an advertising payment with Paystack. On success the money becomes
 * account balance and, if it paid for a campaign, the budget is allocated and the
 * campaign goes to review. Safe to call from both the callback and the webhook.
 */
/** The advertiser's receipt for a submission and the editors' review alert. */
async function campaignSubmittedEmails(ctx: AppContext, campaignId: string, userId: string) {
  const c = await ctx.db.one<{ name: string; kind: string; format: string; budget_kobo: number | string; business_name: string }>(
    'SELECT c.name, c.kind, c.format, c.budget_kobo, a.business_name FROM campaigns c JOIN ad_accounts a ON a.id = c.account_id WHERE c.id = $1',
    [campaignId]
  );
  if (!c) return;
  const promotion = c.kind === 'promotion';
  await emailUser(ctx, userId, (u) => ({ template: 'campaign_submitted', name: u.name, campaign: c.name, link: promotion ? '/studio' : `/ads/campaigns/${campaignId}` }));
  await emailStaff(
    ctx,
    'moderation',
    {
      kind: 'campaign',
      title: `${promotion ? 'Promotion' : 'Ad'} to review: ${c.name}`,
      summary: `${promotion ? 'A writer wants to promote a story' : `${c.business_name || 'An advertiser'} submitted an ad`}. It is paid for and waiting for review.`,
      details: [
        ['Campaign', c.name],
        ['Format', c.format.replace(/_/g, ' ')],
        ['Budget', `₦${naira(Number(c.budget_kobo)).toLocaleString('en-NG')}`],
      ],
      link: promotion ? '/admin?tab=promotions' : '/admin?tab=ads',
    },
    { exclude: userId }
  );
}

export async function settleCampaignPayment(ctx: AppContext, reference: string, expectUserId?: string) {
  const p = await ctx.db.one<{ id: string; user_id: string; status: string; amount_kobo: number | string; account_id: string; campaign_id: string | null }>(
    'SELECT * FROM campaign_payments WHERE payment_ref = $1',
    [reference]
  );
  if (!p) throw new HttpError(404, 'Payment reference not found.');
  if (expectUserId && p.user_id !== expectUserId) {
    const member = await ctx.db.one('SELECT 1 FROM ad_account_members WHERE account_id = $1 AND user_id = $2', [p.account_id, expectUserId]);
    if (!member) throw new HttpError(403, 'This payment belongs to another account.');
  }
  const gateway = p.status === 'verified' ? null : await ctx.paystack.verifyTransaction(reference);
  let justPaid = false;
  let submitted = false;
  const status = await ctx.db.tx(async (q) => {
    const row = (await q.one<typeof p & { campaign_id: string | null }>('SELECT * FROM campaign_payments WHERE id = $1 FOR UPDATE', [p.id]))!;
    if (row.status === 'verified' || !gateway) return 'verified' as const;
    if (gateway.status === 'success') {
      if (gateway.amount !== Number(row.amount_kobo) || gateway.currency !== 'NGN') {
        await q.query("UPDATE campaign_payments SET status = 'failed', failure_reason = $1 WHERE id = $2", [`Amount mismatch: paid ${gateway.amount} ${gateway.currency}`, row.id]);
        return 'failed' as const;
      }
      await q.query("UPDATE campaign_payments SET status = 'verified', gateway_reference = $1, gateway_channel = $2, verified_at = now() WHERE id = $3", [
        String(gateway.id),
        gateway.channel,
        row.id,
      ]);
      await postLedger(q, {
        accountId: row.account_id,
        campaignId: row.campaign_id,
        type: 'deposit',
        amountKobo: Number(row.amount_kobo),
        balanceDelta: Number(row.amount_kobo),
        referenceId: reference,
        description: `Payment received (${gateway.channel ?? 'Paystack'})`,
        actorId: row.user_id,
      });
      justPaid = true;
      if (row.campaign_id) {
        const c = await q.one<{ status: string; budget_kobo: number | string; allocated_kobo: number | string }>('SELECT status, budget_kobo, allocated_kobo FROM campaigns WHERE id = $1', [row.campaign_id]);
        const bal = await q.one<{ balance_kobo: number | string }>('SELECT balance_kobo FROM ad_accounts WHERE id = $1', [row.account_id]);
        if (c && ['draft', 'awaiting_payment'].includes(c.status) && Number(bal!.balance_kobo) >= Number(c.budget_kobo) - Number(c.allocated_kobo)) {
          await allocateAndSubmit(q, row.campaign_id, row.user_id);
          submitted = true;
          await notify(q, row.user_id, 'campaign_status', {
            title: 'Payment received. Your campaign is in review.',
            body: 'An editor checks every campaign before it runs. We will tell you when it is approved.',
            link: null,
          });
        }
      }
      return 'verified' as const;
    }
    if (['failed', 'abandoned', 'reversed'].includes(gateway.status)) {
      const final = gateway.status === 'abandoned' ? 'abandoned' : 'failed';
      await q.query('UPDATE campaign_payments SET status = $1, failure_reason = $2 WHERE id = $3', [final, gateway.gateway_response ?? gateway.status, row.id]);
      if (row.campaign_id) await q.query("UPDATE campaigns SET status = 'draft' WHERE id = $1 AND status = 'awaiting_payment'", [row.campaign_id]);
      return final as 'failed' | 'abandoned';
    }
    return 'pending' as const;
  });
  const fresh = (await ctx.db.one<{ campaign_id: string | null; account_id: string; amount_kobo: number | string }>(
    'SELECT campaign_id, account_id, amount_kobo FROM campaign_payments WHERE id = $1',
    [p.id]
  ))!;
  if (justPaid) {
    const acct = await ctx.db.one<{ kind: string; business_name: string; balance_kobo: number | string }>('SELECT kind, business_name, balance_kobo FROM ad_accounts WHERE id = $1', [
      fresh.account_id,
    ]);
    const amount = `₦${naira(Number(fresh.amount_kobo)).toLocaleString('en-NG')}`;
    await emailUser(ctx, p.user_id, (u) => ({
      template: 'ad_topup_receipt',
      name: u.name,
      accountName: acct?.kind === 'business' ? acct.business_name : 'Story promotions',
      promotion: acct?.kind !== 'business',
      amount,
      reference,
      balance: acct ? `₦${naira(Number(acct.balance_kobo)).toLocaleString('en-NG')}` : undefined,
      date: lagosDate(new Date()),
    }));
  }
  if (submitted && fresh.campaign_id) await campaignSubmittedEmails(ctx, fresh.campaign_id, p.user_id);
  return {
    status,
    message:
      status === 'verified'
        ? fresh.campaign_id
          ? 'Payment confirmed. Your campaign is in review.'
          : 'Payment confirmed. The money is on your ad balance.'
        : status === 'pending'
          ? 'Your bank has not confirmed the payment yet.'
          : 'The payment did not go through. Nothing was charged.',
    campaignId: fresh.campaign_id,
    accountId: fresh.account_id,
    amountNaira: naira(Number(fresh.amount_kobo)),
  };
}
