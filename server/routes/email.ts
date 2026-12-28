import express, { type Request, type Response, Router } from 'express';
import { z } from 'zod';
import type { EmailCategoryState, EmailLogRow, EmailPreferencesView, EmailTemplateInfo, NotificationPrefs } from '../../src/types/mms.ts';
import { type AuthedRequest, requireAuth } from '../auth.ts';
import type { AppContext } from '../context.ts';
import { EMAIL_CATEGORIES, type EmailCategory, isOptional, OPTIONAL_CATEGORIES, readPreferencesToken } from '../email/categories.ts';
import { EMAIL_CATALOG } from '../email/samples.ts';
import { buildEmail } from '../email/templates.ts';
import { HttpError, parse } from '../http.ts';
import { renderPreview } from '../services/email.ts';
import { rateLimit } from '../services/guards.ts';
import { readPrefs } from '../services/notify.ts';
import { requirePermission } from '../services/roles.ts';

interface Holder {
  id: string;
  name: string;
  email: string;
  role: string;
  status: string;
  notification_prefs: unknown;
}

const loadHolder = async (ctx: AppContext, userId: string) =>
  ctx.db.one<Holder>('SELECT id, name, email, role, status, notification_prefs FROM users WHERE id = $1', [userId]);

const maskEmail = (email: string) => {
  const [local, domain] = email.split('@');
  if (!domain) return email;
  return `${local.slice(0, Math.min(2, local.length))}${'•'.repeat(Math.max(3, Math.min(local.length - 2, 6)))}@${domain}`;
};

/** The categories a person can see: writer, campaign and staff alerts only show to people they apply to. */
async function visibleCategories(ctx: AppContext, user: Holder): Promise<EmailCategory[]> {
  const staff = (await ctx.db.query<{ role: string }>('SELECT role FROM user_roles WHERE user_id = $1', [user.id])).map((r) => r.role);
  const writer = ['creator', 'publisher', 'admin'].includes(user.role);
  const isStaff = user.role === 'admin' || staff.includes('editor') || staff.includes('finance');
  const advertiser = writer || staff.includes('advertiser');
  return OPTIONAL_CATEGORIES.filter((c) => (c === 'writer' ? writer : c === 'staff' ? isStaff : c === 'campaigns' ? advertiser : true));
}

async function viewFor(ctx: AppContext, user: Holder, category: EmailCategory | null): Promise<EmailPreferencesView> {
  const prefs = readPrefs(user.notification_prefs);
  const categories: EmailCategoryState[] = (await visibleCategories(ctx, user)).map((c) => ({
    id: c,
    label: EMAIL_CATEGORIES[c].label,
    hint: EMAIL_CATEGORIES[c].hint,
    enabled: prefs[EMAIL_CATEGORIES[c].pref!],
  }));
  return {
    name: user.name.split(/\s+/)[0] || user.name,
    email: maskEmail(user.email),
    category: category && isOptional(category) ? category : null,
    categoryLabel: category ? EMAIL_CATEGORIES[category].label : null,
    paused: prefs.emailOptionalOff,
    categories,
    required: (Object.keys(EMAIL_CATEGORIES) as EmailCategory[]).filter((c) => !isOptional(c)).map((c) => ({ label: EMAIL_CATEGORIES[c].label, hint: EMAIL_CATEGORIES[c].hint })),
  };
}

async function savePrefs(ctx: AppContext, user: Holder, change: Partial<NotificationPrefs>) {
  const next: NotificationPrefs = { ...readPrefs(user.notification_prefs), ...change };
  await ctx.db.query('UPDATE users SET notification_prefs = $1::jsonb WHERE id = $2', [JSON.stringify(next), user.id]);
  return { ...user, notification_prefs: next };
}

/** What "unsubscribe" means for a link of this category: that category off, or every optional email paused. */
function unsubscribeChange(category: EmailCategory): Partial<NotificationPrefs> {
  const pref = EMAIL_CATEGORIES[category].pref;
  return pref ? { [pref]: false } : { emailOptionalOff: true };
}

const updateBody = z.object({
  token: z.string().max(400).optional(),
  set: z.record(z.string(), z.boolean()).default({}),
  pauseAll: z.boolean().optional(),
  unsubscribe: z.boolean().optional(),
});

/**
 * RFC 8058 one-click unsubscribe. Mail apps POST here from their own Unsubscribe button with a
 * form body and no session or Origin, so this is mounted before the JSON parser and CSRF check.
 */
export function oneClickUnsubscribe(ctx: AppContext) {
  return [
    express.urlencoded({ extended: false, limit: '4kb' }),
    async (req: Request, res: Response) => {
      const token = typeof req.query.t === 'string' ? req.query.t : '';
      const parsed = token ? readPreferencesToken(ctx.config.sessionSecret, token) : null;
      if (!parsed) {
        res.status(400).type('text/plain').send('This unsubscribe link is not valid.');
        return;
      }
      const user = await loadHolder(ctx, parsed.userId);
      if (user && user.status !== 'deleted') await savePrefs(ctx, user, unsubscribeChange(parsed.category));
      res.status(200).type('text/plain').send('You are unsubscribed.');
    },
  ];
}

export function createEmailRouter(ctx: AppContext): Router {
  const router = Router();

  const fromToken = async (token: string) => {
    const parsed = readPreferencesToken(ctx.config.sessionSecret, token);
    if (!parsed) throw new HttpError(400, 'This link is not valid. Open the latest email from us, or sign in to change your email settings.');
    const user = await loadHolder(ctx, parsed.userId);
    if (!user || user.status === 'deleted') throw new HttpError(404, 'This account no longer exists.');
    return { user, category: parsed.category };
  };

  // Email preferences from a link in an email: the signed token stands in for a session.
  router.get('/email/preferences', async (req, res) => {
    const token = typeof req.query.t === 'string' ? req.query.t : '';
    if (!token) throw new HttpError(400, 'This link is missing its code.');
    const { user, category } = await fromToken(token);
    res.json({ view: await viewFor(ctx, user, category) });
  });

  // Signed-in readers manage the same switches from their account page.
  router.get('/me/email-preferences', requireAuth, async (req: AuthedRequest, res) => {
    const user = (await loadHolder(ctx, req.authUser!.id))!;
    res.json({ view: await viewFor(ctx, user, null) });
  });

  const update = async (user: Holder, category: EmailCategory | null, body: z.infer<typeof updateBody>) => {
    const allowed = new Set(await visibleCategories(ctx, user));
    const change: Partial<NotificationPrefs> = {};
    for (const [id, on] of Object.entries(body.set)) {
      if (!allowed.has(id as EmailCategory)) continue;
      change[EMAIL_CATEGORIES[id as EmailCategory].pref!] = on;
    }
    if (body.unsubscribe && category) Object.assign(change, unsubscribeChange(category));
    if (body.pauseAll !== undefined) change.emailOptionalOff = body.pauseAll;
    // Switching a category back on is a clear sign they want email again.
    if (Object.entries(body.set).some(([, on]) => on) && body.pauseAll === undefined) change.emailOptionalOff = false;
    const saved = await savePrefs(ctx, user, change);
    return viewFor(ctx, saved, category);
  };

  router.post('/email/preferences', async (req, res) => {
    const body = parse(updateBody, req.body);
    if (!body.token) throw new HttpError(400, 'This link is missing its code.');
    await rateLimit(ctx.db, `email-prefs:${body.token.slice(0, 40)}`, 30, 60 * 60);
    const { user, category } = await fromToken(body.token);
    res.json({ view: await update(user, category, body) });
  });

  router.post('/me/email-preferences', requireAuth, async (req: AuthedRequest, res) => {
    const body = parse(updateBody, req.body);
    const user = (await loadHolder(ctx, req.authUser!.id))!;
    res.json({ view: await update(user, null, body) });
  });

  // ------------------------------------------------------------ admin gallery (super admin)
  const admin = requirePermission('admin');

  router.get('/admin/emails', admin, async (_req, res) => {
    const log = await ctx.db.query<{ id: string; to_email: string; template: string; subject: string; status: EmailLogRow['status']; error: string | null; created_at: string }>(
      'SELECT id, to_email, template, subject, status, error, created_at FROM email_log ORDER BY created_at DESC LIMIT 60'
    );
    const counts = await ctx.db.query<{ status: EmailLogRow['status']; n: number }>(
      "SELECT status, count(*)::int AS n FROM email_log WHERE created_at > now() - interval '24 hours' GROUP BY status"
    );
    const templates: EmailTemplateInfo[] = EMAIL_CATALOG.map((e) => {
      const spec = buildEmail(e.sample);
      return { id: e.id, label: e.label, audience: e.audience, when: e.when, subject: spec.subject, category: EMAIL_CATEGORIES[spec.category].label, optional: isOptional(spec.category) };
    });
    res.json({
      configured: ctx.email.configured,
      from: ctx.config.emailFrom,
      replyTo: ctx.config.emailReplyTo,
      last24h: Object.fromEntries(counts.map((c) => [c.status, c.n])),
      templates,
      log: log.map((l) => ({ id: l.id, to: maskEmail(l.to_email), template: l.template, subject: l.subject, status: l.status, error: l.error, createdAt: l.created_at })),
    });
  });

  const entry = (id: string) => {
    const e = EMAIL_CATALOG.find((x) => x.id === id);
    if (!e) throw new HttpError(404, 'No email with that name.');
    return e;
  };

  // Returned as JSON for an iframe's srcdoc: the site's frame headers stop the page loading in a frame directly.
  router.get('/admin/emails/:id/preview', admin, async (req, res) => {
    const e = entry(String(req.params.id));
    const rendered = await renderPreview(ctx.db, ctx.config.appUrl, e.sample);
    res.json({ subject: rendered.subject, html: rendered.html, text: rendered.text });
  });

  router.post('/admin/emails/:id/test', admin, async (req: AuthedRequest, res) => {
    const e = entry(String(req.params.id));
    await rateLimit(ctx.db, `email-test:${req.authUser!.id}`, 20, 60 * 60);
    await ctx.email.send(req.authUser!.email, { ...e.sample, name: req.authUser!.name } as typeof e.sample, { test: true });
    const last = await ctx.db.one<{ status: string; error: string | null }>(
      'SELECT status, error FROM email_log WHERE to_email = $1 ORDER BY created_at DESC LIMIT 1',
      [req.authUser!.email]
    );
    res.json({
      ok: last?.status === 'sent' || last?.status === 'logged',
      status: last?.status ?? 'unknown',
      message:
        last?.status === 'sent'
          ? `Sent to ${maskEmail(req.authUser!.email)}. It should arrive within a minute.`
          : last?.status === 'logged'
            ? 'Email is not set up on this server (no RESEND_API_KEY), so the message was written to the server log instead.'
            : `Resend refused it: ${last?.error ?? 'unknown error'}`,
    });
  });

  return router;
}
