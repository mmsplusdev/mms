import type { Permission, UserRole } from '../src/types/mms.ts';

/** Permissions from the primary role plus any staff roles. Super admins hold every permission. */
export function permissionsFor(role: UserRole, extra: readonly string[]): Permission[] {
  if (role === 'admin') return ['admin', 'moderation', 'finance', 'support'];
  const p = new Set<Permission>();
  // Editors work on stories only: submissions (preview, edit, approve, reject) and content moderation.
  if (extra.includes('editor')) p.add('moderation');
  if (extra.includes('finance')) {
    p.add('finance');
    p.add('support');
  }
  return [...p];
}
