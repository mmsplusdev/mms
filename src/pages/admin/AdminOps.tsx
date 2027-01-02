import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ExternalLink } from 'lucide-react';
import { formatBytes, formatDuration } from '../../components/MediaUpload.tsx';
import { Alert, Badge, Button, Card, EmptyState, errorMessage, Field, Input, Modal, Select, Spinner, Stat, statusTone, Table, Textarea } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { CAMPAIGN_STATUS_LABEL, dateTime, naira, TICKET_STATUS_LABEL, timeAgo } from '../../lib/format.ts';
import { useSession } from '../../lib/session.tsx';
import {
  AD_FORMATS,
  PLACEMENTS,
  REPORT_REASON_LABELS,
  TICKET_CATEGORY_LABELS,
  type AdAccount,
  type AppealRecord,
  type Campaign,
  type CampaignKind,
  type ContentReportRow,
  type PrivacyRequestRow,
  type SupportTicket,
} from '../../types/mms.ts';
import type { AdminMediaRow, SupportContext } from '../../lib/api.ts';
import type { SupportTicketDetail } from '../../types/mms.ts';
import { SlotPreview } from '../ads/shared.tsx';
import { useList } from './AdminQueues.tsx';
import { AdRefundRequestsPanel } from './AdminAds.tsx';
import { NoteDialog, type NoteRequest, useAdminAction } from './shared.tsx';

const FilterBar = ({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: Array<[string, string]> }) => (
  <div className="flex items-center gap-2 mb-3">
    <Select value={value} onChange={(e) => onChange(e.target.value)} className="max-w-xs" aria-label="Filter">
      {options.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </Select>
  </div>
);

/* ------------------------------------------------------------------ */
/* Content reports and takedowns                                       */
/* ------------------------------------------------------------------ */

export function ContentReportsTab({ onChange }: { onChange: () => void }) {
  const list = useList<ContentReportRow>((s) => api.admin.contentReports(s).then((r) => r.reports), 'open');
  const { run, busyId, feedback } = useAdminAction(async () => {
    await list.reload();
    onChange();
  });
  const [note, setNote] = useState<NoteRequest | null>(null);
  const resolve = (r: ContentReportRow, action: 'dismiss' | 'takedown' | 'hide_comment' | 'stop_campaign', title: string, confirm: string, danger = false) =>
    setNote({
      title,
      label: action === 'dismiss' ? 'Why no action is needed (sent to the reporter)' : 'Reason (sent to the owner and the reporter)',
      confirmLabel: confirm,
      danger,
      minLength: action === 'takedown' ? 10 : 5,
      onSubmit: (n) => run(r.id, () => api.admin.resolveReport(r.id, action, n), action === 'dismiss' ? 'Report dismissed.' : 'Action taken. Every open report on this item is closed.'),
    });

  return (
    <div>
      {feedback}
      {list.error && <Alert tone="error" className="mb-3">{list.error}</Alert>}
      <FilterBar value={list.filter} onChange={list.setFilter} options={[['open', 'Open'], ['actioned', 'Action taken'], ['dismissed', 'Dismissed'], ['all', 'All']]} />
      {!list.rows ? (
        <Spinner />
      ) : list.rows.length === 0 ? (
        <EmptyState title="No reports here">Copyright claims appear first. Readers and rights holders report from the story page.</EmptyState>
      ) : (
        <div className="space-y-3">
          {list.rows.map((r) => (
            <Card key={r.id} className={`p-4 ${r.reason === 'copyright' && r.status === 'open' ? 'ring-1 ring-negative/40' : ''}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 max-w-2xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={r.reason === 'copyright' ? 'red' : 'amber'}>{REPORT_REASON_LABELS[r.reason]}</Badge>
                    <Badge tone={statusTone(r.status)} dot>
                      {r.status}
                    </Badge>
                    <span className="text-xs text-ink-3">
                      {r.targetType} · {timeAgo(r.createdAt)}
                      {r.relatedOpen > 0 && ` · ${r.relatedOpen} more open on this item`}
                    </span>
                  </div>
                  <div className="mt-2 font-semibold text-ink">
                    {r.targetLink ? (
                      <Link to={r.targetLink} target="_blank" className="hover:underline inline-flex items-center gap-1">
                        {r.targetTitle} <ExternalLink className="w-3.5 h-3.5" />
                      </Link>
                    ) : (
                      r.targetTitle
                    )}
                    {r.targetStatus && <span className="ml-2 text-xs font-normal text-ink-3">({r.targetStatus})</span>}
                  </div>
                  <p className="mt-1.5 text-sm text-ink-2 whitespace-pre-line">{r.details}</p>
                  <div className="mt-2 text-xs text-ink-3 space-y-0.5">
                    <div>Reported by {r.reporterName ?? 'a visitor who was not signed in'}</div>
                    {r.claimantName && (
                      <div>
                        Rights holder: {r.claimantName}
                        {r.claimantEmail && ` · ${r.claimantEmail}`}
                      </div>
                    )}
                    {r.evidenceUrl && (
                      <div>
                        Evidence:{' '}
                        <a href={r.evidenceUrl} target="_blank" rel="noopener noreferrer nofollow" className="underline break-all">
                          {r.evidenceUrl}
                        </a>
                      </div>
                    )}
                    {r.resolutionNote && <div>Resolution: {r.resolutionNote}</div>}
                  </div>
                </div>
                {r.status === 'open' && (
                  <div className="flex flex-wrap gap-1.5">
                    {r.targetType === 'article' && (
                      <Button size="sm" variant="danger" loading={busyId === r.id} onClick={() => resolve(r, 'takedown', 'Take the story down', 'Take down', true)}>
                        Take down
                      </Button>
                    )}
                    {r.targetType === 'comment' && (
                      <Button size="sm" variant="danger" loading={busyId === r.id} onClick={() => resolve(r, 'hide_comment', 'Hide the comment', 'Hide', true)}>
                        Hide comment
                      </Button>
                    )}
                    {r.targetType === 'campaign' && (
                      <Button size="sm" variant="danger" loading={busyId === r.id} onClick={() => resolve(r, 'stop_campaign', 'Stop the campaign', 'Stop and refund the rest', true)}>
                        Stop campaign
                      </Button>
                    )}
                    <Button size="sm" variant="secondary" onClick={() => resolve(r, 'dismiss', 'Dismiss the report', 'Dismiss')}>
                      Dismiss
                    </Button>
                  </div>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
      <NoteDialog request={note} onClose={() => setNote(null)} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Appeals: decided by someone other than the original reviewer        */
/* ------------------------------------------------------------------ */

export function AppealsTab({ onChange }: { onChange: () => void }) {
  const list = useList<AppealRecord>((s) => api.admin.appeals(s).then((r) => r.appeals), 'open');
  const { run, feedback } = useAdminAction(async () => {
    await list.reload();
    onChange();
  });
  const [note, setNote] = useState<NoteRequest | null>(null);
  const decide = (a: AppealRecord, decision: 'upheld' | 'overturned') =>
    setNote({
      title: decision === 'overturned' ? 'Reverse the decision' : 'Keep the decision',
      label: 'Your reply to the user',
      confirmLabel: decision === 'overturned' ? 'Reverse it' : 'Keep it',
      minLength: 5,
      onSubmit: (n) => run(a.id, () => api.admin.resolveAppeal(a.id, decision, n), decision === 'overturned' ? 'Decision reversed and the item restored.' : 'Decision kept. The user has been told.'),
    });
  return (
    <div>
      {feedback}
      {list.error && <Alert tone="error" className="mb-3">{list.error}</Alert>}
      <FilterBar value={list.filter} onChange={list.setFilter} options={[['open', 'Open'], ['upheld', 'Decision kept'], ['overturned', 'Reversed'], ['all', 'All']]} />
      <p className="text-xs text-ink-3 mb-3">The editor who made the original decision cannot decide its appeal. Super admins can.</p>
      {!list.rows ? (
        <Spinner />
      ) : list.rows.length === 0 ? (
        <EmptyState title="No appeals here" />
      ) : (
        <div className="space-y-3">
          {list.rows.map((a) => (
            <Card key={a.id} className="p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 max-w-2xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={statusTone(a.status)} dot>
                      {a.status}
                    </Badge>
                    <span className="text-xs text-ink-3">
                      {a.targetType.replace('_', ' ')} · {a.userName} · {timeAgo(a.createdAt)}
                    </span>
                  </div>
                  <div className="mt-2 font-semibold text-ink">{a.targetTitle ?? a.targetId}</div>
                  {a.decisionNote && <div className="mt-1 text-xs text-ink-3">Original decision: {a.decisionNote}</div>}
                  <p className="mt-2 text-sm text-ink-2 whitespace-pre-line">{a.message}</p>
                  {a.adminNote && <p className="mt-2 text-xs text-ink-3">Reply: {a.adminNote}</p>}
                </div>
                {a.status === 'open' && (
                  <div className="flex gap-1.5">
                    <Button size="sm" onClick={() => decide(a, 'overturned')}>
                      Reverse
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => decide(a, 'upheld')}>
                      Keep decision
                    </Button>
                  </div>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
      <NoteDialog request={note} onClose={() => setNote(null)} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Support desk                                                        */
/* ------------------------------------------------------------------ */

export function SupportTab({ onChange }: { onChange: () => void }) {
  const list = useList<SupportTicket>((s) => api.admin.support(s).then((r) => r.tickets), 'open');
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <div>
      {list.error && <Alert tone="error" className="mb-3">{list.error}</Alert>}
      <FilterBar value={list.filter} onChange={list.setFilter} options={[['open', 'Waiting for us'], ['awaiting_reader', 'Waiting for the user'], ['resolved', 'Resolved'], ['all', 'All']]} />
      {!list.rows ? (
        <Spinner />
      ) : list.rows.length === 0 ? (
        <EmptyState title="No requests here" />
      ) : (
        <Table>
          <thead>
            <tr>
              <th>Request</th>
              <th>From</th>
              <th>Status</th>
              <th>Updated</th>
            </tr>
          </thead>
          <tbody>
            {list.rows.map((t) => (
              <tr key={t.id} className="cursor-pointer hover:bg-surface-2/50" onClick={() => setOpenId(t.id)}>
                <td className="max-w-md">
                  <button type="button" className="font-semibold text-left hover:underline cursor-pointer" onClick={() => setOpenId(t.id)}>
                    {t.subject}
                  </button>
                  <div className="text-xs text-ink-3">
                    {t.ref} · {TICKET_CATEGORY_LABELS[t.category]}
                    {t.reference && ` · ref ${t.reference}`}
                  </div>
                </td>
                <td className="text-sm">
                  {t.userName}
                  <div className="text-xs text-ink-3">{t.userEmail}</div>
                </td>
                <td>
                  <Badge tone={statusTone(t.status)} dot>
                    {TICKET_STATUS_LABEL[t.status]}
                  </Badge>
                </td>
                <td className="text-xs whitespace-nowrap">{timeAgo(t.updatedAt)}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      <TicketDialog
        id={openId}
        onClose={() => setOpenId(null)}
        onReplied={async () => {
          setOpenId(null);
          await list.reload();
          onChange();
        }}
      />
    </div>
  );
}

function TicketDialog({ id, onClose, onReplied }: { id: string | null; onClose: () => void; onReplied: () => Promise<void> }) {
  const [data, setData] = useState<{ ticket: SupportTicketDetail; context: SupportContext } | null>(null);
  const [body, setBody] = useState('');
  const [status, setStatus] = useState<'open' | 'awaiting_reader' | 'resolved'>('awaiting_reader');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setData(null);
    setBody('');
    setError(null);
    if (id) api.admin.supportTicket(id).then(setData).catch((err) => setError(errorMessage(err)));
  }, [id]);
  const send = async () => {
    if (!id) return;
    setBusy(true);
    setError(null);
    try {
      await api.admin.replySupport(id, body, status);
      await onReplied();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={Boolean(id)} onClose={onClose} title={data?.ticket.subject ?? 'Support request'} width="max-w-2xl">
      {!data ? (
        error ? <Alert tone="error">{error}</Alert> : <Spinner />
      ) : (
        <div className="space-y-4">
          <div className="text-xs text-ink-3">
            {data.ticket.ref} · {TICKET_CATEGORY_LABELS[data.ticket.category]} · {data.ticket.userName} ({data.ticket.userEmail})
            {data.ticket.reference && ` · ref ${data.ticket.reference}`}
          </div>
          <ol className="space-y-2 max-h-[40vh] overflow-y-auto pr-1">
            {data.ticket.messages.map((m) => (
              <li key={m.id} className={`rounded-lg px-3 py-2 text-sm ${m.fromStaff ? 'bg-brass-soft ml-8' : 'bg-surface-2 mr-8'}`}>
                <div className="text-[11px] text-ink-3 mb-0.5">
                  {m.authorName} · {dateTime(m.createdAt)}
                </div>
                <div className="whitespace-pre-line text-ink">{m.body}</div>
              </li>
            ))}
          </ol>
          {(data.context.payments.length > 0 || data.context.unlocks.length > 0) && (
            <details className="rounded-lg border border-line p-3 text-xs">
              <summary className="cursor-pointer font-medium text-ink-2">Their recent payments and unlocks</summary>
              <ul className="mt-2 space-y-1 text-ink-2">
                {data.context.payments.map((p) => (
                  <li key={p.ref}>
                    Payment {p.ref} · {naira(p.amountNaira)} · {p.status} · {dateTime(p.createdAt)}
                  </li>
                ))}
                {data.context.unlocks.map((u) => (
                  <li key={u.readingTxId}>
                    Unlock {u.readingTxId} · {u.title} · {u.credits} credits · {u.status} · {dateTime(u.unlockedAt)}
                  </li>
                ))}
              </ul>
            </details>
          )}
          <Field label="Reply">{(fid) => <Textarea id={fid} rows={4} value={body} onChange={(e) => setBody(e.target.value)} />}</Field>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="max-w-[240px]" aria-label="Status after reply">
              <option value="awaiting_reader">Then wait for the user</option>
              <option value="resolved">Then mark resolved</option>
              <option value="open">Keep open</option>
            </Select>
            <Button onClick={send} loading={busy} disabled={body.trim().length < 2}>
              Send reply
            </Button>
          </div>
          {error && <Alert tone="error">{error}</Alert>}
        </div>
      )}
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Campaign review: promotions and ads are separate queues             */
/* ------------------------------------------------------------------ */

export function CampaignReviewTab({ kind, onChange }: { kind: CampaignKind; onChange: () => void }) {
  const list = useList<Campaign>((s) => api.admin.campaigns(kind, s === 'all' ? undefined : s).then((r) => r.campaigns), 'under_review');
  const { user } = useSession();
  // Approving promotions and ads is for super admins; finance sees the queue for billing.
  const canModerate = user?.permissions.includes('admin') ?? false;
  const { run, busyId, feedback } = useAdminAction(async () => {
    await list.reload();
    onChange();
  });
  const [note, setNote] = useState<NoteRequest | null>(null);
  return (
    <div>
      {feedback}
      {list.error && <Alert tone="error" className="mb-3">{list.error}</Alert>}
      <FilterBar
        value={list.filter}
        onChange={list.setFilter}
        options={[['under_review', 'Waiting for review'], ['live', 'Running or paused'], ['completed', 'Completed'], ['rejected', 'Rejected'], ['all', 'All']]}
      />
      {!list.rows ? (
        <Spinner />
      ) : list.rows.length === 0 ? (
        <EmptyState title={list.filter === 'under_review' ? 'Nothing waiting for review' : 'No campaigns here'} />
      ) : (
        <div className="space-y-4">
          {list.rows.map((c) => (
            <Card key={c.id} className="p-4">
              <div className="grid md:grid-cols-[minmax(0,1fr)_300px] gap-5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={statusTone(c.status)} dot>
                      {CAMPAIGN_STATUS_LABEL[c.status]}
                    </Badge>
                    <span className="font-mono text-xs text-ink-3">{c.ref}</span>
                    {c.submittedAt && <span className="text-xs text-ink-3">submitted {timeAgo(c.submittedAt)}</span>}
                  </div>
                  <div className="mt-2 font-semibold text-ink">{c.name}</div>
                  <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[13px]">
                    <dt className="text-ink-3">{kind === 'ad' ? 'Advertiser' : 'Creator'}</dt>
                    <dd>
                      {c.accountName}
                      {c.ownerName && ` (${c.ownerName})`}
                    </dd>
                    {c.article && (
                      <>
                        <dt className="text-ink-3">Story</dt>
                        <dd>
                          <Link to={`/articles/${c.article.slug}`} target="_blank" className="underline">
                            {c.article.title}
                          </Link>{' '}
                          <span className="text-ink-3">({c.article.status})</span>
                        </dd>
                      </>
                    )}
                    {kind === 'ad' && (
                      <>
                        <dt className="text-ink-3">Format</dt>
                        <dd>{AD_FORMATS.find((f) => f.id === c.format)?.label ?? c.format}</dd>
                      </>
                    )}
                    {c.destinationUrl && (
                      <>
                        <dt className="text-ink-3">Links to</dt>
                        <dd className="break-all">
                          <a href={c.destinationUrl} target="_blank" rel="noopener noreferrer nofollow" className="underline">
                            {c.destinationUrl}
                          </a>
                        </dd>
                      </>
                    )}
                    <dt className="text-ink-3">Placements</dt>
                    <dd>{c.placements.map((p) => PLACEMENTS.find((x) => x.id === p)?.label ?? p).join(', ')}</dd>
                    <dt className="text-ink-3">Budget</dt>
                    <dd>
                      {naira(c.budgetNaira)} · spent {naira(c.spentNaira)} · {c.metrics.impressions.toLocaleString('en-NG')} impressions
                    </dd>
                    {c.reviewNote && (
                      <>
                        <dt className="text-ink-3">Note</dt>
                        <dd>{c.reviewNote}</dd>
                      </>
                    )}
                  </dl>
                  {canModerate && c.status === 'under_review' && (
                    <div className="mt-4 flex flex-wrap gap-1.5">
                      <Button size="sm" loading={busyId === c.id} onClick={() => run(c.id, () => api.admin.approveCampaign(c.id), 'Approved. It runs from its start date.')}>
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() =>
                          setNote({
                            title: 'Reject the campaign',
                            label: 'What breaks the advertising rules? (sent to the advertiser)',
                            confirmLabel: 'Reject and refund',
                            danger: true,
                            minLength: 5,
                            onSubmit: (n) => run(c.id, () => api.admin.rejectCampaign(c.id, n), 'Rejected. The budget went back to their balance.'),
                          })
                        }
                      >
                        Reject
                      </Button>
                    </div>
                  )}
                </div>
                <SlotPreview
                  slot={{
                    kind: c.kind,
                    label: c.kind === 'promotion' ? 'Sponsored' : 'Advertisement',
                    format: c.format,
                    headline: c.headline,
                    body: c.body,
                    imageUrl: c.imageUrl ?? c.article?.coverImageUrl ?? null,
                    ctaLabel: c.ctaLabel,
                    advertiserName: c.kind === 'promotion' ? (c.article?.authorName ?? '') : c.accountName,
                    cards: c.cards.map((x) => ({ imageUrl: x.imageUrl, headline: x.headline, clickUrl: '' })),
                    articleTitle: c.article?.title,
                  }}
                />
              </div>
            </Card>
          ))}
        </div>
      )}
      <NoteDialog request={note} onClose={() => setNote(null)} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Advertiser verification                                             */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* Ad billing: the campaign ledger, adjustments and refunds            */
/* ------------------------------------------------------------------ */

export function AdBillingTab() {
  const [totals, setTotals] = useState<Awaited<ReturnType<typeof api.admin.campaignLedger>>['totals'] | null>(null);
  const [accounts, setAccounts] = useState<AdAccount[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<{ account: AdAccount; mode: 'adjust' | 'refund' } | null>(null);
  const load = () => {
    api.admin.campaignLedger().then((r) => setTotals(r.totals)).catch((err) => setError(errorMessage(err)));
    api.admin.advertisers('all').then((r) => setAccounts(r.accounts)).catch((err) => setError(errorMessage(err)));
  };
  useEffect(load, []);
  const sum = (k: 'revenueNaira' | 'depositsNaira' | 'unusedBalanceNaira' | 'refundsNaira') => (totals ?? []).reduce((s, t) => s + t[k], 0);
  return (
    <div className="space-y-6">
      {error && <Alert tone="error">{error}</Alert>}
      <AdRefundRequestsPanel onChange={load} />
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        <Stat label="Advertising revenue" value={totals ? naira(sum('revenueNaira')) : '…'} hint="Spent on delivered impressions" accent />
        <Stat label="Paid in" value={totals ? naira(sum('depositsNaira')) : '…'} hint="Top-ups and campaign payments" />
        <Stat label="Unused balances" value={totals ? naira(sum('unusedBalanceNaira')) : '…'} hint="Owed to advertisers" />
        <Stat label="Refunded" value={totals ? naira(sum('refundsNaira')) : '…'} />
      </div>
      {totals && (
        <Table>
          <thead>
            <tr>
              <th>Account type</th>
              <th className="text-right">Revenue</th>
              <th className="text-right">Paid in</th>
              <th className="text-right">Unused</th>
              <th className="text-right">Refunded</th>
            </tr>
          </thead>
          <tbody>
            {totals.map((t) => (
              <tr key={t.kind}>
                <td>{t.kind === 'creator' ? 'Creator promotions' : 'Business ads'}</td>
                <td className="text-right font-mono">{naira(t.revenueNaira)}</td>
                <td className="text-right font-mono">{naira(t.depositsNaira)}</td>
                <td className="text-right font-mono">{naira(t.unusedBalanceNaira)}</td>
                <td className="text-right font-mono">{naira(t.refundsNaira)}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      <section>
        <h2 className="font-sans text-[15px] font-semibold text-ink mb-3">Business balances</h2>
        {!accounts ? (
          <Spinner />
        ) : accounts.length === 0 ? (
          <EmptyState title="No business accounts yet" />
        ) : (
          <Table>
            <thead>
              <tr>
                <th>Business</th>
                <th className="text-right">Balance</th>
                <th className="text-right">Spent</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {accounts.map((a) => (
                <tr key={a.id}>
                  <td>
                    {a.businessName}
                    <div className="text-xs text-ink-3">{a.ownerEmail}</div>
                  </td>
                  <td className="text-right font-mono">{naira(a.balanceNaira)}</td>
                  <td className="text-right font-mono">{naira(a.spentNaira ?? 0)}</td>
                  <td>
                    <div className="flex justify-end gap-1.5">
                      <Button size="sm" variant="secondary" onClick={() => setForm({ account: a, mode: 'adjust' })}>
                        Adjust
                      </Button>
                      <Button size="sm" variant="secondary" disabled={a.balanceNaira <= 0} onClick={() => setForm({ account: a, mode: 'refund' })}>
                        Refund
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </section>
      <BalanceDialog
        form={form}
        onClose={() => setForm(null)}
        onDone={() => {
          setForm(null);
          load();
        }}
      />
    </div>
  );
}

function BalanceDialog({ form, onClose, onDone }: { form: { account: AdAccount; mode: 'adjust' | 'refund' } | null; onClose: () => void; onDone: () => void }) {
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setAmount('');
    setReference('');
    setReason('');
    setError(null);
  }, [form]);
  if (!form) return null;
  const refund = form.mode === 'refund';
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      if (refund) await api.admin.refundAdAccount(form.account.id, Number(amount), reference, reason);
      else await api.admin.adjustAdAccount(form.account.id, Number(amount), reason);
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={`${refund ? 'Refund' : 'Adjust'} ${form.account.businessName}`}>
      <div className="space-y-4">
        <p className="text-sm text-ink-2">
          Balance now: <strong className="text-ink">{naira(form.account.balanceNaira)}</strong>.{' '}
          {refund ? 'Send the money from the bank first, then record it here; this takes it off their balance.' : 'Use a minus sign to take money off. Both are written to the ledger and the audit log.'}
        </p>
        <Field label="Amount (₦)">{(id) => <Input id={id} type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />}</Field>
        {refund && <Field label="Bank transfer reference">{(id) => <Input id={id} value={reference} onChange={(e) => setReference(e.target.value)} />}</Field>}
        <Field label="Reason" hint="At least 10 characters.">
          {(id) => <Textarea id={id} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />}
        </Field>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} loading={busy} disabled={!Number(amount) || reason.trim().length < 10 || (refund && reference.trim().length < 3)}>
            {refund ? 'Record refund' : 'Apply adjustment'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Privacy: account deletion requests (super admin)                    */
/* ------------------------------------------------------------------ */

export function PrivacyTab({ onChange }: { onChange: () => void }) {
  const list = useList<PrivacyRequestRow>((s) => api.admin.privacyRequests(s).then((r) => r.requests), 'open');
  const { run, feedback } = useAdminAction(async () => {
    await list.reload();
    onChange();
  });
  const [note, setNote] = useState<NoteRequest | null>(null);
  return (
    <div>
      {feedback}
      {list.error && <Alert tone="error" className="mb-3">{list.error}</Alert>}
      <FilterBar value={list.filter} onChange={list.setFilter} options={[['open', 'Open'], ['completed', 'Completed'], ['rejected', 'Rejected'], ['all', 'All']]} />
      <Alert tone="info" className="mb-4">
        Completing a request removes the person's name, email, follows, bookmarks and notifications, and hides their comments. Payment, unlock and payout records stay, without their name, for the 6 years the law requires.
      </Alert>
      {!list.rows ? (
        <Spinner />
      ) : list.rows.length === 0 ? (
        <EmptyState title="No requests here" />
      ) : (
        <div className="space-y-3">
          {list.rows.map((r) => {
            const h = r.holdings;
            const warn = h.purchasedCredits > 0 || h.withdrawableNaira > 0 || h.adBalanceNaira > 0;
            return (
              <Card key={r.id} className="p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Badge tone={statusTone(r.status)} dot>
                        {r.status}
                      </Badge>
                      <span className="text-xs text-ink-3">{timeAgo(r.createdAt)}</span>
                    </div>
                    <div className="mt-2 font-semibold">
                      {r.userName} <span className="font-normal text-ink-3">· {r.userEmail} · {r.userRole}</span>
                    </div>
                    {r.reason && <p className="mt-1 text-sm text-ink-2">“{r.reason}”</p>}
                    <div className={`mt-2 text-xs ${warn ? 'text-caution' : 'text-ink-3'}`}>
                      Still holds: {h.purchasedCredits} purchased credits · {naira(h.withdrawableNaira)} creator earnings · {naira(h.adBalanceNaira)} ad balance · {h.publishedStories} published
                      stories
                      {warn && '. Settle or refund these first.'}
                    </div>
                    {r.adminNote && <div className="mt-1 text-xs text-ink-3">Note: {r.adminNote}</div>}
                  </div>
                  {r.status === 'open' && (
                    <div className="flex gap-1.5">
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() =>
                          setNote({
                            title: `Delete ${r.userName}'s account`,
                            label: 'Note for the record',
                            confirmLabel: 'Delete personal data',
                            danger: true,
                            onSubmit: (n) => run(r.id, () => api.admin.completePrivacy(r.id, n), 'Account deleted and personal data removed.'),
                          })
                        }
                      >
                        Complete
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() =>
                          setNote({
                            title: 'Decline the request',
                            label: 'Reason (shown to the user)',
                            confirmLabel: 'Decline',
                            minLength: 5,
                            onSubmit: (n) => run(r.id, () => api.admin.rejectPrivacy(r.id, n), 'Request declined.'),
                          })
                        }
                      >
                        Decline
                      </Button>
                    </div>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
      <NoteDialog request={note} onClose={() => setNote(null)} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Media library                                                       */
/* ------------------------------------------------------------------ */

export function MediaTab() {
  const [rows, setRows] = useState<AdminMediaRow[] | null>(null);
  const [privateStore, setPrivateStore] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const load = () =>
    api.admin
      .media()
      .then((r) => {
        setRows(r.assets);
        setPrivateStore(r.privateStore);
      })
      .catch((err) => setError(errorMessage(err)));
  useEffect(() => {
    load();
  }, []);
  const { run, busyId, feedback } = useAdminAction(load);
  const [note, setNote] = useState<NoteRequest | null>(null);
  return (
    <div>
      {feedback}
      {error && <Alert tone="error" className="mb-3">{error}</Alert>}
      {!privateStore && (
        <Alert tone="warning" className="mb-4">
          Paid videos and reports are stored in the public file store, so anyone with a file's address can open it. Connect a private Blob store (BLOB_PRIVATE_READ_WRITE_TOKEN) to protect them.
        </Alert>
      )}
      {!rows ? (
        <Spinner />
      ) : rows.length === 0 ? (
        <EmptyState title="No uploaded media yet" />
      ) : (
        <Table>
          <thead>
            <tr>
              <th>File</th>
              <th>Owner</th>
              <th>Used in</th>
              <th>Status</th>
              <th className="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.id}>
                <td className="max-w-xs">
                  <div className="font-medium break-all">{m.name}</div>
                  <div className="text-xs text-ink-3">
                    {m.kind} · {formatBytes(m.sizeBytes)}
                    {m.durationSeconds ? ` · ${formatDuration(m.durationSeconds)}` : ''} · {m.access}
                  </div>
                </td>
                <td className="text-sm">{m.ownerName}</td>
                <td className="text-xs max-w-xs">
                  {m.usedIn.length ? m.usedIn.map((u) => <div key={u.id}>{u.title}</div>) : <span className="text-ink-3">Not used</span>}
                </td>
                <td>
                  <Badge tone={m.moderationStatus === 'removed' ? 'red' : m.moderationStatus === 'approved' ? 'green' : 'amber'} dot>
                    {m.moderationStatus}
                  </Badge>
                  {m.processingStatus !== 'ready' && <div className="text-xs text-ink-3 mt-1">{m.processingStatus}</div>}
                </td>
                <td className="text-right">
                  {m.moderationStatus !== 'removed' && (
                    <Button
                      size="sm"
                      variant="danger"
                      loading={busyId === m.id}
                      onClick={() =>
                        setNote({
                          title: `Remove ${m.name}`,
                          label: 'Reason',
                          confirmLabel: 'Block the file',
                          danger: true,
                          minLength: 5,
                          onSubmit: (n) => run(m.id, () => api.admin.removeMedia(m.id, n), 'File blocked. Stories using it no longer show it.'),
                        })
                      }
                    >
                      Remove
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      <NoteDialog request={note} onClose={() => setNote(null)} />
    </div>
  );
}
