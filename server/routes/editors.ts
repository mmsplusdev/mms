import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import type { EditorMember } from '../../src/types/mms.ts';
import { type AuthedRequest, hashPassword } from '../auth.ts';
import type { AppContext } from '../context.ts';
import { HttpError, makeId, parse } from '../http.ts';
import { audit, rateLimit } from '../services/guards.ts';
import { emailUser } from '../services/mailer.ts';
import { requirePermission } from '../services/roles.ts';
import { ensureWallet } from '../services/wallet.ts';
import { generateReferralCode, issueEmailToken } from './auth.ts';

/** A new editor's "set your password" link lasts a week, not the hour of a password reset. */
const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const optionalUrl = z
  .string()
  .trim()
  .max(1000)
  .refine((v) => v === '' || /^https:\/\/\S+$/.test(v), 'Use a photo link that starts with https://.')
  .default('');

const editorBody = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('Enter the editor’s email address.')),
  name: z.string().trim().max(80, 'Keep the name under 80 characters.').default(''),
  headline: z.string().trim().max(120, 'Keep the job title under 120 characters.').default(''),
  bio: z.string().trim().max(600, 'Keep the biography under 600 characters.').default(''),
  phone: z.string().trim().max(30).default(''),
  location: z.string().trim().max(80).default(''),
  avatarUrl: optionalUrl,
});

interface EditorRow {
  id: string;
  name: string;
  email: string;
  headline: string;
  bio: string;
  phone: string;
  location: string;
  avatar_url: string | null;
  role: string;
  status: string;
  last_login_at: string | null;
  granted_at: string;
  granted_by_name: string | null;
  reviewed: number;
}

const toEditor = (r: EditorRow): EditorMember => ({
  id: r.id,
  name: r.name,
  email: r.email,
  headline: r.headline,
  bio: r.bio,
  phone: r.phone,
  location: r.location,
  avatarUrl: r.avatar_url,
  addedAt: r.granted_at,
  addedBy: r.granted_by_name,
  lastSignInAt: r.last_login_at,
  storiesDecided: r.reviewed,
  suspended: r.status !== 'active',
});

/**
 * Human editors, managed by super admins: add one by email with their profile, and they can work
 * the editorial desk (preview submissions, edit, approve, send back, reject) and content
 * moderation. Nothing else: no money, no advertising, no settings.
 */
export function createEditorsRouter(ctx: AppContext): Router {
  const router = Router();
  const superAdmin = requirePermission('admin');
  const log = (req: AuthedRequest, action: string, targetId: string, details?: Record<string, unknown>) =>
    audit(ctx.db, { adminId: req.authUser!.id, action, targetType: 'user', targetId, details });

  const listEditors = () =>
    ctx.db.query<EditorRow>(
      `SELECT u.id, u.name, u.email, u.headline, u.bio, u.phone, u.location, u.avatar_url, u.role, u.status, u.last_login_at,
              r.granted_at, g.name AS granted_by_name,
              (SELECT count(*)::int FROM articles a WHERE a.reviewed_by = u.id) AS reviewed
       FROM user_roles r JOIN users u ON u.id = r.user_id LEFT JOIN users g ON g.id = r.granted_by
       WHERE r.role = 'editor' AND u.status <> 'deleted'
       ORDER BY r.granted_at DESC`
    );

  router.get('/admin/editors', superAdmin, async (_req, res) => {
    res.json({ editors: (await listEditors()).map(toEditor) });
  });

  /** Adds an editor. A new address gets an account and a link to choose a password; an existing account keeps its password. */
  router.post('/admin/editors', superAdmin, async (req: AuthedRequest, res) => {
    const body = parse(editorBody, req.body);
    await rateLimit(ctx.db, `editors:${req.authUser!.id}`, 30, 60 * 60);
    const existing = await ctx.db.one<{ id: string; name: string; role: string; status: string; headline: string; bio: string; phone: string; location: string; avatar_url: string | null }>(
      'SELECT id, name, role, status, headline, bio, phone, location, avatar_url FROM users WHERE email = $1',
      [body.email]
    );
    if (existing?.role === 'admin') throw new HttpError(409, 'This person is a super admin and already has full access.');
    if (existing && existing.status !== 'active') throw new HttpError(409, 'This account is suspended or closed. Reinstate it under Users & roles first.');

    let userId: string;
    let newAccount = false;
    if (existing) {
      userId = existing.id;
      // Their own profile wins; the admin's details only fill what is empty.
      await ctx.db.query(
        `UPDATE users SET
           headline = CASE WHEN headline = '' THEN $2 ELSE headline END,
           bio = CASE WHEN bio = '' THEN $3 ELSE bio END,
           phone = CASE WHEN phone = '' THEN $4 ELSE phone END,
           location = CASE WHEN location = '' THEN $5 ELSE location END,
           avatar_url = COALESCE(avatar_url, NULLIF($6, ''))
         WHERE id = $1`,
        [userId, body.headline, body.bio, body.phone, body.location, body.avatarUrl]
      );
    } else {
      if (body.name.length < 2) throw new HttpError(400, 'Enter the editor’s full name.');
      newAccount = true;
      userId = makeId('usr');
      // No one knows this password: the editor chooses their own from the welcome email.
      const unusable = await hashPassword(crypto.randomBytes(32).toString('base64url'));
      await ctx.db.tx(async (q) => {
        await q.query(
          `INSERT INTO users (id, name, email, password_hash, role, status, referral_code, headline, bio, phone, location, avatar_url, terms_accepted_at)
           VALUES ($1, $2, $3, $4, 'reader', 'active', $5, $6, $7, $8, $9, NULLIF($10, ''), NULL)`,
          [userId, body.name, body.email, unusable, generateReferralCode(body.name, userId), body.headline, body.bio, body.phone, body.location, body.avatarUrl]
        );
        await ensureWallet(q, userId);
      });
    }

    const already = await ctx.db.one('SELECT 1 FROM user_roles WHERE user_id = $1 AND role = $2', [userId, 'editor']);
    if (already) throw new HttpError(409, `${existing?.name ?? body.name} is already an editor.`);
    await ctx.db.query('INSERT INTO user_roles (user_id, role, granted_by) VALUES ($1, $2, $3)', [userId, 'editor', req.authUser!.id]);
    await log(req, 'editor.add', userId, { newAccount });
    await sendWelcome(userId, newAccount, req.authUser!.name);

    const row = (await listEditors()).find((e) => e.id === userId)!;
    res.status(201).json({
      editor: toEditor(row),
      message: newAccount
        ? `${row.name} is now an editor. We emailed ${body.email} a link to choose a password; it works for 7 days.`
        : `${row.name} already had an account and is now an editor. We emailed them; they sign in as usual.`,
    });
  });

  /** Sends the welcome email again, with a fresh password link for someone who has never signed in. */
  router.post('/admin/editors/:id/resend', superAdmin, async (req: AuthedRequest, res) => {
    const e = (await listEditors()).find((x) => x.id === String(req.params.id));
    if (!e) throw new HttpError(404, 'Editor not found.');
    await rateLimit(ctx.db, `editor-resend:${e.id}`, 5, 60 * 60);
    await sendWelcome(e.id, !e.last_login_at, req.authUser!.name);
    await log(req, 'editor.resend', e.id);
    res.json({ ok: true, message: `Sent again to ${e.email}.` });
  });

  /** Takes editor access away. The person's own account, stories and wallet are untouched. */
  router.delete('/admin/editors/:id', superAdmin, async (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const removed = await ctx.db.one<{ user_id: string }>("DELETE FROM user_roles WHERE user_id = $1 AND role = 'editor' RETURNING user_id", [id]);
    if (!removed) throw new HttpError(404, 'Editor not found.');
    await log(req, 'editor.remove', id);
    const left = (await ctx.db.query<{ role: string }>('SELECT role FROM user_roles WHERE user_id = $1', [id])).map((r) => r.role);
    const LABEL: Record<string, string> = { finance: 'Finance' };
    await emailUser(ctx, id, (u) => ({ template: 'staff_access', name: u.name, roles: left.filter((r) => LABEL[r]).map((r) => LABEL[r]) }));
    res.json({ ok: true });
  });

  async function sendWelcome(userId: string, newAccount: boolean, invitedBy: string) {
    const link = newAccount
      ? `${ctx.config.appUrl}/reset-password?token=${encodeURIComponent(await issueEmailToken(ctx.db, userId, 'reset_password', INVITE_TTL_MS))}&welcome=editor`
      : `${ctx.config.appUrl}/editorial`;
    await emailUser(ctx, userId, (u) => ({ template: 'editor_invite', name: u.name, newAccount, link, invitedBy }));
  }

  return router;
}
