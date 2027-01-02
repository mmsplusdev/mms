import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  ArrowRight,
  BadgeCheck,
  BarChart3,
  Clapperboard,
  ArrowLeftRight,
  Sparkles,
  Tags,
  TrendingUp,
  Flag,
  HardDrive,
  LifeBuoy,
  Mail,
  Megaphone,
  Newspaper,
  Rocket,
  Scale,
  UserX,
  CheckCircle2,
  FileCheck2,
  FileText,
  Gauge,
  History,
  MessageSquare,
  Receipt,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Users,
  Wallet,
  WalletCards,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { Alert, Badge, Card, errorMessage, Page, Skeleton, Stat, statusTone } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { naira, timeAgo } from '../../lib/format.ts';
import { useSession } from '../../lib/session.tsx';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import type { AdminOverviewData, Permission } from '../../types/mms.ts';
import { AdBillingTab, AppealsTab, CampaignReviewTab, ContentReportsTab, MediaTab, PrivacyTab, SupportTab } from './AdminOps.tsx';
import { AdAnalyticsTab, AdCategoriesTab, AdTransactionsTab, AdvertisersTab } from './AdminAds.tsx';
import { AiPremiumTab } from './AdminAi.tsx';
import { CommentsTab, PayoutsTab, RefundsTab, ReviewTab } from './AdminQueues.tsx';
import { FraudTab, PaymentsTab, UsersTab } from './AdminPeople.tsx';
import { AuditTab, ReportsTab } from './AdminReports.tsx';
import { SettingsTab } from './AdminSettings.tsx';
import { EmailsTab } from './AdminEmails.tsx';
import { EditorsTab } from './AdminEditors.tsx';

type Tab =
  | 'overview'
  | 'review'
  | 'flags'
  | 'appeals'
  | 'media'
  | 'comments'
  | 'promotions'
  | 'ads'
  | 'advertisers'
  | 'ad-analytics'
  | 'ad-transactions'
  | 'ad-categories'
  | 'ai'
  | 'payouts'
  | 'refunds'
  | 'payments'
  | 'ad-billing'
  | 'fraud'
  | 'support'
  | 'users'
  | 'editors'
  | 'privacy'
  | 'settings'
  | 'emails'
  | 'reports'
  | 'audit';

interface NavItem {
  id: Tab;
  label: string;
  icon: LucideIcon;
  blurb: string;
  count?: number;
  /** Any of these permissions opens the section; super admins open everything. */
  needs: Permission[];
}

export function AdminPage() {
  const [params, setParams] = useSearchParams();
  const { user } = useSession();
  const perms = user?.permissions ?? [];
  const can = (needs: Permission[]) => perms.includes('admin') || needs.some((p) => perms.includes(p));
  const requested = (params.get('tab') as Tab) || 'overview';
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setData(await api.admin.overview());
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);
  useEffect(() => {
    reload();
  }, [reload]);

  const k = data?.kpis;
  const openFraud = data?.fraudAlerts.filter((f) => f.status === 'open').length ?? 0;
  const setTab = (t: Tab) => {
    setParams(t === 'overview' ? {} : { tab: t }, { replace: true });
    window.scrollTo({ top: 0 });
  };

  const groups: Array<{ label: string; items: NavItem[] }> = (
    [
      {
        label: '',
        items: [
          {
            id: 'overview',
            label: 'Overview',
            icon: Gauge,
            needs: ['moderation', 'finance', 'support'],
            blurb: 'Anything waiting on you, and the money when your role covers it.',
          },
        ],
      },
      {
        label: 'Content',
        items: [
          {
            id: 'review',
            label: 'Review queue',
            icon: FileCheck2,
            needs: ['moderation'],
            count: k?.pendingReviewCount,
            blurb: 'Stories waiting for an editor before they go live.',
          },
          {
            id: 'flags',
            label: 'Reports & takedowns',
            icon: Flag,
            needs: ['moderation'],
            count: k?.openContentReports,
            blurb: 'Copyright claims and reader reports. Copyright comes first.',
          },
          {
            id: 'appeals',
            label: 'Appeals',
            icon: Scale,
            needs: ['moderation'],
            count: k?.openAppeals,
            blurb: 'Decided by someone other than the editor who made the call.',
          },
          {
            id: 'comments',
            label: 'Comments',
            icon: MessageSquare,
            needs: ['moderation'],
            blurb: 'Hide or restore reader comments.',
          },
          {
            id: 'media',
            label: 'Media library',
            icon: HardDrive,
            needs: ['moderation'],
            blurb: 'Uploaded videos, reports and captions, and where they are used.',
          },
        ],
      },
      {
        label: 'Advertising',
        items: [
          {
            id: 'promotions',
            label: 'Story promotions',
            icon: Rocket,
            needs: ['finance'],
            count: k?.campaignsInReview,
            blurb: 'Creators paying to promote their own stories.',
          },
          {
            id: 'ads',
            label: 'Business ads',
            icon: Megaphone,
            needs: ['finance'],
            blurb: 'Display, video and carousel ads from verified businesses.',
          },
          {
            id: 'advertisers',
            label: 'Advertisers',
            icon: BadgeCheck,
            needs: ['finance'],
            count: k?.advertisersPending,
            blurb: 'Check businesses before their ads can run.',
          },
          {
            id: 'ad-analytics',
            label: 'Ad analytics',
            icon: TrendingUp,
            needs: ['finance'],
            blurb: 'Valid and filtered impressions, reach, clicks and revenue across the network.',
          },
          {
            id: 'ad-transactions',
            label: 'Ad transactions',
            icon: ArrowLeftRight,
            needs: ['finance'],
            blurb: 'Every advertising payment, with receipts and failures.',
          },
          {
            id: 'ad-billing',
            label: 'Ad billing',
            icon: WalletCards,
            needs: ['finance'],
            count: k?.adRefundRequests,
            blurb: 'Campaign revenue, balances owed, refund requests and adjustments.',
          },
          {
            id: 'ad-categories',
            label: 'Business categories',
            icon: Tags,
            needs: ['admin'],
            blurb: 'The categories businesses choose from when they sign up.',
          },
        ],
      },
      {
        label: 'Money',
        items: [
          {
            id: 'payouts',
            label: 'Payouts',
            icon: Wallet,
            needs: ['finance'],
            count: k?.payoutQueueCount,
            blurb: 'Creator withdrawal requests, paid on Thursdays.',
          },
          {
            id: 'refunds',
            label: 'Refund requests',
            icon: RotateCcw,
            needs: ['finance'],
            count: k?.openRefundRequests,
            blurb: 'Readers asking for their credits back.',
          },
          {
            id: 'payments',
            label: 'Payments & reads',
            icon: Receipt,
            needs: ['finance'],
            blurb: 'Every top-up, unlock and credit movement.',
          },
          {
            id: 'fraud',
            label: 'Fraud alerts',
            icon: ShieldAlert,
            needs: ['finance'],
            count: openFraud,
            blurb: 'Unusual activity flagged by the platform.',
          },
          {
            id: 'reports',
            label: 'Reports & exports',
            icon: BarChart3,
            needs: ['finance'],
            blurb: 'Download CSVs for accounting and analysis.',
          },
        ],
      },
      {
        label: 'People',
        items: [
          {
            id: 'support',
            label: 'Support desk',
            icon: LifeBuoy,
            needs: ['support'],
            count: k?.openSupportTickets,
            blurb: 'Help requests from readers, creators and advertisers.',
          },
          {
            id: 'users',
            label: 'Users & roles',
            icon: Users,
            needs: ['admin'],
            blurb: 'Accounts, roles, staff access, balances and credit adjustments.',
          },
          {
            id: 'editors',
            label: 'Editors',
            icon: Newspaper,
            needs: ['admin'],
            blurb: 'Add human editors by email. They review, edit, approve and reject submitted stories.',
          },
          {
            id: 'privacy',
            label: 'Privacy requests',
            icon: UserX,
            needs: ['admin'],
            count: k?.openPrivacyRequests,
            blurb: 'Account deletion requests under the NDPA.',
          },
        ],
      },
      {
        label: 'Platform',
        items: [
          {
            id: 'settings',
            label: 'Pricing & settings',
            icon: SlidersHorizontal,
            needs: ['admin'],
            blurb: 'Credit prices, packages, payouts, advertising rates and limits.',
          },
          {
            id: 'ai',
            label: 'AI & Premium',
            icon: Sparkles,
            needs: ['admin'],
            blurb: 'The AI provider and keys, the AI Editor, Premium price and members.',
          },
          {
            id: 'emails',
            label: 'Emails',
            icon: Mail,
            needs: ['admin'],
            blurb: 'Every email the platform sends, with previews, test sends and the delivery log.',
          },
          {
            id: 'audit',
            label: 'Audit log',
            icon: History,
            needs: ['admin'],
            blurb: 'Every admin action, with who did it and when.',
          },
        ],
      },
    ] satisfies Array<{ label: string; items: NavItem[] }>
  )
    .map((g) => ({ ...g, items: g.items.filter((i) => can(i.needs)) }))
    .filter((g) => g.items.length > 0);
  const all = groups.flatMap((g) => g.items);
  const current = all.find((i) => i.id === requested) ?? all[0];
  const tab = current.id;
  useDocumentTitle(`${current.label} · Admin`);

  return (
    <Page className="pt-8!">
      <div className="grid grid-cols-[minmax(0,1fr)] lg:grid-cols-[220px_minmax(0,1fr)] gap-8 lg:gap-10">
        {/* Sidebar on large screens */}
        <aside className="hidden lg:block">
          <nav aria-label="Admin sections" className="sticky top-24 space-y-6">
            <div className="flex items-center gap-2 px-3">
              <span className="eyebrow text-brass-ink">Admin console</span>
            </div>
            {groups.map((g, gi) => (
              <div key={gi}>
                {g.label && <div className="px-3 mb-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-4">{g.label}</div>}
                <ul className="space-y-0.5">
                  {g.items.map((i) => {
                    const on = i.id === tab;
                    return (
                      <li key={i.id}>
                        <button
                          type="button"
                          onClick={() => setTab(i.id)}
                          aria-current={on ? 'page' : undefined}
                          className={`relative w-full flex items-center gap-2.5 rounded-md px-3 py-2 text-sm text-left cursor-pointer transition-colors ${
                            on ? 'bg-surface text-ink font-semibold shadow-[0_1px_2px_rgb(11_25_51/0.06)] ring-1 ring-line' : 'text-ink-2 hover:text-ink hover:bg-surface-2/70'
                          }`}
                        >
                          {on && <span className="absolute left-0 top-2 bottom-2 w-0.5 rounded-full bg-brass" aria-hidden="true" />}
                          <i.icon className={`w-4 h-4 shrink-0 ${on ? 'text-brass-ink' : 'text-ink-3'}`} aria-hidden="true" />
                          <span className="flex-1 truncate">{i.label}</span>
                          {i.count ? <span className="rounded-full bg-brass text-midnight px-1.5 text-[10.5px] font-bold leading-[18px] tabular-nums">{i.count}</span> : null}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </nav>
        </aside>

        <div className="min-w-0">
          {/* Section switcher on small screens */}
          <nav aria-label="Admin sections" className="lg:hidden -mx-5 sm:-mx-8 px-5 sm:px-8 mb-6 overflow-x-auto [scrollbar-width:none]">
            <div className="flex gap-1.5 w-max">
              {all.map((i) => (
                <button
                  key={i.id}
                  type="button"
                  onClick={() => setTab(i.id)}
                  aria-current={i.id === tab ? 'page' : undefined}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 h-8 text-[13px] whitespace-nowrap cursor-pointer ${
                    i.id === tab ? 'bg-ink text-canvas border-ink font-semibold' : 'border-line-2 text-ink-2'
                  }`}
                >
                  {i.label}
                  {i.count ? <span className="rounded-full bg-brass text-midnight px-1.5 text-[10px] font-bold">{i.count}</span> : null}
                </button>
              ))}
            </div>
          </nav>

          <header className="flex flex-wrap items-end justify-between gap-4 pb-5 mb-7 border-b border-line">
            <div>
              <div className="eyebrow text-ink-3 lg:hidden mb-2">Admin console</div>
              <h1 className="text-[30px] sm:text-[36px] leading-tight font-medium text-ink">{current.label}</h1>
              <p className="mt-1.5 text-[14.5px] text-ink-3">{current.blurb}</p>
            </div>
            <p className="text-xs text-ink-3 max-w-[260px] sm:text-right">Every change here is recorded in the audit log with your name.</p>
          </header>

          {error && (
            <Alert tone="error" className="mb-4">
              {error}
            </Alert>
          )}
          {!data ? (
            !error && (
              <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
                {Array.from({ length: 8 }, (_, i) => (
                  <Skeleton key={i} className="h-[104px] rounded-xl" />
                ))}
              </div>
            )
          ) : tab === 'overview' ? (
            <Overview data={data} openFraud={openFraud} onOpen={setTab} can={can} />
          ) : tab === 'review' ? (
            <ReviewTab onChange={reload} />
          ) : tab === 'payouts' ? (
            <PayoutsTab onChange={reload} />
          ) : tab === 'refunds' ? (
            <RefundsTab onChange={reload} />
          ) : tab === 'users' ? (
            <UsersTab data={data} onChange={reload} />
          ) : tab === 'editors' ? (
            <EditorsTab />
          ) : tab === 'payments' ? (
            <PaymentsTab data={data} onChange={reload} />
          ) : tab === 'fraud' ? (
            <FraudTab data={data} onChange={reload} />
          ) : tab === 'comments' ? (
            <CommentsTab />
          ) : tab === 'settings' ? (
            <SettingsTab data={data} onChange={reload} />
          ) : tab === 'emails' ? (
            <EmailsTab />
          ) : tab === 'reports' ? (
            <ReportsTab />
          ) : tab === 'flags' ? (
            <ContentReportsTab onChange={reload} />
          ) : tab === 'appeals' ? (
            <AppealsTab onChange={reload} />
          ) : tab === 'media' ? (
            <MediaTab />
          ) : tab === 'promotions' ? (
            <CampaignReviewTab key="promotion" kind="promotion" onChange={reload} />
          ) : tab === 'ads' ? (
            <CampaignReviewTab key="ad" kind="ad" onChange={reload} />
          ) : tab === 'advertisers' ? (
            <AdvertisersTab onChange={reload} />
          ) : tab === 'ad-billing' ? (
            <AdBillingTab />
          ) : tab === 'ad-analytics' ? (
            <AdAnalyticsTab />
          ) : tab === 'ad-transactions' ? (
            <AdTransactionsTab />
          ) : tab === 'ad-categories' ? (
            <AdCategoriesTab />
          ) : tab === 'ai' ? (
            <AiPremiumTab />
          ) : tab === 'support' ? (
            <SupportTab onChange={reload} />
          ) : tab === 'privacy' ? (
            <PrivacyTab onChange={reload} />
          ) : (
            <AuditTab />
          )}
        </div>
      </div>
    </Page>
  );
}

function Overview({ data, openFraud, onOpen, can }: { data: AdminOverviewData; openFraud: number; onOpen: (t: Tab) => void; can: (needs: Permission[]) => boolean }) {
  const k = data.kpis;
  const ps = data.integrations;
  const integrations: Array<{ name: string; ok: boolean; fix: string; detail?: string; problems?: string[] }> = [
    {
      name: 'Paystack payments & payouts',
      ok: ps.paystack && ps.paystackProblems.length === 0,
      fix: 'Set PAYSTACK_SECRET_KEY and the webhook URL.',
      detail: ps.paystack
        ? `${ps.paystackMode === 'live' ? 'Live mode: real payments.' : ps.paystackMode === 'test' ? 'Test mode: no real money moves.' : 'Connected.'} ${
            ps.paystackPopup ? 'Checkout opens as a popup on the site.' : 'Checkout opens on Paystack’s page (add PAYSTACK_PUBLIC_KEY for the popup).'
          }`
        : undefined,
      problems: ps.paystackProblems,
    },
    {
      name: 'Email (Resend)',
      ok: data.integrations.email,
      fix: 'Set RESEND_API_KEY; until then emails only go to the server log.',
    },
    {
      name: 'Image uploads (Vercel Blob)',
      ok: data.integrations.uploads,
      fix: 'Connect a Blob store to the Vercel project.',
    },
  ];
  const finance = can(['finance']);
  const queues = (
    [
      {
        id: 'review',
        label: 'Stories to review',
        value: k.pendingReviewCount,
        hint: 'Waiting for an editor',
        needs: ['moderation'],
      },
      {
        id: 'flags',
        label: 'Content reports',
        value: k.openContentReports,
        hint: 'Copyright first',
        needs: ['moderation'],
      },
      {
        id: 'promotions',
        label: 'Campaigns to review',
        value: k.campaignsInReview,
        hint: 'Promotions and ads',
        needs: ['admin'],
      },
      {
        id: 'appeals',
        label: 'Appeals',
        value: k.openAppeals,
        hint: 'Open appeals',
        needs: ['moderation'],
      },
      {
        id: 'advertisers',
        label: 'Advertisers to check',
        value: k.advertisersPending,
        hint: 'Waiting for verification',
        needs: ['admin'],
      },
      {
        id: 'support',
        label: 'Support requests',
        value: k.openSupportTickets,
        hint: 'Waiting for a reply',
        needs: ['support'],
      },
      {
        id: 'payouts',
        label: 'Payouts waiting',
        value: k.payoutQueueCount,
        hint: 'Due on payout day',
        needs: ['finance'],
      },
      {
        id: 'refunds',
        label: 'Refund requests',
        value: k.openRefundRequests,
        hint: 'Open requests',
        needs: ['finance'],
      },
      {
        id: 'fraud',
        label: 'Fraud alerts',
        value: openFraud,
        hint: 'Open alerts',
        needs: ['finance'],
      },
      {
        id: 'privacy',
        label: 'Deletion requests',
        value: k.openPrivacyRequests,
        hint: 'Due within 30 days',
        needs: ['admin'],
      },
    ] satisfies Array<{
      id: Tab;
      label: string;
      value: number;
      hint: string;
      needs: Permission[];
    }>
  ).filter((q) => can(q.needs));
  const revenue = k.totalUnlockedRevenueNaira;
  const creatorPct = revenue > 0 ? Math.min(100, (k.creatorEarningsNaira / revenue) * 100) : k.creatorEarningsNaira > 0 ? 100 : 0;

  return (
    <div className="space-y-10">
      <section aria-labelledby="needs-you">
        <h2 id="needs-you" className="font-sans text-[15px] font-semibold text-ink mb-3">
          Needs your attention
        </h2>
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
          {queues.map((q) => (
            <button
              key={q.id}
              type="button"
              onClick={() => onOpen(q.id)}
              className={`group text-left rounded-xl border p-4 sm:p-5 cursor-pointer transition-colors ${
                q.value > 0 ? 'border-brass/50 bg-brass-soft hover:border-brass' : 'border-line bg-surface hover:border-line-2'
              }`}
            >
              <div className="flex items-center justify-between text-[12.5px] text-ink-3">
                {q.label}
                <ArrowRight className="w-3.5 h-3.5 opacity-0 -translate-x-1 transition group-hover:opacity-100 group-hover:translate-x-0" aria-hidden="true" />
              </div>
              <div className="mt-2 text-[28px] leading-none font-semibold tracking-tight text-ink">{q.value}</div>
              <div className="mt-2 text-xs text-ink-3">{q.value > 0 ? q.hint : 'All clear'}</div>
            </button>
          ))}
        </div>
      </section>

      {finance && (
        <>
          <section aria-labelledby="money">
            <h2 id="money" className="font-sans text-[15px] font-semibold text-ink mb-3">
              Money
            </h2>
            <div className="grid lg:grid-cols-[minmax(0,1.2fr)_minmax(0,2fr)] gap-3">
              <Card className="p-5 sm:p-6">
                <div className="text-[12.5px] text-ink-3">Read revenue, all time</div>
                <div className="mt-2 text-[34px] leading-none font-semibold tracking-tight text-ink">{naira(revenue)}</div>
                <div className="mt-5 flex h-2 gap-[2px]" aria-hidden="true">
                  <span className="h-full rounded-l-full bg-chart-bar" style={{ width: `${creatorPct}%` }} />
                  <span className="h-full flex-1 rounded-r-full bg-ink-4/60" />
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-3 text-[13px]">
                  <div>
                    <dt className="flex items-center gap-1.5 text-ink-3">
                      <span className="w-2 h-2 rounded-full bg-chart-bar" aria-hidden="true" /> Creators
                    </dt>
                    <dd className="mt-0.5 font-semibold text-ink">{naira(k.creatorEarningsNaira)}</dd>
                  </div>
                  <div>
                    <dt className="flex items-center gap-1.5 text-ink-3">
                      <span className="w-2 h-2 rounded-full bg-ink-4/60" aria-hidden="true" /> Platform
                    </dt>
                    <dd className="mt-0.5 font-semibold text-ink">{naira(k.platformCommissionNaira)}</dd>
                  </div>
                </dl>
                {(k.bonusReadsCostNaira ?? 0) > 0 && (
                  <p className="mt-3 text-xs text-ink-3">
                    Creators’ total includes {naira(k.bonusReadsCostNaira)} MMS PLUS paid for reads made with bonus credits; the platform figure is after that cost.
                  </p>
                )}
              </Card>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <Stat label="Credits sold" value={k.totalCreditsPurchased.toLocaleString('en-NG')} hint="Bought by readers" />
                <Stat label="Bonus credits granted" value={k.totalPromoCreditsGranted.toLocaleString('en-NG')} hint="Referrals and promotions" />
                <Stat label="Credits used" value={k.totalCreditsConsumed.toLocaleString('en-NG')} hint={`${k.totalUnusedCredits.toLocaleString('en-NG')} still in wallets`} />
                <Stat label="Unused credit liability" value={naira(k.totalUnusedCreditValueNaira)} hint="Purchased, not yet spent" />
                <Stat label="Pending payments" value={k.pendingPaymentsCount} hint={`${k.failedPaymentsCount} failed`} />
                <Stat label="Referrals" value={k.totalReferrals} hint={`${k.rewardedReferrals} rewarded`} />
              </div>
            </div>
          </section>

          <div className="grid grid-cols-[minmax(0,1fr)] xl:grid-cols-2 gap-6">
            <section aria-labelledby="recent-reads">
              <div className="flex items-center justify-between mb-3">
                <h2 id="recent-reads" className="font-sans text-[15px] font-semibold text-ink">
                  Latest unlocks
                </h2>
                <button type="button" onClick={() => onOpen('payments')} className="text-[13px] font-medium text-brass-ink hover:underline underline-offset-2 cursor-pointer">
                  All activity
                </button>
              </div>
              <Card className="divide-y divide-line">
                {data.unlocks.slice(0, 6).map((u) => (
                  <div key={u.id} className="flex items-center gap-3 px-4 py-3">
                    <FileText className="w-4 h-4 text-ink-4 shrink-0" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <Link to={`/articles/${u.articleSlug}`} className="block truncate text-sm text-ink hover:underline">
                        {u.articleTitle}
                      </Link>
                      <div className="text-xs text-ink-3 truncate">
                        {u.readerName} · {timeAgo(u.unlockedAt)}
                      </div>
                    </div>
                    <span className="font-mono text-xs text-ink-2 tabular-nums">{u.creditsCharged} cr</span>
                  </div>
                ))}
                {data.unlocks.length === 0 && <p className="px-4 py-6 text-sm text-ink-3">No unlocks yet.</p>}
              </Card>
            </section>

            <section aria-labelledby="recent-payments">
              <div className="flex items-center justify-between mb-3">
                <h2 id="recent-payments" className="font-sans text-[15px] font-semibold text-ink">
                  Latest top-ups
                </h2>
                <button type="button" onClick={() => onOpen('payments')} className="text-[13px] font-medium text-brass-ink hover:underline underline-offset-2 cursor-pointer">
                  All payments
                </button>
              </div>
              <Card className="divide-y divide-line">
                {data.payments.slice(0, 6).map((p) => (
                  <div key={p.id} className="flex items-center gap-3 px-4 py-3">
                    <Receipt className="w-4 h-4 text-ink-4 shrink-0" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm text-ink">
                        {p.userName ?? 'Reader'} · {p.packageName ?? 'Credits'}
                      </div>
                      <div className="text-xs text-ink-3">{timeAgo(p.createdAt)}</div>
                    </div>
                    <span className="font-mono text-xs text-ink-2 tabular-nums">{naira(p.amountNaira)}</span>
                    <Badge tone={statusTone(p.status)}>{p.status}</Badge>
                  </div>
                ))}
                {data.payments.length === 0 && <p className="px-4 py-6 text-sm text-ink-3">No payments yet.</p>}
              </Card>
            </section>
          </div>
        </>
      )}

      <section aria-labelledby="integrations">
        <h2 id="integrations" className="font-sans text-[15px] font-semibold text-ink mb-3">
          Integrations
        </h2>
        <div className="grid md:grid-cols-3 gap-3">
          {integrations.map((i) => (
            <Card key={i.name} className="p-4">
              <div className="flex items-center gap-2">
                {i.ok ? <CheckCircle2 className="w-4 h-4 text-positive" aria-hidden="true" /> : <XCircle className="w-4 h-4 text-negative" aria-hidden="true" />}
                <span className="text-sm font-semibold text-ink">{i.name}</span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-ink-3">{i.detail ?? (i.ok ? 'Connected and working.' : `Not set up. ${i.fix}`)}</p>
              {i.problems?.map((p) => (
                <p key={p} className="mt-1.5 text-xs leading-relaxed text-negative">
                  {p}
                </p>
              ))}
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}
