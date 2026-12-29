import type { ProfileLinks } from '../../src/types/mms.ts';

/** The name printed on stories: the pen name if one is set, otherwise the full name. */
export const bylineOf = (u: { name: string; pen_name?: string | null }) => u.pen_name?.trim() || u.name;

export const PROFILE_LINK_KEYS = ['x', 'linkedin', 'facebook', 'instagram', 'youtube'] as const;

/** A writer's stored links, keeping only https:// ones. */
export function readSocialLinks(raw: unknown): ProfileLinks {
  const out: ProfileLinks = {};
  if (raw && typeof raw === 'object') {
    for (const k of PROFILE_LINK_KEYS) {
      const v = (raw as Record<string, unknown>)[k];
      if (typeof v === 'string' && /^https:\/\//.test(v)) out[k] = v;
    }
  }
  return out;
}
