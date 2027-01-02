import type { NextFunction, Response } from 'express';
import type { Permission, StaffRole } from '../../src/types/mms.ts';
import { type AuthedRequest, requireAuth } from '../auth.ts';
import { HttpError } from '../http.ts';
export { permissionsFor } from '../permissions.ts';

/**
 * Role-based access. Every account has one primary role (reader, creator,
 * publisher or admin, the super admin) and may also hold staff or business roles:
 * editor (stories: the editorial desk and content moderation), finance (money and support) and
 * advertiser. Advertising decisions are for super admins. Actions check permissions, never names.
 */
export const STAFF_ROLES: StaffRole[] = ['editor', 'finance', 'advertiser'];

export function hasPermission(req: AuthedRequest, ...perms: Permission[]): boolean {
  const mine = req.authUser?.permissions ?? [];
  return mine.includes('admin') || perms.some((p) => mine.includes(p));
}

/** Allows the request when the user holds any of the given permissions (super admins hold all). */
export function requirePermission(...perms: Permission[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    requireAuth(req, res, () => {
      if (!hasPermission(req, ...perms)) throw new HttpError(403, 'You do not have permission to do that.');
      next();
    });
  };
}

/** Which permission each admin area needs. Anything not listed is super-admin only. */
const ADMIN_AREAS: Array<[RegExp, Permission[]]> = [
  [/^\/admin\/overview$/, ['moderation', 'finance', 'support']],
  [/^\/admin\/(articles|comments|content-reports|appeals|media)(\/|$)/, ['moderation']],
  // Finance reads campaigns and business accounts for billing; decisions there are for super admins.
  [/^\/admin\/(campaigns|advertisers)(\/|$)/, ['finance']],
  [/^\/admin\/(withdrawals|refund-requests|refunds|reports|exports|payments|ad-accounts|fraud-alerts|campaign-ledger|ad-transactions|ad-refund-requests)(\/|$)/, ['finance']],
  [/^\/admin\/ad-analytics(\/|$)/, ['finance']],
  // Finance sees members and revenue; granting or ending Premium is for super admins (checked on the route).
  [/^\/admin\/premium(\/|$)/, ['finance']],
  [/^\/admin\/support(\/|$)/, ['support']],
];

export function adminAreaGuard(req: AuthedRequest, res: Response, next: NextFunction) {
  requireAuth(req, res, () => {
    // Mounted under /api and /admin, so match on the full path rather than req.path.
    const path = (req.originalUrl.split('?')[0] ?? '').replace(/^\/api(?=\/)/, '');
    const area = ADMIN_AREAS.find(([re]) => re.test(path));
    const needed: Permission[] = area ? area[1] : ['admin'];
    if (!hasPermission(req, ...needed)) {
      throw new HttpError(403, (req.authUser?.permissions ?? []).length ? 'Your staff role does not cover this area.' : 'This area is for MMS PLUS staff.');
    }
    next();
  });
}
