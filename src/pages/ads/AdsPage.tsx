import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { BadgeCheck, Building2, Plus, Rocket, Trash2, Users, Wallet } from 'lucide-react';
import { Alert, Badge, Button, buttonClass, Card, EmptyState, errorMessage, Field, Input, Page, PageHeader, Select, Skeleton, Stat, statusTone, Table, Tabs } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { date, dateTime, naira } from '../../lib/format.ts';
import { isPublisherRole, useSession } from '../../lib/session.tsx';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import type { AdAccount, AdBilling, Campaign } from '../../types/mms.ts';
import { CampaignRow, goToCheckout, VERIFICATION_LABEL } from './shared.tsx';

type Tab = 'promotions' | 'ads' | 'billing' | 'team';

export function AdsPage() {
  useDocumentTitle('Promote and advertise');
  const { user, settings } = useSession();
  const [params, setParams] = useSearchParams();
  const creator = isPublisherRole(user?.role);
  const tab = (params.get('tab') as Tab | null) ?? (creator ? 'promotions' : 'ads');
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
  const promotions = campaigns?.filter((c) => c.kind === 'promotion') ?? [];
  const ads = campaigns?.filter((c) => c.kind === 'ad') ?? [];
  const tabs: Array<{ id: Tab; label: string; count?: number }> = [
    ...(creator ? [{ id: 'promotions' as const, label: 'Story promotions', count: promotions.filter((c) => c.status === 'active').length }] : []),
    { id: 'ads', label: 'Business ads', count: ads.filter((c) => c.status === 'active').length },
    { id: 'billing', label: 'Billing' },
    ...(business ? [{ id: 'team' as const, label: 'Team' }] : []),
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
          <BusinessSignup onCreated={load} />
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
          {account.verificationNote && account.verificationStatus !== 'verified' && `. ${account.verificationNote}`}
        </span>
        <span className="font-mono text-[13px]">Balance {naira(account.balanceNaira)}</span>
      </div>
    </Alert>
  );
}

const BUSINESS_TYPES = ['Shipping line or agency', 'Freight forwarding', 'Customs brokerage', 'Terminal or port services', 'Logistics and haulage', 'Insurance', 'Banking and finance', 'Energy', 'Government or regulator', 'Events and training', 'Other'];

function BusinessSignup({ onCreated }: { onCreated: () => void }) {
  const { user } = useSession();
  const [form, setForm] = useState({ businessName: '', category: BUSINESS_TYPES[0], website: '', phone: '', registrationNumber: '', address: '', acceptTerms: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof form, v: string | boolean) => setForm((f) => ({ ...f, [k]: v }));
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.ads.createAccount(form);
      onCreated();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="grid lg:grid-cols-[minmax(0,1fr)_340px] gap-8 items-start">
      <Card className="p-6 sm:p-8">
        <h2 className="font-sans text-[18px] font-semibold text-ink flex items-center gap-2">
          <Building2 className="w-5 h-5 text-brass-ink" /> Set up a business account
        </h2>
        <p className="mt-1.5 text-sm text-ink-2">We verify every advertiser before their ads run. Readers see your business name on each ad.</p>
        {!user?.emailVerified && <Alert tone="warning" className="mt-5">Confirm your email address first. Check your inbox for the link.</Alert>}
        <div className="mt-6 grid sm:grid-cols-2 gap-4">
          <Field label="Business name">{(id) => <Input id={id} value={form.businessName} onChange={(e) => set('businessName', e.target.value)} />}</Field>
          <Field label="What the business does">
            {(id) => (
              <Select id={id} value={form.category} onChange={(e) => set('category', e.target.value)}>
                {BUSINESS_TYPES.map((b) => (
                  <option key={b}>{b}</option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Website" hint="Optional">{(id) => <Input id={id} value={form.website} onChange={(e) => set('website', e.target.value)} placeholder="https://…" />}</Field>
          <Field label="Phone">{(id) => <Input id={id} value={form.phone} onChange={(e) => set('phone', e.target.value)} placeholder="+234 …" />}</Field>
          <Field label="CAC registration number" hint="Speeds up verification">{(id) => <Input id={id} value={form.registrationNumber} onChange={(e) => set('registrationNumber', e.target.value)} placeholder="RC …" />}</Field>
          <Field label="Business address">{(id) => <Input id={id} value={form.address} onChange={(e) => set('address', e.target.value)} />}</Field>
        </div>
        <label className="mt-6 flex items-start gap-3 text-[13.5px] text-ink-2 cursor-pointer">
          <input type="checkbox" className="mt-1 w-4 h-4" checked={form.acceptTerms} onChange={(e) => set('acceptTerms', e.target.checked)} />
          <span>
            I accept the{' '}
            <Link to="/terms#advertising" className="underline">
              advertising terms
            </Link>{' '}
            and confirm I can act for this business.
          </span>
        </label>
        {error && <Alert tone="error" className="mt-4">{error}</Alert>}
        <Button className="mt-5" onClick={submit} loading={busy} disabled={!form.acceptTerms}>
          Send for verification
        </Button>
      </Card>
      <aside className="rounded-xl bg-midnight text-paper p-6 grain relative overflow-hidden">
        <div className="relative space-y-4 text-[14px] leading-relaxed text-mist">
          <div className="eyebrow text-gold">How ads work</div>
          <p>
            <strong className="text-paper">Reach decision makers.</strong> MMS PLUS readers work in shipping, ports, customs, logistics and trade finance.
          </p>
          <p>
            <strong className="text-paper">Pay for what is seen.</strong> We count an impression when half the ad is on screen for a second, and filter bots and repeat views.
          </p>
          <p>
            <strong className="text-paper">Stay in control.</strong> Set a total budget and an optional daily limit. Pause or end at any time; what is left comes back.
          </p>
        </div>
      </aside>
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
                  </tr>
                </thead>
                <tbody>
                  {billing.payments.map((p) => (
                    <tr key={p.id}>
                      <td className="text-ink-3 whitespace-nowrap">{date(p.createdAt)}</td>
                      <td className="font-mono text-xs">{p.ref}</td>
                      <td>
                        <Badge tone={statusTone(p.status)}>{p.status}</Badge>
                      </td>
                      <td className="text-right font-mono">{naira(p.amountNaira)}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </Card>
          )}
        </div>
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
          <p className="mt-4 text-xs text-ink-4">
            Need a refund of your balance? <Link to="/support" className="underline">Contact support</Link>.
          </p>
        </Card>
      </div>
    </div>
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

