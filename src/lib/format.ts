import { PLATFORM_TIME_ZONE } from './walletEngine.ts';

export const naira = (amount: number) =>
  `₦${amount.toLocaleString('en-NG', { minimumFractionDigits: amount % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;

export const dateTime = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleString('en-NG', { timeZone: PLATFORM_TIME_ZONE, dateStyle: 'medium', timeStyle: 'short' })
    : '—';

export const date = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString('en-NG', { timeZone: PLATFORM_TIME_ZONE, dateStyle: 'medium' }) : '—';

export function timeAgo(iso: string): string {
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} d ago`;
  return date(iso);
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-NG')} ${n === 1 ? one : many}`;

export const ARTICLE_STATUS_LABEL: Record<string, string> = {
  draft: 'Draft',
  pending_review: 'Submitted',
  in_review: 'Under review',
  approved: 'Approved',
  published: 'Published',
  rejected: 'Revision required',
  declined: 'Rejected',
  archived: 'Archived',
  taken_down: 'Taken down',
};

export const CAMPAIGN_STATUS_LABEL: Record<string, string> = {
  draft: 'Draft',
  awaiting_payment: 'Awaiting payment',
  under_review: 'In review',
  scheduled: 'Scheduled',
  active: 'Running',
  paused: 'Paused',
  completed: 'Ended',
  rejected: 'Not approved',
  refunded: 'Refunded',
};

export const TICKET_STATUS_LABEL: Record<string, string> = {
  open: 'Open',
  awaiting_reader: 'Waiting for you',
  resolved: 'Resolved',
};

export const WITHDRAWAL_STATUS_LABEL: Record<string, string> = {
  scheduled_thursday: 'Scheduled for Thursday',
  pending: 'Awaiting payout',
  processing: 'Transfer in progress',
  paid: 'Paid',
  rejected: 'Rejected',
  failed: 'Transfer failed',
};

/** "Saturday, 26 December 2026" in Lagos time. */
export const longDate = (d: Date = new Date()) =>
  d.toLocaleDateString('en-GB', { timeZone: PLATFORM_TIME_ZONE, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

/** Good morning / afternoon / evening, by the clock in Lagos. */
export function greeting(d: Date = new Date()): string {
  const hour = Number(d.toLocaleString('en-GB', { timeZone: PLATFORM_TIME_ZONE, hour: 'numeric', hour12: false }));
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
}
