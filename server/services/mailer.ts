import type { ArticleCategory } from '../../src/types/mms.ts';
import type { AppContext } from '../context.ts';
import type { EmailTemplate, StaffAlertKind } from '../email/templates.ts';
import { notifyMany } from './notify.ts';
import { creditCost, getSettings } from './settings.ts';

/**
 * Small helpers for sending email from routes and jobs. They look recipients up by id, skip
 * deleted accounts and never throw: an email problem must not undo the action that caused it.
 */

interface Person {
  id: string;
  name: string;
  email: string;
  role: string;
}

function report(what: string, err: unknown) {
  console.error(`[email] ${what}:`, err instanceof Error ? err.message : err);
}

/** Emails one user. The builder gets their account; return null to send nothing. */
export async function emailUser(ctx: AppContext, userId: string | null | undefined, build: (u: Person) => EmailTemplate | null): Promise<void> {
  if (!userId) return;
  try {
    const u = await ctx.db.one<Person & { status: string }>('SELECT id, name, email, role, status FROM users WHERE id = $1', [userId]);
    if (!u || u.status === 'deleted') return;
    const m = build(u);
    if (m) await ctx.email.send(u.email, m);
  } catch (err) {
    report(`could not email user ${userId}`, err);
  }
}

/** Emails many users at once (one Resend batch call per hundred). */
export async function emailUsers(ctx: AppContext, userIds: string[], build: (u: Person) => EmailTemplate | null): Promise<void> {
  const ids = [...new Set(userIds)].slice(0, 5000);
  if (!ids.length) return;
  try {
    const people = await ctx.db.query<Person>(
      `SELECT id, name, email, role FROM users WHERE status = 'active' AND id IN (${ids.map((_, n) => `$${n + 1}`).join(', ')})`,
      ids
    );
    const items = people.flatMap((u) => {
      const message = build(u);
      return message ? [{ to: u.email, message }] : [];
    });
    if (ctx.email.sendBatch) await ctx.email.sendBatch(items);
    else for (const i of items) await ctx.email.send(i.to, i.message);
  } catch (err) {
    report('could not email a group of users', err);
  }
}

export type StaffDesk = 'moderation' | 'finance' | 'support' | 'admin';

/** Staff roles that work each desk; super admins (role admin) get every desk. */
const DESK_ROLES: Record<StaffDesk, string[]> = {
  moderation: ['editor'],
  support: ['editor', 'finance'],
  finance: ['finance'],
  admin: [],
};

export interface StaffAlert {
  kind: StaffAlertKind;
  title: string;
  /** Finishes "Hi <name>, …". */
  summary: string;
  details?: Array<[string, string]>;
  link: string;
}

/** Alerts everyone who works a desk. `exclude` skips the person who caused the alert. */
export async function emailStaff(ctx: AppContext, desk: StaffDesk, alert: StaffAlert, opts: { exclude?: string | null } = {}): Promise<void> {
  try {
    const roles = DESK_ROLES[desk];
    const staff = await ctx.db.query<Person>(
      `SELECT DISTINCT u.id, u.name, u.email, u.role FROM users u
       LEFT JOIN user_roles r ON r.user_id = u.id
       WHERE u.status = 'active' AND (u.role = 'admin'${roles.length ? ` OR r.role IN (${roles.map((_, n) => `$${n + 1}`).join(', ')})` : ''})`,
      roles
    );
    const items = staff
      .filter((s) => s.id !== opts.exclude)
      .map((s) => ({ to: s.email, message: { template: 'staff_alert' as const, name: s.name, details: [], ...alert } }));
    if (ctx.email.sendBatch) await ctx.email.sendBatch(items);
    else for (const i of items) await ctx.email.send(i.to, i.message);
  } catch (err) {
    report(`could not alert the ${desk} desk`, err);
  }
}

/** "28 December 2026, 11:42" in Lagos time. */
export function lagosTime(d: Date = new Date()): string {
  return `${d.toLocaleString('en-GB', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })} WAT`;
}

export function lagosDate(d: Date | string = new Date()): string {
  return new Date(d).toLocaleDateString('en-GB', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'long', year: 'numeric' });
}

/** A readable name for something a report or appeal is about. */
export async function targetTitle(ctx: AppContext, type: string, id: string): Promise<string> {
  const sql: Record<string, string> = {
    article: 'SELECT title AS t FROM articles WHERE id = $1',
    campaign: 'SELECT name AS t FROM campaigns WHERE id = $1',
    ad_account: "SELECT COALESCE(NULLIF(business_name, ''), 'your ad account') AS t FROM ad_accounts WHERE id = $1",
  };
  const row = sql[type] ? await ctx.db.one<{ t: string }>(sql[type], [id]).catch(() => undefined) : undefined;
  return row?.t ?? (type === 'comment' ? 'a comment' : 'your item');
}

export interface StoryCard {
  title: string;
  slug: string;
  authorName: string;
  subtitle: string;
  category: ArticleCategory;
  coverUrl: string | null;
  /** "Free to read" or "N credits". */
  price: string;
  free: boolean;
}

/** What an email needs to show a story as a card. */
export async function loadStoryCard(ctx: AppContext, articleId: string): Promise<StoryCard | null> {
  const a = await ctx.db.one<{
    title: string;
    slug: string;
    author_name: string;
    subtitle: string;
    category: ArticleCategory;
    cover_image_url: string | null;
    access_type: string;
    price_credits: number | null;
  }>('SELECT title, slug, author_name, subtitle, category, cover_image_url, access_type, price_credits FROM articles WHERE id = $1', [articleId]);
  if (!a) return null;
  const settings = await getSettings(ctx.db);
  const free = a.access_type === 'free';
  return {
    title: a.title,
    slug: a.slug,
    authorName: a.author_name,
    subtitle: a.subtitle,
    category: a.category,
    coverUrl: a.cover_image_url?.startsWith('https://') ? a.cover_image_url : null,
    price: free ? 'Free to read' : `${creditCost(settings, a.category, a.price_credits)} credits`,
    free,
  };
}

/** Tells a writer's followers, in the app and by email, that a new story is live. Call once, on first publish. */
export async function announceStory(ctx: AppContext, articleId: string): Promise<void> {
  try {
    const story = await loadStoryCard(ctx, articleId);
    if (!story) return;
    const followers = (
      await ctx.db.query<{ follower_id: string }>('SELECT f.follower_id FROM follows f JOIN articles a ON a.author_id = f.creator_id WHERE a.id = $1', [articleId])
    ).map((f) => f.follower_id);
    if (!followers.length) return;
    await notifyMany(ctx.db, followers, 'followed_creator_published', { title: `New from ${story.authorName}: ${story.title}`, link: `/articles/${story.slug}` });
    await emailUsers(ctx, followers, (u) => ({
      template: 'followed_story',
      name: u.name,
      writer: story.authorName,
      title: story.title,
      excerpt: story.subtitle,
      category: story.category,
      link: `/articles/${story.slug}`,
      coverUrl: story.coverUrl,
      price: story.price,
    }));
  } catch (err) {
    report('announcing a story', err);
  }
}
