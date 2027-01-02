import type { EmailTemplate, EmailTemplateId } from './templates.ts';

/** One entry per email, with realistic sample data for the admin preview gallery and test sends. */
export interface CatalogEntry {
  id: EmailTemplateId;
  label: string;
  audience: 'Everyone' | 'Readers' | 'Writers' | 'Advertisers' | 'Premium members' | 'Staff';
  when: string;
  sample: EmailTemplate;
}

const NAME = 'Amaka Nwosu';
const STORY = 'Inside the Lekki Deep Sea Corridor: Can Nigeria Reclaim West African Transhipment?';

export const EMAIL_CATALOG: CatalogEntry[] = [
  { id: 'verify_email', label: 'Confirm your email', audience: 'Everyone', when: 'Right after sign-up, and when the reader asks for a new link.', sample: { template: 'verify_email', name: NAME, link: '/verify-email?token=sample', role: 'reader' } },
  { id: 'welcome', label: 'Welcome', audience: 'Everyone', when: 'When the email address is confirmed. Writers get a studio version.', sample: { template: 'welcome', name: NAME, role: 'reader' } },
  { id: 'reset_password', label: 'Reset password', audience: 'Everyone', when: 'When someone uses “Forgot password”.', sample: { template: 'reset_password', name: NAME, link: '/reset-password?token=sample' } },
  { id: 'password_changed', label: 'Password changed', audience: 'Everyone', when: 'After a password reset or change.', sample: { template: 'password_changed', name: NAME, when: '28 December 2026, 11:42 WAT', method: 'change' } },
  { id: 'account_status', label: 'Account suspended or restored', audience: 'Everyone', when: 'When an admin suspends or restores the account.', sample: { template: 'account_status', name: NAME, status: 'suspended' } },
  { id: 'role_changed', label: 'Account type changed', audience: 'Everyone', when: 'When an admin makes the account a creator, publisher or reader.', sample: { template: 'role_changed', name: NAME, role: 'creator' } },
  {
    id: 'editor_invite',
    label: 'Editor welcome',
    audience: 'Staff',
    when: 'When a super admin adds a human editor. New accounts get a link to choose a password.',
    sample: { template: 'editor_invite', name: NAME, newAccount: true, link: 'https://www.mmsplus.online/reset-password?token=sample&welcome=editor', invitedBy: 'MMS PLUS Admin' },
  },
  { id: 'staff_access', label: 'Staff access', audience: 'Staff', when: 'When a super admin grants or removes staff roles.', sample: { template: 'staff_access', name: NAME, roles: ['editor', 'finance'] } },
  { id: 'privacy_request', label: 'Account deletion', audience: 'Everyone', when: 'When a deletion request is received, completed or declined.', sample: { template: 'privacy_request', name: NAME, status: 'received' } },
  {
    id: 'purchase_receipt',
    label: 'Credit purchase receipt',
    audience: 'Readers',
    when: 'When a credit purchase is confirmed by Paystack.',
    sample: { template: 'purchase_receipt', name: NAME, packageName: 'Professional', credits: 550, bonusCredits: 50, amount: '₦5,000', reference: 'MMS-TX-8F3K2Q', link: '/wallet', balance: 612, date: '28 December 2026' },
  },
  { id: 'unlock_receipt', label: 'Unlock receipt', audience: 'Readers', when: 'Each time a reader unlocks a story (optional).', sample: { template: 'unlock_receipt', name: NAME, title: STORY, link: '/articles/lekki-deep-sea-corridor', credits: 30, balance: 582, author: 'Chidi Okafor', reference: 'MMS-RD-41CZ' } },
  { id: 'wallet_alert', label: 'Low or empty wallet', audience: 'Readers', when: 'When the balance drops below the reminder level or reaches zero (optional).', sample: { template: 'wallet_alert', name: NAME, kind: 'low', balance: 12 } },
  { id: 'bonus_expiring', label: 'Bonus credits expiring', audience: 'Readers', when: 'A few days before bonus credits expire (optional).', sample: { template: 'bonus_expiring', name: NAME, credits: 40, expiresOn: '4 January 2027' } },
  { id: 'bonus_credits', label: 'Bonus credits added', audience: 'Readers', when: 'When an admin grants bonus credits.', sample: { template: 'bonus_credits', name: NAME, credits: 50, reason: 'Thank you for being one of our first readers', expiresOn: '31 March 2027' } },
  { id: 'credits_received', label: 'Credits from a friend', audience: 'Readers', when: 'When another reader sends credits from their wallet.', sample: { template: 'credits_received', name: NAME, fromName: 'Tunde Bakare', credits: 60, note: 'Read the Lekki port story, it is worth it.', reference: 'MMS-TRF-7QK2PX', balance: 672 } },
  { id: 'referral_reward', label: 'Referral reward', audience: 'Readers', when: 'When someone you invited makes their first purchase.', sample: { template: 'referral_reward', name: NAME, friendName: 'Tunde Bakare', credits: 20 } },
  { id: 'refund_requested', label: 'Refund request received', audience: 'Readers', when: 'When a reader asks for credits back.', sample: { template: 'refund_requested', name: NAME, title: STORY, credits: 30 } },
  { id: 'refund_resolved', label: 'Refund decision', audience: 'Readers', when: 'When an editor approves or declines a refund.', sample: { template: 'refund_resolved', name: NAME, title: STORY, approved: true, credits: 30, note: 'The PDF attached to this report was incomplete. Sorry about that.' } },
  {
    id: 'followed_story',
    label: 'New story from a writer you follow',
    audience: 'Readers',
    when: 'When a writer the reader follows publishes (optional).',
    sample: {
      template: 'followed_story',
      name: NAME,
      writer: 'Chidi Okafor',
      title: STORY,
      excerpt: 'Lekki’s deep-water berths can take the largest vessels calling West Africa. Whether they win back transhipment from Lomé depends on three things the port does not control.',
      category: 'Research/business intelligence',
      link: '/articles/lekki-deep-sea-corridor',
      price: '30 credits',
    },
  },
  { id: 'report_update', label: 'Report outcome', audience: 'Everyone', when: 'When editors resolve a content report the reader filed.', sample: { template: 'report_update', name: NAME, title: STORY, outcome: 'actioned', note: 'We removed the misleading chart and asked the writer to correct the figures.' } },
  { id: 'support_received', label: 'Support ticket received', audience: 'Everyone', when: 'When a support ticket is opened.', sample: { template: 'support_received', name: NAME, subject: 'Credits not showing after transfer', reference: 'TCK-2F91', link: '/support' } },
  { id: 'support_reply', label: 'Support reply', audience: 'Everyone', when: 'When the support team replies.', sample: { template: 'support_reply', name: NAME, subject: 'Credits not showing after transfer', message: 'Thanks for your patience. Your bank confirmed the transfer this morning and 550 credits are now in your wallet.', link: '/support' } },
  { id: 'story_submitted', label: 'Story submitted', audience: 'Writers', when: 'When a writer submits a story for review.', sample: { template: 'story_submitted', name: 'Chidi Okafor', title: STORY, link: '/studio' } },
  {
    id: 'article_approved',
    label: 'Story published',
    audience: 'Writers',
    when: 'When an editor approves a story.',
    sample: {
      template: 'article_approved',
      name: 'Chidi Okafor',
      title: STORY,
      link: '/articles/lekki-deep-sea-corridor',
      category: 'Research/business intelligence',
      excerpt: 'Lekki’s deep-water berths can take the largest vessels calling West Africa. Whether they win back transhipment depends on three things the port does not control.',
      price: '30 credits',
    },
  },
  { id: 'article_declined', label: 'Submission rejected', audience: 'Writers', when: 'When editors decide not to publish a story.', sample: { template: 'article_declined', name: 'Chidi Okafor', title: STORY, note: 'This topic was covered in depth last week, and the piece does not add new reporting.', link: '/studio' } },
  { id: 'article_rejected', label: 'Revision required', audience: 'Writers', when: 'When an editor sends a story back for changes.', sample: { template: 'article_rejected', name: 'Chidi Okafor', title: STORY, note: 'Strong piece. Please add the source for the 2025 throughput figures and tighten the opening two paragraphs.', link: '/studio' } },
  { id: 'story_taken_down', label: 'Story taken down', audience: 'Writers', when: 'When editors take a published story down.', sample: { template: 'story_taken_down', name: 'Chidi Okafor', title: STORY, reason: 'The story reproduces a paywalled report without permission.', link: '/studio' } },
  { id: 'story_reinstated', label: 'Story reinstated', audience: 'Writers', when: 'When a taken-down story is put back.', sample: { template: 'story_reinstated', name: 'Chidi Okafor', title: STORY, link: '/articles/lekki-deep-sea-corridor' } },
  { id: 'appeal_received', label: 'Appeal received', audience: 'Everyone', when: 'When someone appeals a decision.', sample: { template: 'appeal_received', name: 'Chidi Okafor', targetTitle: STORY } },
  { id: 'appeal_resolved', label: 'Appeal decision', audience: 'Everyone', when: 'When an appeal is decided.', sample: { template: 'appeal_resolved', name: 'Chidi Okafor', targetTitle: STORY, upheld: false, note: 'The writer showed written permission from the report’s publisher. The story is back online.' } },
  { id: 'new_follower', label: 'New follower', audience: 'Writers', when: 'When a reader follows the writer (optional).', sample: { template: 'new_follower', name: 'Chidi Okafor', followerName: 'Amaka Nwosu', total: 128 } },
  { id: 'new_comment', label: 'New comment', audience: 'Writers', when: 'When a reader comments on the writer’s story (optional).', sample: { template: 'new_comment', name: 'Chidi Okafor', title: STORY, commenter: 'Tunde Bakare', excerpt: 'The point about rail links to Ibadan is spot on. Without them Lekki stays a gateway for Lagos only.', link: '/articles/lekki-deep-sea-corridor#comments' } },
  { id: 'withdrawal_requested', label: 'Payout requested', audience: 'Writers', when: 'When a writer asks to withdraw earnings.', sample: { template: 'withdrawal_requested', name: 'Chidi Okafor', amount: '₦48,600', bank: 'GTBank ••••4821', payoutDay: 'Thursday, 31 Dec', reference: 'MMS-WD-7Q2M' } },
  { id: 'withdrawal_paid', label: 'Payout sent', audience: 'Writers', when: 'When a payout is sent to the writer’s bank.', sample: { template: 'withdrawal_paid', name: 'Chidi Okafor', amount: '₦48,600', reference: 'MMS-WD-7Q2M', bank: 'GTBank ••••4821' } },
  { id: 'withdrawal_failed', label: 'Payout failed', audience: 'Writers', when: 'When a payout can’t be completed.', sample: { template: 'withdrawal_failed', name: 'Chidi Okafor', amount: '₦48,600', reference: 'MMS-WD-7Q2M', reason: 'The bank rejected the account number.' } },
  { id: 'ad_topup_receipt', label: 'Ad balance receipt', audience: 'Advertisers', when: 'When an ad account top-up is confirmed.', sample: { template: 'ad_topup_receipt', name: 'Atlantic Maritime Group', accountName: 'Atlantic Maritime Group', amount: '₦150,000', reference: 'MMS-AD-3KD9', balance: '₦212,500' } },
  { id: 'ad_account_credit', label: 'Ad balance refund or adjustment', audience: 'Advertisers', when: 'When finance refunds or adjusts an ad balance.', sample: { template: 'ad_account_credit', name: 'Atlantic Maritime Group', accountName: 'Atlantic Maritime Group', amount: '₦25,000', kind: 'refund', note: 'Refund for invalid clicks found on 12 December.' } },
  { id: 'ad_account_invite', label: 'Added to an ad account', audience: 'Advertisers', when: 'When someone adds a teammate to an ad account.', sample: { template: 'ad_account_invite', name: NAME, accountName: 'Atlantic Maritime Group', inviter: 'Tunde Bakare' } },
  { id: 'advertiser_verification', label: 'Advertiser verification', audience: 'Advertisers', when: 'When the ad team verifies or rejects an advertiser.', sample: { template: 'advertiser_verification', name: 'Atlantic Maritime Group', accountName: 'Atlantic Maritime Group', approved: true } },
  { id: 'campaign_submitted', label: 'Campaign submitted', audience: 'Advertisers', when: 'When a campaign is submitted for review.', sample: { template: 'campaign_submitted', name: 'Atlantic Maritime Group', campaign: 'Q1 bonded warehouse launch', link: '/ads' } },
  { id: 'campaign_decision', label: 'Campaign approved or rejected', audience: 'Advertisers', when: 'When the ad team reviews a campaign.', sample: { template: 'campaign_decision', name: 'Atlantic Maritime Group', campaign: 'Q1 bonded warehouse launch', approved: true, link: '/ads' } },
  { id: 'ad_refund_request', label: 'Ad refund request', audience: 'Advertisers', when: 'When an advertiser asks for unused balance back, and if finance declines it.', sample: { template: 'ad_refund_request', name: 'Tolu Bakare', accountName: 'Atlantic Maritime Group', amount: '₦45,000', reference: 'MMS-ARF-7Q2K', status: 'received' } },
  { id: 'ad_low_balance', label: 'Low ad balance', audience: 'Advertisers', when: 'When an ad balance drops below the alert amount the advertiser set (optional).', sample: { template: 'ad_low_balance', name: 'Tolu Bakare', accountName: 'Atlantic Maritime Group', balance: '₦3,200', threshold: '₦5,000', live: 2 } },
  { id: 'premium_receipt', label: 'Premium receipt', audience: 'Premium members', when: 'When a Premium payment is confirmed, or staff add complimentary months.', sample: { template: 'premium_receipt', name: 'Chidi Okafor', months: 6, amount: '₦12,000', reference: 'MMS-PRM-4H8D', until: '29 June 2027', date: '29 December 2026' } },
  { id: 'premium_reminder', label: 'Premium ending', audience: 'Premium members', when: 'Five days before Premium ends, and when it has ended.', sample: { template: 'premium_reminder', name: 'Chidi Okafor', kind: 'expiring', until: '3 January 2027' } },
  { id: 'campaign_budget', label: 'Campaign budget and end', audience: 'Advertisers', when: 'When the budget is nearly used, used up, or the campaign ends (optional).', sample: { template: 'campaign_budget', name: 'Atlantic Maritime Group', campaign: 'Q1 bonded warehouse launch', kind: 'ended', spent: '₦150,000', budget: '₦150,000', impressions: 61240, clicks: 1388, link: '/ads' } },
  {
    id: 'staff_alert',
    label: 'Staff alerts',
    audience: 'Staff',
    when: 'New stories to review, reports, appeals, support tickets, refunds, payouts, campaigns, advertisers, fraud and privacy requests.',
    sample: { template: 'staff_alert', name: 'Ngozi', kind: 'review', title: 'New story to review', summary: 'Chidi Okafor submitted a story for review.', details: [['Story', STORY], ['Writer', 'Chidi Okafor'], ['Section', 'Research & intelligence']], link: '/editorial' },
  },
];
