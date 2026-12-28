import crypto from 'node:crypto';
import { hashPassword } from '../auth.ts';
import type { Db } from '../db/index.ts';
import { makeId } from '../http.ts';
import { generateReferralCode } from '../routes/auth.ts';
import { ensureWallet } from './wallet.ts';

/**
 * Super admin accounts named in the ADMIN_EMAILS environment variable (comma separated), so the
 * addresses live in the hosting settings and never in the public repository. Runs on each
 * production build: an existing account is made an active super admin and keeps its password; a
 * missing one is created, with ADMIN_INITIAL_PASSWORD when that is set, otherwise with a random
 * password that its owner replaces through "Forgot password".
 */
export function parseAdminEmails(raw: string | undefined | null): string[] {
  return [
    ...new Set(
      (raw ?? '')
        .split(/[,;\s]+/)
        .map((e) => e.trim().toLowerCase())
        .filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e))
    ),
  ];
}

export async function ensureAdmins(
  db: Db,
  emails: string[],
  opts: { initialPassword?: string | null } = {}
): Promise<{ created: number; promoted: number; unchanged: number }> {
  const result = { created: 0, promoted: 0, unchanged: 0 };
  const initial = opts.initialPassword && opts.initialPassword.length >= 12 ? opts.initialPassword : null;
  for (const email of emails) {
    const existing = await db.one<{ id: string; role: string; status: string; email_verified_at: string | null }>(
      'SELECT id, role, status, email_verified_at FROM users WHERE email = $1',
      [email]
    );
    if (existing) {
      if (existing.role === 'admin' && existing.status === 'active' && existing.email_verified_at) {
        result.unchanged++;
        continue;
      }
      await db.query(
        "UPDATE users SET role = 'admin', status = 'active', email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1",
        [existing.id]
      );
      result.promoted++;
      continue;
    }
    const id = makeId('usr');
    const name = 'MMS PLUS Admin';
    const password = initial ?? crypto.randomBytes(32).toString('base64url');
    await db.tx(async (q) => {
      await q.query(
        `INSERT INTO users (id, name, email, password_hash, role, status, referral_code, email_verified_at, terms_accepted_at)
         VALUES ($1, $2, $3, $4, 'admin', 'active', $5, now(), now())`,
        [id, name, email, await hashPassword(password), generateReferralCode(name, id)]
      );
      await ensureWallet(q, id);
    });
    result.created++;
  }
  return result;
}
