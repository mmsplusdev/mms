import crypto from 'node:crypto';
import type {
  AdAccount,
  AdAccountEvent,
  AdAccountRole,
  AdDocument,
  AdRefundRequest,
  DeviceTarget,
  ArticleCategory,
  ArticleStatus,
  Campaign,
  CampaignLedgerEntry,
  CampaignPaymentRecord,
  CampaignStatus,
  Placement,
} from '../../src/types/mms.ts';
import type { AppContext } from '../context.ts';
import type { Db, Queryable } from '../db/index.ts';
import { HttpError, makeId, makeRef, naira } from '../http.ts';
import { emailUser } from './mailer.ts';
import { notify } from './notify.ts';
import type { Settings } from './settings.ts';

/**
 * The shared campaign engine. Creator promotion (kind 'promotion') and business
 * advertising (kind 'ad') use the same campaigns, review, delivery and measurement,
 * but each runs on its own account kind, so each has its own billing ledger.
 *
 * Money: an account holds a prepaid balance. Submitting a campaign moves its budget
 * from the balance into the campaign ("allocate"). Valid impressions draw the
 * budget down at the campaign's price per 1,000 (CPM). When a campaign ends or is
 * rejected, anything unspent goes back to the balance ("release"). Refunds of
 * balance to the advertiser are a finance action ("refund").
 */

export interface AdAccountRow {
  id: string;
  owner_id: string;
  kind: 'creator' | 'business';
  business_name: string;
  category: string;
  website: string;
  phone: string;
  registration_number: string;
  address: string;
  verification_status: AdAccount['verificationStatus'];
  verification_note: string | null;
  terms_accepted_at: string | null;
  balance_kobo: number | string;
  created_at: string;
  contact_name: string;
  business_email: string;
  description: string;
  city: string;
  country: string;
  category_other: string;
  documents: AdDocument[] | null;
  rejection_reasons: string[] | null;
  submitted_at: string | null;
  resubmissions: number;
  low_balance_kobo: number | string;
  low_balance_alerted_at: string | null;
  verified_at?: string | null;
}

export interface CampaignRow {
  id: string;
  campaign_ref: string;
  account_id: string;
  created_by: string;
  kind: Campaign['kind'];
  name: string;
  objective: Campaign['objective'];
  format: Campaign['format'];
  article_id: string | null;
  status: CampaignStatus;
  placements: Placement[];
  target_categories: ArticleCategory[];
  target_countries: string[];
  target_devices: DeviceTarget[];
  target_sectors: string[];
  budget_kobo: number | string;
  daily_cap_kobo: number | string | null;
  allocated_kobo: number | string;
  spent_kobo: number | string;
  valid_impressions: number;
  valid_clicks: number;
  cpm_kobo: number;
  frequency_cap: number;
  starts_at: string | null;
  ends_at: string | null;
  headline: string;
  body: string;
  image_url: string | null;
  video_url: string | null;
  cta_label: string;
  destination_url: string | null;
  cards: Campaign['cards'];
  utm: Campaign['utm'];
  creative_version: number;
  review_note: string | null;
  submitted_at: string | null;
  reviewed_at: string | null;
  completed_at: string | null;
  budget_alert_sent: boolean;
  created_at: string;
  updated_at: string;
}

const n = (v: number | string | null | undefined) => Number(v ?? 0);

export function accountName(a: Pick<AdAccountRow, 'kind' | 'business_name'>, ownerName?: string): string {
  return a.kind === 'business' ? a.business_name : `${ownerName ?? 'Creator'} (promotion)`;
}

export function toAccountDto(a: AdAccountRow, role: AdAccountRole, extra: Partial<AdAccount> = {}): AdAccount {
  return {
    id: a.id,
    kind: a.kind,
    businessName: a.business_name,
    category: a.category,
    website: a.website,
    phone: a.phone,
    registrationNumber: a.registration_number,
    address: a.address,
    verificationStatus: a.verification_status,
    verificationNote: a.verification_note,
    rejectionReasons: a.rejection_reasons ?? [],
    contactName: a.contact_name ?? '',
    businessEmail: a.business_email ?? '',
    description: a.description ?? '',
    city: a.city ?? '',
    country: a.country ?? 'NG',
    categoryOther: a.category_other ?? '',
    documents: a.documents ?? [],
    submittedAt: a.submitted_at,
    resubmissions: a.resubmissions ?? 0,
    lowBalanceNaira: naira(n(a.low_balance_kobo)),
    balanceNaira: naira(n(a.balance_kobo)),
    termsAcceptedAt: a.terms_accepted_at,
    createdAt: a.created_at,
    role,
    ...extra,
  };
}

/** Each creator gets one promotion account the first time they promote. No verification needed. */
export async function ensureCreatorAccount(q: Queryable, userId: string): Promise<AdAccountRow> {
  await q.query(
    `INSERT INTO ad_accounts (id, owner_id, kind, verification_status, terms_accepted_at)
     VALUES ($1, $2, 'creator', 'verified', now()) ON CONFLICT (owner_id, kind) DO NOTHING`,
    [makeId('adc'), userId]
  );
  return (await q.one<AdAccountRow>("SELECT * FROM ad_accounts WHERE owner_id = $1 AND kind = 'creator'", [userId]))!;
}

const RANK: Record<AdAccountRole, number> = { viewer: 1, manager: 2, owner: 3 };

/** The account and the user's role on it, or a 404/403. Team members get their assigned role. */
export async function accountFor(q: Queryable, accountId: string, userId: string, need: AdAccountRole = 'viewer', staff = false) {
  const account = await q.one<AdAccountRow>('SELECT * FROM ad_accounts WHERE id = $1', [accountId]);
  if (!account) throw new HttpError(404, 'Ad account not found.');
  let role: AdAccountRole | null = account.owner_id === userId ? 'owner' : null;
  if (!role) {
    const m = await q.one<{ role: AdAccountRole }>('SELECT role FROM ad_account_members WHERE account_id = $1 AND user_id = $2', [accountId, userId]);
    role = m?.role ?? null;
  }
  if (!role && staff) role = 'viewer';
  if (!role) throw new HttpError(404, 'Ad account not found.');
  if (RANK[role] < RANK[need]) throw new HttpError(403, need === 'owner' ? 'Only the account owner can do that.' : 'Your team role cannot do that.');
  return { account, role };
}

/**
 * Posts one entry to an account's billing ledger and moves its balance.
 * `balanceDelta` is the change to the prepaid balance; `amount` is what the entry records.
 */
export async function postLedger(
  q: Queryable,
  e: {
    accountId: string;
    campaignId?: string | null;
    type: CampaignLedgerEntry['entryType'];
    amountKobo: number;
    balanceDelta: number;
    referenceId: string;
    description: string;
    actorId?: string | null;
  }
): Promise<number> {
  const acct = (await q.one<{ balance_kobo: number | string }>('SELECT balance_kobo FROM ad_accounts WHERE id = $1 FOR UPDATE', [e.accountId]))!;
  const next = n(acct.balance_kobo) + e.balanceDelta;
  if (next < 0) throw new HttpError(402, 'Not enough balance on this ad account.');
  await q.query('UPDATE ad_accounts SET balance_kobo = $1 WHERE id = $2', [next, e.accountId]);
  await q.query(
    `INSERT INTO campaign_ledger (id, entry_ref, account_id, campaign_id, entry_type, amount_kobo, balance_after_kobo, reference_id, description, actor_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [makeId('cld'), makeRef('CLG'), e.accountId, e.campaignId ?? null, e.type, e.amountKobo, next, e.referenceId, e.description, e.actorId ?? null]
  );
  return next;
}

export function toCampaignDto(
  c: CampaignRow,
  extra: { accountName: string; article?: Campaign['article']; invalidEvents?: number; ownerName?: string; reach?: number }
): Campaign {
  const allocated = n(c.allocated_kobo);
  const spent = n(c.spent_kobo);
  const budget = n(c.budget_kobo);
  const impressions = c.valid_impressions;
  const clicks = c.valid_clicks;
  return {
    id: c.id,
    ref: c.campaign_ref,
    kind: c.kind,
    accountId: c.account_id,
    accountName: extra.accountName,
    name: c.name,
    objective: c.objective,
    format: c.format,
    status: c.status,
    articleId: c.article_id,
    article: extra.article ?? null,
    placements: c.placements,
    targetCategories: c.target_categories,
    targetCountries: c.target_countries,
    targetDevices: c.target_devices ?? [],
    targetSectors: c.target_sectors ?? [],
    budgetNaira: naira(budget),
    dailyCapNaira: c.daily_cap_kobo === null ? null : naira(n(c.daily_cap_kobo)),
    allocatedNaira: naira(allocated),
    spentNaira: naira(spent),
    remainingNaira: naira(Math.max(0, (allocated || budget) - spent)),
    cpmNaira: naira(c.cpm_kobo),
    frequencyCap: c.frequency_cap,
    startsAt: c.starts_at,
    endsAt: c.ends_at,
    headline: c.headline,
    body: c.body,
    imageUrl: c.image_url,
    videoUrl: c.video_url,
    ctaLabel: c.cta_label,
    destinationUrl: c.destination_url,
    cards: c.cards ?? [],
    utm: c.utm ?? {},
    creativeVersion: c.creative_version,
    reviewNote: c.review_note,
    submittedAt: c.submitted_at,
    reviewedAt: c.reviewed_at,
    completedAt: c.completed_at,
    createdAt: c.created_at,
    updatedAt: c.updated_at,
    ownerName: extra.ownerName,
    metrics: {
      impressions,
      clicks,
      ctr: impressions ? Math.round((clicks / impressions) * 10000) / 100 : 0,
      costPerClickNaira: clicks ? Math.round(naira(spent) / clicks) : null,
      estimatedImpressions: Math.floor((budget * 1000) / c.cpm_kobo),
      invalidEvents: extra.invalidEvents ?? 0,
      reach: extra.reach ?? 0,
      frequency: extra.reach ? Math.round((impressions / extra.reach) * 10) / 10 : 0,
    },
  };
}

/** Loads campaign DTOs with account and article details in a few queries. */
export async function loadCampaignDtos(q: Queryable, rows: CampaignRow[]): Promise<Campaign[]> {
  if (!rows.length) return [];
  const accounts = await q.query<AdAccountRow & { owner_name: string }>(
    'SELECT a.*, u.name AS owner_name FROM ad_accounts a JOIN users u ON u.id = a.owner_id WHERE a.id = ANY($1)',
    [[...new Set(rows.map((r) => r.account_id))]]
  );
  const acct = new Map(accounts.map((a) => [a.id, a]));
  const articleIds = rows.map((r) => r.article_id).filter((x): x is string => Boolean(x));
  const articles = articleIds.length
    ? await q.query<{ id: string; title: string; slug: string; cover_image_url: string | null; category: ArticleCategory; author_name: string; status: ArticleStatus }>(
        'SELECT id, title, slug, cover_image_url, category, author_name, status FROM articles WHERE id = ANY($1)',
        [articleIds]
      )
    : [];
  const art = new Map(articles.map((a) => [a.id, a]));
  const invalid = await q.query<{ campaign_id: string; n: number }>(
    'SELECT campaign_id, count(*)::int AS n FROM ad_events WHERE campaign_id = ANY($1) AND NOT valid GROUP BY campaign_id',
    [rows.map((r) => r.id)]
  );
  const inv = new Map(invalid.map((i) => [i.campaign_id, i.n]));
  const reach = await q.query<{ campaign_id: string; n: number }>(
    "SELECT campaign_id, count(DISTINCT viewer_key)::int AS n FROM ad_events WHERE campaign_id = ANY($1) AND valid AND event_type = 'impression' GROUP BY campaign_id",
    [rows.map((r) => r.id)]
  );
  const rch = new Map(reach.map((i) => [i.campaign_id, i.n]));
  return rows.map((r) => {
    const a = acct.get(r.account_id);
    const article = r.article_id ? art.get(r.article_id) : undefined;
    return toCampaignDto(r, {
      accountName: a ? accountName(a, a.owner_name) : 'Unknown account',
      ownerName: a?.owner_name,
      invalidEvents: inv.get(r.id) ?? 0,
      reach: rch.get(r.id) ?? 0,
      article: article
        ? { title: article.title, slug: article.slug, coverImageUrl: article.cover_image_url, category: article.category, authorName: article.author_name, status: article.status }
        : null,
    });
  });
}

export function toLedgerDto(l: {
  id: string;
  entry_ref: string;
  entry_type: CampaignLedgerEntry['entryType'];
  amount_kobo: number | string;
  balance_after_kobo: number | string;
  campaign_id: string | null;
  campaign_name: string | null;
  reference_id: string;
  description: string;
  created_at: string;
}): CampaignLedgerEntry {
  return {
    id: l.id,
    entryRef: l.entry_ref,
    entryType: l.entry_type,
    amountNaira: naira(n(l.amount_kobo)),
    balanceAfterNaira: naira(n(l.balance_after_kobo)),
    campaignId: l.campaign_id,
    campaignName: l.campaign_name,
    referenceId: l.reference_id,
    description: l.description,
    createdAt: l.created_at,
  };
}

export function toCampaignPaymentDto(p: {
  id: string;
  payment_ref: string;
  amount_kobo: number | string;
  status: CampaignPaymentRecord['status'];
  campaign_id: string | null;
  gateway_channel: string | null;
  created_at: string;
  verified_at: string | null;
}): CampaignPaymentRecord {
  return {
    id: p.id,
    ref: p.payment_ref,
    amountNaira: naira(n(p.amount_kobo)),
    status: p.status,
    campaignId: p.campaign_id,
    channel: p.gateway_channel,
    createdAt: p.created_at,
    verifiedAt: p.verified_at,
  };
}

/** Moves a campaign's budget from the account balance into the campaign and queues it for review. */
export async function allocateAndSubmit(q: Queryable, campaignId: string, actorId: string): Promise<CampaignRow> {
  const c = (await q.one<CampaignRow>('SELECT * FROM campaigns WHERE id = $1 FOR UPDATE', [campaignId]))!;
  const need = n(c.budget_kobo) - n(c.allocated_kobo);
  if (need > 0) {
    await postLedger(q, {
      accountId: c.account_id,
      campaignId: c.id,
      type: 'allocate',
      amountKobo: -need,
      balanceDelta: -need,
      referenceId: c.campaign_ref,
      description: `Budget for “${c.name}”`,
      actorId,
    });
  }
  return (await q.one<CampaignRow>(
    `UPDATE campaigns SET allocated_kobo = allocated_kobo + $1, status = 'under_review', submitted_at = now(), updated_at = now()
     WHERE id = $2 RETURNING *`,
    [Math.max(0, need), c.id]
  ))!;
}

/** Ends a campaign: records what it spent and returns the unspent budget to the account balance. */
export async function closeCampaign(
  q: Queryable,
  campaignId: string,
  status: 'completed' | 'rejected' | 'refunded',
  reason: string,
  actorId: string | null
): Promise<CampaignRow | null> {
  const c = await q.one<CampaignRow>('SELECT * FROM campaigns WHERE id = $1 FOR UPDATE', [campaignId]);
  if (!c || ['completed', 'rejected', 'refunded'].includes(c.status)) return null;
  const unspent = n(c.allocated_kobo) - n(c.spent_kobo);
  if (n(c.spent_kobo) > 0) {
    await postLedger(q, {
      accountId: c.account_id,
      campaignId: c.id,
      type: 'spend',
      amountKobo: -n(c.spent_kobo),
      balanceDelta: 0,
      referenceId: c.campaign_ref,
      description: `Delivered: ${c.valid_impressions.toLocaleString('en-NG')} impressions, ${c.valid_clicks.toLocaleString('en-NG')} clicks`,
      actorId,
    });
  }
  if (unspent > 0) {
    await postLedger(q, {
      accountId: c.account_id,
      campaignId: c.id,
      type: 'release',
      amountKobo: unspent,
      balanceDelta: unspent,
      referenceId: c.campaign_ref,
      description: `Unspent budget returned (${reason})`,
      actorId,
    });
  }
  const updated = (await q.one<CampaignRow>(
    `UPDATE campaigns SET status = $1, allocated_kobo = spent_kobo, completed_at = now(), updated_at = now() WHERE id = $2 RETURNING *`,
    [status, c.id]
  ))!;
  const owner = (await q.one<{ owner_id: string }>('SELECT owner_id FROM ad_accounts WHERE id = $1', [c.account_id]))!;
  if (status === 'completed') {
    await notify(q, owner.owner_id, 'campaign_status', {
      title: `Campaign finished: ${c.name}`,
      body: `${c.valid_impressions.toLocaleString('en-NG')} impressions, ${c.valid_clicks.toLocaleString('en-NG')} clicks. ₦${naira(unspent).toLocaleString('en-NG')} unspent went back to your balance.`,
      link: c.kind === 'promotion' ? '/studio?tab=promotions' : `/ads/campaigns/${c.id}`,
    });
  }
  return updated;
}

let lastSync = 0;
let lastLowBalanceCheck = 0;

/**
 * Low-balance alerts. While campaigns are live, the money left to deliver them is the balance
 * plus their unspent budget; when that drops below the owner's alert amount they hear once,
 * by notification and email. The alert resets when funds go back above it or nothing is live.
 */
export async function alertLowBalances(ctx: AppContext): Promise<number> {
  const rows = await ctx.db.query<{
    id: string;
    owner_id: string;
    kind: 'creator' | 'business';
    business_name: string;
    low_balance_kobo: number | string;
    alerted: boolean;
    live: number;
    remaining: number | string;
  }>(
    `SELECT a.id, a.owner_id, a.kind, a.business_name, a.low_balance_kobo, a.low_balance_alerted_at IS NOT NULL AS alerted,
       count(c.id) FILTER (WHERE c.status IN ('active', 'scheduled', 'paused'))::int AS live,
       a.balance_kobo + COALESCE(SUM(c.allocated_kobo - c.spent_kobo) FILTER (WHERE c.status IN ('active', 'scheduled', 'paused')), 0) AS remaining
     FROM ad_accounts a LEFT JOIN campaigns c ON c.account_id = a.id
     WHERE a.low_balance_kobo > 0
     GROUP BY a.id`
  );
  let sent = 0;
  for (const r of rows) {
    const below = r.live > 0 && n(r.remaining) < n(r.low_balance_kobo);
    if (below && !r.alerted) {
      const claimed = await ctx.db.run('UPDATE ad_accounts SET low_balance_alerted_at = now() WHERE id = $1 AND low_balance_alerted_at IS NULL', [r.id]);
      if (!claimed) continue;
      const name = r.kind === 'business' ? r.business_name : 'Story promotions';
      await notify(ctx.db, r.owner_id, 'campaign_budget', {
        title: `Low ad balance: ${money(n(r.remaining))} left`,
        body: `${name} is below the ${money(n(r.low_balance_kobo))} alert. Top up so your campaigns keep running.`,
        link: '/ads?tab=billing',
      });
      await emailUser(ctx, r.owner_id, (u) => ({
        template: 'ad_low_balance',
        name: u.name,
        accountName: name,
        balance: money(n(r.remaining)),
        threshold: money(n(r.low_balance_kobo)),
        live: r.live,
      }));
      sent++;
    } else if (!below && r.alerted) {
      await ctx.db.query('UPDATE ad_accounts SET low_balance_alerted_at = NULL WHERE id = $1', [r.id]);
    }
  }
  return sent;
}

/**
 * Starts scheduled campaigns and finishes ones that reached their end date or
 * budget. Runs from the daily job and, at most once a minute, before delivery.
 */
export async function syncCampaigns(db: Db, force = false, ctx?: AppContext): Promise<{ started: number; finished: number }> {
  if (!force && Date.now() - lastSync < 60_000) return { started: 0, finished: 0 };
  lastSync = Date.now();
  const started = await db.run(
    "UPDATE campaigns SET status = 'active', updated_at = now() WHERE status = 'scheduled' AND (starts_at IS NULL OR starts_at <= now())"
  );
  const due = await db.query<{ id: string; ended: boolean; unspent: number | string }>(
    `SELECT id, (ends_at IS NOT NULL AND ends_at <= now()) AS ended, allocated_kobo - spent_kobo AS unspent FROM campaigns
     WHERE status IN ('active', 'paused', 'scheduled')
       AND ((ends_at IS NOT NULL AND ends_at <= now()) OR (allocated_kobo - spent_kobo) * 1000 < cpm_kobo)`
  );
  for (const d of due) {
    const closed = await db.tx((q) => closeCampaign(q, d.id, 'completed', 'campaign finished', null));
    if (closed && ctx) {
      const owner = await db.one<{ owner_id: string }>('SELECT owner_id FROM ad_accounts WHERE id = $1', [closed.account_id]);
      if (owner) await emailCampaignSummary(ctx, { ownerId: owner.owner_id, campaign: closed }, d.ended ? 'ended' : 'exhausted', n(d.unspent));
    }
  }
  if (ctx && (force || Date.now() - lastLowBalanceCheck > 10 * 60_000)) {
    lastLowBalanceCheck = Date.now();
    await alertLowBalances(ctx).catch((err) => console.error('[ads] low-balance check failed', err));
  }
  return { started, finished: due.length };
}

// ---------------------------------------------------------------------------
// Delivery and measurement
// ---------------------------------------------------------------------------

interface SlotToken {
  c: string;
  v: string;
  p: Placement;
  t: number;
  n: string;
}

export function signSlotToken(secret: string, payload: Omit<SlotToken, 't' | 'n'>): string {
  const body: SlotToken = { ...payload, t: Date.now(), n: crypto.randomBytes(9).toString('base64url') };
  const raw = Buffer.from(JSON.stringify(body)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(`slot:${raw}`).digest('base64url');
  return `${raw}.${sig}`;
}

export function readSlotToken(secret: string, token: string): SlotToken | null {
  const [raw, sig] = token.split('.');
  if (!raw || !sig) return null;
  const expected = Buffer.from(crypto.createHmac('sha256', secret).update(`slot:${raw}`).digest('base64url'));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return null;
  try {
    return JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as SlotToken;
  } catch {
    return null;
  }
}

/** How long a reader must go before the same campaign counts again (repeat-view filtering). */
export const REPEAT_VIEW_MINUTES = 10;
/** Valid impressions one reader can produce in a day across all campaigns; beyond this it looks automated. */
export const MAX_DAILY_IMPRESSIONS_PER_VIEWER = 200;

/** Mobile or desktop, from the browser's user agent. */
export function deviceOf(userAgent: string | undefined): DeviceTarget {
  return /Mobi|Android|iPhone|iPod|iPad|Opera Mini|IEMobile/i.test(userAgent ?? '') ? 'mobile' : 'desktop';
}

/**
 * Picks one eligible campaign for a placement, weighted by remaining budget. Targeting:
 * section, country, device and sector (sector campaigns appear only where the page is about
 * that sector). Campaigns the reader saw in the last few minutes are passed over when others can run.
 */
export async function pickCampaign(
  db: Db,
  opts: {
    placement: Placement;
    kind?: 'promotion' | 'ad';
    category?: ArticleCategory;
    country?: string | null;
    device?: DeviceTarget;
    tags?: string[];
    viewerKey: string;
    viewerUserId: string | null;
    excludeArticleId?: string;
  },
  ctx?: AppContext
): Promise<CampaignRow | null> {
  await syncCampaigns(db, false, ctx);
  const params: unknown[] = [opts.placement];
  const where = ["c.status = 'active'", '$1 = ANY(c.placements)', '(c.starts_at IS NULL OR c.starts_at <= now())', '(c.ends_at IS NULL OR c.ends_at > now())'];
  where.push('(c.allocated_kobo - c.spent_kobo) * 1000 >= c.cpm_kobo');
  if (opts.kind) {
    params.push(opts.kind);
    where.push(`c.kind = $${params.length}`);
  }
  params.push(opts.category ?? null);
  where.push(`(cardinality(c.target_categories) = 0 OR $${params.length}::text = ANY(c.target_categories))`);
  if (opts.country) {
    params.push(opts.country.toUpperCase());
    where.push(`(cardinality(c.target_countries) = 0 OR $${params.length} = ANY(c.target_countries))`);
  }
  params.push(opts.device ?? 'desktop');
  where.push(`(cardinality(c.target_devices) = 0 OR $${params.length}::text = ANY(c.target_devices))`);
  params.push(opts.tags ?? []);
  where.push(`(cardinality(c.target_sectors) = 0 OR c.target_sectors && $${params.length}::text[])`);
  if (opts.viewerUserId) {
    params.push(opts.viewerUserId);
    where.push(`a.owner_id <> $${params.length}`);
  }
  if (opts.excludeArticleId) {
    params.push(opts.excludeArticleId);
    where.push(`(c.article_id IS NULL OR c.article_id <> $${params.length})`);
  }
  // Sponsored stories must still be live.
  where.push(`(c.article_id IS NULL OR EXISTS (SELECT 1 FROM articles x WHERE x.id = c.article_id AND x.status = 'published'))`);
  params.push(opts.viewerKey);
  const viewerParam = `$${params.length}`;
  const rows = await db.query<CampaignRow & { seen_today: number; spent_today: number; seen_recently: boolean }>(
    `SELECT c.*,
       (SELECT count(*)::int FROM ad_events e WHERE e.campaign_id = c.id AND e.viewer_key = ${viewerParam} AND e.day = CURRENT_DATE AND e.valid AND e.event_type = 'impression') AS seen_today,
       EXISTS (SELECT 1 FROM ad_events e WHERE e.campaign_id = c.id AND e.viewer_key = ${viewerParam} AND e.valid AND e.event_type = 'impression'
         AND e.created_at > now() - interval '${REPEAT_VIEW_MINUTES} minutes') AS seen_recently,
       (SELECT COALESCE(SUM(e.cost_kobo), 0)::bigint FROM ad_events e WHERE e.campaign_id = c.id AND e.day = CURRENT_DATE AND e.valid) AS spent_today
     FROM campaigns c JOIN ad_accounts a ON a.id = c.account_id
     WHERE ${where.join(' AND ')} AND a.verification_status = 'verified'
     LIMIT 50`,
    params
  );
  const capped = rows.filter((r) => r.seen_today < r.frequency_cap && (r.daily_cap_kobo === null || n(r.spent_today) < n(r.daily_cap_kobo)));
  const fresh = capped.filter((r) => !r.seen_recently);
  const eligible = fresh.length ? fresh : capped;
  if (!eligible.length) return null;
  const weights = eligible.map((r) => Math.max(1, n(r.allocated_kobo) - n(r.spent_kobo)));
  let pick = Math.random() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < eligible.length; i++) {
    pick -= weights[i];
    if (pick <= 0) return eligible[i];
  }
  return eligible[eligible.length - 1];
}

export type EventOutcome = { valid: boolean; reason?: string };

/** The shortest time an ad must be on screen before it counts: half of it visible for one second. */
export const MIN_VIEW_MS = 1000;

/**
 * Records one impression. The browser reports it only after half the slot has been on screen
 * for a second; the server then checks again: the token is genuine and fresh, for this viewer,
 * at least a second old, not a repeat, not automated, under the frequency, daily and budget
 * caps. Only valid impressions draw the budget down at the campaign's CPM.
 */
export async function recordImpression(
  ctx: AppContext,
  token: string,
  viewer: { key: string; userId: string | null; bot: boolean; automation?: boolean; device?: DeviceTarget }
): Promise<EventOutcome> {
  const t = readSlotToken(ctx.config.sessionSecret, token);
  if (!t) return { valid: false, reason: 'bad_token' };
  const device = viewer.device ?? null;
  const settle = async (valid: boolean, reason: string | null, cost = 0) => {
    try {
      await ctx.db.query(
        `INSERT INTO ad_events (id, campaign_id, event_type, token_id, viewer_key, placement, valid, invalid_reason, cost_kobo, device)
         VALUES ($1, $2, 'impression', $3, $4, $5, $6, $7, $8, $9)`,
        [makeId('ade'), t.c, t.n, viewer.key, t.p, valid, reason, cost, device]
      );
      return true;
    } catch {
      return false; // the same token was already counted
    }
  };
  const reject = async (reason: string) => (await settle(false, reason), { valid: false, reason });
  const age = ctx.now().getTime() - t.t;
  if (viewer.bot) return reject('bot');
  if (viewer.automation) return reject('automation');
  if (age > 30 * 60 * 1000) return reject('expired');
  if (age < MIN_VIEW_MS) return reject('too_fast');
  if (t.v !== viewer.key) return reject('viewer_mismatch');

  let budgetAlert: { ownerId: string; campaign: CampaignRow } | null = null;
  const outcome = await ctx.db.tx(async (q): Promise<EventOutcome> => {
    const c = await q.one<CampaignRow>('SELECT * FROM campaigns WHERE id = $1 FOR UPDATE', [t.c]);
    const fail = async (reason: string) => {
      await q.query(
        `INSERT INTO ad_events (id, campaign_id, event_type, token_id, viewer_key, placement, valid, invalid_reason, device)
         VALUES ($1, $2, 'impression', $3, $4, $5, false, $6, $7) ON CONFLICT (token_id, event_type) DO NOTHING`,
        [makeId('ade'), t.c, t.n, viewer.key, t.p, reason, device]
      );
      return { valid: false, reason };
    };
    if (!c || c.status !== 'active') return fail('not_active');
    const dup = await q.one('SELECT 1 FROM ad_events WHERE token_id = $1 AND event_type = $2', [t.n, 'impression']);
    if (dup) return { valid: false, reason: 'duplicate' };
    const seen = await q.one<{ today: number; recent: number }>(
      `SELECT count(*) FILTER (WHERE day = CURRENT_DATE)::int AS today,
         count(*) FILTER (WHERE created_at > now() - interval '${REPEAT_VIEW_MINUTES} minutes')::int AS recent
       FROM ad_events WHERE campaign_id = $1 AND viewer_key = $2 AND valid AND event_type = 'impression'`,
      [c.id, viewer.key]
    );
    if ((seen?.recent ?? 0) > 0) return fail('repeat_view');
    if ((seen?.today ?? 0) >= c.frequency_cap) return fail('frequency_cap');
    const heavy = await q.one<{ n: number }>(
      "SELECT count(*)::int AS n FROM ad_events WHERE viewer_key = $1 AND day = CURRENT_DATE AND valid AND event_type = 'impression'",
      [viewer.key]
    );
    if ((heavy?.n ?? 0) >= MAX_DAILY_IMPRESSIONS_PER_VIEWER) return fail('excessive');
    const imps = c.valid_impressions + 1;
    const nextSpent = Math.floor((imps * c.cpm_kobo) / 1000);
    const cost = nextSpent - n(c.spent_kobo);
    if (nextSpent > n(c.allocated_kobo)) return fail('budget_exhausted');
    if (c.daily_cap_kobo !== null) {
      const today = await q.one<{ s: number | string }>(
        'SELECT COALESCE(SUM(cost_kobo), 0)::bigint AS s FROM ad_events WHERE campaign_id = $1 AND day = CURRENT_DATE AND valid',
        [c.id]
      );
      if (n(today?.s) + cost > n(c.daily_cap_kobo)) return fail('daily_cap');
    }
    await q.query(
      `INSERT INTO ad_events (id, campaign_id, event_type, token_id, viewer_key, placement, valid, cost_kobo, device)
       VALUES ($1, $2, 'impression', $3, $4, $5, true, $6, $7)`,
      [makeId('ade'), c.id, t.n, viewer.key, t.p, cost, device]
    );
    const updated = (await q.one<CampaignRow>(
      'UPDATE campaigns SET valid_impressions = $1, spent_kobo = $2, updated_at = now() WHERE id = $3 RETURNING *',
      [imps, nextSpent, c.id]
    ))!;
    // Tell the owner once when 80% of the budget is gone.
    if (!updated.budget_alert_sent && nextSpent >= n(updated.allocated_kobo) * 0.8) {
      await q.query('UPDATE campaigns SET budget_alert_sent = true WHERE id = $1', [c.id]);
      const owner = (await q.one<{ owner_id: string }>('SELECT owner_id FROM ad_accounts WHERE id = $1', [c.account_id]))!;
      await notify(q, owner.owner_id, 'campaign_budget', {
        title: `80% of the budget used: ${c.name}`,
        body: `₦${naira(n(updated.allocated_kobo) - nextSpent).toLocaleString('en-NG')} left. The campaign stops when the budget runs out.`,
        link: c.kind === 'promotion' ? '/studio?tab=promotions' : `/ads/campaigns/${c.id}`,
      });
      budgetAlert = { ownerId: owner.owner_id, campaign: updated };
    }
    return { valid: true };
  });
  if (budgetAlert) await emailCampaignSummary(ctx, budgetAlert, 'near');
  return outcome;
}

const money = (kobo: number) => `₦${naira(kobo).toLocaleString('en-NG')}`;

/** The campaign owner's email about budget use or the end of a campaign. */
async function emailCampaignSummary(
  ctx: AppContext,
  { ownerId, campaign: c }: { ownerId: string; campaign: CampaignRow },
  kind: 'near' | 'exhausted' | 'ended',
  returnedKobo = 0
) {
  await emailUser(ctx, ownerId, (u) => ({
    template: 'campaign_budget',
    name: u.name,
    campaign: c.name,
    kind,
    spent: money(n(c.spent_kobo)),
    budget: money(n(c.budget_kobo)),
    impressions: c.valid_impressions,
    clicks: c.valid_clicks,
    returned: returnedKobo > 0 ? money(returnedKobo) : null,
    link: c.kind === 'promotion' ? '/studio' : `/ads/campaigns/${c.id}`,
  }));
}

/** Records a click and returns where to send the reader. Only clicks on a counted impression are valid. */
export async function recordClick(
  ctx: AppContext,
  token: string,
  viewer: { key: string; bot: boolean; device?: DeviceTarget },
  cardIndex: number | null
): Promise<{ destination: string; valid: boolean }> {
  const t = readSlotToken(ctx.config.sessionSecret, token);
  if (!t) throw new HttpError(400, 'This link has expired.');
  const c = await ctx.db.one<CampaignRow & { article_slug: string | null; owner_id: string }>(
    `SELECT c.*, x.slug AS article_slug, a.owner_id FROM campaigns c JOIN ad_accounts a ON a.id = c.account_id
     LEFT JOIN articles x ON x.id = c.article_id WHERE c.id = $1`,
    [t.c]
  );
  if (!c) throw new HttpError(404, 'Campaign not found.');
  const destination = campaignDestination(c, cardIndex);
  let reason: string | null = null;
  if (viewer.bot) reason = 'bot';
  else if (ctx.now().getTime() - t.t > 2 * 60 * 60 * 1000) reason = 'expired';
  else if (t.v !== viewer.key) reason = 'viewer_mismatch';
  else if (!(await ctx.db.one("SELECT 1 FROM ad_events WHERE token_id = $1 AND event_type = 'impression' AND valid", [t.n]))) reason = 'no_impression';
  else if (await ctx.db.one("SELECT 1 FROM ad_events WHERE campaign_id = $1 AND viewer_key = $2 AND event_type = 'click' AND valid AND day = CURRENT_DATE", [c.id, viewer.key])) {
    // One counted click per reader per campaign per day keeps the click rate honest.
    reason = 'repeat_click';
  }
  try {
    await ctx.db.query(
      `INSERT INTO ad_events (id, campaign_id, event_type, token_id, viewer_key, placement, valid, invalid_reason, device)
       VALUES ($1, $2, 'click', $3, $4, $5, $6, $7, $8)`,
      [makeId('ade'), c.id, t.n, viewer.key, t.p, reason === null, reason, viewer.device ?? null]
    );
    if (reason === null) await ctx.db.query('UPDATE campaigns SET valid_clicks = valid_clicks + 1 WHERE id = $1', [c.id]);
  } catch {
    reason = 'duplicate';
  }
  return { destination, valid: reason === null };
}

function withUtm(url: string, utm: Campaign['utm'], ref: string): string {
  try {
    const u = new URL(url);
    u.searchParams.set('utm_source', utm.source || 'mmsplus');
    u.searchParams.set('utm_medium', utm.medium || 'display');
    u.searchParams.set('utm_campaign', utm.campaign || ref);
    return u.toString();
  } catch {
    return url;
  }
}

export function campaignDestination(c: CampaignRow & { article_slug?: string | null; owner_id?: string }, cardIndex: number | null): string {
  if (c.kind === 'ad' && c.format === 'sponsored_story') return c.article_slug ? `/articles/${c.article_slug}?via=sponsored` : '/';
  if (c.kind === 'promotion') {
    if (c.objective === 'profile_visits' && c.owner_id) return `/authors/${c.owner_id}`;
    return c.article_slug ? `/articles/${c.article_slug}?via=sponsored` : '/';
  }
  const card = cardIndex !== null ? c.cards?.[cardIndex] : undefined;
  const target = card?.destinationUrl || c.destination_url || '/';
  return withUtm(target, c.utm ?? {}, c.campaign_ref);
}

export function priceFor(settings: Settings, kind: 'promotion' | 'ad'): number {
  return kind === 'promotion' ? settings.promotionCpmKobo : settings.adCpmKobo;
}

/** The verification history of a business account. Staff see who acted; owners see what happened. */
export async function accountHistory(ctx: AppContext, accountId: string, staff: boolean): Promise<AdAccountEvent[]> {
  const rows = await ctx.db.query<{ status: string; note: string | null; reasons: string[]; actor_name: string | null; actor_staff: boolean; created_at: string }>(
    `SELECT e.status, e.note, e.reasons, u.name AS actor_name,
       COALESCE(u.role = 'admin' OR EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.role IN ('editor', 'finance')), false) AS actor_staff,
       e.created_at
     FROM ad_account_events e LEFT JOIN users u ON u.id = e.actor_id
     WHERE e.account_id = $1 ORDER BY e.created_at DESC LIMIT 50`,
    [accountId]
  );
  return rows.map((r) => ({
    status: r.status,
    note: r.note,
    reasons: r.reasons ?? [],
    // Advertisers see "MMS PLUS" for staff decisions rather than a reviewer's name.
    actorName: staff ? r.actor_name : r.actor_staff ? 'MMS PLUS' : r.actor_name,
    createdAt: r.created_at,
  }));
}

export interface RefundRequestRow {
  id: string;
  request_ref: string;
  account_id: string;
  user_id: string;
  amount_kobo: number | string;
  reason: string;
  bank_details: string;
  status: AdRefundRequest['status'];
  admin_note: string | null;
  payout_reference: string | null;
  created_at: string;
  resolved_at: string | null;
  account_name?: string;
  owner_name?: string;
  owner_email?: string;
  balance_kobo?: number | string;
}

export function toRefundRequestDto(r: RefundRequestRow, opts: { staff?: boolean } = {}): AdRefundRequest {
  return {
    id: r.id,
    ref: r.request_ref,
    accountId: r.account_id,
    accountName: r.account_name ?? '',
    amountNaira: naira(n(r.amount_kobo)),
    reason: r.reason,
    bankDetails: r.bank_details,
    status: r.status,
    adminNote: r.admin_note,
    payoutReference: r.payout_reference,
    createdAt: r.created_at,
    resolvedAt: r.resolved_at,
    ...(opts.staff
      ? { ownerName: r.owner_name, ownerEmail: r.owner_email, balanceNaira: r.balance_kobo === undefined ? undefined : naira(n(r.balance_kobo)) }
      : {}),
  };
}
