import crypto from 'node:crypto';
import { promisify } from 'node:util';
import type { NextFunction, Request, Response } from 'express';
import type { Permission, StaffRole, UserRole, UserStatus } from '../src/types/mms.ts';
import { permissionsFor } from './permissions.ts';
import type { AppContext } from './context.ts';
import { HttpError } from './http.ts';

const scrypt = promisify(crypto.scrypt) as (pw: string, salt: string, keylen: number) => Promise<Buffer>;

export const SESSION_COOKIE = 'mms_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await scrypt(password, salt, 64);
  return `${salt}:${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = await scrypt(password, salt, 64);
  const key = Buffer.from(keyHex, 'hex');
  return derived.length === key.length && crypto.timingSafeEqual(derived, key);
}

interface SessionPayload {
  userId: string;
  /** Matches users.session_version; bumping it signs the user out everywhere. */
  v: number;
  exp: number;
}

export function signSessionToken(userId: string, sessionVersion: number, secret: string): string {
  const payload: SessionPayload = { userId, v: sessionVersion, exp: Date.now() + SESSION_TTL_MS };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string, secret: string): SessionPayload | null {
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;
  const expected = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (typeof payload.userId !== 'string' || typeof payload.v !== 'number' || typeof payload.exp !== 'number') {
      return null;
    }
    return Date.now() > payload.exp ? null : payload;
  } catch {
    return null;
  }
}

export function readCookie(req: Request, name: string): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export function setSessionCookie(res: Response, token: string, secure: boolean) {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL_MS,
  });
}

export function clearSessionCookie(res: Response, secure: boolean) {
  res.clearCookie(SESSION_COOKIE, { httpOnly: true, secure, sameSite: 'lax', path: '/' });
}

export interface AuthUser {
  id: string;
  name: string;
  /** The name printed on stories: the pen name if one is set, otherwise the full name. */
  byline: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  emailVerified: boolean;
  sessionVersion: number;
  staffRoles: StaffRole[];
  permissions: Permission[];
  /** Premium (verified badge and AI Editor) is active. */
  premium: boolean;
}

export interface AuthedRequest extends Request {
  authUser?: AuthUser;
}

/** Loads the signed-in user from the session cookie, if any. Never rejects by itself. */
export function attachUser(ctx: AppContext) {
  return async (req: AuthedRequest, _res: Response, next: NextFunction) => {
    const token = readCookie(req, SESSION_COOKIE);
    if (token) {
      const payload = verifySessionToken(token, ctx.config.sessionSecret);
      if (payload) {
        const row = await ctx.db.one<{
          id: string;
          name: string;
          pen_name: string;
          email: string;
          role: UserRole;
          status: UserStatus;
          email_verified_at: string | null;
          session_version: number;
          staff_roles: StaffRole[];
          premium: boolean;
        }>(
          `SELECT id, name, pen_name, email, role, status, email_verified_at, session_version, COALESCE(premium_until > now(), false) AS premium,
             ARRAY(SELECT r.role FROM user_roles r WHERE r.user_id = users.id ORDER BY r.role) AS staff_roles
           FROM users WHERE id = $1`,
          [payload.userId]
        );
        if (row && row.session_version === payload.v && row.status !== 'deleted') {
          req.authUser = {
            id: row.id,
            name: row.name,
            byline: row.pen_name?.trim() || row.name,
            email: row.email,
            role: row.role,
            status: row.status,
            emailVerified: Boolean(row.email_verified_at),
            sessionVersion: row.session_version,
            staffRoles: row.staff_roles ?? [],
            // Suspended accounts keep no staff powers.
            permissions: row.status === 'active' ? permissionsFor(row.role, row.staff_roles ?? []) : [],
            premium: Boolean(row.premium),
          };
        }
      }
    }
    next();
  };
}

export function requireAuth(req: AuthedRequest, _res: Response, next: NextFunction) {
  if (!req.authUser) {
    throw new HttpError(401, 'Please sign in to continue.');
  }
  if (req.authUser.status !== 'active') {
    throw new HttpError(403, 'Your account is suspended. Contact MMS PLUS support.', { suspended: true });
  }
  next();
}

export function requireRole(...roles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    requireAuth(req, res, () => {
      if (!roles.includes(req.authUser!.role)) {
        throw new HttpError(403, `This area is for ${roles.join(' or ')} accounts.`);
      }
      next();
    });
  };
}

export function requireVerifiedEmail(req: AuthedRequest, _res: Response, next: NextFunction) {
  if (!req.authUser?.emailVerified) {
    throw new HttpError(403, 'Please verify your email address first. Check your inbox or resend the link.', {
      emailUnverified: true,
    });
  }
  next();
}

/**
 * Blocks cross-site form posts: state-changing requests must be JSON and,
 * when the browser sends an Origin header, it must be our own site.
 */
export function csrfGuard(ctx: AppContext) {
  const allowed = new Set([new URL(ctx.config.appUrl).origin]);
  return (req: Request, _res: Response, next: NextFunction) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.headers.origin;
    if (origin) {
      const host = req.headers['x-forwarded-host'] ?? req.headers.host;
      const proto = String(req.headers['x-forwarded-proto'] ?? req.protocol).split(',')[0];
      const sameHost = host ? `${proto}://${String(host).split(',')[0]}` : null;
      if (!allowed.has(origin) && origin !== sameHost) {
        throw new HttpError(403, 'Cross-site request blocked.');
      }
    }
    const type = req.headers['content-type'] ?? '';
    const hasBody = Number(req.headers['content-length'] ?? 0) > 0 || req.headers['transfer-encoding'];
    if (hasBody && !String(type).includes('application/json')) {
      throw new HttpError(415, 'Requests must be sent as JSON.');
    }
    next();
  };
}
