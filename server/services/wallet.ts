import { calculateRevenueSplit, planCreditConsumption } from '../../src/lib/walletEngine.ts';
import type { ArticleCategory, ArticleStatus, QualityCheck, StoryFormat, WalletSummary } from '../../src/types/mms.ts';
import type { Db, Queryable } from '../db/index.ts';
import { isUniqueViolation } from '../db/index.ts';
import { HttpError, makeId, makeRef, naira } from '../http.ts';
import type { AppContext } from '../context.ts';
import { emailUser, lagosDate } from './mailer.ts';
import { notify } from './notify.ts';
import { creditCost, getSettings, type Settings } from './settings.ts';

/**
 * All credit movements live here. Every function that changes a balance locks the
 * wallet row (SELECT … FOR UPDATE) inside a transaction and writes a ledger entry,
 * so balances can always be rebuilt from the ledger.
 */

interface WalletRow {
  purchased_credits: number;
  promo_credits: number;
  /** Naira value (kobo) of the purchased credits still held, at the prices they were bought at. */
  purchased_value_kobo: number | string;
  updated_at: string;
}

const WALLET_COLUMNS = 'purchased_credits, promo_credits, purchased_value_kobo, updated_at';

/** Value of `used` purchased credits out of `held`, at the wallet's average purchase price. */
export function valueOfPurchasedCredits(held: number, heldValueKobo: number, used: number): number {
  if (used <= 0 || held <= 0) return 0;
  if (used >= held) return heldValueKobo;
  return Math.round((heldValueKobo * used) / held);
}

function promoExpiry(settings: Settings): string | null {
  return settings.promoCreditExpiryDays > 0 ? new Date(Date.now() + settings.promoCreditExpiryDays * 86_400_000).toISOString() : null;
}

/** Adds a promotional lot; expiry follows the admin setting at the time of the grant. */
async function addPromoLot(q: Queryable, userId: string, credits: number, sourceRef: string, settings: Settings) {
  if (credits <= 0) return;
  await q.query(
    'INSERT INTO promo_credit_lots (id, user_id, source_ref, credits, remaining, expires_at) VALUES ($1, $2, $3, $4, $4, $5)',
    [makeId('pcl'), userId, sourceRef, credits, promoExpiry(settings)]
  );
}

/** Takes promotional credits from the lots that expire first. */
async function consumePromoLots(q: Queryable, userId: string, credits: number) {
  let left = credits;
  if (left <= 0) return;
  const lots = await q.query<{ id: string; remaining: number }>(
    `SELECT id, remaining FROM promo_credit_lots WHERE user_id = $1 AND remaining > 0
     ORDER BY expires_at ASC NULLS LAST, created_at ASC FOR UPDATE`,
    [userId]
  );
  for (const lot of lots) {
    if (left <= 0) break;
    const take = Math.min(lot.remaining, left);
    await q.query('UPDATE promo_credit_lots SET remaining = remaining - $1 WHERE id = $2', [take, lot.id]);
    left -= take;
  }
}

export async function ensureWallet(q: Queryable, userId: string): Promise<void> {
  await q.query('INSERT INTO reader_wallets (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING', [userId]);
}

async function lockWallet(q: Queryable, userId: string): Promise<WalletRow> {
  await ensureWallet(q, userId);
  const row = await q.one<WalletRow>(`SELECT ${WALLET_COLUMNS} FROM reader_wallets WHERE user_id = $1 FOR UPDATE`, [userId]);
  return row!;
}

export function summarizeWallet(userId: string, row: WalletRow | undefined, settings: Settings): WalletSummary {
  const purchasedCredits = row?.purchased_credits ?? 0;
  const promoCredits = row?.promo_credits ?? 0;
  const totalCredits = purchasedCredits + promoCredits;
  return {
    userId,
    purchasedCredits,
    promoCredits,
    totalCredits,
    creditValueNaira: naira(settings.creditValueKobo),
    // Only purchased credits carry money value, at the price they were bought at.
    monetaryEquivalentNaira: naira(Number(row?.purchased_value_kobo ?? 0)),
    isExhausted: totalCredits === 0,
    isLowBalance: totalCredits > 0 && totalCredits <= settings.lowBalanceThresholdCredits,
    lowBalanceThreshold: settings.lowBalanceThresholdCredits,
    promoExpiring: null,
    updatedAt: row?.updated_at ?? new Date().toISOString(),
  };
}

export async function getWalletSummary(q: Queryable, userId: string, settings?: Settings): Promise<WalletSummary> {
  const s = settings ?? (await getSettings(q));
  const row = await q.one<WalletRow>(`SELECT ${WALLET_COLUMNS} FROM reader_wallets WHERE user_id = $1`, [userId]);
  const summary = summarizeWallet(userId, row, s);
  if (summary.promoCredits > 0) {
    const next = await q.one<{ credits: number; expires_at: string }>(
      `SELECT sum(remaining)::int AS credits, min(expires_at) AS expires_at FROM promo_credit_lots
       WHERE user_id = $1 AND remaining > 0 AND expires_at IS NOT NULL
         AND expires_at = (SELECT min(expires_at) FROM promo_credit_lots WHERE user_id = $1 AND remaining > 0 AND expires_at IS NOT NULL)`,
      [userId]
    );
    if (next?.expires_at) summary.promoExpiring = { credits: next.credits, expiresAt: next.expires_at };
  }
  return summary;
}

async function writeWallet(
  q: Queryable,
  userId: string,
  next: { purchased: number; promo: number; valueKobo: number },
  ledger: {
    deltaPurchased: number;
    deltaPromo: number;
    /** Naira value (kobo) added or removed with the purchased credits. */
    valueKobo: number;
    entryType:
      | 'purchase'
      | 'promo_grant'
      | 'article_unlock'
      | 'refund_restore'
      | 'admin_adjustment'
      | 'promo_expiry'
      | 'platform_error_restore'
      | 'transfer_out'
      | 'transfer_in';
    referenceId: string;
    description: string;
  }
) {
  await q.query(
    'UPDATE reader_wallets SET purchased_credits = $1, promo_credits = $2, purchased_value_kobo = $3, updated_at = now() WHERE user_id = $4',
    [next.purchased, next.promo, Math.max(0, next.valueKobo), userId]
  );
  await q.query(
    `INSERT INTO credit_ledger (id, entry_ref, user_id, delta_purchased, delta_promo,
       balance_purchased_after, balance_promo_after, entry_type, reference_id, description, value_kobo)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [
      makeId('ldg'),
      makeRef('LDG'),
      userId,
      ledger.deltaPurchased,
      ledger.deltaPromo,
      next.purchased,
      next.promo,
      ledger.entryType,
      ledger.referenceId,
      ledger.description,
      ledger.valueKobo,
    ]
  );
}

export interface CreditTransferResult {
  id: string;
  reference: string;
  credits: number;
  valueKobo: number;
  createdAt: string;
  /** True when this was a repeat of a transfer already made (same key): nothing moved twice. */
  repeated: boolean;
}

/**
 * Sends paid credits from one wallet to another. Only purchased credits can be sent: bonus credits
 * stay where they were given. The naira value they were bought at goes with them, so the writer
 * of the story the friend unlocks is paid exactly as if the sender had unlocked it. Both wallets
 * are locked in a fixed order, so two people sending to each other at once cannot deadlock. The
 * sender's key makes a retried request safe: the same key never moves credits twice.
 */
export async function transferCredits(
  db: Db,
  t: { senderId: string; recipientId: string; credits: number; note: string; idempotencyKey: string; senderName: string; recipientName: string }
): Promise<CreditTransferResult> {
  if (t.senderId === t.recipientId) throw new HttpError(400, 'You cannot send credits to yourself.');
  if (!Number.isInteger(t.credits) || t.credits < 1) throw new HttpError(400, 'Send at least 1 credit.');
  const earlier = async (q: Queryable) => {
    const row = await q.one<{ id: string; transfer_ref: string; credits: number; value_kobo: number | string; created_at: string }>(
      'SELECT id, transfer_ref, credits, value_kobo, created_at FROM credit_transfers WHERE sender_id = $1 AND idempotency_key = $2',
      [t.senderId, t.idempotencyKey]
    );
    return row ? { id: row.id, reference: row.transfer_ref, credits: row.credits, valueKobo: Number(row.value_kobo), createdAt: row.created_at, repeated: true } : null;
  };
  try {
    return await db.tx(async (q) => {
      const before = await earlier(q);
      if (before) return before;
      const [first, second] = [t.senderId, t.recipientId].sort();
      await lockWallet(q, first);
      await lockWallet(q, second);
      const from = await lockWallet(q, t.senderId);
      const to = await lockWallet(q, t.recipientId);
      if (from.purchased_credits < t.credits) {
        throw new HttpError(
          400,
          from.purchased_credits === 0
            ? 'You have no paid credits to send. Bonus credits cannot be sent; buy credits first.'
            : `You can send up to ${from.purchased_credits} paid ${from.purchased_credits === 1 ? 'credit' : 'credits'}. Bonus credits cannot be sent.`
        );
      }
      const valueKobo = valueOfPurchasedCredits(from.purchased_credits, Number(from.purchased_value_kobo), t.credits);
      const id = makeId('ctr');
      const reference = makeRef('TRF');
      const row = await q.one<{ created_at: string }>(
        `INSERT INTO credit_transfers (id, transfer_ref, sender_id, recipient_id, credits, value_kobo, note, idempotency_key)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING created_at`,
        [id, reference, t.senderId, t.recipientId, t.credits, valueKobo, t.note, t.idempotencyKey]
      );
      await writeWallet(
        q,
        t.senderId,
        { purchased: from.purchased_credits - t.credits, promo: from.promo_credits, valueKobo: Number(from.purchased_value_kobo) - valueKobo },
        { deltaPurchased: -t.credits, deltaPromo: 0, valueKobo: -valueKobo, entryType: 'transfer_out', referenceId: id, description: `Sent to ${t.recipientName}` }
      );
      await writeWallet(
        q,
        t.recipientId,
        { purchased: to.purchased_credits + t.credits, promo: to.promo_credits, valueKobo: Number(to.purchased_value_kobo) + valueKobo },
        { deltaPurchased: t.credits, deltaPromo: 0, valueKobo, entryType: 'transfer_in', referenceId: id, description: `From ${t.senderName}` }
      );
      return { id, reference, credits: t.credits, valueKobo, createdAt: row!.created_at, repeated: false };
    });
  } catch (err) {
    // Two copies of the same request at once: the second finds the first's transfer.
    if (isUniqueViolation(err)) {
      const before = await earlier(db);
      if (before) return before;
    }
    throw err;
  }
}

/** Adds promotional (non-monetary) credits, e.g. referral or admin bonuses. */
export async function grantPromoCredits(
  q: Queryable,
  userId: string,
  credits: number,
  description: string,
  opts: { reference?: string; paymentTxId?: string | null; packageId?: string | null } = {}
): Promise<{ reference: string; promoCredits: number }> {
  const wallet = await lockWallet(q, userId);
  const settings = await getSettings(q);
  const reference = opts.reference ?? makeRef('MMS-PROMO');
  const nextPromo = wallet.promo_credits + credits;
  await addPromoLot(q, userId, credits, reference, settings);
  await q.query(
    `INSERT INTO credit_transactions (id, transaction_ref, user_id, package_id, payment_tx_id, credits_added, amount_kobo, credit_type, status)
     VALUES ($1, $2, $3, $4, $5, $6, 0, 'promotional', 'completed')`,
    [makeId('ctx'), reference, userId, opts.packageId ?? null, opts.paymentTxId ?? null, credits]
  );
  await writeWallet(
    q,
    userId,
    { purchased: wallet.purchased_credits, promo: nextPromo, valueKobo: Number(wallet.purchased_value_kobo) },
    { deltaPurchased: 0, deltaPromo: credits, valueKobo: 0, entryType: 'promo_grant', referenceId: reference, description }
  );
  return { reference, promoCredits: nextPromo };
}

export interface PaymentRow {
  id: string;
  transaction_ref: string;
  user_id: string;
  package_id: string;
  package_name: string;
  amount_kobo: number;
  credits_to_grant: number;
  bonus_credits_to_grant: number;
  payment_method: string;
  status: 'pending' | 'verified' | 'failed' | 'abandoned' | 'refunded';
  gateway_reference: string | null;
  gateway_channel?: string | null;
  failure_reason?: string | null;
  created_at: string;
  verified_at: string | null;
}

export interface GrantResult {
  alreadyVerified: boolean;
  referralRewarded?: { referrerName: string; referrerUserId: string; bonusCredits: number };
}

/**
 * Credits a verified payment. Must run inside a transaction holding the payment row lock.
 * Safe to call twice: a payment that is already verified is left untouched.
 */
export async function grantVerifiedPayment(
  q: Queryable,
  payment: PaymentRow,
  gateway: { reference: string | null; channel: string | null; status: string },
  settings: Settings
): Promise<GrantResult> {
  if (payment.status === 'verified') return { alreadyVerified: true };

  await q.query(
    `UPDATE payment_transactions
     SET status = 'verified', gateway_reference = $1, gateway_channel = $2, gateway_status = $3, verified_at = now(), failure_reason = NULL
     WHERE id = $4`,
    [gateway.reference, gateway.channel, gateway.status, payment.id]
  );

  const wallet = await lockWallet(q, payment.user_id);
  // The credits keep the price paid for them, whatever the conversion rate is later.
  const next = {
    purchased: wallet.purchased_credits + payment.credits_to_grant,
    promo: wallet.promo_credits + payment.bonus_credits_to_grant,
    valueKobo: Number(wallet.purchased_value_kobo) + payment.amount_kobo,
  };
  await addPromoLot(q, payment.user_id, payment.bonus_credits_to_grant, `${payment.transaction_ref}-BONUS`, settings);

  await q.query(
    `INSERT INTO credit_transactions (id, transaction_ref, user_id, package_id, payment_tx_id, credits_added, amount_kobo, credit_type, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'purchased', 'completed')`,
    [makeId('ctx'), payment.transaction_ref, payment.user_id, payment.package_id, payment.id, payment.credits_to_grant, payment.amount_kobo]
  );
  if (payment.bonus_credits_to_grant > 0) {
    await q.query(
      `INSERT INTO credit_transactions (id, transaction_ref, user_id, package_id, payment_tx_id, credits_added, amount_kobo, credit_type, status)
       VALUES ($1, $2, $3, $4, $5, $6, 0, 'promotional', 'completed')`,
      [makeId('ctx'), `${payment.transaction_ref}-BONUS`, payment.user_id, payment.package_id, payment.id, payment.bonus_credits_to_grant]
    );
  }
  await writeWallet(q, payment.user_id, next, {
    deltaPurchased: payment.credits_to_grant,
    deltaPromo: payment.bonus_credits_to_grant,
    valueKobo: payment.amount_kobo,
    entryType: 'purchase',
    referenceId: payment.transaction_ref,
    description: `Purchased ${payment.package_name} (${payment.credits_to_grant} credits · ₦${naira(payment.amount_kobo).toLocaleString('en-NG')})`,
  });

  // First purchase by a referred reader rewards the person who invited them.
  let referralRewarded: GrantResult['referralRewarded'];
  const pendingReferral = await q.one<{ id: string; referral_ref: string; referrer_user_id: string; referrer_name: string }>(
    `SELECT r.id, r.referral_ref, r.referrer_user_id, u.name AS referrer_name
     FROM referrals r JOIN users u ON u.id = r.referrer_user_id
     WHERE r.referred_user_id = $1 AND r.status = 'pending_purchase' AND u.status = 'active'
     FOR UPDATE OF r`,
    [payment.user_id]
  );
  if (pendingReferral && settings.referrerBonusCredits > 0) {
    const bonus = settings.referrerBonusCredits;
    await grantPromoCredits(
      q,
      pendingReferral.referrer_user_id,
      bonus,
      `Referral reward for inviting a paying reader (${pendingReferral.referral_ref})`,
      { reference: makeRef('MMS-REFR'), paymentTxId: payment.id }
    );
    await q.query(
      "UPDATE referrals SET status = 'rewarded', referrer_bonus_credits = $1, rewarded_at = now() WHERE id = $2",
      [bonus, pendingReferral.id]
    );
    referralRewarded = { referrerName: pendingReferral.referrer_name, referrerUserId: pendingReferral.referrer_user_id, bonusCredits: bonus };
  }

  return { alreadyVerified: false, referralRewarded };
}

export interface ArticleRow {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  category: ArticleCategory;
  author_id: string;
  author_name: string;
  read_time_minutes: number;
  preview_content: string;
  full_content: string;
  cover_image_url: string | null;
  status: ArticleStatus;
  review_note: string | null;
  published_at: string | null;
  is_featured: boolean;
  featured_rank: number;
  updated_at: string;
  content_type: 'article' | 'photo' | 'video' | 'report';
  access_type: 'free' | 'premium';
  price_credits: number | null;
  tags: string[];
  source_references: string;
  gallery: Array<{ url: string; caption: string; alt: string }>;
  video: { source: 'upload' | 'youtube' | 'vimeo'; url?: string; assetId?: string; thumbnailUrl?: string | null; durationSeconds?: number | null; captionsAssetId?: string | null } | null;
  attachment_asset_id: string | null;
  rights_declared_at: string | null;
  takedown_reason: string | null;
  submitted_at?: string | null;
  summary?: string;
  story_format?: StoryFormat | null;
  is_continuation?: boolean;
  chapter_number?: number | null;
  declarations_accepted_at?: string | null;
  quality_check?: QualityCheck | null;
  /** The author holds active Premium (selected alongside the summary columns). */
  author_verified?: boolean;
  ai_assessment?: unknown;
}

export type UnlockOutcome =
  | { kind: 'unlocked'; readingTxId: string; creditsCharged: number; wallet: WalletSummary; article: ArticleRow }
  | { kind: 'already_unlocked'; readingTxId: string; wallet: WalletSummary; article: ArticleRow };

/** Pay-per-read: deducts credits once, records the unlock and the creator's share, all at the same moment. */
export async function unlockArticle(db: Db, userId: string, articleIdOrSlug: string): Promise<UnlockOutcome> {
  try {
    return await db.tx(async (q) => {
      const settings = await getSettings(q);
      const article = await q.one<ArticleRow>(
        "SELECT * FROM articles WHERE (id = $1 OR slug = $1) AND status = 'published'",
        [articleIdOrSlug]
      );
      if (!article) throw new HttpError(404, 'Article not found.');
      if (article.author_id === userId) throw new HttpError(400, 'You wrote this story, so you can already read it in full.');
      if (article.access_type === 'free') throw new HttpError(400, 'This story is free to read. No credits needed.');

      const wallet = await lockWallet(q, userId);

      const existing = await q.one<{ reading_tx_id: string }>(
        "SELECT reading_tx_id FROM article_unlocks WHERE user_id = $1 AND article_id = $2 AND status = 'unlocked'",
        [userId, article.id]
      );
      if (existing) {
        return {
          kind: 'already_unlocked' as const,
          readingTxId: existing.reading_tx_id,
          wallet: summarizeWallet(userId, wallet, settings),
          article,
        };
      }

      const cost = creditCost(settings, article.category, article.price_credits);
      const plan = planCreditConsumption(wallet.purchased_credits, wallet.promo_credits, cost, settings.creditValueKobo);
      if (plan.sufficient) {
        // Value consumed is what the reader paid for these credits, not today's rate.
        plan.monetaryValueKobo = valueOfPurchasedCredits(wallet.purchased_credits, Number(wallet.purchased_value_kobo), plan.purchasedCreditsUsed);
        plan.revenueSplit = calculateRevenueSplit(plan.monetaryValueKobo);
      }
      if (!plan.sufficient) {
        throw new HttpError(
          402,
          plan.totalAvailable === 0
            ? 'Your reading credits have been exhausted.'
            : `Not enough credits. This story needs ${cost} credits (${plan.shortfallCredits} more).`,
          {
            exhausted: plan.totalAvailable === 0,
            requiredCredits: cost,
            availableCredits: plan.totalAvailable,
            shortfallCredits: plan.shortfallCredits,
            wallet: summarizeWallet(userId, wallet, settings),
          }
        );
      }

      const readingTxId = makeRef('READ-TX');
      await q.query(
        `INSERT INTO article_unlocks (id, reading_tx_id, user_id, article_id, credits_charged,
           purchased_credits_used, promo_credits_used, monetary_value_kobo, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'unlocked')`,
        [makeId('unl'), readingTxId, userId, article.id, cost, plan.purchasedCreditsUsed, plan.promoCreditsUsed, plan.monetaryValueKobo]
      );
      await consumePromoLots(q, userId, plan.promoCreditsUsed);
      const valueAfter = Number(wallet.purchased_value_kobo) - plan.monetaryValueKobo;
      await writeWallet(
        q,
        userId,
        { purchased: plan.remainingPurchasedCredits, promo: plan.remainingPromoCredits, valueKobo: valueAfter },
        {
          deltaPurchased: -plan.purchasedCreditsUsed,
          deltaPromo: -plan.promoCreditsUsed,
          valueKobo: -plan.monetaryValueKobo,
          entryType: 'article_unlock',
          referenceId: readingTxId,
          description: `Unlocked: ${article.title}`,
        }
      );
      // The writer earns on every unlock. Bought credits count at what the reader paid for them;
      // bonus credits at today's credit value, paid for by MMS PLUS.
      const promoFundedKobo = plan.promoCreditsUsed * settings.creditValueKobo;
      const split = calculateRevenueSplit(plan.monetaryValueKobo + promoFundedKobo);
      if (split.grossKobo > 0) {
        await q.query(
          `INSERT INTO creator_earnings (id, earning_ref, reading_tx_id, creator_id, article_id,
             gross_kobo, creator_share_kobo, platform_share_kobo, promo_funded_kobo, status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'available')`,
          [
            makeId('ern'),
            makeRef('ERN'),
            readingTxId,
            article.author_id,
            article.id,
            split.grossKobo,
            split.creatorShareKobo,
            split.platformShareKobo,
            promoFundedKobo,
          ]
        );
      }

      return {
        kind: 'unlocked' as const,
        readingTxId,
        creditsCharged: cost,
        wallet: summarizeWallet(
          userId,
          { purchased_credits: plan.remainingPurchasedCredits, promo_credits: plan.remainingPromoCredits, purchased_value_kobo: valueAfter, updated_at: new Date().toISOString() },
          settings
        ),
        article,
      };
    });
  } catch (err) {
    // Two simultaneous unlocks: the unique index rejects the second one. Treat it as already unlocked.
    if (isUniqueViolation(err)) {
      const row = await db.one<{ reading_tx_id: string; article_id: string }>(
        `SELECT u.reading_tx_id, u.article_id FROM article_unlocks u JOIN articles a ON a.id = u.article_id
         WHERE u.user_id = $1 AND (a.id = $2 OR a.slug = $2) AND u.status = 'unlocked'`,
        [userId, articleIdOrSlug]
      );
      const article = await db.one<ArticleRow>('SELECT * FROM articles WHERE id = $1', [row?.article_id]);
      if (row && article) {
        return { kind: 'already_unlocked', readingTxId: row.reading_tx_id, wallet: await getWalletSummary(db, userId), article };
      }
    }
    throw err;
  }
}

/**
 * Restores the credits of one unlock and reverses the creator's earning.
 * Run inside a transaction. Returns the credits restored.
 */
export async function refundUnlock(
  q: Queryable,
  readingTxId: string,
  description: string,
  entryType: 'refund_restore' | 'platform_error_restore' = 'refund_restore'
): Promise<{ userId: string; credits: number; articleId: string }> {
  const unlock = await q.one<{
    id: string;
    user_id: string;
    article_id: string;
    credits_charged: number;
    purchased_credits_used: number;
    promo_credits_used: number;
    monetary_value_kobo: number;
  }>("SELECT * FROM article_unlocks WHERE reading_tx_id = $1 AND status = 'unlocked' FOR UPDATE", [readingTxId]);
  if (!unlock) throw new HttpError(404, 'No active reading transaction with that ID.');

  const wallet = await lockWallet(q, unlock.user_id);
  const settings = await getSettings(q);
  await q.query("UPDATE article_unlocks SET status = 'refunded', refunded_at = now() WHERE id = $1", [unlock.id]);
  await addPromoLot(q, unlock.user_id, unlock.promo_credits_used, `${readingTxId}-RESTORE`, settings);
  await q.query("UPDATE creator_earnings SET status = 'reversed', reversed_at = now() WHERE reading_tx_id = $1", [readingTxId]);
  await writeWallet(
    q,
    unlock.user_id,
    {
      purchased: wallet.purchased_credits + unlock.purchased_credits_used,
      promo: wallet.promo_credits + unlock.promo_credits_used,
      // The restored credits carry back exactly the value they were spent at.
      valueKobo: Number(wallet.purchased_value_kobo) + unlock.monetary_value_kobo,
    },
    {
      deltaPurchased: unlock.purchased_credits_used,
      deltaPromo: unlock.promo_credits_used,
      valueKobo: unlock.monetary_value_kobo,
      entryType,
      referenceId: readingTxId,
      description,
    }
  );
  return { userId: unlock.user_id, credits: unlock.credits_charged, articleId: unlock.article_id };
}

/**
 * Removes promotional credits whose lot has passed its expiry date (daily job).
 * Purchased credits never expire.
 */
export async function expirePromoCredits(db: Db): Promise<{ users: number; credits: number }> {
  const due = await db.query<{ user_id: string }>(
    'SELECT DISTINCT user_id FROM promo_credit_lots WHERE remaining > 0 AND expires_at IS NOT NULL AND expires_at <= now()'
  );
  let credits = 0;
  for (const { user_id } of due) {
    credits += await db.tx(async (q) => {
      const wallet = await lockWallet(q, user_id);
      const lots = await q.query<{ id: string; remaining: number }>(
        'SELECT id, remaining FROM promo_credit_lots WHERE user_id = $1 AND remaining > 0 AND expires_at <= now() FOR UPDATE',
        [user_id]
      );
      const expiring = Math.min(wallet.promo_credits, lots.reduce((n, l) => n + l.remaining, 0));
      await q.query('UPDATE promo_credit_lots SET remaining = 0 WHERE id = ANY($1)', [lots.map((l) => l.id)]);
      if (expiring <= 0) return 0;
      await writeWallet(
        q,
        user_id,
        { purchased: wallet.purchased_credits, promo: wallet.promo_credits - expiring, valueKobo: Number(wallet.purchased_value_kobo) },
        {
          deltaPurchased: 0,
          deltaPromo: -expiring,
          valueKobo: 0,
          entryType: 'promo_expiry',
          referenceId: makeRef('EXP'),
          description: `${expiring} bonus credit${expiring === 1 ? '' : 's'} expired`,
        }
      );
      return expiring;
    });
  }
  return { users: due.length, credits };
}

/** Tells readers a week ahead when bonus credits are about to expire (daily job; once per lot). */
export async function remindExpiringPromoCredits(ctx: AppContext): Promise<number> {
  const db = ctx.db;
  const due = await db.query<{ user_id: string; credits: number; expires_at: string }>(
    `UPDATE promo_credit_lots SET reminded_at = now()
     WHERE remaining > 0 AND expires_at IS NOT NULL AND expires_at <= now() + interval '7 days' AND expires_at > now()
       AND reminded_at IS NULL
     RETURNING user_id, remaining AS credits, expires_at`
  );
  const byUser = new Map<string, { credits: number; expiresAt: string }>();
  for (const d of due) {
    const prev = byUser.get(d.user_id);
    byUser.set(d.user_id, { credits: (prev?.credits ?? 0) + d.credits, expiresAt: prev && prev.expiresAt < d.expires_at ? prev.expiresAt : d.expires_at });
  }
  for (const [userId, v] of byUser) {
    await notify(db, userId, 'promo_expiring', {
      title: `${v.credits} bonus credits expire soon`,
      body: `Use them by ${new Date(v.expiresAt).toLocaleDateString('en-NG', { day: 'numeric', month: 'long' })}. Purchased credits never expire.`,
      link: '/',
    });
    await emailUser(ctx, userId, (u) => ({ template: 'bonus_expiring', name: u.name, credits: v.credits, expiresOn: lagosDate(new Date(v.expiresAt)) }));
  }
  return byUser.size;
}
