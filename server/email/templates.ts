import { CATEGORY_THEMES } from '../../src/lib/categoryTheme.ts';
import type { ArticleCategory, UserRole } from '../../src/types/mms.ts';
import type { EmailCategory } from './categories.ts';
import type { Block, EmailSpec } from './layout.ts';
import { CREATOR_SHARE_PCT } from '../../src/lib/walletEngine.ts';

/**
 * Every email MMS PLUS sends. Links may be absolute or site paths ("/wallet"); the layout
 * resolves paths against APP_URL. Money values arrive already formatted ("₦5,000").
 */
export type StaffAlertKind =
  | 'review'
  | 'report'
  | 'appeal'
  | 'support'
  | 'refund'
  | 'withdrawal'
  | 'campaign'
  | 'advertiser'
  | 'fraud'
  | 'privacy'
  | 'payout_run'
  | 'new_writer';

export type EmailTemplate =
  // Sign-in and account
  | { template: 'verify_email'; name: string; link: string; role?: UserRole }
  | { template: 'welcome'; name: string; role: UserRole }
  | { template: 'reset_password'; name: string; link: string }
  | { template: 'password_changed'; name: string; when: string; method: 'reset' | 'change' }
  | { template: 'account_status'; name: string; status: 'suspended' | 'active' }
  | { template: 'role_changed'; name: string; role: 'reader' | 'creator' | 'publisher' }
  | { template: 'staff_access'; name: string; roles: string[] }
  | { template: 'editor_invite'; name: string; newAccount: boolean; link: string; invitedBy: string }
  | { template: 'privacy_request'; name: string; status: 'received' | 'completed' | 'declined'; note?: string | null }
  // Readers: wallet and receipts
  | {
      template: 'purchase_receipt';
      name: string;
      packageName: string;
      credits: number;
      amount: string;
      reference: string;
      link: string;
      bonusCredits?: number;
      balance?: number;
      date?: string;
    }
  | { template: 'unlock_receipt'; name: string; title: string; link: string; credits: number; balance: number; author: string; reference?: string }
  | { template: 'wallet_alert'; name: string; kind: 'low' | 'empty'; balance: number }
  | { template: 'bonus_expiring'; name: string; credits: number; expiresOn: string }
  | { template: 'bonus_credits'; name: string; credits: number; reason: string; expiresOn?: string | null }
  | { template: 'credits_received'; name: string; fromName: string; credits: number; note?: string | null; reference: string; balance: number }
  | { template: 'referral_reward'; name: string; friendName: string; credits: number }
  | { template: 'refund_requested'; name: string; title: string; credits: number }
  | { template: 'refund_resolved'; name: string; title: string; approved: boolean; credits: number; note: string | null }
  | {
      template: 'followed_story';
      name: string;
      writer: string;
      title: string;
      excerpt: string;
      category: ArticleCategory;
      link: string;
      coverUrl?: string | null;
      price: string;
    }
  | { template: 'report_update'; name: string; title: string; outcome: 'actioned' | 'dismissed'; note?: string | null }
  | { template: 'support_received'; name: string; subject: string; reference: string; link: string }
  | { template: 'support_reply'; name: string; subject: string; message: string; link: string; resolved?: boolean }
  // Writers and publishers
  | { template: 'story_submitted'; name: string; title: string; link: string }
  | {
      template: 'article_approved';
      name: string;
      title: string;
      link: string;
      category?: ArticleCategory;
      excerpt?: string;
      coverUrl?: string | null;
      price?: string;
    }
  | { template: 'article_rejected'; name: string; title: string; note: string; link: string }
  | { template: 'article_declined'; name: string; title: string; note: string; link: string }
  | { template: 'story_taken_down'; name: string; title: string; reason: string; link: string }
  | { template: 'story_reinstated'; name: string; title: string; link: string }
  | { template: 'appeal_received'; name: string; targetTitle: string }
  | { template: 'appeal_resolved'; name: string; targetTitle: string; upheld: boolean; note: string }
  | { template: 'new_follower'; name: string; followerName: string; total: number }
  | { template: 'new_comment'; name: string; title: string; commenter: string; excerpt: string; link: string }
  | { template: 'withdrawal_requested'; name: string; amount: string; bank: string; payoutDay: string; reference?: string }
  | { template: 'withdrawal_paid'; name: string; amount: string; reference: string; bank: string }
  | { template: 'withdrawal_failed'; name: string; amount: string; reference: string; reason: string }
  // Advertisers
  | { template: 'ad_topup_receipt'; name: string; accountName: string; amount: string; reference: string; balance?: string; date?: string; promotion?: boolean }
  | { template: 'ad_account_credit'; name: string; accountName: string; amount: string; kind: 'refund' | 'adjustment'; note: string }
  | { template: 'ad_account_invite'; name: string; accountName: string; inviter: string; role?: 'manager' | 'viewer' }
  | {
      template: 'advertiser_verification';
      name: string;
      accountName: string;
      approved: boolean;
      suspended?: boolean;
      note?: string | null;
      /** What to fix, in plain words, when verification did not go through. */
      reasons?: string[];
      reinstated?: boolean;
    }
  | { template: 'campaign_submitted'; name: string; campaign: string; link: string }
  | { template: 'campaign_decision'; name: string; campaign: string; approved: boolean; note?: string | null; link: string }
  | {
      template: 'campaign_budget';
      name: string;
      campaign: string;
      kind: 'near' | 'exhausted' | 'ended';
      spent: string;
      budget: string;
      impressions?: number;
      clicks?: number;
      /** Budget that went back on the balance when the campaign closed. */
      returned?: string | null;
      link: string;
    }
  | { template: 'ad_refund_request'; name: string; accountName: string; amount: string; reference: string; status: 'received' | 'declined'; note?: string | null }
  | { template: 'ad_low_balance'; name: string; accountName: string; balance: string; threshold: string; live: number }
  // Premium
  | { template: 'premium_receipt'; name: string; months: number; amount: string; reference: string; until: string; date?: string; complimentary?: boolean }
  | { template: 'premium_reminder'; name: string; kind: 'expiring' | 'expired'; until: string }
  // Staff
  | {
      template: 'staff_alert';
      name: string;
      kind: StaffAlertKind;
      title: string;
      summary: string;
      details: Array<[string, string]>;
      link: string;
    };

export type EmailTemplateId = EmailTemplate['template'];

const first = (name: string) => name.trim().split(/\s+/)[0] || 'there';
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-NG')} ${n === 1 ? one : many}`;
const categoryColor = (c?: ArticleCategory) => (c ? (CATEGORY_THEMES[c]?.bar.match(/#[0-9A-Fa-f]{6}/)?.[0] ?? '#B08A2E') : '#B08A2E');
const categoryLabel = (c?: ArticleCategory) => (c ? (CATEGORY_THEMES[c]?.short ?? c) : undefined);

const WRITER_ROLES: UserRole[] = ['creator', 'publisher'];

function spec(category: EmailCategory, s: Omit<EmailSpec, 'category'>): EmailSpec {
  return { category, ...s };
}

const STAFF: Record<StaffAlertKind, { icon: string; eyebrow: string; action: string }> = {
  review: { icon: 'clipboard-list', eyebrow: 'Review queue', action: 'Open the review queue' },
  report: { icon: 'flag', eyebrow: 'Content report', action: 'Review the report' },
  appeal: { icon: 'scale', eyebrow: 'New appeal', action: 'Review the appeal' },
  support: { icon: 'life-buoy', eyebrow: 'Support desk', action: 'Open the ticket' },
  refund: { icon: 'undo-2', eyebrow: 'Refund request', action: 'Review the refund' },
  withdrawal: { icon: 'hand-coins', eyebrow: 'Payout request', action: 'Open payouts' },
  campaign: { icon: 'megaphone', eyebrow: 'Campaign review', action: 'Review the campaign' },
  advertiser: { icon: 'briefcase-business', eyebrow: 'Advertiser verification', action: 'Review the advertiser' },
  fraud: { icon: 'shield-alert', eyebrow: 'Fraud alert', action: 'Investigate' },
  privacy: { icon: 'trash-2', eyebrow: 'Privacy request', action: 'Open privacy requests' },
  payout_run: { icon: 'chart', eyebrow: 'Thursday payouts', action: 'Open payouts' },
  new_writer: { icon: 'pen-line', eyebrow: 'New writer', action: 'View the account' },
};

/** Builds the content of an email; the layout adds the logo, footer and unsubscribe links. */
export function buildEmail(m: EmailTemplate): EmailSpec {
  switch (m.template) {
    case 'verify_email': {
      const writer = m.role && WRITER_ROLES.includes(m.role);
      return spec('security', {
        subject: 'Confirm your email to finish joining MMS PLUS',
        preheader: 'One click and your account is ready. The link works for 48 hours.',
        icon: 'mail-check',
        eyebrow: 'Confirm your email',
        title: `Welcome aboard, ${first(m.name)}`,
        intro: writer
          ? 'You are one step away from publishing on MMS PLUS, where value meets reward and professionals converge for a shared value. Confirm your email address to open your creator studio.'
          : 'You are one step away from compelling stories, trusted journalism and fresh perspectives from Nigeria and Africa. Confirm your email address to finish setting up your account.',
        blocks: [
          { type: 'button', label: 'Confirm my email', href: m.link },
          { type: 'link', href: m.link },
          {
            type: 'steps',
            items: writer
              ? [
                  { title: 'Set up your studio', text: 'Add a short bio and the topics you cover so readers know why to follow you.' },
                  { title: 'Write your first story', text: 'Use the editor to draft, add images, video or a PDF report, and set the story free or premium.' },
                  { title: 'Get paid every Thursday', text: `**${CREATOR_SHARE_PCT}%** of every paid read goes to you, paid straight to your Nigerian bank account.` },
                ]
              : [
                  { title: 'Read a free preview of any story', text: 'Every story opens with a preview, so you know what you are paying for.' },
                  { title: 'Top up once, unlock what you need', text: 'Credits never expire. No subscription and no auto-renewal.' },
                  { title: 'Follow the writers you trust', text: 'Get their new reports in your inbox the moment they are published.' },
                ],
          },
          { type: 'small', text: 'Didn’t sign up for MMS PLUS? You can safely ignore this email; no account is created until the address is confirmed.' },
        ],
      });
    }

    case 'welcome': {
      const writer = WRITER_ROLES.includes(m.role);
      return spec('account', {
        subject: writer ? 'Your MMS PLUS studio is open' : 'You’re in. Welcome to MMS PLUS',
        preheader: writer ? `Write, publish and earn ${CREATOR_SHARE_PCT}% of every paid read.` : 'Here is how to get the most from MMS PLUS.',
        icon: 'party-popper',
        eyebrow: writer ? 'Your studio is ready' : 'Welcome to MMS PLUS',
        title: writer ? `Let’s get your first story out, ${first(m.name)}` : `Welcome to MMS PLUS, ${first(m.name)}`,
        intro: writer
          ? 'Your email is confirmed and your creator studio is open. MMS PLUS serves a strategic readership comprising decision-makers, policymakers, professionals, technocrats, industry leaders, investors and other influential stakeholders who shape policies, drive economic activities and influence national development. Its readership cuts across the public and private sectors.'
          : 'Your email is confirmed. MMS PLUS brings you news, investigations, research and expert opinion from writers across Nigeria and Africa, and you only pay for the stories you open.',
        blocks: writer
          ? [
              {
                type: 'stats',
                items: [
                  { label: 'Your share', value: `${CREATOR_SHARE_PCT}%` },
                  { label: 'Payouts', value: 'Thursday' },
                  { label: 'Formats', value: '4' },
                ],
              },
              {
                type: 'steps',
                items: [
                  { title: 'Draft in the studio', text: 'Articles, photo stories, video and research reports with a PDF, all from one editor.' },
                  { title: 'Submit for review', text: 'An editor checks every story before it goes live, usually within one working day.' },
                  { title: 'Share and earn', text: 'Readers unlock your story with credits; your earnings show in the studio as they come in.' },
                ],
              },
              { type: 'buttons', items: [{ label: 'Write your first story', href: '/studio/articles/new' }, { label: 'Open the studio', href: '/studio', secondary: true }] },
              { type: 'callout', tone: 'info', title: 'Add your bank details early', text: 'Payouts go out every Thursday once your balance passes the minimum. Add your account in the studio so nothing holds up your first payment.' },
            ]
          : [
              {
                type: 'list',
                items: [
                  '**Research & intelligence**: data-led analysis of markets, routes, rates and regulation.',
                  '**Special reports**: in-depth dossiers on the issues shaping Nigeria and Africa.',
                  '**Opinion**: arguments from operators, economists and policy voices.',
                  '**Conference papers**: proceedings and papers from industry events.',
                ],
              },
              { type: 'buttons', items: [{ label: 'Start reading', href: '/' }, { label: 'Top up credits', href: '/wallet', secondary: true }] },
              { type: 'callout', tone: 'success', title: 'Invite colleagues, earn credits', text: 'Share your invite link from the Refer & earn page. When a colleague makes their first purchase, you both get bonus credits.' },
            ],
      });
    }

    case 'reset_password':
      return spec('security', {
        subject: 'Reset your MMS PLUS password',
        preheader: 'Use this link within the next hour to choose a new password.',
        icon: 'key-round',
        eyebrow: 'Password reset',
        title: 'Choose a new password',
        intro: `Hi ${first(m.name)}, someone asked to reset the password for your MMS PLUS account. If it was you, use the button below. The link works for **1 hour** and only once.`,
        blocks: [
          { type: 'button', label: 'Choose a new password', href: m.link },
          { type: 'link', href: m.link },
          { type: 'callout', tone: 'warning', title: 'Wasn’t you?', text: 'Ignore this email and your password stays the same. Nobody can change it without this link.' },
        ],
      });

    case 'password_changed':
      return spec('security', {
        subject: 'Your MMS PLUS password was changed',
        preheader: 'A quick security note about your account.',
        icon: 'shield-check',
        eyebrow: 'Security notice',
        title: 'Your password was changed',
        intro: `Hi ${first(m.name)}, the password for your MMS PLUS account was ${m.method === 'reset' ? 'reset using an emailed link' : 'changed from your account settings'} on **${m.when}**. Other devices have been signed out.`,
        blocks: [
          { type: 'callout', tone: 'danger', title: 'Didn’t do this?', text: 'Reset your password straight away and contact support so we can secure your wallet and earnings.' },
          { type: 'buttons', items: [{ label: 'Reset my password', href: '/forgot-password' }, { label: 'Contact support', href: '/support', secondary: true }] },
        ],
      });

    case 'account_status':
      return m.status === 'suspended'
        ? spec('security', {
            subject: 'Your MMS PLUS account has been suspended',
            preheader: 'You can’t sign in for now. Here is what happens next.',
            icon: 'lock-keyhole',
            eyebrow: 'Account suspended',
            title: 'Your account is on hold',
            intro: `Hi ${first(m.name)}, our team has suspended your MMS PLUS account, usually because of a policy or security concern. You have been signed out and can’t sign in until the suspension is lifted.`,
            blocks: [
              { type: 'p', text: 'Your wallet balance and earnings are kept safe while we review the account.' },
              { type: 'p', text: 'If you think this is a mistake, reply through our support page and tell us what happened. A member of the team will look into it.' },
              { type: 'button', label: 'Contact support', href: '/support' },
            ],
          })
        : spec('security', {
            subject: 'Your MMS PLUS account is active again',
            preheader: 'Welcome back. You can sign in now.',
            icon: 'user-check',
            eyebrow: 'Account restored',
            title: 'Welcome back',
            intro: `Hi ${first(m.name)}, the suspension on your MMS PLUS account has been lifted. You can sign in again, and your wallet, library and earnings are exactly as you left them.`,
            blocks: [{ type: 'button', label: 'Sign in', href: '/' }],
          });

    case 'role_changed': {
      const writer = m.role !== 'reader';
      return spec('account', {
        subject: writer ? `You can now publish on MMS PLUS as a ${m.role}` : 'Your MMS PLUS account type has changed',
        preheader: writer ? 'Your creator studio is open.' : 'Your account is now a reader account.',
        icon: writer ? 'pen-line' : 'user-check',
        eyebrow: 'Account updated',
        title: writer ? 'Your studio is open' : 'You’re now a reader',
        intro: writer
          ? `Hi ${first(m.name)}, our team has made your account a **${m.role}** account. You can write and submit stories, and earn ${CREATOR_SHARE_PCT}% of every paid read.`
          : `Hi ${first(m.name)}, your account is now a reader account. Stories you published stay in our records, and any earnings due to you are still paid out.`,
        blocks: writer ? [{ type: 'button', label: 'Open the studio', href: '/studio' }] : [{ type: 'button', label: 'Browse stories', href: '/' }],
      });
    }

    case 'editor_invite':
      return spec('account', {
        subject: 'You’re now an editor at MMS PLUS',
        preheader: m.newAccount ? 'Choose a password to open the editorial desk.' : 'Sign in to open the editorial desk.',
        icon: 'badge-check',
        eyebrow: 'Editorial desk',
        title: 'Welcome to the editorial team',
        intro: `Hi ${first(m.name)}, ${m.invitedBy} has added you as an editor at MMS PLUS. You will review the stories writers submit: read them in full, edit them, and approve, send back or reject them.`,
        blocks: m.newAccount
          ? [
              { type: 'button', label: 'Choose your password', href: m.link },
              { type: 'small', text: 'This link works for 7 days and only once. After that, use “Forgot password” on the sign-in page with this email address.' },
            ]
          : [
              { type: 'button', label: 'Open the editorial desk', href: m.link },
              { type: 'small', text: 'Sign in with your usual email and password. New submissions also arrive by email; you can switch those alerts off under Email preferences.' },
            ],
      });

    case 'staff_access':
      return spec('account', {
        subject: m.roles.length ? 'You’ve been given staff access on MMS PLUS' : 'Your MMS PLUS staff access was removed',
        preheader: m.roles.length ? `Roles: ${m.roles.join(', ')}.` : 'You no longer have access to the staff desk.',
        icon: m.roles.length ? 'badge-check' : 'user-check',
        eyebrow: 'Staff access',
        title: m.roles.length ? 'Welcome to the team' : 'Staff access removed',
        intro: m.roles.length
          ? `Hi ${first(m.name)}, a super admin has given you the following staff roles: **${m.roles.join(', ')}**. Sign in again to see the staff desk.`
          : `Hi ${first(m.name)}, your staff roles on MMS PLUS have been removed. Your personal account is unchanged.`,
        blocks: m.roles.length
          ? [
              { type: 'button', label: 'Open the staff desk', href: '/admin' },
              { type: 'small', text: 'You will get email alerts for the queues you work on. You can switch them off under Email preferences.' },
            ]
          : [],
      });

    case 'privacy_request':
      return m.status === 'received'
        ? spec('security', {
            subject: 'We received your account deletion request',
            preheader: 'Our team will review it. You can cancel any time before then.',
            icon: 'trash-2',
            eyebrow: 'Privacy request',
            title: 'We’ve received your request',
            intro: `Hi ${first(m.name)}, we have received your request to delete your MMS PLUS account and personal data. An admin will review it and confirm by email, within 30 days at most.`,
            blocks: [
              { type: 'callout', tone: 'warning', title: 'Before it goes through', text: 'Unused credits can’t be recovered after deletion, and any earnings due must be paid out first. Records we must keep for tax and payments are retained in anonymised form.' },
              { type: 'button', label: 'Cancel the request', href: '/account#privacy', secondary: true },
            ],
          })
        : m.status === 'completed'
          ? spec('security', {
              subject: 'Your MMS PLUS account has been deleted',
              preheader: 'Your personal data has been removed.',
              icon: 'trash-2',
              eyebrow: 'Privacy request',
              title: 'Your account has been deleted',
              intro: `Hi ${first(m.name)}, as you asked, your MMS PLUS account has been closed and your personal data removed. This is the last email you will get from us.`,
              blocks: [{ type: 'p', text: 'Thank you for reading with us. You are always welcome back.' }],
            })
          : spec('security', {
              subject: 'About your account deletion request',
              preheader: 'We could not complete your request yet.',
              icon: 'circle-x',
              eyebrow: 'Privacy request',
              title: 'We couldn’t delete your account yet',
              intro: `Hi ${first(m.name)}, we were not able to complete your account deletion request.`,
              blocks: [
                ...(m.note ? ([{ type: 'quote', text: m.note, by: 'MMS PLUS privacy team' }] as Block[]) : []),
                { type: 'button', label: 'Contact support', href: '/support' },
              ],
            });

    case 'purchase_receipt': {
      const bonus = m.bonusCredits ?? 0;
      const rows: Array<[string, string]> = [
        ['Package', m.packageName],
        ['Credits', plural(m.credits - bonus, 'credit')],
      ];
      if (bonus) rows.push(['Bonus credits', `+${plural(bonus, 'credit')}`]);
      if (m.date) rows.push(['Date', m.date]);
      rows.push(['Reference', m.reference]);
      if (m.balance !== undefined) rows.push(['New wallet balance', plural(m.balance, 'credit')]);
      return spec('transactional', {
        subject: `Receipt: ${plural(m.credits, 'credit')} added to your wallet`,
        preheader: `${m.amount} paid. Reference ${m.reference}.`,
        icon: 'receipt',
        eyebrow: 'Payment receipt',
        title: `${plural(m.credits, 'credit')} are in your wallet`,
        intro: `Thank you, ${first(m.name)}. Your payment went through and your credits are ready to use. Credits never expire.`,
        blocks: [
          { type: 'details', title: 'Receipt', rows, total: ['Amount paid', m.amount] },
          { type: 'buttons', items: [{ label: 'Find something to read', href: '/' }, { label: 'View wallet', href: m.link, secondary: true }] },
          { type: 'small', text: 'Unlocked a story that wasn’t what you expected? You can ask for your credits back from the story page within the refund window.' },
        ],
      });
    }

    case 'unlock_receipt':
      return spec('unlocks', {
        subject: `Unlocked: ${m.title}`,
        preheader: `${plural(m.credits, 'credit')} used. ${plural(m.balance, 'credit')} left.`,
        icon: 'book-open-check',
        eyebrow: 'Story unlocked',
        title: 'It’s yours to read',
        intro: `Hi ${first(m.name)}, you unlocked a story by **${m.author}**. It stays in your library, so you can come back to it any time.`,
        blocks: [
          { type: 'story', title: m.title, href: m.link, meta: `By ${m.author}`, cta: 'Continue reading' },
          {
            type: 'details',
            rows: [
              ['Credits used', plural(m.credits, 'credit')],
              ['Balance left', plural(m.balance, 'credit')],
              ...(m.reference ? ([['Reference', m.reference]] as Array<[string, string]>) : []),
            ],
          },
          { type: 'small', text: 'Not what you expected? Ask for a refund from the story page and an editor will review it.' },
        ],
      });

    case 'wallet_alert':
      return m.kind === 'empty'
        ? spec('wallet', {
            subject: 'You’re out of MMS PLUS credits',
            preheader: 'Top up to keep reading premium stories.',
            icon: 'coins',
            eyebrow: 'Wallet',
            title: 'Your wallet is empty',
            intro: `Hi ${first(m.name)}, you’ve used all your credits. Free stories and previews are still open to you; top up to unlock the next premium report.`,
            blocks: [{ type: 'button', label: 'Top up credits', href: '/wallet' }],
          })
        : spec('wallet', {
            subject: `Only ${plural(m.balance, 'credit')} left in your wallet`,
            preheader: 'A quick top-up keeps premium stories one click away.',
            icon: 'coins',
            eyebrow: 'Wallet',
            title: 'Your credits are running low',
            intro: `Hi ${first(m.name)}, you have **${plural(m.balance, 'credit')}** left. Top up now so your next special report is one click away.`,
            blocks: [{ type: 'button', label: 'Top up credits', href: '/wallet' }],
          });

    case 'bonus_expiring':
      return spec('wallet', {
        subject: `${plural(m.credits, 'bonus credit')} expire on ${m.expiresOn}`,
        preheader: 'Use them before they go. Purchased credits never expire.',
        icon: 'hourglass',
        eyebrow: 'Bonus credits',
        title: 'Your bonus credits expire soon',
        intro: `Hi ${first(m.name)}, **${plural(m.credits, 'bonus credit')}** in your wallet expire on **${m.expiresOn}**. They are spent automatically after your purchased credits, so the easiest way to use them is to unlock a story or two.`,
        blocks: [{ type: 'button', label: 'Find something to read', href: '/' }],
      });

    case 'bonus_credits':
      return spec('transactional', {
        subject: `A gift: ${plural(m.credits, 'bonus credit')} from MMS PLUS`,
        preheader: m.reason,
        icon: 'gift',
        eyebrow: 'Bonus credits',
        title: `${plural(m.credits, 'credit')} on us`,
        intro: `Hi ${first(m.name)}, we’ve added **${plural(m.credits, 'bonus credit')}** to your wallet.`,
        blocks: [
          { type: 'details', rows: [['Reason', m.reason], ['Bonus credits', `+${plural(m.credits, 'credit')}`], ...(m.expiresOn ? ([['Use by', m.expiresOn]] as Array<[string, string]>) : [])] },
          { type: 'button', label: 'Spend them on a story', href: '/' },
        ],
      });

    case 'credits_received':
      return spec('transactional', {
        subject: `${m.fromName} sent you ${plural(m.credits, 'credit')}`,
        preheader: `They are in your MMS PLUS wallet, ready to unlock stories.`,
        icon: 'gift',
        eyebrow: 'Credits received',
        title: `${plural(m.credits, 'credit')} from ${m.fromName}`,
        intro: `Hi ${first(m.name)}, **${m.fromName}** sent you **${plural(m.credits, 'reading credit')}**. They are in your wallet now and never expire.`,
        blocks: [
          ...(m.note ? ([{ type: 'quote', text: m.note, by: m.fromName }] as Block[]) : []),
          { type: 'details', rows: [['Credits', `+${plural(m.credits, 'credit')}`], ['New wallet balance', plural(m.balance, 'credit')], ['Reference', m.reference]] },
          { type: 'buttons', items: [{ label: 'Find something to read', href: '/' }, { label: 'View wallet', href: '/wallet', secondary: true }] },
        ],
      });

    case 'referral_reward':
      return spec('transactional', {
        subject: `${m.friendName} joined, and you earned ${plural(m.credits, 'credit')}`,
        preheader: 'Your referral reward is in your wallet.',
        icon: 'gift',
        eyebrow: 'Refer & earn',
        title: 'Your invite paid off',
        intro: `Great news, ${first(m.name)}. **${m.friendName}** made their first purchase on MMS PLUS, so **${plural(m.credits, 'bonus credit')}** have been added to your wallet as a thank-you.`,
        blocks: [
          { type: 'p', text: 'Know more people who should be reading MMS PLUS? Every colleague who joins with your link and tops up earns you another reward.' },
          { type: 'buttons', items: [{ label: 'Invite more colleagues', href: '/referrals' }, { label: 'View wallet', href: '/wallet', secondary: true }] },
        ],
      });

    case 'refund_requested':
      return spec('account', {
        subject: `Refund request received: ${m.title}`,
        preheader: 'An editor will review it, usually within one working day.',
        icon: 'undo-2',
        eyebrow: 'Refund request',
        title: 'We’re looking into it',
        intro: `Hi ${first(m.name)}, we received your request to get **${plural(m.credits, 'credit')}** back for “${m.title}”. An editor will review it and email you the decision, usually within one working day.`,
        blocks: [{ type: 'button', label: 'View wallet', href: '/wallet', secondary: true }],
      });

    case 'refund_resolved':
      return spec('transactional', {
        subject: m.approved ? `Refund approved: ${m.title}` : `Refund request declined: ${m.title}`,
        preheader: m.approved ? `${plural(m.credits, 'credit')} are back in your wallet.` : 'Here is what our editor decided.',
        icon: m.approved ? 'undo-2' : 'circle-x',
        eyebrow: 'Refund decision',
        title: m.approved ? 'Your credits are back' : 'Your refund request was declined',
        intro: m.approved
          ? `Hi ${first(m.name)}, your refund request for “${m.title}” was approved and **${plural(m.credits, 'credit')}** are back in your wallet.`
          : `Hi ${first(m.name)}, an editor reviewed your refund request for “${m.title}” and decided not to refund it. The story stays in your library.`,
        blocks: [
          ...(m.note ? ([{ type: 'quote', text: m.note, by: 'MMS PLUS editorial team' }] as Block[]) : []),
          { type: 'button', label: m.approved ? 'View wallet' : 'Contact support', href: m.approved ? '/wallet' : '/support', secondary: !m.approved },
        ],
      });

    case 'followed_story':
      return spec('following', {
        subject: `New from ${m.writer}: ${m.title}`,
        preheader: m.excerpt.slice(0, 120),
        icon: 'bell',
        eyebrow: 'From a writer you follow',
        title: `${m.writer} just published`,
        intro: `Hi ${first(m.name)}, there’s a new story from a writer you follow. Read the free preview, then unlock it if it’s for you.`,
        blocks: [
          {
            type: 'story',
            title: m.title,
            href: m.link,
            category: categoryLabel(m.category),
            color: categoryColor(m.category),
            excerpt: m.excerpt,
            coverUrl: m.coverUrl,
            meta: `By ${m.writer} · ${m.price}`,
            cta: 'Read the preview',
          },
          { type: 'share', url: m.link, text: m.title, heading: 'Know someone who needs this?' },
        ],
      });

    case 'report_update':
      return spec('account', {
        subject: `Update on your report: ${m.title}`,
        preheader: m.outcome === 'actioned' ? 'Thank you. We took action.' : 'We reviewed it and left the content up.',
        icon: 'flag',
        eyebrow: 'Your report',
        title: m.outcome === 'actioned' ? 'Thanks. We’ve taken action' : 'We reviewed your report',
        intro:
          m.outcome === 'actioned'
            ? `Hi ${first(m.name)}, thank you for reporting “${m.title}”. Our editors reviewed it and took action. Reports like yours keep MMS PLUS trustworthy.`
            : `Hi ${first(m.name)}, thank you for reporting “${m.title}”. Our editors reviewed it carefully and found that it doesn’t break our guidelines, so it stays up.`,
        blocks: m.note ? [{ type: 'quote', text: m.note, by: 'MMS PLUS editorial team' }] : [],
      });

    case 'support_received':
      return spec('account', {
        subject: `We got your message: ${m.subject}`,
        preheader: `Ticket ${m.reference}. We reply within one working day.`,
        icon: 'life-buoy',
        eyebrow: 'Help & support',
        title: 'We’re on it',
        intro: `Hi ${first(m.name)}, thanks for getting in touch. Your ticket is open and a member of our team will reply within one working day.`,
        blocks: [
          { type: 'details', rows: [['Subject', m.subject], ['Ticket', m.reference]] },
          { type: 'button', label: 'View your ticket', href: m.link, secondary: true },
        ],
      });

    case 'support_reply':
      return spec('account', {
        subject: `Re: ${m.subject}`,
        preheader: m.message.slice(0, 120),
        icon: 'message-square',
        eyebrow: 'Help & support',
        title: m.resolved ? 'Your ticket is resolved' : 'We replied to your ticket',
        intro: `Hi ${first(m.name)}, our support team replied to “${m.subject}”.`,
        blocks: [
          { type: 'quote', text: m.message, by: 'MMS PLUS support' },
          { type: 'button', label: m.resolved ? 'View the ticket' : 'Reply', href: m.link },
        ],
      });

    case 'story_submitted':
      return spec('account', {
        subject: `Submitted for review: ${m.title}`,
        preheader: 'An editor will review it, usually within one working day.',
        icon: 'pen-line',
        eyebrow: 'Submitted',
        title: 'Your story is with our editors',
        intro: `Nice work, ${first(m.name)}. “${m.title}” is in the review queue. An editor will check it, usually within one working day, and we’ll email you as soon as it’s live or if it needs changes.`,
        blocks: [
          {
            type: 'list',
            items: [
              'Editors check facts that can be verified, sources, formatting and pricing.',
              'You can keep editing while it waits; your latest version is what gets reviewed.',
              'Once approved, followers are notified and the story appears on the front page.',
            ],
          },
          { type: 'button', label: 'View in studio', href: m.link, secondary: true },
        ],
      });

    case 'article_approved':
      return spec('account', {
        subject: `You’re live: ${m.title}`,
        preheader: 'Your story is published. Share it to get your first readers.',
        icon: 'sparkles',
        eyebrow: 'Published',
        title: 'Your story is live',
        intro: `Congratulations, ${first(m.name)}. An editor approved “${m.title}” and it’s now on MMS PLUS. Your followers have been told. The first hours matter most, so share it with your network.`,
        blocks: [
          {
            type: 'story',
            title: m.title,
            href: m.link,
            category: categoryLabel(m.category),
            color: categoryColor(m.category),
            excerpt: m.excerpt,
            coverUrl: m.coverUrl,
            meta: m.price ? `${m.price} to unlock` : undefined,
            cta: 'See it on MMS PLUS',
          },
          { type: 'share', url: m.link, text: `I just published “${m.title}” on MMS PLUS` },
          { type: 'button', label: 'Track reads in your studio', href: '/studio', secondary: true },
        ],
      });

    case 'article_rejected':
      return spec('account', {
        subject: `Revision required: ${m.title}`,
        preheader: 'Your editor left a note. Make the changes and resubmit.',
        icon: 'triangle-alert',
        eyebrow: 'Revision required',
        title: 'Almost there',
        intro: `Hi ${first(m.name)}, an editor reviewed “${m.title}” and asked for a few changes before it can be published.`,
        blocks: [
          { type: 'quote', text: m.note, by: 'Your MMS PLUS editor' },
          { type: 'p', text: 'Make the changes in the studio and submit it again. It goes back to the front of the queue.' },
          { type: 'button', label: 'Edit the story', href: m.link },
        ],
      });

    case 'article_declined':
      return spec('account', {
        subject: `Not accepted: ${m.title}`,
        preheader: 'The editors decided not to publish this story. You can appeal.',
        icon: 'triangle-alert',
        eyebrow: 'Submission not accepted',
        title: 'We won’t be publishing this story',
        intro: `Hi ${first(m.name)}, thank you for sending “${m.title}” to MMS PLUS. Our editors reviewed it and decided not to publish it.`,
        blocks: [
          { type: 'quote', text: m.note, by: 'MMS PLUS editorial team' },
          { type: 'callout', tone: 'info', title: 'Think we got it wrong?', text: 'You can appeal from your studio. A different editor reviews every appeal. Your other stories are not affected.' },
          { type: 'button', label: 'Open my studio', href: m.link },
        ],
      });

    case 'story_taken_down':
      return spec('account', {
        subject: `Taken down: ${m.title}`,
        preheader: 'Your story is no longer visible. You can appeal.',
        icon: 'triangle-alert',
        eyebrow: 'Story taken down',
        title: 'Your story has been taken down',
        intro: `Hi ${first(m.name)}, our editors removed “${m.title}” from MMS PLUS. Readers who already unlocked it can no longer open it.`,
        blocks: [
          { type: 'quote', text: m.reason, by: 'MMS PLUS editorial team' },
          { type: 'callout', tone: 'info', title: 'Think we got it wrong?', text: 'You can appeal from your studio. A different editor reviews every appeal.' },
          { type: 'button', label: 'Appeal this decision', href: m.link },
        ],
      });

    case 'story_reinstated':
      return spec('account', {
        subject: `Back online: ${m.title}`,
        preheader: 'Your story is live again.',
        icon: 'badge-check',
        eyebrow: 'Story reinstated',
        title: 'Your story is live again',
        intro: `Good news, ${first(m.name)}. “${m.title}” has been reinstated and readers can find it again.`,
        blocks: [{ type: 'button', label: 'View the story', href: m.link }],
      });

    case 'appeal_received':
      return spec('account', {
        subject: `Appeal received: ${m.targetTitle}`,
        preheader: 'A different editor will review it.',
        icon: 'scale',
        eyebrow: 'Appeal',
        title: 'We’ve received your appeal',
        intro: `Hi ${first(m.name)}, your appeal about “${m.targetTitle}” is in. An editor who wasn’t involved in the original decision will review it, and we’ll email you the outcome.`,
        blocks: [{ type: 'button', label: 'View your appeals', href: '/studio', secondary: true }],
      });

    case 'appeal_resolved':
      return spec('account', {
        subject: m.upheld ? `Appeal decided: ${m.targetTitle}` : `Appeal successful: ${m.targetTitle}`,
        preheader: m.upheld ? 'The original decision stands.' : 'We reversed the original decision.',
        icon: m.upheld ? 'scale' : 'badge-check',
        eyebrow: 'Appeal decision',
        title: m.upheld ? 'The original decision stands' : 'Your appeal was successful',
        intro: m.upheld
          ? `Hi ${first(m.name)}, we reviewed your appeal about “${m.targetTitle}” and decided to keep the original decision.`
          : `Hi ${first(m.name)}, we reviewed your appeal about “${m.targetTitle}” and reversed the original decision.`,
        blocks: [{ type: 'quote', text: m.note, by: 'MMS PLUS appeals review' }, { type: 'button', label: 'Open the studio', href: '/studio', secondary: true }],
      });

    case 'new_follower':
      return spec('writer', {
        subject: `${m.followerName} started following you`,
        preheader: `You now have ${plural(m.total, 'follower')} on MMS PLUS.`,
        icon: 'user-plus',
        eyebrow: 'New follower',
        title: `${m.followerName} is following you`,
        intro: `Hi ${first(m.name)}, **${m.followerName}** will now hear about every story you publish.`,
        blocks: [
          { type: 'stats', items: [{ label: 'Followers', value: m.total.toLocaleString('en-NG') }] },
          { type: 'button', label: 'Write your next story', href: '/studio/articles/new' },
        ],
      });

    case 'new_comment':
      return spec('writer', {
        subject: `${m.commenter} commented on “${m.title}”`,
        preheader: m.excerpt.slice(0, 120),
        icon: 'message-square',
        eyebrow: 'New comment',
        title: 'Your readers are talking',
        intro: `Hi ${first(m.name)}, **${m.commenter}** left a comment on “${m.title}”.`,
        blocks: [{ type: 'quote', text: m.excerpt, by: m.commenter }, { type: 'button', label: 'Join the conversation', href: m.link }],
      });

    case 'withdrawal_requested':
      return spec('transactional', {
        subject: `Payout requested: ${m.amount}`,
        preheader: `It will be paid on ${m.payoutDay}.`,
        icon: 'wallet',
        eyebrow: 'Payout requested',
        title: 'Your payout is scheduled',
        intro: `Hi ${first(m.name)}, we’ve received your request to withdraw **${m.amount}**. Payouts go out on Thursdays, and this one is due on **${m.payoutDay}**. We’ll email you the moment it’s sent.`,
        blocks: [
          { type: 'details', rows: [['Amount', m.amount], ['To', m.bank], ['Payout day', m.payoutDay], ...(m.reference ? ([['Reference', m.reference]] as Array<[string, string]>) : [])] },
          { type: 'button', label: 'View payouts', href: '/studio?tab=payouts', secondary: true },
        ],
      });

    case 'withdrawal_paid':
      return spec('transactional', {
        subject: `Payout sent: ${m.amount}`,
        preheader: `On its way to ${m.bank}.`,
        icon: 'banknote',
        eyebrow: 'Payout sent',
        title: `${m.amount} is on its way`,
        intro: `Hi ${first(m.name)}, your MMS PLUS earnings have been sent. Most banks show the money within minutes; some take up to one working day.`,
        blocks: [
          { type: 'details', title: 'Payout', rows: [['Paid to', m.bank], ['Reference', m.reference]], total: ['Amount', m.amount] },
          { type: 'p', text: 'Thank you for writing for MMS PLUS. Your next story is where the next payout starts.' },
          { type: 'buttons', items: [{ label: 'Write your next story', href: '/studio/articles/new' }, { label: 'View earnings', href: '/studio?tab=payouts', secondary: true }] },
        ],
      });

    case 'withdrawal_failed':
      return spec('transactional', {
        subject: `Payout not completed: ${m.amount}`,
        preheader: 'The money is back in your balance. Here is what to check.',
        icon: 'circle-x',
        eyebrow: 'Payout problem',
        title: 'We couldn’t complete your payout',
        intro: `Hi ${first(m.name)}, your payout of **${m.amount}** didn’t go through. The full amount is back in your withdrawable balance.`,
        blocks: [
          { type: 'callout', tone: 'danger', title: 'Reason', text: m.reason },
          { type: 'details', rows: [['Amount', m.amount], ['Reference', m.reference]] },
          { type: 'p', text: 'Check that your bank account details are correct in the studio, then request the payout again.' },
          { type: 'button', label: 'Check bank details', href: '/studio?tab=payouts' },
        ],
      });

    case 'ad_topup_receipt':
      return spec('transactional', {
        subject: `Receipt: ${m.amount} added to ${m.accountName}`,
        preheader: `Ad balance topped up. Reference ${m.reference}.`,
        icon: 'receipt',
        eyebrow: 'Advertising receipt',
        title: 'Your ad balance is topped up',
        intro: m.promotion
          ? `Thank you, ${first(m.name)}. Your payment went through and is on your promotion balance, ready to put your stories in front of more readers.`
          : `Thank you, ${first(m.name)}. The payment for **${m.accountName}** went through and is ready to spend on campaigns.`,
        blocks: [
          {
            type: 'details',
            title: 'Receipt',
            rows: [
              [m.promotion ? 'Balance' : 'Ad account', m.accountName],
              ['Reference', m.reference],
              ...(m.date ? ([['Date', m.date]] as Array<[string, string]>) : []),
              ...(m.balance ? ([['New balance', m.balance]] as Array<[string, string]>) : []),
            ],
            total: ['Amount paid', m.amount],
          },
          m.promotion
            ? { type: 'button', label: 'Open your studio', href: '/studio' }
            : { type: 'buttons', items: [{ label: 'Create a campaign', href: '/ads/new' }, { label: 'Ads Manager', href: '/ads', secondary: true }] },
          { type: 'small', text: 'Keep this email as your receipt. Unspent budget from campaigns that end early goes back on your balance.' },
        ],
      });

    case 'ad_account_credit':
      return spec('transactional', {
        subject: m.kind === 'refund' ? `Refund to ${m.accountName}: ${m.amount}` : `Balance adjusted for ${m.accountName}`,
        preheader: m.note,
        icon: m.kind === 'refund' ? 'undo-2' : 'receipt',
        eyebrow: 'Ad account',
        title: m.kind === 'refund' ? 'We’ve issued a refund' : 'Your ad balance was adjusted',
        intro: `Hi ${first(m.name)}, our finance team ${m.kind === 'refund' ? 'refunded' : 'adjusted the balance of'} **${m.accountName}** by **${m.amount}**.`,
        blocks: [{ type: 'quote', text: m.note, by: 'MMS PLUS finance' }, { type: 'button', label: 'Open Ads Manager', href: '/ads', secondary: true }],
      });

    case 'ad_account_invite':
      return spec('account', {
        subject: `${m.inviter} added you to ${m.accountName} on MMS PLUS`,
        preheader: m.role === 'viewer' ? 'You can now see its campaigns and results.' : 'You can now manage its campaigns.',
        icon: 'briefcase-business',
        eyebrow: 'Ad account',
        title: `You’re on the ${m.accountName} team`,
        intro:
          m.role === 'viewer'
            ? `Hi ${first(m.name)}, **${m.inviter}** added you to the **${m.accountName}** ad account as a viewer. You can follow its campaigns and results in Ads Manager.`
            : `Hi ${first(m.name)}, **${m.inviter}** added you to the **${m.accountName}** ad account as a manager. You can now create, fund and manage its campaigns in Ads Manager.`,
        blocks: [{ type: 'button', label: 'Open Ads Manager', href: '/ads' }],
      });

    case 'advertiser_verification':
      if (m.suspended)
        return spec('account', {
          subject: `${m.accountName} is suspended from advertising`,
          preheader: 'Running campaigns have stopped and unspent budget is back on your balance.',
          icon: 'lock-keyhole',
          eyebrow: 'Advertiser account',
          title: 'Your ad account is suspended',
          intro: `Hi ${first(m.name)}, our ad team has suspended **${m.accountName}**. Running campaigns have stopped and their unspent budget is back on your balance.`,
          blocks: [
            ...(m.note ? ([{ type: 'quote', text: m.note, by: 'MMS PLUS ad review' }] as Block[]) : []),
            { type: 'p', text: 'If you think this is a mistake, you can appeal from Ads Manager.' },
            { type: 'button', label: 'Open Ads Manager', href: '/ads' },
          ],
        });
      return spec('account', {
        subject: m.reinstated
          ? `${m.accountName} can advertise again`
          : m.approved
            ? `${m.accountName} is verified on MMS PLUS`
            : `Verification update for ${m.accountName}`,
        preheader: m.approved ? 'Your campaigns can now run.' : 'A few details to fix, then send it back to us.',
        icon: m.approved ? 'badge-check' : 'triangle-alert',
        eyebrow: 'Advertiser verification',
        title: m.reinstated ? 'Your ad account is active again' : m.approved ? 'You’re verified' : 'We couldn’t verify your business yet',
        intro: m.reinstated
          ? `Hi ${first(m.name)}, the suspension on **${m.accountName}** has been lifted. You can submit campaigns again.`
          : m.approved
            ? `Hi ${first(m.name)}, **${m.accountName}** is now a verified advertiser. Campaigns you submit go straight to review, and readers see your business name on every ad.`
            : `Hi ${first(m.name)}, we reviewed **${m.accountName}** and need a few changes before we can verify it.`,
        blocks: [
          ...(m.reasons?.length ? ([{ type: 'p', text: '**What to fix**' }, { type: 'list', items: m.reasons }] as Block[]) : []),
          ...(m.note ? ([{ type: 'quote', text: m.note, by: 'MMS PLUS ad review' }] as Block[]) : []),
          ...(!m.approved ? ([{ type: 'p', text: 'Update the details in Ads Manager and send them back. We usually reply within one working day.' }] as Block[]) : []),
          { type: 'button', label: m.approved ? 'Create a campaign' : 'Update and resubmit', href: m.approved ? '/ads/new' : '/ads' },
        ],
      });

    case 'campaign_submitted':
      return spec('account', {
        subject: `Campaign submitted: ${m.campaign}`,
        preheader: 'Our ad team will review it shortly.',
        icon: 'megaphone',
        eyebrow: 'Campaign submitted',
        title: 'Your campaign is in review',
        intro: `Hi ${first(m.name)}, “${m.campaign}” is with our ad review team. We check every creative against our ad policy, usually within one working day, and email you the result.`,
        blocks: [{ type: 'button', label: 'View the campaign', href: m.link, secondary: true }],
      });

    case 'campaign_decision':
      return spec('account', {
        subject: m.approved ? `Approved and live: ${m.campaign}` : `Changes needed: ${m.campaign}`,
        preheader: m.approved ? 'Your campaign is now delivering.' : 'Our reviewer left a note.',
        icon: m.approved ? 'rocket' : 'triangle-alert',
        eyebrow: m.approved ? 'Campaign approved' : 'Campaign not approved',
        title: m.approved ? 'Your campaign is live' : 'Your campaign needs changes',
        intro: m.approved
          ? `Hi ${first(m.name)}, “${m.campaign}” passed review and is now being shown to MMS PLUS readers. Delivery stops automatically when the budget is used.`
          : `Hi ${first(m.name)}, “${m.campaign}” wasn’t approved yet. Make the changes below and submit it again.`,
        blocks: [
          ...(m.note ? ([{ type: 'quote', text: m.note, by: 'MMS PLUS ad review' }] as Block[]) : []),
          { type: 'button', label: m.approved ? 'Watch the results' : 'Edit the campaign', href: m.link },
        ],
      });

    case 'campaign_budget': {
      const title = m.kind === 'near' ? 'Your budget is nearly used' : m.kind === 'exhausted' ? 'Your budget is used up' : 'Your campaign has ended';
      const stats = [
        { label: 'Spent', value: m.spent },
        { label: 'Budget', value: m.budget },
        ...(m.impressions !== undefined ? [{ label: 'Views', value: m.impressions.toLocaleString('en-NG') }] : []),
        ...(m.clicks !== undefined ? [{ label: 'Clicks', value: m.clicks.toLocaleString('en-NG') }] : []),
      ];
      return spec('campaigns', {
        subject: `${title}: ${m.campaign}`,
        preheader: `${m.spent} of ${m.budget} spent.`,
        icon: m.kind === 'ended' ? 'chart' : 'megaphone',
        eyebrow: 'Campaign update',
        title,
        intro:
          m.kind === 'near'
            ? `Hi ${first(m.name)}, “${m.campaign}” has used 80% of its budget. It stops on its own when the budget runs out, so plan the next one now if you want to keep the momentum.`
            : m.kind === 'exhausted'
              ? `Hi ${first(m.name)}, “${m.campaign}” has spent its full budget and finished. Here is what it delivered.`
              : `Hi ${first(m.name)}, “${m.campaign}” has reached its end date and finished. Here is how it did.`,
        blocks: [
          { type: 'stats', items: stats.slice(0, 4) },
          ...(m.returned ? ([{ type: 'callout', tone: 'success', title: `${m.returned} back on your balance`, text: 'Budget the campaign did not spend is ready for your next one.' }] as Block[]) : []),
          {
            type: 'buttons',
            items:
              m.kind === 'near'
                ? [{ label: 'See live results', href: m.link }]
                : [{ label: 'See the full report', href: m.link }, { label: 'Run it again', href: m.link, secondary: true }],
          },
          { type: 'small', text: m.kind === 'near' ? 'Paid budgets cannot be topped up mid-flight. Duplicate the campaign when it ends to run it again.' : 'Open the campaign and choose Duplicate to run it again with the same creative.' },
        ],
      });
    }

    case 'ad_refund_request':
      return spec('transactional', {
        subject: m.status === 'received' ? `Refund request received: ${m.amount}` : `Refund request declined: ${m.amount}`,
        preheader: m.status === 'received' ? `Reference ${m.reference}. Our finance team will be in touch.` : 'Our finance team left a note.',
        icon: m.status === 'received' ? 'undo-2' : 'triangle-alert',
        eyebrow: 'Ad account',
        title: m.status === 'received' ? 'We have your refund request' : 'We could not refund this request',
        intro:
          m.status === 'received'
            ? `Hi ${first(m.name)}, we received your request to refund **${m.amount}** of unused balance from **${m.accountName}**. Finance pays refunds to the bank account you gave, usually within five working days, and emails you the transfer reference.`
            : `Hi ${first(m.name)}, our finance team could not refund **${m.amount}** from **${m.accountName}**. The money is still on your ad balance.`,
        blocks: [
          ...(m.note ? ([{ type: 'quote', text: m.note, by: 'MMS PLUS finance' }] as Block[]) : []),
          { type: 'details', rows: [['Request', m.reference], ['Ad account', m.accountName]], total: ['Amount', m.amount] },
          { type: 'button', label: 'Open billing', href: '/ads?tab=billing', secondary: true },
        ],
      });

    case 'ad_low_balance':
      return spec('campaigns', {
        subject: `Low ad balance: ${m.balance} left on ${m.accountName}`,
        preheader: 'Top up so your next campaigns are ready to run.',
        icon: 'wallet',
        eyebrow: 'Ad balance',
        title: 'Your ad balance is running low',
        intro: `Hi ${first(m.name)}, **${m.accountName}** has **${m.balance}** left, below the ${m.threshold} alert you set.${m.live ? ` ${m.live === 1 ? 'One campaign is' : `${m.live} campaigns are`} still running on budget already paid for.` : ''} Top up so your next campaign can start straight away.`,
        blocks: [
          { type: 'button', label: 'Top up the balance', href: '/ads?tab=billing' },
          { type: 'small', text: 'Change the alert amount, or switch it off, under Billing in Ads Manager.' },
        ],
      });

    case 'premium_receipt':
      return spec('transactional', {
        subject: m.complimentary ? `Premium added to your account until ${m.until}` : `Receipt: MMS PLUS Premium, ${plural(m.months, 'month')}`,
        preheader: `Verified badge and AI Editor until ${m.until}.`,
        icon: 'badge-check',
        eyebrow: m.complimentary ? 'MMS PLUS Premium' : 'Premium receipt',
        title: 'Premium is on',
        intro: m.complimentary
          ? `Hi ${first(m.name)}, the MMS PLUS team added **${plural(m.months, 'month')}** of Premium to your account. Your verified badge and the AI Editor are active until **${m.until}**.`
          : `Thank you, ${first(m.name)}. Your verified badge and the AI Editor are active until **${m.until}**.`,
        blocks: [
          {
            type: 'details',
            title: 'Receipt',
            rows: [
              ['Plan', `Premium, ${plural(m.months, 'month')}`],
              ['Active until', m.until],
              ['Reference', m.reference],
              ...(m.date ? ([['Date', m.date]] as Array<[string, string]>) : []),
            ],
            total: ['Amount paid', m.amount],
          },
          {
            type: 'steps',
            items: [
              { title: 'Your verified badge', text: 'Shows next to your name on your stories and author page.' },
              { title: 'The AI Editor', text: 'Open any story in your studio and choose Review with AI Editor for line edits, headline ideas and a summary.' },
              { title: 'A first AI assessment', text: 'Stories you submit get an AI quality assessment for the editors, alongside their own review.' },
            ],
          },
          { type: 'button', label: 'Open your studio', href: '/studio' },
        ],
      });

    case 'premium_reminder':
      return spec('account', {
        subject: m.kind === 'expiring' ? `Your Premium ends on ${m.until}` : 'Your MMS PLUS Premium has ended',
        preheader: m.kind === 'expiring' ? 'Renew to keep your verified badge and the AI Editor.' : 'Renew any time to switch it back on.',
        icon: m.kind === 'expiring' ? 'hourglass' : 'badge-check',
        eyebrow: 'MMS PLUS Premium',
        title: m.kind === 'expiring' ? 'Premium ends soon' : 'Premium has ended',
        intro:
          m.kind === 'expiring'
            ? `Hi ${first(m.name)}, your Premium ends on **${m.until}**. After that your verified badge comes off and stories go to the editors without the AI Editor's assessment.`
            : `Hi ${first(m.name)}, your Premium ended on **${m.until}**. Your stories still go to our human editors as before; renew any time to get the verified badge and the AI Editor back.`,
        blocks: [{ type: 'button', label: 'Renew Premium', href: '/premium' }],
      });

    case 'staff_alert': {
      const k = STAFF[m.kind];
      return spec('staff', {
        subject: `[Staff] ${m.title}`,
        preheader: m.summary,
        icon: k.icon,
        eyebrow: k.eyebrow,
        title: m.title,
        intro: `Hi ${first(m.name)}, ${m.summary}`,
        blocks: [...(m.details.length ? ([{ type: 'details', rows: m.details }] as Block[]) : []), { type: 'button', label: k.action, href: m.link }],
        signoff: 'MMS PLUS staff desk',
      });
    }
  }
}
