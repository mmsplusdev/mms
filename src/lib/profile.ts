import type { UserProfile } from '../types/mms.ts';

const WRITER_ROLES = ['creator', 'publisher', 'admin'];

export interface ProfileStep {
  id: 'photo' | 'bio' | 'headline' | 'location' | 'phone' | 'expertise';
  label: string;
  done: boolean;
}

/** What a complete profile has. Writers also add a phone number for the editors and the areas they cover. */
export function profileProgress(user: UserProfile) {
  const writer = WRITER_ROLES.includes(user.role);
  const steps: ProfileStep[] = [
    { id: 'photo', label: 'Add a profile photo', done: Boolean(user.avatarUrl) },
    { id: 'bio', label: 'Write a short biography', done: user.bio.trim().length >= 40 },
    { id: 'headline', label: writer ? 'Add a headline, such as your beat or title' : 'Add a headline, such as your job title', done: Boolean(user.headline.trim()) },
    { id: 'location', label: 'Say where you are based', done: Boolean(user.location.trim()) },
  ];
  if (writer) {
    steps.push(
      { id: 'phone', label: 'Add a phone number for the editors', done: Boolean(user.phone.trim()) },
      { id: 'expertise', label: 'Choose the areas you cover', done: user.expertise.length > 0 }
    );
  }
  const done = steps.filter((s) => s.done).length;
  return { steps, done, total: steps.length, percent: Math.round((done / steps.length) * 100), writer };
}

/** "Do this later" on the setup page hides the reminder for a week. */
const laterKey = (userId: string) => `mms_profile_later_${userId}`;
export function snoozeProfileReminder(userId: string) {
  window.localStorage.setItem(laterKey(userId), String(Date.now() + 7 * 24 * 60 * 60 * 1000));
}
export function profileReminderSnoozed(userId: string): boolean {
  return Number(window.localStorage.getItem(laterKey(userId)) ?? 0) > Date.now();
}

/** Where to send someone who has just signed up or signed in for the first time. */
export function profileSetupPath(next: string) {
  return `/account/profile?setup=1&next=${encodeURIComponent(next)}`;
}
