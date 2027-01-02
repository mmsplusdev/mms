import crypto from 'node:crypto';
import { Router, type Response } from 'express';
import { z } from 'zod';
import { normalizeReferralCode, normalizeSignupRole, validateReferralAttribution } from '../../src/lib/walletEngine.ts';
import { COVERAGE_AREAS } from '../../src/lib/coverage.ts';
import type { ProfileLinks, StaffRole, UserProfile, UserRole, UserStatus } from '../../src/types/mms.ts';
import { permissionsFor } from '../permissions.ts';
import { readPrefs } from '../services/notify.ts';
import { bylineOf, PROFILE_LINK_KEYS as SOCIAL_KEYS, readSocialLinks } from '../services/profile.ts';
import {
  type AuthedRequest,
  clearSessionCookie,
  hashPassword,
  requireAuth,
  setSessionCookie,
  signSessionToken,
  verifyPassword,
} from '../auth.ts';
import type { AppContext } from '../context.ts';
import type { Queryable } from '../db/index.ts';
import { isUniqueViolation } from '../db/index.ts';
import { HttpError, clientIp, hashIp, makeId, makeRef, parse, randomToken, sha256 } from '../http.ts';
import { rateLimit, recordFraudSignals } from '../services/guards.ts';
import { emailStaff, emailUser, lagosTime } from '../services/mailer.ts';
import { getSettings } from '../services/settings.ts';
import { reconcileCreditPayments } from '../services/payments.ts';
import { reconcilePremiumPayments } from '../services/premium.ts';
import { ensureWallet, getWalletSummary, grantPromoCredits } from '../services/wallet.ts';

export interface UserRow {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  role: UserRole;
  status: UserStatus;
  bio: string;
  avatar_url: string | null;
  referral_code: string;
  referred_by_user_id: string | null;
  email_verified_at: string | null;
  session_version: number;
  signup_ip_hash: string | null;
  created_at: string;
  notification_prefs?: unknown;
  terms_accepted_at?: string | null;
  pen_name?: string;
  phone?: string;
  headline?: string;
  location?: string;
  website_url?: string | null;
  social_links?: ProfileLinks | null;
  expertise?: string[] | null;
  profile_completed_at?: string | null;
  premium_until?: string | null;
}


export function toUserDto(u: UserRow, staffRoles: StaffRole[] = []): UserProfile {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    status: u.status,
    bio: u.bio,
    avatarUrl: u.avatar_url,
    referralCode: u.referral_code,
    referredByUserId: u.referred_by_user_id,
    emailVerified: Boolean(u.email_verified_at),
    createdAt: u.created_at,
    staffRoles,
    permissions: u.status === 'active' ? permissionsFor(u.role, staffRoles) : [],
    notificationPrefs: readPrefs(u.notification_prefs),
    penName: u.pen_name ?? '',
    phone: u.phone ?? '',
    headline: u.headline ?? '',
    location: u.location ?? '',
    websiteUrl: u.website_url ?? null,
    socialLinks: readSocialLinks(u.social_links),
    expertise: u.expertise ?? [],
    profileCompleted: Boolean(u.profile_completed_at),
    premium: {
      active: Boolean(u.premium_until && new Date(u.premium_until).getTime() > Date.now()),
      until: u.premium_until ? new Date(u.premium_until).toISOString() : null,
    },
  };
}

export async function loadStaffRoles(q: Queryable, userId: string): Promise<StaffRole[]> {
  return (await q.query<{ role: StaffRole }>('SELECT role FROM user_roles WHERE user_id = $1 ORDER BY role', [userId])).map((r) => r.role);
}

/** Readable, unique invite code such as MMS-AMAKA4F2. */
export function generateReferralCode(name: string, seed: string): string {
  const alpha = name.trim().toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5) || 'READER';
  const suffix = crypto.createHash('sha256').update(seed).digest('hex').slice(0, 4).toUpperCase();
  return `MMS-${alpha}${suffix}`;
}

const EMAIL_TOKEN_TTL = { verify_email: 48 * 60 * 60 * 1000, reset_password: 60 * 60 * 1000 };

/** A one-time link token. ttlMs overrides the usual lifetime, as for a new editor's welcome link. */
export async function issueEmailToken(q: Queryable, userId: string, purpose: 'verify_email' | 'reset_password', ttlMs?: number): Promise<string> {
  const token = randomToken();
  // Older unused tokens for the same purpose stop working.
  await q.query('UPDATE email_tokens SET used_at = now() WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL', [userId, purpose]);
  await q.query(
    'INSERT INTO email_tokens (id, user_id, purpose, token_hash, expires_at) VALUES ($1, $2, $3, $4, $5)',
    [makeId('tok'), userId, purpose, sha256(token), new Date(Date.now() + (ttlMs ?? EMAIL_TOKEN_TTL[purpose])).toISOString()]
  );
  return token;
}

async function consumeEmailToken(q: Queryable, token: string, purpose: 'verify_email' | 'reset_password'): Promise<string> {
  const row = await q.one<{ id: string; user_id: string }>(
    `UPDATE email_tokens SET used_at = now()
     WHERE token_hash = $1 AND purpose = $2 AND used_at IS NULL AND expires_at > now()
     RETURNING id, user_id`,
    [sha256(token), purpose]
  );
  if (!row) throw new HttpError(400, 'This link is invalid or has expired. Request a new one.');
  return row.user_id;
}

export async function sendVerificationEmail(ctx: AppContext, user: { id: string; name: string; email: string; role?: UserRole }) {
  const token = await issueEmailToken(ctx.db, user.id, 'verify_email');
  await ctx.email.send(user.email, {
    template: 'verify_email',
    name: user.name,
    role: user.role,
    link: `${ctx.config.appUrl}/verify-email?token=${encodeURIComponent(token)}`,
  });
}

const password = z.string().min(8, 'Password must be at least 8 characters.').max(200);
const email = z.string().trim().toLowerCase().pipe(z.email('Please enter a valid email address.'));

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Please enter your full name (at least 2 characters).').max(120),
  email,
  password,
  role: z.string().optional(),
  referralCode: z.string().max(40).optional(),
  acceptTerms: z
    .boolean({ error: 'Please accept the Terms of Use and Privacy Notice to create an account.' })
    .refine((v) => v === true, 'Please accept the Terms of Use and Privacy Notice to create an account.'),
  productNews: z.boolean().optional(),
});

const loginSchema = z.object({ email, password: z.string().min(1, 'Password is required.').max(200) });

export function createAuthRouter(ctx: AppContext): Router {
  const router = Router();
  const secure = ctx.config.appUrl.startsWith('https://');

  const startSession = async (res: Response, user: UserRow) => {
    setSessionCookie(res, signSessionToken(user.id, user.session_version, ctx.config.sessionSecret), secure);
    await ctx.db.query('UPDATE users SET last_login_at = now() WHERE id = $1', [user.id]);
    return { user: toUserDto(user, await loadStaffRoles(ctx.db, user.id)), wallet: await getWalletSummary(ctx.db, user.id) };
  };

  router.post('/register', async (req, res) => {
    const ipHash = hashIp(clientIp(req), ctx.config.ipHashSalt);
    await rateLimit(ctx.db, `register:${ipHash}`, 5, 60 * 60);
    const body = parse(registerSchema, req.body);
    const role = normalizeSignupRole(body.role);
    const userId = makeId('usr');

    const refCode = body.referralCode?.trim() ? normalizeReferralCode(body.referralCode) : '';
    let referrer: { id: string; name: string; email: string; referral_code: string; signup_ip_hash: string | null } | undefined;
    if (refCode) {
      referrer = await ctx.db.one(
        "SELECT id, name, email, referral_code, signup_ip_hash FROM users WHERE referral_code = $1 AND status = 'active'",
        [refCode]
      );
      const check = validateReferralAttribution({
        referrerUserId: referrer?.id ?? null,
        referrerEmail: referrer?.email ?? null,
        newUserId: userId,
        newUserEmail: body.email,
      });
      if (!check.valid) throw new HttpError(400, check.reason ?? 'Invalid referral code.');
    }

    const passHash = await hashPassword(body.password);
    let user: UserRow;
    let fraudFlags = 0;
    try {
      user = await ctx.db.tx(async (q) => {
        const settings = await getSettings(q);
        const row = (await q.one<UserRow>(
          `INSERT INTO users (id, name, email, password_hash, role, referral_code, referred_by_user_id, signup_ip_hash,
             terms_accepted_at, notification_prefs)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now(), $9) RETURNING *`,
          [userId, body.name, body.email, passHash, role, generateReferralCode(body.name, userId), referrer?.id ?? null, ipHash,
            JSON.stringify({ productNews: Boolean(body.productNews) })]
        ))!;
        await ensureWallet(q, userId);
        if (referrer) {
          const welcome = settings.referredWelcomeCredits;
          await q.query(
            `INSERT INTO referrals (id, referral_ref, referrer_user_id, referred_user_id, referral_code, referred_bonus_credits, status)
             VALUES ($1, $2, $3, $4, $5, $6, 'pending_purchase')`,
            [makeId('ref'), makeRef('MMS-REF'), referrer.id, userId, referrer.referral_code, welcome]
          );
          if (welcome > 0) {
            await grantPromoCredits(q, userId, welcome, `Referral welcome bonus via ${referrer.name} (${referrer.referral_code})`, {
              reference: makeRef('MMS-REFL'),
            });
          }
          fraudFlags = await recordFraudSignals(q, userId, referrer.referral_code, {
            referralFromSameNetwork: Boolean(referrer.signup_ip_hash && referrer.signup_ip_hash === ipHash),
          });
        }
        return row;
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw new HttpError(409, 'An account with this email already exists. Try signing in.');
      throw err;
    }

    await sendVerificationEmail(ctx, user);
    if (role === 'creator' || role === 'publisher') {
      await emailStaff(ctx, 'moderation', {
        kind: 'new_writer',
        title: `New ${role}: ${user.name}`,
        summary: `${user.name} just joined MMS PLUS as a ${role}. Their first stories will come through the review queue.`,
        details: [
          ['Name', user.name],
          ['Account type', role],
        ],
        link: '/admin?tab=users',
      });
    }
    if (fraudFlags > 0) {
      await emailStaff(ctx, 'finance', {
        kind: 'fraud',
        title: 'Referral sign-up flagged',
        summary: `a new account that used a referral code tripped ${fraudFlags} fraud check${fraudFlags === 1 ? '' : 's'}.`,
        details: [['New account', user.name], ['Referral code', refCode]],
        link: '/admin?tab=fraud',
      });
    }
    res.status(201).json(await startSession(res, user));
  });

  router.post('/login', async (req, res) => {
    const body = parse(loginSchema, req.body);
    const ipHash = hashIp(clientIp(req), ctx.config.ipHashSalt);
    await rateLimit(ctx.db, `login-ip:${ipHash}`, 20, 15 * 60);
    await rateLimit(ctx.db, `login-email:${body.email}`, 8, 15 * 60);

    const user = await ctx.db.one<UserRow>('SELECT * FROM users WHERE email = $1', [body.email]);
    // Hash even when the user is missing, so response time does not reveal which emails exist.
    const ok = user ? await verifyPassword(body.password, user.password_hash) : (await hashPassword(body.password), false);
    if (!user || !ok) throw new HttpError(401, 'Incorrect email or password.');
    if (user.status === 'suspended') {
      throw new HttpError(403, 'This account has been suspended. Contact MMS PLUS support.', { suspended: true });
    }
    res.json(await startSession(res, user));
  });

  router.post('/logout', async (req: AuthedRequest, res) => {
    clearSessionCookie(res, secure);
    res.json({ ok: true });
  });

  /** Signs out every device by invalidating all existing session cookies. */
  router.post('/logout-all', requireAuth, async (req: AuthedRequest, res) => {
    await ctx.db.query('UPDATE users SET session_version = session_version + 1 WHERE id = $1', [req.authUser!.id]);
    clearSessionCookie(res, secure);
    res.json({ ok: true });
  });

  router.get('/me', async (req: AuthedRequest, res) => {
    if (!req.authUser) {
      res.json({ user: null, wallet: null });
      return;
    }
    // A Premium payment nobody confirmed yet (bank transfer, closed tab): ask Paystack again, briefly,
    // so someone who paid is upgraded on their next visit without anyone stepping in.
    // The same for reading credits, so a buyer sees them as soon as they come back.
    const recheck = Promise.all([
      reconcilePremiumPayments(ctx, { userId: req.authUser.id, limit: 2 }).catch(() => undefined),
      reconcileCreditPayments(ctx, { userId: req.authUser.id, limit: 2 }).catch(() => undefined),
    ]);
    ctx.background(recheck);
    await Promise.race([recheck, new Promise((resolve) => setTimeout(resolve, 2500))]);
    const user = (await ctx.db.one<UserRow>('SELECT * FROM users WHERE id = $1', [req.authUser.id]))!;
    res.json({ user: toUserDto(user, await loadStaffRoles(ctx.db, user.id)), wallet: await getWalletSummary(ctx.db, user.id) });
  });

  router.post('/verify-email', async (req, res) => {
    const { token } = parse(z.object({ token: z.string().min(10).max(200) }), req.body);
    const userId = await consumeEmailToken(ctx.db, token, 'verify_email');
    // Only the first confirmation sends the welcome email.
    const firstTime = await ctx.db.run('UPDATE users SET email_verified_at = now() WHERE id = $1 AND email_verified_at IS NULL', [userId]);
    if (firstTime) await emailUser(ctx, userId, (u) => ({ template: 'welcome', name: u.name, role: u.role as UserRole }));
    res.json({ ok: true });
  });

  router.post('/resend-verification', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.authUser!;
    if (user.emailVerified) {
      res.json({ ok: true, alreadyVerified: true });
      return;
    }
    await rateLimit(ctx.db, `verify-resend:${user.id}`, 3, 60 * 60);
    await sendVerificationEmail(ctx, user);
    res.json({ ok: true });
  });

  router.post('/forgot-password', async (req, res) => {
    const { email: addr } = parse(z.object({ email }), req.body);
    const ipHash = hashIp(clientIp(req), ctx.config.ipHashSalt);
    await rateLimit(ctx.db, `forgot-ip:${ipHash}`, 10, 60 * 60);
    await rateLimit(ctx.db, `forgot-email:${addr}`, 3, 60 * 60);
    const user = await ctx.db.one<UserRow>("SELECT * FROM users WHERE email = $1 AND status = 'active'", [addr]);
    if (user) {
      const token = await issueEmailToken(ctx.db, user.id, 'reset_password');
      await ctx.email.send(user.email, {
        template: 'reset_password',
        name: user.name,
        link: `${ctx.config.appUrl}/reset-password?token=${encodeURIComponent(token)}`,
      });
    }
    // Same answer whether or not the account exists.
    res.json({ ok: true, message: 'If an account uses that email, a reset link is on its way.' });
  });

  router.post('/reset-password', async (req, res) => {
    const body = parse(z.object({ token: z.string().min(10).max(200), password }), req.body);
    const passHash = await hashPassword(body.password);
    const userId = await ctx.db.tx(async (q) => {
      const userId = await consumeEmailToken(q, body.token, 'reset_password');
      // Changing the password signs out every existing session; proving inbox access verifies the email.
      await q.query(
        `UPDATE users SET password_hash = $1, session_version = session_version + 1,
           email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $2`,
        [passHash, userId]
      );
      return userId;
    });
    await emailUser(ctx, userId, (u) => ({ template: 'password_changed', name: u.name, when: lagosTime(), method: 'reset' }));
    clearSessionCookie(res, secure);
    res.json({ ok: true, message: 'Password updated. Please sign in with your new password.' });
  });

  router.post('/change-password', requireAuth, async (req: AuthedRequest, res) => {
    const body = parse(z.object({ currentPassword: z.string().min(1), newPassword: password }), req.body);
    const user = (await ctx.db.one<UserRow>('SELECT * FROM users WHERE id = $1', [req.authUser!.id]))!;
    if (!(await verifyPassword(body.currentPassword, user.password_hash))) {
      throw new HttpError(400, 'Your current password is not correct.');
    }
    const updated = (await ctx.db.one<UserRow>(
      'UPDATE users SET password_hash = $1, session_version = session_version + 1 WHERE id = $2 RETURNING *',
      [await hashPassword(body.newPassword), user.id]
    ))!;
    await emailUser(ctx, user.id, (u) => ({ template: 'password_changed', name: u.name, when: lagosTime(), method: 'change' }));
    // Keep this device signed in with a fresh session; others are signed out.
    res.json(await startSession(res, updated));
  });

  const httpsUrl = z.union([z.url({ protocol: /^https$/, message: 'Use a full https:// link.' }).max(300), z.literal('')]);
  router.patch('/profile', requireAuth, async (req: AuthedRequest, res) => {
    const body = parse(
      z.object({
        name: z.string().trim().min(2, 'Your name must be at least 2 characters.').max(120).optional(),
        penName: z.string().trim().max(80).optional(),
        bio: z.string().trim().max(600).optional(),
        avatarUrl: z.union([z.url().max(500), z.literal(''), z.null()]).optional(),
        headline: z.string().trim().max(120).optional(),
        location: z.string().trim().max(80).optional(),
        phone: z
          .string()
          .trim()
          .max(24)
          .refine((v) => v === '' || /^\+?[0-9][0-9 ()-]{6,22}$/.test(v), 'Enter a phone number with digits only, for example +234 803 123 4567.')
          .optional(),
        websiteUrl: httpsUrl.optional(),
        socialLinks: z.object(Object.fromEntries(SOCIAL_KEYS.map((k) => [k, httpsUrl.optional()]))).optional(),
        expertise: z
          .array(z.string().refine((t) => COVERAGE_AREAS.some((a) => a.tag === t), 'Choose areas from the list.'))
          .max(5, 'Pick up to 5 areas.')
          .optional(),
        /** Sent by the "complete your profile" step: marks the profile as done. */
        complete: z.boolean().optional(),
      }),
      req.body
    );
    const me = req.authUser!;
    const before = (await ctx.db.one<UserRow>('SELECT * FROM users WHERE id = $1', [me.id]))!;
    const socialLinks =
      body.socialLinks !== undefined
        ? Object.fromEntries(Object.entries(body.socialLinks).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1] !== ''))
        : undefined;
    const user = (await ctx.db.one<UserRow>(
      `UPDATE users SET name = COALESCE($1, name), bio = COALESCE($2, bio),
         avatar_url = CASE WHEN $3::boolean THEN NULLIF($4, '') ELSE avatar_url END,
         pen_name = COALESCE($6, pen_name), headline = COALESCE($7, headline), location = COALESCE($8, location),
         phone = COALESCE($9, phone),
         website_url = CASE WHEN $10::boolean THEN NULLIF($11, '') ELSE website_url END,
         social_links = COALESCE($12::jsonb, social_links), expertise = COALESCE($13::text[], expertise),
         profile_completed_at = CASE WHEN $14::boolean THEN COALESCE(profile_completed_at, now()) ELSE profile_completed_at END
       WHERE id = $5 RETURNING *`,
      [
        body.name ?? null,
        body.bio ?? null,
        body.avatarUrl !== undefined,
        body.avatarUrl ?? '',
        me.id,
        body.penName ?? null,
        body.headline ?? null,
        body.location ?? null,
        body.phone ?? null,
        body.websiteUrl !== undefined,
        body.websiteUrl ?? '',
        socialLinks ? JSON.stringify(socialLinks) : null,
        body.expertise ?? null,
        body.complete === true,
      ]
    ))!;
    if (bylineOf(user) !== bylineOf(before)) {
      // Keep the denormalised byline on the author's articles in step.
      await ctx.db.query('UPDATE articles SET author_name = $1 WHERE author_id = $2', [bylineOf(user), user.id]);
    }
    res.json({ user: toUserDto(user, await loadStaffRoles(ctx.db, user.id)) });
  });

  router.post('/start-creating', requireAuth, async (req: AuthedRequest, res) => {
    const { role } = parse(z.object({ role: z.enum(['creator', 'publisher']).default('creator') }), req.body ?? {});
    const me = req.authUser!;
    if (me.status !== 'active') throw new HttpError(403, 'Your account is not active, so it cannot publish. Contact support to restore it.');
    await rateLimit(ctx.db, `start-creating:${me.id}`, 10, 60 * 60);
    let user = (await ctx.db.one<UserRow>('SELECT * FROM users WHERE id = $1', [me.id]))!;
    if (user.role === 'reader') {
      user = (await ctx.db.one<UserRow>("UPDATE users SET role = $1 WHERE id = $2 AND role = 'reader' RETURNING *", [role, me.id])) ?? user;
      await emailStaff(ctx, 'moderation', {
        kind: 'new_writer',
        title: `New ${role}: ${user.name}`,
        summary: `${user.name} switched their reader account to a ${role} account. Their first stories will come through the review queue.`,
        details: [
          ['Name', user.name],
          ['Account type', role],
        ],
        link: '/admin?tab=users',
      });
    }
    res.json({ user: toUserDto(user, await loadStaffRoles(ctx.db, user.id)), wallet: await getWalletSummary(ctx.db, user.id) });
  });

  return router;
}
