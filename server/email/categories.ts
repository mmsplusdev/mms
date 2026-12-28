import crypto from 'node:crypto';
import type { NotificationPrefs } from '../../src/types/mms.ts';

/**
 * Every email belongs to a category. Required categories (security, receipts, account
 * decisions) always send; optional ones follow the reader's email preferences, and each
 * optional email carries a one-click unsubscribe link for its category.
 */
export type EmailCategory =
  | 'security'
  | 'transactional'
  | 'account'
  | 'wallet'
  | 'unlocks'
  | 'following'
  | 'writer'
  | 'campaigns'
  | 'staff'
  | 'news';

type PrefKey = Extract<keyof NotificationPrefs, `email${string}` | 'productNews'>;

interface CategoryInfo {
  label: string;
  hint: string;
  /** The preference that switches this category off; required categories have none. */
  pref?: PrefKey;
  /** Why the recipient gets emails of this kind (shown in the footer). */
  reason: string;
}

export const EMAIL_CATEGORIES: Record<EmailCategory, CategoryInfo> = {
  security: {
    label: 'Sign-in and security',
    hint: 'Email confirmation, password resets and security notices.',
    reason: 'This is a security email about your MMS PLUS account.',
  },
  transactional: {
    label: 'Receipts and payments',
    hint: 'Receipts, refunds and payouts.',
    reason: 'This is a receipt or payment notice for your MMS PLUS account.',
  },
  account: {
    label: 'Account updates',
    hint: 'Decisions about your stories, campaigns, reports, appeals and support requests.',
    reason: 'This email is about something you did on MMS PLUS, so it is always sent.',
  },
  wallet: {
    label: 'Wallet reminders',
    hint: 'When your credits run low or run out, and before bonus credits expire.',
    pref: 'emailWallet',
    reason: 'You get wallet reminders because they are switched on for your account.',
  },
  unlocks: {
    label: 'Unlock receipts',
    hint: 'A short receipt each time you unlock a story.',
    pref: 'emailUnlocks',
    reason: 'You get unlock receipts because they are switched on for your account.',
  },
  following: {
    label: 'Writers you follow',
    hint: 'New stories from the writers and publishers you follow.',
    pref: 'emailFollowing',
    reason: 'You get this because you follow this writer on MMS PLUS.',
  },
  writer: {
    label: 'Writer activity',
    hint: 'New followers and comments on your stories.',
    pref: 'emailWriterActivity',
    reason: 'You get writer activity emails because you publish on MMS PLUS.',
  },
  campaigns: {
    label: 'Campaign alerts',
    hint: 'Budget warnings and end-of-campaign summaries for your promotions and ads.',
    pref: 'emailCampaigns',
    reason: 'You get campaign alerts because you run promotions or ads on MMS PLUS.',
  },
  staff: {
    label: 'Staff alerts',
    hint: 'New items in the review, report, support and finance queues you work on.',
    pref: 'emailStaff',
    reason: 'You get staff alerts because you are on the MMS PLUS team.',
  },
  news: {
    label: 'News from MMS PLUS',
    hint: 'Occasional product news and features. Off unless you choose it.',
    pref: 'productNews',
    reason: 'You get news from MMS PLUS because you opted in.',
  },
};

export const OPTIONAL_CATEGORIES = (Object.keys(EMAIL_CATEGORIES) as EmailCategory[]).filter((c) => EMAIL_CATEGORIES[c].pref);

export const isOptional = (c: EmailCategory) => Boolean(EMAIL_CATEGORIES[c].pref);

/** Whether a user's preferences allow an email of this category. Required categories always do. */
export function allows(prefs: NotificationPrefs, category: EmailCategory): boolean {
  const pref = EMAIL_CATEGORIES[category].pref;
  if (!pref) return true;
  if (prefs.emailOptionalOff) return false;
  return prefs[pref];
}

export function isEmailCategory(v: unknown): v is EmailCategory {
  return typeof v === 'string' && v in EMAIL_CATEGORIES;
}

/*
 * Unsubscribe tokens: `<user id, base64url>.<category>.<signature>`. They never expire, so an
 * old email's link keeps working, and they only let the holder change that user's email preferences.
 */
const b64 = (s: string) => Buffer.from(s).toString('base64url');

function signature(secret: string, payload: string): string {
  const key = crypto.createHmac('sha256', secret).update('mmsplus-email-preferences-v1').digest();
  return crypto.createHmac('sha256', key).update(payload).digest('base64url').slice(0, 32);
}

export function preferencesToken(secret: string, userId: string, category: EmailCategory): string {
  const payload = `${b64(userId)}.${category}`;
  return `${payload}.${signature(secret, payload)}`;
}

export function readPreferencesToken(secret: string, token: string): { userId: string; category: EmailCategory } | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [user, category, sig] = parts;
  if (!isEmailCategory(category)) return null;
  const expected = signature(secret, `${user}.${category}`);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  const userId = Buffer.from(user, 'base64url').toString();
  return userId ? { userId, category } : null;
}
