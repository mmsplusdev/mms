import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { BadgeCheck, Bell, Building2, FileText, Plus, Receipt, Rocket, Trash2, Undo2, Users, Wallet } from 'lucide-react';
import { Alert, Badge, Button, buttonClass, Card, EmptyState, errorMessage, Field, Input, Page, PageHeader, Select, Skeleton, Stat, statusTone, Table, Tabs, Textarea } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { countryName, formatPhone } from '../../lib/businessValidation.ts';
import { date, dateTime, naira } from '../../lib/format.ts';
import { isPublisherRole, useSession } from '../../lib/session.tsx';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import { AD_DOCUMENT_KINDS, AD_REJECTION_REASONS, type AdAccount, type AdAccountEvent, type AdBilling, type AdRefundRequest, type Campaign } from '../../types/mms.ts';
import { AdsOverviewPanel } from './AdsOverview.tsx';
import { BusinessForm } from './BusinessForm.tsx';
import { CampaignRow, goToCheckout, VERIFICATION_LABEL, VerificationBadge } from './shared.tsx';

type Tab = 'overview' | 'promotions' | 'ads' | 'billing' | 'business' | 'team';

export function AdsPage() {
  useDocumentTitle('Promote and advertise');
  const { user, settings } = useSession();
  const [params, setParams] = useSearchParams();
  const creator = isPublisherRole(user?.role);
  const setTab = (t: Tab) => setParams({ tab: t }, { replace: true });
  const [accounts, setAccounts] = useState<AdAccount[] | null>(null);
  const [campaigns, setCampaigns] = useState<Campaign[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api.ads.accounts().then((r) => setAccounts(r.accounts)).catch((err) => setError(errorMessage(err)));
    api.ads.campaigns().then((r) => setCampaigns(r.campaigns)).catch((err) => setError(errorMessage(err)));
  }, []);
  useEffect(load, [load]);

  const business = accounts?.find((a) => a.kind === 'business') ?? null;
  const creatorAccount = accounts?.find((a) => a.kind === 'creator') ?? null;
  const asked = params.get('tab') as Tab | null;
  const needsBusiness: Tab[] = ['overview', 'business', 'team'];
  const tab: Tab = asked && (!needsBusiness.includes(asked) || business) ? asked : business ? 'overview' : creator ? 'promotions' : 'ads';
  const promotions = campaigns?.filter((c) => c.kind === 'promotion') ?? [];
  const ads = campaigns?.filter((c) => c.kind === 'ad') ?? [];
  const tabs: Array<{ id: Tab; label: string; count?: number }> = [
    ...(business ? [{ id: 'overview' as const, label: 'Overview' }] : []),
    ...(creator ? [{ id: 'promotions' as const, label: 'Story promotions', count: promotions.filter((c) => c.status === 'active').length }] : []),
    { id: 'ads', label: 'Business ads', count: ads.filter((c) => c.status === 'active').length },
    { id: 'billing', label: 'Billing' },
    ...(business ? [{ id: 'business' as const, label: 'Business details' }, { id: 'team' as const, label: 'Team' }] : []),
  ];

  return (
    <Page>
      <PageHeader
        eyebrow="Ads Manager"
        title="Promote and advertise"
        actions={
          <>
            {creator && (
              <Link to="/ads/new?kind=promotion" className={buttonClass('secondary')}>
                <Rocket className="w-4 h-4" /> Promote a story
              </Link>
            )}
            {business && (
              <Link to={`/ads/new?kind=ad&account=${business.id}`} className={buttonClass('primary')}>
                <Plus className="w-4 h-4" /> New ad
              </Link>
            )}
          </>
        }
      >
        Every promotion is labelled <strong>Sponsored</strong> and every ad <strong>Advertisement</strong>. You pay in advance and are charged only for valid
        impressions{settings ? `, from ${naira(settings.promotionCpmNaira)} per 1,000 for story promotion and ${naira(settings.adCpmNaira)} for ads` : ''}. Unspent
        budget comes back to your balance.
      </PageHeader>

      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      {error && <Alert tone="error" className="mb-6">{error}</Alert>}

      {!accounts || !campaigns ? (
        <Skeleton className="h-64 rounded-xl" />
      ) : tab === 'overview' && business ? (
        <AdsOverviewPanel account={business} onEditBusiness={() => setTab('business')} />
      ) : tab === 'business' && business ? (
        <BusinessPanel account={business} onSaved={load} />
      ) : tab === 'promotions' && creator ? (
        <CampaignList
          campaigns={promotions}
          empty={
            <EmptyState
              title="Reach more readers"
              art={<Rocket className="w-10 h-10 mx-auto mb-3 text-brass-ink" />}
              action={
                <Link to="/ads/new?kind=promotion" className={buttonClass('primary')}>
                  Promote a story
                </Link>
              }
            >
              Put one of your published stories in front of readers on the home feed, section pages and story pages. Start from{' '}
              {settings ? naira(settings.campaignMinBudgetNaira) : 'a small budget'}.
            </EmptyState>
          }
        />
      ) : tab === 'ads' ? (
        business ? (
          <>
            <AccountBanner account={business} />
            <CampaignList
              campaigns={ads}
              empty={
                <EmptyState
                  title="No ads yet"
                  action={
                    <Link to={`/ads/new?kind=ad&account=${business.id}`} className={buttonClass('primary')}>
                      Create your first ad
                    </Link>
                  }
                >
                  You can prepare ads while we verify your business. They start running after verification and review.
                </EmptyState>
              }
            />
          </>
        ) : (
          <BusinessSignup
            onCreated={() => {
              load();
              setTab('overview');
            }}
          />
        )
      ) : tab === 'billing' ? (
        <BillingPanel accounts={[...(creatorAccount ? [creatorAccount] : []), ...(business ? [business] : [])]} />
      ) : business ? (
        <TeamPanel account={business} />
      ) : null}
    </Page>
  );
}

function CampaignList({ campaigns, empty }: { campaigns: Campaign[]; empty: React.ReactNode }) {
  if (!campaigns.length) return <>{empty}</>;
  const live = campaigns.filter((c) => c.status === 'active');
  const spent = campaigns.reduce((n, c) => n + c.spentNaira, 0);
  const imps = campaigns.reduce((n, c) => n + c.metrics.impressions, 0);
  const clicks = campaigns.reduce((n, c) => n + c.metrics.clicks, 0);
  return (
    <>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <Stat label="Running now" value={live.length} />
        <Stat label="Valid impressions" value={imps.toLocaleString('en-NG')} />
        <Stat label="Clicks" value={clicks.toLocaleString('en-NG')} hint={imps ? `${((clicks / imps) * 100).toFixed(2)}% click rate` : undefined} />
        <Stat label="Spent" value={naira(spent)} accent />
      </div>
      <Card className="p-2">
        <Table>
          <thead>
            <tr>
              <th>Campaign</th>
              <th>Status</th>
              <th className="text-right">Impressions</th>
              <th className="text-right">Clicks</th>
              <th className="text-right">CTR</th>
              <th>Budget</th>
            </tr>
          </thead>
          <tbody>
            {campaigns.map((c) => (
              <CampaignRow key={c.id} c={c} />
            ))}
          </tbody>
        </Table>
      </Card>
    </>
  );
}

function AccountBanner({ account }: { account: AdAccount }) {
  const tone = account.verificationStatus === 'verified' ? 'success' : account.verificationStatus === 'pending' ? 'info' : 'warning';
  return (
    <Alert tone={tone} className="mb-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span>
          <strong>{account.businessName}</strong> · {VERIFICATION_LABEL[account.verificationStatus]}
          {account.verificationStatus === 'pending' && '. An editor checks new businesses, usually within one working day.'}
          {account.verificationStatus === 'rejected' && (
            <>
              . See{' '}
              <Link to="/ads?tab=business" className="underline">
                Business details
              </Link>{' '}
              for what to fix.
            </>
          )}
        </span>
        <span className="font-mono text-[13px]">Balance {naira(account.balanceNaira)}</span>
      </div>
    </Alert>
  );
}

function BusinessSignup({ onCreated }: { onCreated: () => void }) {
  return (
    <div className="grid lg:grid-cols-[minmax(0,1fr)_340px] gap-8 items-start">
      <BusinessForm onSaved={onCreated} />
      <aside className="rounded-xl bg-midnight text-paper p-6 grain relative overflow-hidden">
        <div className="relative space-y-4 text-[14px] leading-relaxed text-mist">
          <div className="eyebrow text-gold">How ads work</div>
          <p>
            <strong className="text-paper">Reach decision makers.</strong> MMS PLUS readers are policymakers, executives, professionals and investors across the public and private sectors.
          </p>
          <p>
            <strong className="text-paper">Verified first.</strong> We check every business before its ads run, usually within one working day. You can prepare ads meanwhile.
          </p>
          <p>
            <strong className="text-paper">AI writing help with Premium.</strong> The AI drafts your ad and your business description from a few words. You choose a version
            and change what you like.
          </p>
          <p>
            <strong className="text-paper">Pay for what is seen.</strong> We count an impression when half the ad is on screen for a second, and filter bots and repeat views.
          </p>
          <p>
            <strong className="text-paper">Stay in control.</strong> Prepay into your ad balance, set a total budget and an optional daily limit, and pause or end at any time. What is left
            comes back.
          </p>
        </div>
      </aside>
    </div>
  );
}

const EVENT_LABEL: Record<string, string> = {
  submitted: 'Sent for verification',
  resubmitted: 'Sent back after changes',
  updated: 'Details changed, checking again',
  verified: 'Verified',
  rejected: 'Changes needed',
  suspended: 'Suspended',
  reinstated: 'Suspension lifted',
  pending: 'Back in the queue',
};

/** The business profile: details, documents and the verification history, with editing for the owner. */
function BusinessPanel({ account, onSaved }: { account: AdAccount; onSaved: () => void }) {
  const [editing, setEditing] = useState(account.verificationStatus === 'rejected' && account.role === 'owner');
  const [events, setEvents] = useState<AdAccountEvent[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    api.ads
      .history(account.id)
      .then((r) => setEvents(r.events))
      .catch(() => setEvents([]));
  }, [account.id, account.verificationStatus]);
  const reasons = account.rejectionReasons.map((id) => AD_REJECTION_REASONS.find((r) => r.id === id)?.label ?? id);
  const owner = account.role === 'owner';

  return (
    <div className="grid lg:grid-cols-[minmax(0,1fr)_340px] gap-6 items-start">
      <div className="space-y-4 min-w-0">
        {notice && <Alert tone="success">{notice}</Alert>}
        {account.verificationStatus === 'rejected' && (
          <Alert tone="warning">
            <strong>What to fix before we can verify {account.businessName}</strong>
            {reasons.length > 0 && (
              <ul className="mt-1 list-disc pl-5">
                {reasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            )}
            {account.verificationNote && <p className="mt-1 italic">“{account.verificationNote}”</p>}
          </Alert>
        )}
        {editing ? (
          <BusinessForm
            account={account}
            onCancel={() => setEditing(false)}
            onSaved={(a) => {
              setEditing(false);
              setNotice(
                a.verificationStatus === 'pending' && account.verificationStatus !== 'pending'
                  ? 'Saved and sent for verification. We will email you when it is checked.'
                  : 'Saved.'
              );
              onSaved();
            }}
          />
        ) : (
          <Card className="p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-sans text-[18px] font-semibold text-ink flex items-center gap-2">
                  <Building2 className="w-5 h-5 text-brass-ink" /> {account.businessName}
                </h2>
                <div className="mt-1.5">
                  <VerificationBadge status={account.verificationStatus} />
                </div>
              </div>
              {owner && account.verificationStatus !== 'suspended' && (
                <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
                  {account.verificationStatus === 'rejected' ? 'Fix and resubmit' : 'Edit details'}
                </Button>
              )}
            </div>
            <dl className="mt-5 grid sm:grid-cols-2 gap-x-6 gap-y-3 text-[14px]">
              {(
                [
                  ['Category', account.category === 'Other' ? account.categoryOther || 'Other' : account.category],
                  ['Website', account.website || '—'],
                  ['Contact', account.contactName || '—'],
                  ['Phone', account.phone ? formatPhone(account.phone) : '—'],
                  ['Business email', account.businessEmail || '—'],
                  ['Registration', account.registrationNumber || '—'],
                  ['Address', [account.address, account.city, countryName(account.country)].filter(Boolean).join(', ')],
                ] as Array<[string, string]>
              ).map(([k, v]) => (
                <div key={k} className="min-w-0">
                  <dt className="text-xs text-ink-3">{k}</dt>
                  <dd className="text-ink break-words">{v}</dd>
                </div>
              ))}
            </dl>
            {account.description && <p className="mt-4 text-[14px] text-ink-2 leading-relaxed">{account.description}</p>}
            <div className="mt-5">
              <div className="text-xs text-ink-3">Documents</div>
              {account.documents.length ? (
                <ul className="mt-1.5 space-y-1.5">
                  {account.documents.map((d) => (
                    <li key={d.assetId} className="flex items-center gap-2 text-[13.5px]">
                      <FileText className="w-4 h-4 text-ink-3" />
                      <a href={api.ads.documentUrl(account.id, d.assetId)} target="_blank" rel="noreferrer" className="underline truncate">
                        {d.name}
                      </a>
                      <span className="text-xs text-ink-4">{AD_DOCUMENT_KINDS.find((k) => k.id === d.kind)?.label}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-[13.5px] text-ink-3">None uploaded. A CAC certificate speeds up verification.</p>
              )}
            </div>
          </Card>
        )}
      </div>
      <Card className="p-5">
        <h3 className="font-sans text-[15px] font-semibold text-ink">Verification history</h3>
        {!events ? (
          <Skeleton className="h-24 mt-3" />
        ) : events.length === 0 ? (
          <p className="mt-2 text-sm text-ink-3">Nothing yet.</p>
        ) : (
          <ol className="mt-3 space-y-3">
            {events.map((e, i) => (
              <li key={i} className="text-[13.5px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-ink">{EVENT_LABEL[e.status] ?? e.status}</span>
                  <span className="text-xs text-ink-4">{date(e.createdAt)}</span>
                </div>
                {e.reasons.length > 0 && (
                  <ul className="mt-0.5 list-disc pl-5 text-ink-2">
                    {e.reasons.map((r) => (
                      <li key={r}>{AD_REJECTION_REASONS.find((x) => x.id === r)?.label ?? r}</li>
                    ))}
                  </ul>
                )}
                {e.note && <p className="mt-0.5 text-ink-2">{e.note}</p>}
              </li>
            ))}
          </ol>
        )}
        {account.verificationStatus === 'suspended' && owner && <AdAccountAppeal account={account} />}
      </Card>
    </div>
  );
}

function AdAccountAppeal({ account }: { account: AdAccount }) {
  const [message, setMessage] = useState('');
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    setError(null);
    try {
      setSent((await api.appeal({ targetType: 'ad_account', targetId: account.id, message })).message);
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  return (
    <div className="mt-5 pt-4 border-t border-line space-y-2">
      <h4 className="text-[14px] font-semibold text-ink">Appeal the suspension</h4>
      {sent ? (
        <Alert tone="success">{sent}</Alert>
      ) : (
        <>
          <Textarea rows={3} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Tell us why the account should be reinstated." maxLength={4000} />
          {error && <Alert tone="error">{error}</Alert>}
          <Button size="sm" onClick={send} disabled={message.trim().length < 20}>
            Send appeal
          </Button>
        </>
      )}
    </div>
  );
}

function BillingPanel({ accounts }: { accounts: AdAccount[] }) {
  const { settings } = useSession();
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? '');
  const [billing, setBilling] = useState<AdBilling | null>(null);
  const [amount, setAmount] = useState('10000');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!accountId) return;
    setBilling(null);
    api.ads.billing(accountId).then(setBilling).catch((err) => setError(errorMessage(err)));
  }, [accountId]);
  const account = useMemo(() => accounts.find((a) => a.id === accountId), [accounts, accountId]);
  if (!accounts.length) {
    return (
      <EmptyState title="No ad balance yet" art={<Wallet className="w-10 h-10 mx-auto mb-3 text-ink-4" />}>
        Your balance appears here after you promote a story or set up a business account.
      </EmptyState>
    );
  }
  const topUp = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.ads.topUp(accountId, Number(amount));
      if ((await goToCheckout(r, settings?.paystackPublicKey)) === 'cancelled') setBusy(false);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };
  const canPay = account && (account.role === 'owner' || account.role === 'manager') && (account.kind === 'creator' || account.verificationStatus === 'verified');
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end gap-4">
        {accounts.length > 1 && (
          <Field label="Account">
            {(id) => (
              <Select id={id} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.kind === 'creator' ? 'Story promotion balance' : a.businessName}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
      </div>
      <div className="grid lg:grid-cols-[minmax(0,1fr)_340px] gap-6 items-start">
        <div className="space-y-6">
          <Card className="p-2">
            <h3 className="px-3 pt-3 font-sans text-[15px] font-semibold text-ink">Ledger</h3>
            {!billing ? (
              <Skeleton className="h-40 m-3" />
            ) : billing.ledger.length === 0 ? (
              <p className="p-3 text-sm text-ink-3">No entries yet.</p>
            ) : (
              <Table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Entry</th>
                    <th className="text-right">Amount</th>
                    <th className="text-right">Balance after</th>
                  </tr>
                </thead>
                <tbody>
                  {billing.ledger.map((l) => (
                    <tr key={l.id}>
                      <td className="whitespace-nowrap text-ink-3">{dateTime(l.createdAt)}</td>
                      <td>
                        <div className="text-ink">{l.description}</div>
                        <div className="text-xs text-ink-4 font-mono">
                          {l.entryType} · {l.entryRef}
                        </div>
                      </td>
                      <td className={`text-right font-mono tabular-nums ${l.amountNaira < 0 ? 'text-ink-2' : 'text-positive'}`}>
                        {l.amountNaira > 0 ? '+' : ''}
                        {naira(l.amountNaira)}
                      </td>
                      <td className="text-right font-mono tabular-nums">{naira(l.balanceAfterNaira)}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
          {billing && billing.payments.length > 0 && (
            <Card className="p-2">
              <h3 className="px-3 pt-3 font-sans text-[15px] font-semibold text-ink">Payments</h3>
              <Table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Reference</th>
                    <th>Status</th>
                    <th className="text-right">Amount</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {billing.payments.map((p) => (
                    <tr key={p.id}>
                      <td className="text-ink-3 whitespace-nowrap">{date(p.createdAt)}</td>
                      <td className="font-mono text-xs">{p.ref}</td>
                      <td>
                        <Badge tone={statusTone(p.status)}>{p.status === 'verified' ? 'paid' : p.status}</Badge>
                      </td>
                      <td className="text-right font-mono">{naira(p.amountNaira)}</td>
                      <td className="text-right">
                        {p.status === 'verified' && (
                          <Link to={`/receipts/${encodeURIComponent(p.ref)}`} className="inline-flex items-center gap-1 text-xs underline text-ink-2 whitespace-nowrap">
                            <Receipt className="w-3.5 h-3.5" /> Receipt
                          </Link>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </Card>
          )}
        </div>
        <div className="space-y-6">
        <Card className="p-6">
          <div className="text-xs text-ink-3">Available balance</div>
          <div className="mt-1 font-mono text-[34px] font-semibold tracking-tight text-ink">{naira(billing?.account.balanceNaira ?? account?.balanceNaira ?? 0)}</div>
          <p className="mt-2 text-[13px] text-ink-3">Money waiting to go into a campaign. Separate from your reading credits.</p>
          {canPay ? (
            <div className="mt-5 space-y-3">
              <Field label="Top up (₦)">{(id) => <Input id={id} type="number" min={1000} step={1000} value={amount} onChange={(e) => setAmount(e.target.value)} />}</Field>
              {error && <Alert tone="error">{error}</Alert>}
              <Button className="w-full" variant="gold" onClick={topUp} loading={busy} disabled={Number(amount) < 1000}>
                Pay with Paystack
              </Button>
            </div>
          ) : (
            account?.kind === 'business' && <p className="mt-4 text-[13px] text-ink-2">You can top up once the business is verified.</p>
          )}
        </Card>
        {account && billing && (
          <>
            {account.role === 'owner' && <RefundRequestCard account={billing.account} onDone={() => api.ads.billing(accountId).then(setBilling)} />}
            {canManageAlerts(account) && <LowBalanceCard account={billing.account} />}
          </>
        )}
        </div>
      </div>
    </div>
  );
}

const canManageAlerts = (a: AdAccount) => a.role === 'owner' || a.role === 'manager';

/** Unused balance back to the advertiser's bank. Finance pays it and records the reference. */
function RefundRequestCard({ account, onDone }: { account: AdAccount; onDone: () => void }) {
  const [open, setOpen] = useState<AdRefundRequest | null | undefined>(undefined);
  const [show, setShow] = useState(false);
  const [form, setForm] = useState({ amount: '', reason: '', bank: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.ads
      .overview(account.id)
      .then((o) => setOpen(o.refundRequest))
      .catch(() => setOpen(null));
  }, [account.id, account.balanceNaira]);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.ads.requestRefund(account.id, { amountNaira: Number(form.amount), reason: form.reason, bankDetails: form.bank });
      setOpen(r.request);
      setShow(false);
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const cancel = async () => {
    if (!open) return;
    await api.ads.cancelRefund(open.id);
    setOpen(null);
  };
  if (open === undefined) return null;
  return (
    <Card className="p-5">
      <h3 className="font-sans text-[15px] font-semibold text-ink flex items-center gap-2">
        <Undo2 className="w-4 h-4 text-brass-ink" /> Refund unused balance
      </h3>
      {open?.status === 'open' ? (
        <div className="mt-2 space-y-2 text-[13.5px] text-ink-2">
          <p>
            You asked for <strong>{naira(open.amountNaira)}</strong> on {date(open.createdAt)} (ref <span className="font-mono">{open.ref}</span>). Our finance team usually pays within
            five working days.
          </p>
          <Button size="sm" variant="ghost" onClick={cancel}>
            Withdraw the request
          </Button>
        </div>
      ) : (
        <>
          {open?.status === 'paid' && <p className="mt-2 text-[13px] text-positive">Your last refund of {naira(open.amountNaira)} was paid on {date(open.resolvedAt ?? open.createdAt)}.</p>}
          {open?.status === 'rejected' && <p className="mt-2 text-[13px] text-ink-2">Your last request was declined: {open.adminNote}</p>}
          <p className="mt-2 text-[13px] text-ink-3">
            Money on your balance is yours. Budget inside a live campaign comes back to the balance when the campaign ends.
          </p>
          {account.balanceNaira <= 0 ? (
            <p className="mt-3 text-[13px] text-ink-3">There is no unused balance to refund.</p>
          ) : !show ? (
            <Button className="mt-3" size="sm" variant="secondary" onClick={() => (setShow(true), setForm((f) => ({ ...f, amount: String(account.balanceNaira) })))}>
              Ask for a refund
            </Button>
          ) : (
            <div className="mt-3 space-y-3">
              <Field label="Amount (₦)" hint={`Up to ${naira(account.balanceNaira)}`}>
                {(id) => <Input id={id} type="number" inputMode="decimal" min={100} max={account.balanceNaira} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />}
              </Field>
              <Field label="Why">{(id) => <Input id={id} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} maxLength={500} placeholder="Campaign finished early" />}</Field>
              <Field label="Bank, account number and account name" hint="The account must belong to you or the business.">
                {(id) => <Textarea id={id} rows={2} value={form.bank} onChange={(e) => setForm({ ...form, bank: e.target.value })} maxLength={300} />}
              </Field>
              {error && <Alert tone="error">{error}</Alert>}
              <div className="flex gap-2">
                <Button size="sm" onClick={submit} loading={busy} disabled={!Number(form.amount) || form.reason.trim().length < 5 || form.bank.trim().length < 10}>
                  Send request
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setShow(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </Card>
  );
}

function LowBalanceCard({ account }: { account: AdAccount }) {
  const [value, setValue] = useState(String(account.lowBalanceNaira));
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setError(null);
    try {
      const r = await api.ads.setLowBalanceAlert(account.id, Number(value) || 0);
      setSaved(r.lowBalanceNaira ? `We will tell you when funds for live campaigns fall below ${naira(r.lowBalanceNaira)}.` : 'Low-balance alerts are off.');
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  return (
    <Card className="p-5">
      <h3 className="font-sans text-[15px] font-semibold text-ink flex items-center gap-2">
        <Bell className="w-4 h-4 text-brass-ink" /> Low-balance alert
      </h3>
      <p className="mt-1 text-[13px] text-ink-3">We notify and email you once when the money left for your live campaigns drops below this amount. Set 0 to switch it off.</p>
      <div className="mt-3 flex items-end gap-2">
        <Field label="Alert below (₦)">
          {(id) => <Input id={id} type="number" inputMode="numeric" min={0} step={1000} value={value} onChange={(e) => (setValue(e.target.value), setSaved(null))} className="w-36" />}
        </Field>
        <Button size="sm" variant="secondary" onClick={save}>
          Save
        </Button>
      </div>
      {saved && <p className="mt-2 text-[13px] text-positive">{saved}</p>}
      {error && <Alert tone="error" className="mt-2">{error}</Alert>}
    </Card>
  );
}

function TeamPanel({ account }: { account: AdAccount }) {
  const [team, setTeam] = useState<AdAccount | null>(null);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'manager' | 'viewer'>('viewer');
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    api.ads.team(account.id).then((r) => setTeam(r.account)).catch((err) => setError(errorMessage(err)));
  }, [account.id]);
  useEffect(load, [load]);
  const add = async () => {
    setError(null);
    try {
      await api.ads.addMember(account.id, email, role);
      setEmail('');
      load();
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  const remove = async (userId: string) => {
    await api.ads.removeMember(account.id, userId);
    load();
  };
  const owner = account.role === 'owner';
  return (
    <div className="grid lg:grid-cols-[minmax(0,1fr)_340px] gap-6 items-start">
      <Card className="p-2">
        <Table>
          <thead>
            <tr>
              <th>Person</th>
              <th>Access</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {team && (
              <tr>
                <td>
                  <div className="font-medium text-ink">{team.ownerName}</div>
                  <div className="text-xs text-ink-3">{team.ownerEmail}</div>
                </td>
                <td>
                  <Badge tone="gold">Owner</Badge>
                </td>
                <td />
              </tr>
            )}
            {team?.members?.map((m) => (
              <tr key={m.userId}>
                <td>
                  <div className="font-medium text-ink">{m.name}</div>
                  <div className="text-xs text-ink-3">{m.email}</div>
                </td>
                <td>
                  <Badge>{m.role === 'manager' ? 'Manager' : 'Viewer'}</Badge>
                </td>
                <td className="text-right">
                  {owner && (
                    <button type="button" onClick={() => remove(m.userId)} aria-label={`Remove ${m.name}`} className="p-1.5 text-ink-3 hover:text-negative cursor-pointer">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
      <Card className="p-6">
        <h3 className="font-sans text-[15px] font-semibold text-ink flex items-center gap-2">
          <Users className="w-4 h-4 text-brass-ink" /> Add someone
        </h3>
        <p className="mt-1 text-[13px] text-ink-3">Managers create campaigns and pay. Viewers see reports only. They need an MMS PLUS account.</p>
        {owner ? (
          <div className="mt-4 space-y-3">
            <Field label="Their email">{(id) => <Input id={id} type="email" value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
            <Field label="Access">
              {(id) => (
                <Select id={id} value={role} onChange={(e) => setRole(e.target.value as 'manager' | 'viewer')}>
                  <option value="viewer">Viewer: reports only</option>
                  <option value="manager">Manager: campaigns and billing</option>
                </Select>
              )}
            </Field>
            {error && <Alert tone="error">{error}</Alert>}
            <Button onClick={add} disabled={!email.includes('@')}>
              <BadgeCheck className="w-4 h-4" /> Give access
            </Button>
          </div>
        ) : (
          <p className="mt-4 text-sm text-ink-2">Only the account owner can change the team.</p>
        )}
      </Card>
    </div>
  );
}

