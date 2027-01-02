import { useCallback, useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, ExternalLink, FileText, Search, ShieldAlert } from 'lucide-react';
import { DailyBars } from '../../components/DailyBars.tsx';
import { Alert, Badge, Button, Card, EmptyState, errorMessage, Field, Input, Modal, Select, Spinner, Stat, statusTone, Table, Textarea } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { countryName, formatPhone } from '../../lib/businessValidation.ts';
import { date, dateTime, naira } from '../../lib/format.ts';
import { useSession } from '../../lib/session.tsx';
import {
  AD_DOCUMENT_KINDS,
  AD_REJECTION_REASONS,
  PLACEMENTS,
  type AdAccount,
  type AdAccountEvent,
  type AdBusinessCategory,
  type AdminAdAnalytics,
  type AdRefundRequest,
  type AdRiskSignal,
  type AdTransactionRow,
  type Campaign,
} from '../../types/mms.ts';
import { CampaignStatusBadge, VERIFICATION_LABEL, VerificationBadge } from '../ads/shared.tsx';
import { NoteDialog, type NoteRequest, useAdminAction } from './shared.tsx';

const INVALID_LABEL: Record<string, string> = {
  bot: 'Known bots and crawlers',
  automation: 'Automated browsers',
  too_fast: 'On screen under a second',
  repeat_view: 'Same reader within 10 minutes',
  excessive: 'Too many views from one reader',
  frequency_cap: 'Over the daily limit per reader',
  duplicate: 'Repeat of the same view',
  expired: 'Slot expired before it was seen',
  viewer_mismatch: 'Seen by a different session',
  budget_exhausted: 'Budget already used',
  daily_cap: 'Daily limit reached',
  not_active: 'Campaign not running',
  bad_token: 'Invalid or altered slot',
};

const placementLabel = (p: string) => PLACEMENTS.find((x) => x.id === p)?.label ?? p;
const deviceLabel = (d: string) => (d === 'mobile' ? 'Phones and tablets' : d === 'desktop' ? 'Computers' : 'Not recorded');

/* ------------------------------------------------------------------ */
/* Advertisers: verification queue and review                          */
/* ------------------------------------------------------------------ */

export function AdvertisersTab({ onChange }: { onChange: () => void }) {
  const [status, setStatus] = useState('pending');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<AdAccount[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const r = await api.admin.advertisers(status, q.trim());
      setRows(r.accounts);
      setCounts(r.counts);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [status, q]);
  useEffect(() => {
    const t = setTimeout(load, q ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  const filters: Array<[string, string]> = [
    ['pending', 'Waiting for checks'],
    ['rejected', 'Changes needed'],
    ['verified', 'Verified'],
    ['suspended', 'Suspended'],
    ['all', 'All'],
  ];

  return (
    <div>
      {error && <Alert tone="error" className="mb-3">{error}</Alert>}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Verification status">
          {filters.map(([v, l]) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={status === v}
              onClick={() => (setRows(null), setStatus(v))}
              className={`rounded-full border px-3 py-1.5 text-[13px] cursor-pointer ${status === v ? 'border-ink bg-ink text-canvas' : 'border-line-2 text-ink-2'}`}
            >
              {l}
              {v !== 'all' && counts[v] ? <span className="ml-1.5 font-mono text-[11.5px] opacity-80">{counts[v]}</span> : null}
            </button>
          ))}
        </div>
        <div className="relative ml-auto w-full sm:w-64">
          <Search className="w-4 h-4 absolute left-3 top-3 text-ink-4" aria-hidden="true" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, email or RC number" aria-label="Search businesses" className="pl-9" />
        </div>
      </div>
      {!rows ? (
        <Spinner />
      ) : rows.length === 0 ? (
        <EmptyState title="No business accounts here" />
      ) : (
        <Table>
          <thead>
            <tr>
              <th>Business</th>
              <th>Category</th>
              <th>Status</th>
              <th>Sent</th>
              <th className="text-right" />
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.id}>
                <td className="max-w-xs">
                  {/* The name opens the review too, so phones need not scroll the table sideways. */}
                  <button type="button" onClick={() => setOpen(a.id)} className="font-semibold text-left hover:underline cursor-pointer">
                    {a.businessName}
                  </button>
                  <div className="text-xs text-ink-3 truncate">
                    {a.ownerName} · {a.ownerEmail}
                  </div>
                </td>
                <td className="text-xs text-ink-2 max-w-[220px]">
                  {a.category === 'Other' ? `Other: ${a.categoryOther}` : a.category}
                  <div className="text-ink-3">
                    {a.documents.length} document{a.documents.length === 1 ? '' : 's'} · {a.campaignCount ?? 0} campaigns
                  </div>
                </td>
                <td>
                  <VerificationBadge status={a.verificationStatus} />
                  {a.resubmissions > 0 && <div className="text-xs text-ink-3 mt-1">Resubmitted {a.resubmissions}×</div>}
                </td>
                <td className="text-xs text-ink-3 whitespace-nowrap">{a.submittedAt ? dateTime(a.submittedAt) : '—'}</td>
                <td className="text-right">
                  <Button size="sm" variant={a.verificationStatus === 'pending' ? 'primary' : 'secondary'} onClick={() => setOpen(a.id)}>
                    {a.verificationStatus === 'pending' ? 'Review' : 'Open'}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      <AdvertiserDialog
        id={open}
        onClose={() => setOpen(null)}
        onDecided={async () => {
          await load();
          onChange();
        }}
      />
    </div>
  );
}

function AdvertiserDialog({ id, onClose, onDecided }: { id: string | null; onClose: () => void; onDecided: () => Promise<void> }) {
  const { user } = useSession();
  // Verifying, rejecting and suspending businesses is for super admins; finance can look.
  const canDecide = Boolean(user?.permissions.includes('admin'));
  const [data, setData] = useState<{ account: AdAccount; history: AdAccountEvent[]; risks: AdRiskSignal[]; campaigns: Campaign[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reasons, setReasons] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [mode, setMode] = useState<'none' | 'reject' | 'suspend'>('none');
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!id) return;
    api.admin
      .advertiser(id)
      .then(setData)
      .catch((err) => setError(errorMessage(err)));
  }, [id]);
  useEffect(() => {
    setData(null);
    setError(null);
    setReasons([]);
    setNote('');
    setMode('none');
    setDone(null);
    load();
  }, [load]);

  if (!id) return null;
  const a = data?.account;
  const decide = async (decision: 'verify' | 'reject' | 'suspend' | 'reinstate') => {
    if (!a) return;
    setBusy(decision);
    setError(null);
    try {
      const r = await api.admin.decideAdvertiser(a.id, decision, note.trim(), decision === 'reject' ? reasons : []);
      setDone(`${a.businessName}: ${VERIFICATION_LABEL[r.status] ?? r.status}. The owner has been told by email.`);
      setMode('none');
      setNote('');
      setReasons([]);
      load();
      await onDecided();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal open onClose={onClose} title={a ? a.businessName : 'Business'} width="max-w-3xl">
      {!data ? (
        error ? <Alert tone="error">{error}</Alert> : <Spinner />
      ) : (
        <div className="space-y-5">
          {done && <Alert tone="success">{done}</Alert>}
          <div className="flex flex-wrap items-center gap-2">
            <VerificationBadge status={a!.verificationStatus} />
            {a!.submittedAt && <span className="text-xs text-ink-3">Sent {dateTime(a!.submittedAt)}</span>}
            {a!.resubmissions > 0 && <Badge tone="amber">Resubmitted {a!.resubmissions}×</Badge>}
          </div>

          {data.risks.length > 0 && (
            <div className="rounded-lg border border-caution/40 bg-caution-soft/40 p-3">
              <div className="flex items-center gap-1.5 text-[13px] font-semibold text-ink">
                <ShieldAlert className="w-4 h-4 text-caution" /> Worth checking
              </div>
              <ul className="mt-1.5 space-y-1 text-[13px]">
                {data.risks.map((r, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <Badge tone={r.level === 'high' ? 'red' : 'amber'}>{r.level}</Badge>
                    <span className="text-ink-2">{r.label}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-3 text-[13.5px]">
            {(
              [
                ['Category', a!.category === 'Other' ? `Other: ${a!.categoryOther}` : a!.category],
                ['Registration', a!.registrationNumber || 'Not given'],
                ['Contact', `${a!.contactName || a!.ownerName || '—'}`],
                ['Phone', a!.phone ? formatPhone(a!.phone) : '—'],
                ['Account email', a!.ownerEmail ?? '—'],
                ['Business email', a!.businessEmail || '—'],
                ['Address', [a!.address, a!.city, countryName(a!.country)].filter(Boolean).join(', ')],
                ['Balance', `${naira(a!.balanceNaira)} · spent ${naira(a!.spentNaira ?? 0)}`],
              ] as Array<[string, string]>
            ).map(([k, v]) => (
              <div key={k} className="min-w-0">
                <dt className="text-xs text-ink-3">{k}</dt>
                <dd className="text-ink break-words">{v}</dd>
              </div>
            ))}
            <div className="min-w-0 sm:col-span-2">
              <dt className="text-xs text-ink-3">Website</dt>
              <dd>
                {a!.website ? (
                  <a href={a!.website} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 underline break-all">
                    {a!.website} <ExternalLink className="w-3 h-3" />
                  </a>
                ) : (
                  'None'
                )}
              </dd>
            </div>
            {a!.description && (
              <div className="sm:col-span-2">
                <dt className="text-xs text-ink-3">About</dt>
                <dd className="text-ink-2">{a!.description}</dd>
              </div>
            )}
          </dl>

          <div>
            <div className="text-xs text-ink-3">Documents</div>
            {a!.documents.length ? (
              <ul className="mt-1.5 space-y-1.5">
                {a!.documents.map((d) => (
                  <li key={d.assetId} className="flex flex-wrap items-center gap-2 text-[13.5px]">
                    <FileText className="w-4 h-4 text-ink-3" />
                    <a href={api.admin.advertiserDocumentUrl(a!.id, d.assetId)} target="_blank" rel="noreferrer" className="underline">
                      {d.name}
                    </a>
                    <span className="text-xs text-ink-4">{AD_DOCUMENT_KINDS.find((k) => k.id === d.kind)?.label}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[13.5px] text-ink-3">None uploaded.</p>
            )}
          </div>

          {data.history.length > 0 && (
            <details className="rounded-lg border border-line p-3">
              <summary className="text-[13px] font-medium text-ink-2 cursor-pointer">History ({data.history.length})</summary>
              <ol className="mt-2 space-y-2 text-[13px]">
                {data.history.map((e, i) => (
                  <li key={i}>
                    <span className="font-medium text-ink">{e.status}</span> · {dateTime(e.createdAt)}
                    {e.actorName && <span className="text-ink-3"> · {e.actorName}</span>}
                    {e.reasons.length > 0 && <div className="text-ink-2">{e.reasons.map((r) => AD_REJECTION_REASONS.find((x) => x.id === r)?.label ?? r).join('; ')}</div>}
                    {e.note && <div className="text-ink-2">“{e.note}”</div>}
                  </li>
                ))}
              </ol>
            </details>
          )}

          {data.campaigns.length > 0 && (
            <details className="rounded-lg border border-line p-3">
              <summary className="text-[13px] font-medium text-ink-2 cursor-pointer">Campaigns ({data.campaigns.length})</summary>
              <ul className="mt-2 space-y-1.5 text-[13px]">
                {data.campaigns.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center gap-2">
                    <CampaignStatusBadge status={c.status} /> <span className="text-ink">{c.name}</span>
                    <span className="text-ink-3 font-mono text-xs">
                      {c.metrics.impressions.toLocaleString('en-NG')} imp · {naira(c.spentNaira)}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}

          {error && <Alert tone="error">{error}</Alert>}

          {canDecide && mode === 'reject' && (
            <div className="rounded-lg border border-line p-4 space-y-3">
              <div className="text-[14px] font-semibold text-ink">What does the business need to fix?</div>
              <div className="grid gap-1.5">
                {AD_REJECTION_REASONS.map((r) => (
                  <label key={r.id} className="flex items-start gap-2 text-[13.5px] text-ink-2 cursor-pointer">
                    <input type="checkbox" className="mt-0.5" checked={reasons.includes(r.id)} onChange={(e) => setReasons((all) => (e.target.checked ? [...all, r.id] : all.filter((x) => x !== r.id)))} />
                    {r.label}
                  </label>
                ))}
              </div>
              <Field label="Note to the business (optional)">{(fid) => <Textarea id={fid} rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />}</Field>
              <div className="flex gap-2 justify-end">
                <Button variant="ghost" onClick={() => setMode('none')}>
                  Cancel
                </Button>
                <Button onClick={() => decide('reject')} loading={busy === 'reject'} disabled={!reasons.length && note.trim().length < 5}>
                  Send back for changes
                </Button>
              </div>
            </div>
          )}
          {canDecide && mode === 'suspend' && (
            <div className="rounded-lg border border-negative/40 p-4 space-y-3">
              <div className="text-[14px] font-semibold text-ink">Suspend {a!.businessName}</div>
              <p className="text-[13px] text-ink-2">Every running campaign stops and its unspent budget goes back to the balance. The owner can appeal.</p>
              <Field label="Reason (sent to the owner)">{(fid) => <Textarea id={fid} rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />}</Field>
              <div className="flex gap-2 justify-end">
                <Button variant="ghost" onClick={() => setMode('none')}>
                  Cancel
                </Button>
                <Button variant="danger" onClick={() => decide('suspend')} loading={busy === 'suspend'} disabled={note.trim().length < 5}>
                  Suspend and stop its ads
                </Button>
              </div>
            </div>
          )}
          {canDecide && mode === 'none' && (
            <div className="flex flex-wrap justify-end gap-2 pt-1 border-t border-line">
              {a!.verificationStatus === 'suspended' ? (
                <Button onClick={() => decide('reinstate')} loading={busy === 'reinstate'}>
                  Lift the suspension
                </Button>
              ) : (
                <>
                  {a!.verificationStatus !== 'verified' && (
                    <Button onClick={() => decide('verify')} loading={busy === 'verify'}>
                      Verify
                    </Button>
                  )}
                  {a!.verificationStatus !== 'rejected' && (
                    <Button variant="secondary" onClick={() => setMode('reject')}>
                      Changes needed
                    </Button>
                  )}
                  <Button variant="ghost" className="text-negative" onClick={() => setMode('suspend')}>
                    Suspend
                  </Button>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Business categories                                                 */
/* ------------------------------------------------------------------ */

export function AdCategoriesTab() {
  const [data, setData] = useState<{ categories: AdBusinessCategory[]; otherAnswers: Array<{ label: string; count: number }> } | null>(null);
  const [label, setLabel] = useState('');
  const [editing, setEditing] = useState<{ id: string; label: string } | null>(null);
  const { run, busyId, feedback } = useAdminAction(async () => setData(await api.admin.adCategories()));
  useEffect(() => {
    api.admin.adCategories().then(setData);
  }, []);
  const list = data?.categories ?? [];
  const move = (i: number, dir: -1 | 1) => {
    const a = list[i];
    const b = list[i + dir];
    if (!a || !b) return;
    run(a.id, async () => {
      await api.admin.updateAdCategory(a.id, { sortOrder: b.sortOrder });
      await api.admin.updateAdCategory(b.id, { sortOrder: a.sortOrder === b.sortOrder ? a.sortOrder + dir : a.sortOrder });
    }, 'Order saved.');
  };
  return (
    <div className="grid lg:grid-cols-[minmax(0,1fr)_320px] gap-6 items-start">
      <div>
        {feedback}
        {!data ? (
          <Spinner />
        ) : (
          <Table>
            <thead>
              <tr>
                <th>Category</th>
                <th className="text-right">Businesses</th>
                <th>Shown</th>
                <th className="text-right" />
              </tr>
            </thead>
            <tbody>
              {list.map((c, i) => (
                <tr key={c.id} className={c.active ? '' : 'opacity-60'}>
                  <td>
                    {editing?.id === c.id ? (
                      <div className="flex gap-2">
                        <Input value={editing.label} onChange={(e) => setEditing({ ...editing, label: e.target.value })} aria-label="Category name" className="!h-8" />
                        <Button size="sm" onClick={() => run(c.id, () => api.admin.updateAdCategory(c.id, { label: editing.label.trim() }), 'Renamed. Businesses in it keep it.').then(() => setEditing(null))}>
                          Save
                        </Button>
                      </div>
                    ) : (
                      <button type="button" className="text-left hover:underline cursor-pointer" onClick={() => setEditing({ id: c.id, label: c.label })}>
                        {c.label}
                      </button>
                    )}
                  </td>
                  <td className="text-right font-mono">{c.accounts ?? 0}</td>
                  <td>
                    <label className="inline-flex items-center gap-2 text-[13px] cursor-pointer">
                      <input type="checkbox" checked={c.active} onChange={(e) => run(c.id, () => api.admin.updateAdCategory(c.id, { active: e.target.checked }), e.target.checked ? 'Shown on the sign-up form.' : 'Hidden from new businesses.')} />
                      {c.active ? 'Yes' : 'Hidden'}
                    </label>
                  </td>
                  <td>
                    <div className="flex justify-end gap-1">
                      <button type="button" aria-label={`Move ${c.label} up`} disabled={i === 0 || busyId !== null} onClick={() => move(i, -1)} className="p-1.5 text-ink-3 hover:text-ink disabled:opacity-30 cursor-pointer">
                        <ArrowUp className="w-4 h-4" />
                      </button>
                      <button type="button" aria-label={`Move ${c.label} down`} disabled={i === list.length - 1 || busyId !== null} onClick={() => move(i, 1)} className="p-1.5 text-ink-3 hover:text-ink disabled:opacity-30 cursor-pointer">
                        <ArrowDown className="w-4 h-4" />
                      </button>
                      {!c.accounts && (
                        <Button size="sm" variant="ghost" onClick={() => window.confirm(`Delete ${c.label}?`) && run(c.id, () => api.admin.deleteAdCategory(c.id), 'Deleted.')}>
                          Delete
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </div>
      <div className="space-y-4">
        <Card className="p-5 space-y-3">
          <h3 className="font-sans text-[15px] font-semibold text-ink">Add a category</h3>
          <p className="text-[13px] text-ink-3">Businesses choose one when they sign up. “Other” is always offered, with a box to describe it.</p>
          <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="For example: Marine engineering" aria-label="New category" maxLength={80} />
          <Button
            size="sm"
            disabled={label.trim().length < 3}
            loading={busyId === 'new'}
            onClick={() => run('new', () => api.admin.addAdCategory(label.trim()), 'Added.').then(() => setLabel(''))}
          >
            Add
          </Button>
        </Card>
        {data && data.otherAnswers.length > 0 && (
          <Card className="p-5">
            <h3 className="font-sans text-[15px] font-semibold text-ink">Written in under “Other”</h3>
            <p className="mt-1 text-[13px] text-ink-3">Common answers may deserve their own category.</p>
            <ul className="mt-2 space-y-1 text-[13.5px]">
              {data.otherAnswers.map((o) => (
                <li key={o.label} className="flex justify-between gap-2">
                  <button type="button" className="text-left underline cursor-pointer" onClick={() => setLabel(o.label)}>
                    {o.label}
                  </button>
                  <span className="font-mono text-ink-3">{o.count}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Ad transactions                                                     */
/* ------------------------------------------------------------------ */

export function AdTransactionsTab() {
  const [status, setStatus] = useState('all');
  const [days, setDays] = useState(90);
  const [q, setQ] = useState('');
  const [data, setData] = useState<{ transactions: AdTransactionRow[]; totals: { paidNaira: number; paidCount: number; pending: number; failed: number } } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const t = setTimeout(() => {
      api.admin
        .adTransactions({ status, q: q.trim(), days })
        .then(setData)
        .catch((err) => setError(errorMessage(err)));
    }, q ? 300 : 0);
    return () => clearTimeout(t);
  }, [status, q, days]);
  return (
    <div className="space-y-5">
      {error && <Alert tone="error">{error}</Alert>}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        <Stat label="Paid in" value={data ? naira(data.totals.paidNaira) : '…'} hint={`Last ${days} days`} accent />
        <Stat label="Successful payments" value={data?.totals.paidCount ?? '…'} />
        <Stat label="Waiting" value={data?.totals.pending ?? '…'} hint="Checkout started, not confirmed" />
        <Stat label="Failed or abandoned" value={data?.totals.failed ?? '…'} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status" className="max-w-[180px]">
          <option value="all">All statuses</option>
          <option value="verified">Paid</option>
          <option value="pending">Waiting</option>
          <option value="failed">Failed</option>
          <option value="abandoned">Abandoned</option>
        </Select>
        <Select value={String(days)} onChange={(e) => setDays(Number(e.target.value))} aria-label="Period" className="max-w-[160px]">
          <option value="7">Last 7 days</option>
          <option value="30">Last 30 days</option>
          <option value="90">Last 90 days</option>
          <option value="365">Last year</option>
        </Select>
        <div className="relative ml-auto w-full sm:w-64">
          <Search className="w-4 h-4 absolute left-3 top-3 text-ink-4" aria-hidden="true" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Reference, business or email" aria-label="Search payments" className="pl-9" />
        </div>
      </div>
      {!data ? (
        <Spinner />
      ) : data.transactions.length === 0 ? (
        <EmptyState title="No payments match" />
      ) : (
        <Table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Account</th>
              <th>Reference</th>
              <th>For</th>
              <th>Status</th>
              <th className="text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {data.transactions.map((t) => (
              <tr key={t.id}>
                <td className="text-xs text-ink-3 whitespace-nowrap">{dateTime(t.createdAt)}</td>
                <td className="max-w-[220px]">
                  <div className="truncate">{t.accountName}</div>
                  <div className="text-xs text-ink-3 truncate">{t.ownerEmail}</div>
                </td>
                <td className="font-mono text-xs">
                  {t.status === 'verified' ? (
                    <a href={`/receipts/${encodeURIComponent(t.ref)}`} target="_blank" rel="noreferrer" className="underline">
                      {t.ref}
                    </a>
                  ) : (
                    t.ref
                  )}
                </td>
                <td className="text-xs text-ink-2">{t.campaignName ?? 'Balance top-up'}</td>
                <td>
                  <Badge tone={statusTone(t.status)}>{t.status === 'verified' ? 'paid' : t.status}</Badge>
                  {t.failureReason && <div className="text-xs text-ink-3 mt-0.5 max-w-[200px]">{t.failureReason}</div>}
                </td>
                <td className="text-right font-mono">{naira(t.amountNaira)}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Ad analytics across the network                                    */
/* ------------------------------------------------------------------ */

export function AdAnalyticsTab() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<AdminAdAnalytics | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setData(null);
    api.admin
      .adAnalytics(days)
      .then(setData)
      .catch((err) => setError(errorMessage(err)));
  }, [days]);
  if (error) return <Alert tone="error">{error}</Alert>;
  if (!data) return <Spinner />;
  const t = data.totals;
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[13.5px] text-ink-2 max-w-2xl">
          Valid impressions need half the ad on screen for a second, once per reader in ten minutes. Bots, automated browsers and repeats are filtered and never charged.
        </p>
        <Select value={String(days)} onChange={(e) => setDays(Number(e.target.value))} aria-label="Period" className="max-w-[160px]">
          <option value="7">Last 7 days</option>
          <option value="30">Last 30 days</option>
          <option value="90">Last 90 days</option>
        </Select>
      </div>
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        <Stat label="Valid impressions" value={t.impressions.toLocaleString('en-NG')} hint={`${t.reach.toLocaleString('en-NG')} different readers`} />
        <Stat label="Filtered out" value={`${t.invalidRate}%`} hint={`${t.invalid.toLocaleString('en-NG')} impressions not charged`} />
        <Stat label="Clicks" value={t.clicks.toLocaleString('en-NG')} hint={`${t.ctr.toFixed(2)}% click rate`} />
        <Stat label="Ad revenue" value={naira(t.revenueNaira)} hint={`${t.activeCampaigns} running · ${t.advertisers} advertisers live`} accent />
      </div>
      <Card className="p-5">
        <h3 className="font-sans text-[15px] font-semibold text-ink mb-3">Valid impressions per day</h3>
        <DailyBars
          points={data.daily.map((d) => ({
            label: new Date(d.date).toLocaleDateString('en-NG', { weekday: 'short', day: 'numeric', month: 'short' }),
            value: d.impressions,
            detail: `${d.invalid.toLocaleString('en-NG')} filtered · ${d.clicks} clicks · ${naira(d.revenueNaira)}`,
          }))}
          format={(v) => v.toLocaleString('en-NG')}
          lastLabel="Today"
          ariaLabel={`Valid impressions per day over the last ${days} days, ${t.impressions} in total.`}
        />
      </Card>
      <div className="grid lg:grid-cols-3 gap-4">
        <Card className="p-5">
          <h3 className="font-sans text-[14px] font-semibold text-ink">Why traffic was filtered</h3>
          {data.invalidReasons.length === 0 ? (
            <p className="mt-2 text-sm text-ink-3">Nothing filtered.</p>
          ) : (
            <ul className="mt-2 space-y-1.5 text-[13.5px]">
              {data.invalidReasons.map((r) => (
                <li key={r.reason} className="flex justify-between gap-2">
                  <span className="text-ink-2">{INVALID_LABEL[r.reason] ?? r.reason}</span>
                  <span className="font-mono text-ink-3">{r.count.toLocaleString('en-NG')}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="p-5">
          <h3 className="font-sans text-[14px] font-semibold text-ink">By placement</h3>
          <ul className="mt-2 space-y-1.5 text-[13.5px]">
            {data.placements.map((p) => (
              <li key={p.placement} className="flex justify-between gap-2">
                <span className="text-ink-2">{placementLabel(p.placement)}</span>
                <span className="font-mono text-ink-3">
                  {p.impressions.toLocaleString('en-NG')} · {p.clicks}
                </span>
              </li>
            ))}
          </ul>
        </Card>
        <Card className="p-5">
          <h3 className="font-sans text-[14px] font-semibold text-ink">By device</h3>
          <ul className="mt-2 space-y-1.5 text-[13.5px]">
            {data.devices.map((d) => (
              <li key={d.device} className="flex justify-between gap-2">
                <span className="text-ink-2">{deviceLabel(d.device)}</span>
                <span className="font-mono text-ink-3">
                  {d.impressions.toLocaleString('en-NG')} · {d.clicks}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
      {data.topCampaigns.length > 0 && (
        <Table>
          <thead>
            <tr>
              <th>Campaign</th>
              <th className="text-right">Impressions</th>
              <th className="text-right">Clicks</th>
              <th className="text-right">Filtered</th>
              <th className="text-right">Spent</th>
            </tr>
          </thead>
          <tbody>
            {data.topCampaigns.map((c) => (
              <tr key={c.id}>
                <td>
                  <div>{c.name}</div>
                  <div className="text-xs text-ink-3">{c.accountName}</div>
                </td>
                <td className="text-right font-mono">{c.impressions.toLocaleString('en-NG')}</td>
                <td className="text-right font-mono">{c.clicks.toLocaleString('en-NG')}</td>
                <td className={`text-right font-mono ${c.invalidRate > 30 ? 'text-negative' : ''}`}>{c.invalidRate}%</td>
                <td className="text-right font-mono">{naira(c.spentNaira)}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Unused-balance refund requests (finance)                            */
/* ------------------------------------------------------------------ */

export function AdRefundRequestsPanel({ onChange }: { onChange?: () => void }) {
  const [status, setStatus] = useState('open');
  const [rows, setRows] = useState<AdRefundRequest[] | null>(null);
  const [pay, setPay] = useState<AdRefundRequest | null>(null);
  const [note, setNote] = useState<NoteRequest | null>(null);
  const load = useCallback(() => {
    api.admin.adRefundRequests(status).then((r) => setRows(r.requests));
  }, [status]);
  useEffect(load, [load]);
  const { run, feedback } = useAdminAction(async () => {
    load();
    onChange?.();
  });
  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h2 className="font-sans text-[15px] font-semibold text-ink">Balance refund requests</h2>
        <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status" className="max-w-[160px]">
          <option value="open">Open</option>
          <option value="paid">Paid</option>
          <option value="rejected">Declined</option>
          <option value="all">All</option>
        </Select>
      </div>
      {feedback}
      {!rows ? (
        <Spinner />
      ) : rows.length === 0 ? (
        <p className="text-sm text-ink-3">{status === 'open' ? 'No advertiser is waiting for a refund.' : 'Nothing here.'}</p>
      ) : (
        <Table>
          <thead>
            <tr>
              <th>Asked</th>
              <th>Account</th>
              <th>Reason and bank</th>
              <th className="text-right">Amount</th>
              <th className="text-right" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="text-xs text-ink-3 whitespace-nowrap">
                  {date(r.createdAt)}
                  <div className="font-mono">{r.ref}</div>
                </td>
                <td className="max-w-[200px]">
                  <div className="truncate">{r.accountName}</div>
                  <div className="text-xs text-ink-3 truncate">{r.ownerEmail}</div>
                  {r.balanceNaira !== undefined && <div className="text-xs text-ink-3">Balance now {naira(r.balanceNaira)}</div>}
                </td>
                <td className="text-xs text-ink-2 max-w-[260px]">
                  {r.reason}
                  <div className="text-ink-3 whitespace-pre-line">{r.bankDetails}</div>
                  {r.adminNote && <div className="mt-1 italic">{r.adminNote}</div>}
                  {r.payoutReference && <div className="font-mono">Paid: {r.payoutReference}</div>}
                </td>
                <td className="text-right font-mono">{naira(r.amountNaira)}</td>
                <td>
                  {r.status === 'open' ? (
                    <div className="flex justify-end gap-1.5">
                      <Button size="sm" onClick={() => setPay(r)}>
                        Record payout
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setNote({
                            title: `Decline ${r.ref}`,
                            label: 'Reason (sent to the advertiser)',
                            confirmLabel: 'Decline',
                            danger: true,
                            minLength: 5,
                            onSubmit: (n) => run(r.id, () => api.admin.rejectAdRefund(r.id, n), 'Declined. The advertiser has been told.'),
                          })
                        }
                      >
                        Decline
                      </Button>
                    </div>
                  ) : (
                    <Badge tone={statusTone(r.status)}>{r.status === 'rejected' ? 'declined' : r.status}</Badge>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      <NoteDialog request={note} onClose={() => setNote(null)} />
      <PayRefundDialog
        request={pay}
        onClose={() => setPay(null)}
        onDone={() => {
          setPay(null);
          load();
          onChange?.();
        }}
      />
    </section>
  );
}

function PayRefundDialog({ request, onClose, onDone }: { request: AdRefundRequest | null; onClose: () => void; onDone: () => void }) {
  const [reference, setReference] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setReference('');
    setAmount(request ? String(request.amountNaira) : '');
    setNote('');
    setError(null);
  }, [request]);
  if (!request) return null;
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.admin.payAdRefund(request.id, reference.trim(), note.trim(), Number(amount));
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={`Pay ${request.accountName}`}>
      <div className="space-y-4">
        <p className="text-sm text-ink-2">
          Send the money from the bank first, then record it here. This takes it off their ad balance, writes a refund to the ledger and emails the advertiser.
        </p>
        <div className="rounded-md bg-surface-2 p-3 text-[13px] whitespace-pre-line">{request.bankDetails}</div>
        <Field label="Amount paid (₦)" hint={`They asked for ${naira(request.amountNaira)}.`}>
          {(id) => <Input id={id} type="number" step="0.01" max={request.amountNaira} value={amount} onChange={(e) => setAmount(e.target.value)} />}
        </Field>
        <Field label="Bank transfer reference">{(id) => <Input id={id} value={reference} onChange={(e) => setReference(e.target.value)} />}</Field>
        <Field label="Note to the advertiser (optional)">{(id) => <Input id={id} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />}</Field>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} loading={busy} disabled={reference.trim().length < 4 || !Number(amount) || Number(amount) > request.amountNaira}>
            Record payout
          </Button>
        </div>
      </div>
    </Modal>
  );
}
