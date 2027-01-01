import type { NotificationPrefs } from '../../src/types/mms.ts';
import type { Db, Queryable } from '../db/index.ts';
import type { EmailService, EmailTemplate } from './email.ts';
import { makeId } from '../http.ts';

/**
 * In-app notifications. Each one belongs to a kind; readers can switch off the
 * optional kinds in their notification settings. Required kinds (payments,
 * payouts, moderation decisions) always arrive.
 */
export type NotificationKind =
  | 'purchase_success'
  | 'low_balance'
  | 'credits_exhausted'
  | 'article_unlocked'
  | 'content_approved'
  | 'content_rejected'
  | 'content_taken_down'
  | 'followed_creator_published'
  | 'campaign_status'
  | 'campaign_budget'
  | 'advertiser_verification'
  | 'payout_processed'
  | 'refund_resolved'
  | 'support_reply'
  | 'appeal_resolved'
  | 'report_resolved'
  | 'promo_expiring'
  | 'premium'
  | 'ai_assessment'
  | 'ad_refund'
  | 'credits_received';

export const DEFAULT_PREFS: NotificationPrefs = {
  lowBalance: true,
  unlockReceipts: true,
  followedCreators: true,
  campaignUpdates: true,
  productNews: false,
  emailWallet: true,
  emailUnlocks: true,
  emailFollowing: true,
  emailWriterActivity: true,
  emailCampaigns: true,
  emailStaff: true,
  emailOptionalOff: false,
};

/** Optional kinds and the preference that controls them. */
const OPTIONAL: Partial<Record<NotificationKind, keyof NotificationPrefs>> = {
  low_balance: 'lowBalance',
  credits_exhausted: 'lowBalance',
  promo_expiring: 'lowBalance',
  article_unlocked: 'unlockReceipts',
  followed_creator_published: 'followedCreators',
  campaign_budget: 'campaignUpdates',
};

export function readPrefs(raw: unknown): NotificationPrefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<NotificationPrefs>;
  return { ...DEFAULT_PREFS, ...Object.fromEntries(Object.entries(r).filter(([, v]) => typeof v === 'boolean')) };
}

export async function notify(
  q: Queryable,
  userId: string,
  kind: NotificationKind,
  n: { title: string; body?: string; link?: string | null }
): Promise<void> {
  const pref = OPTIONAL[kind];
  if (pref) {
    const row = await q.one<{ notification_prefs: unknown }>('SELECT notification_prefs FROM users WHERE id = $1', [userId]);
    if (!row || !readPrefs(row.notification_prefs)[pref]) return;
  }
  await q.query('INSERT INTO notifications (id, user_id, kind, title, body, link) VALUES ($1, $2, $3, $4, $5, $6)', [
    makeId('ntf'),
    userId,
    kind,
    n.title.slice(0, 200),
    (n.body ?? '').slice(0, 600),
    n.link ?? null,
  ]);
}

export async function notifyMany(q: Queryable, userIds: string[], kind: NotificationKind, n: { title: string; body?: string; link?: string | null }) {
  for (const id of userIds) await notify(q, id, kind, n);
}

/** In-app copies of the transactional emails, so every account event also shows in the notification centre. */
function inAppFor(m: EmailTemplate): { kind: NotificationKind; title: string; body: string; link: string | null } | null {
  switch (m.template) {
    case 'purchase_receipt':
      return { kind: 'purchase_success', title: `${m.credits} credits added`, body: `${m.packageName} package, ${m.amount}. Receipt ${m.reference}.`, link: '/wallet' };
    case 'withdrawal_paid':
      return { kind: 'payout_processed', title: `Payout sent: ${m.amount}`, body: `Paid to ${m.bank}. Reference ${m.reference}.`, link: '/studio?tab=payouts' };
    case 'withdrawal_failed':
      return { kind: 'payout_processed', title: `Payout not completed: ${m.amount}`, body: m.reason, link: '/studio?tab=payouts' };
    case 'article_approved':
      return { kind: 'content_approved', title: `Published: ${m.title}`, body: 'An editor approved your story. It is now live.', link: m.link.replace(/^https?:\/\/[^/]+/, '') };
    case 'article_rejected':
      return { kind: 'content_rejected', title: `Revision required: ${m.title}`, body: m.note, link: m.link.replace(/^https?:\/\/[^/]+/, '') };
    case 'article_declined':
      return { kind: 'content_rejected', title: `Not accepted: ${m.title}`, body: m.note, link: m.link.replace(/^https?:\/\/[^/]+/, '') };
    case 'premium_reminder':
      return {
        kind: 'premium',
        title: m.kind === 'expiring' ? `Premium ends on ${m.until}` : 'Your Premium has ended',
        body: m.kind === 'expiring' ? 'Renew to keep your verified badge and the AI Editor.' : 'Your verified badge and the AI Editor are off. Renew any time.',
        link: '/premium',
      };
    case 'credits_received':
      return { kind: 'credits_received', title: `${m.fromName} sent you ${m.credits} credits`, body: m.note ? `“${m.note}”` : 'They are in your wallet now.', link: '/wallet' };
    case 'refund_resolved':
      return {
        kind: 'refund_resolved',
        title: m.approved ? `Refund approved: ${m.title}` : `Refund declined: ${m.title}`,
        body: m.approved ? `${m.credits} credits are back in your wallet.` : (m.note ?? 'Your refund request was declined.'),
        link: '/wallet',
      };
    default:
      return null;
  }
}

export function withInAppNotifications(db: Db, email: EmailService): EmailService {
  return {
    get configured() {
      return email.configured;
    },
    async send(to, message) {
      await email.send(to, message);
      const n = inAppFor(message);
      if (!n) return;
      const user = await db.one<{ id: string }>('SELECT id FROM users WHERE email = $1', [to]);
      if (user) await notify(db, user.id, n.kind, n);
    },
  };
}
