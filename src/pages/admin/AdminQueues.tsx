import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Alert, Badge, Button, buttonClass, EmptyState, errorMessage, Select, Spinner, statusTone, Table } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { useSession } from '../../lib/session.tsx';
import { ARTICLE_STATUS_LABEL, dateTime, naira, timeAgo, WITHDRAWAL_STATUS_LABEL } from '../../lib/format.ts';
import type { AdminArticleRow, AdminCommentRow, RefundRequestRecord, WithdrawalRecord } from '../../types/mms.ts';
import { NoteDialog, type NoteRequest, useAdminAction } from './shared.tsx';

export function useList<T>(load: (filter: string) => Promise<T[]>, initial: string) {
  const [filter, setFilter] = useState(initial);
  const [rows, setRows] = useState<T[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Keep the latest loader without re-fetching on every render.
  const loader = useRef(load);
  loader.current = load;
  const reload = useCallback(async () => {
    try {
      setError(null);
      setRows(await loader.current(filter));
    } catch (err) {
      setError(errorMessage(err));
      setRows([]);
    }
  }, [filter]);
  useEffect(() => {
    setRows(null);
    reload();
  }, [reload]);
  return { filter, setFilter, rows, reload, error };
}

export function ReviewTab({ onChange }: { onChange: () => void }) {
  const list = useList<AdminArticleRow>((s) => api.admin.articles(s).then((r) => r.articles), 'queue');
  const { run, busyId, feedback } = useAdminAction(async () => {
    await list.reload();
    onChange();
  });
  const [note, setNote] = useState<NoteRequest | null>(null);
  const { user, settings } = useSession();
  const superAdmin = user?.permissions.includes('admin') ?? false;

  return (
    <div>
      {feedback}
      {list.error && <Alert tone="error" className="mb-3">{list.error}</Alert>}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-surface px-4 py-3">
        <p className="text-[13.5px] text-ink-2">
          <strong className="text-ink">Reviewing submissions?</strong> The editorial desk shows each story’s full submission form, the quality check and every decision in one place.
        </p>
        <Link to="/editorial" className={buttonClass('primary', 'sm')}>
          Open the editorial desk
        </Link>
      </div>
      <div className="flex items-center gap-2 mb-3">
        <Select value={list.filter} onChange={(e) => list.setFilter(e.target.value)} className="max-w-xs">
          <option value="queue">With the editors</option>
          <option value="pending_review">Submitted</option>
          <option value="in_review">Under review</option>
          <option value="approved">Approved, not yet published</option>
          <option value="rejected">Revision required</option>
          <option value="declined">Rejected</option>
          <option value="published">Published</option>
          <option value="taken_down">Taken down</option>
          <option value="archived">Archived</option>
          <option value="all">All (except drafts)</option>
        </Select>
      </div>
      {!list.rows ? (
        <Spinner />
      ) : list.rows.length === 0 ? (
        <EmptyState title={list.filter === 'queue' || list.filter === 'pending_review' ? 'Nothing waiting for review' : 'No stories here'} />
      ) : (
        <Table>
          <thead>
            <tr>
              <th>Story</th>
              <th>Status</th>
              <th>Reads</th>
              <th>Submitted</th>
              <th className="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {list.rows.map((a) => (
              <tr key={a.id}>
                <td className="max-w-md">
                  <Link to={`/articles/${a.slug}`} target="_blank" className="font-semibold hover:underline">{a.title}</Link>
                  <div className="text-xs text-ink-3">
                    {a.authorName} · {a.category} · {a.contentType} ·{' '}
                    {a.accessType === 'free' ? 'free' : `${a.priceCredits ?? settings?.categoryCredits[a.category] ?? '?'} credits${a.priceCredits ? ' (set by admin)' : ''}`}
                  </div>
                  {!a.rightsDeclared && (a.status === 'pending_review' || a.status === 'in_review') && <div className="text-xs mt-1 text-negative">The author has not confirmed they hold the rights.</div>}
                  {a.openReports > 0 && <div className="text-xs mt-1 text-negative">{a.openReports} open report{a.openReports === 1 ? '' : 's'}</div>}
                  {a.reviewNote && <div className="text-xs mt-1 text-caution">Note: {a.reviewNote}</div>}
                  {a.takedownReason && <div className="text-xs mt-1 text-negative">Taken down: {a.takedownReason}</div>}
                </td>
                <td>
                  <Badge tone={statusTone(a.status)}>{ARTICLE_STATUS_LABEL[a.status]}</Badge>
                  {a.isFeatured && <div className="mt-1"><Badge tone="gold">Featured #{a.featuredRank}</Badge></div>}
                </td>
                <td className="font-mono">{a.readsCount}</td>
                <td className="text-xs whitespace-nowrap">{a.submittedAt ? timeAgo(a.submittedAt) : '—'}</td>
                <td>
                  <div className="flex flex-wrap justify-end gap-1.5">
                    {['pending_review', 'in_review', 'approved', 'rejected'].includes(a.status) && (
                      <Button size="sm" loading={busyId === a.id} onClick={() => run(a.id, () => api.admin.approveArticle(a.id), `Published “${a.title}”.`)}>
                        {a.status === 'approved' ? 'Publish' : 'Approve'}
                      </Button>
                    )}
                    {['pending_review', 'in_review', 'approved'].includes(a.status) && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() =>
                          setNote({
                            title: 'Revision required',
                            label: 'What should the author change?',
                            confirmLabel: 'Send back',
                            minLength: 5,
                            onSubmit: (n) => run(a.id, () => api.admin.rejectArticle(a.id, n), 'Sent back with your note.'),
                          })
                        }
                      >
                        Request revision
                      </Button>
                    )}
                    {a.status === 'published' && (
                      <>
                        <Button size="sm" variant="secondary" onClick={() => run(a.id, () => api.admin.featureArticle(a.id, !a.isFeatured), a.isFeatured ? 'Removed from featured.' : 'Featured on the front page.')}>
                          {a.isFeatured ? 'Unfeature' : 'Feature'}
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() =>
                            setNote({
                              title: 'Take this story down',
                              label: 'Reason (shown to the author)',
                              confirmLabel: 'Archive',
                              danger: true,
                              onSubmit: (n) => run(a.id, () => api.admin.archiveArticle(a.id, n), 'Story archived.'),
                            })
                          }
                        >
                          Archive
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() =>
                            setNote({
                              title: 'Take down for breaking the rules',
                              label: 'Reason (shown to the author, who can appeal)',
                              confirmLabel: 'Take down',
                              danger: true,
                              minLength: 10,
                              placeholder: 'For example: the photos belong to another publisher, who has reported it.',
                              onSubmit: (n) => run(a.id, () => api.admin.takeDown(a.id, n), 'Story taken down. Its media is blocked and its promotions stopped.'),
                            })
                          }
                        >
                          Take down
                        </Button>
                      </>
                    )}
                    {a.status === 'taken_down' && (
                      <Button size="sm" variant="secondary" loading={busyId === a.id} onClick={() => run(a.id, () => api.admin.reinstate(a.id), 'Story reinstated.')}>
                        Reinstate
                      </Button>
                    )}
                    {superAdmin && a.accessType === 'premium' && a.status !== 'draft' && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setNote({
                            title: `Price for “${a.title}”`,
                            label: 'Credits to unlock. Leave empty to use the section price.',
                            confirmLabel: 'Save price',
                            placeholder: String(a.priceCredits ?? settings?.categoryCredits[a.category] ?? ''),
                            onSubmit: (n) => {
                              const v = n ? Number(n) : null;
                              if (v !== null && (!Number.isInteger(v) || v < 1 || v > 10_000)) return Promise.reject(new Error('Enter a whole number of credits, at least 1.'));
                              return run(a.id, () => api.admin.setPricing(a.id, v), v ? `Price set to ${v} credits.` : 'Back to the section price.');
                            },
                          })
                        }
                      >
                        Price
                      </Button>
                    )}
                    {a.status === 'archived' && (
                      <Button size="sm" variant="secondary" onClick={() => run(a.id, () => api.admin.restoreArticle(a.id), 'Story restored.')}>
                        Restore
                      </Button>
                    )}
                  </div>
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

export function PayoutsTab({ onChange }: { onChange: () => void }) {
  const [paystackEnabled, setPaystackEnabled] = useState(false);
  const list = useList<WithdrawalRecord>(
    (s) =>
      api.admin.withdrawals(s).then((r) => {
        setPaystackEnabled(r.paystackEnabled);
        return r.withdrawals;
      }),
    'open'
  );
  const { run, busyId, feedback } = useAdminAction(async () => {
    await list.reload();
    onChange();
  });
  const [note, setNote] = useState<NoteRequest | null>(null);

  return (
    <div>
      {feedback}
      {list.error && <Alert tone="error" className="mb-3">{list.error}</Alert>}
      <div className="flex flex-wrap items-center gap-3 mb-3">
        <Select value={list.filter} onChange={(e) => list.setFilter(e.target.value)} className="max-w-xs">
          <option value="open">Needs action</option>
          <option value="scheduled_thursday">Scheduled for Thursday</option>
          <option value="processing">Transfer in progress</option>
          <option value="paid">Paid</option>
          <option value="rejected">Rejected</option>
          <option value="all">All</option>
        </Select>
        <span className="text-xs text-ink-3">
          {paystackEnabled ? 'Paystack Transfers are available for verified accounts.' : 'Paystack is not set up: pay by bank transfer and mark as paid.'}
        </span>
      </div>
      {!list.rows ? (
        <Spinner />
      ) : list.rows.length === 0 ? (
        <EmptyState title="No payouts here" />
      ) : (
        <Table>
          <thead>
            <tr>
              <th>Creator</th>
              <th>Amount</th>
              <th>Bank account</th>
              <th>Status</th>
              <th className="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {list.rows.map((w) => {
              const actionable = ['pending', 'scheduled_thursday', 'failed'].includes(w.status);
              return (
                <tr key={w.id}>
                  <td>
                    <div className="font-semibold">{w.creatorName}</div>
                    <div className="text-xs text-ink-3">{w.creatorEmail}</div>
                    <div className="font-mono text-[10px] text-ink-4">{w.withdrawalRef} · {dateTime(w.requestedAt)}</div>
                  </td>
                  <td className="font-mono font-semibold">{naira(w.amountNaira)}</td>
                  <td className="text-xs">
                    {w.bankName}
                    <div className="font-mono">{w.accountNumber}</div>
                    <div>{w.accountName} {w.accountVerified ? <Badge tone="green">verified</Badge> : <Badge tone="amber">not verified</Badge>}</div>
                  </td>
                  <td>
                    <Badge tone={statusTone(w.status)}>{WITHDRAWAL_STATUS_LABEL[w.status]}</Badge>
                    {(w.failureReason || w.adminNote) && <div className="mt-1 text-xs text-ink-3 max-w-[220px]">{w.failureReason ?? w.adminNote}</div>}
                  </td>
                  <td>
                    {actionable && (
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {paystackEnabled && w.bankCode && w.accountVerified && (
                          <Button
                            size="sm"
                            loading={busyId === w.id}
                            onClick={() =>
                              window.confirm(`Send ${naira(w.amountNaira)} to ${w.accountName} via Paystack?`) &&
                              run(w.id, () => api.admin.payWithdrawal(w.id), 'Transfer started. It will show as paid when Paystack confirms.')
                            }
                          >
                            Pay via Paystack
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() =>
                            setNote({
                              title: 'Mark as paid',
                              label: 'Bank transfer reference',
                              confirmLabel: 'Mark paid',
                              minLength: 3,
                              onSubmit: (n) => run(w.id, () => api.admin.markWithdrawalPaid(w.id, n), 'Marked as paid.'),
                            })
                          }
                        >
                          Mark paid
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setNote({
                              title: 'Reject payout',
                              label: 'Reason (emailed to the creator)',
                              confirmLabel: 'Reject',
                              danger: true,
                              minLength: 5,
                              onSubmit: (n) => run(w.id, () => api.admin.rejectWithdrawal(w.id, n), 'Payout rejected; the balance is available again.'),
                            })
                          }
                        >
                          Reject
                        </Button>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
      <NoteDialog request={note} onClose={() => setNote(null)} />
    </div>
  );
}

export function RefundsTab({ onChange }: { onChange: () => void }) {
  const list = useList<RefundRequestRecord>((s) => api.admin.refundRequests(s).then((r) => r.requests), 'open');
  const { run, feedback } = useAdminAction(async () => {
    await list.reload();
    onChange();
  });
  const [note, setNote] = useState<NoteRequest | null>(null);
  return (
    <div>
      {feedback}
      {list.error && <Alert tone="error" className="mb-3">{list.error}</Alert>}
      <Select value={list.filter} onChange={(e) => list.setFilter(e.target.value)} className="max-w-xs mb-3">
        <option value="open">Open</option>
        <option value="approved">Approved</option>
        <option value="rejected">Rejected</option>
        <option value="all">All</option>
      </Select>
      {!list.rows ? (
        <Spinner />
      ) : list.rows.length === 0 ? (
        <EmptyState title="No refund requests" />
      ) : (
        <Table>
          <thead>
            <tr>
              <th>Reader</th>
              <th>Story</th>
              <th>Reason</th>
              <th>Status</th>
              <th className="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {list.rows.map((r) => (
              <tr key={r.id}>
                <td>
                  {r.userName}
                  <div className="text-xs text-ink-3">{r.userEmail}</div>
                </td>
                <td>
                  {r.articleTitle}
                  <div className="text-xs font-mono">{r.creditsCharged} credits · {timeAgo(r.createdAt)}</div>
                </td>
                <td className="max-w-sm text-xs whitespace-pre-line">{r.reason}</td>
                <td>
                  <Badge tone={statusTone(r.status)}>{r.status}</Badge>
                  {r.adminNote && <div className="mt-1 text-xs text-ink-3">{r.adminNote}</div>}
                </td>
                <td>
                  {r.status === 'open' && (
                    <div className="flex justify-end gap-1.5">
                      <Button
                        size="sm"
                        onClick={() =>
                          setNote({
                            title: `Refund ${r.creditsCharged} credits`,
                            label: 'Note to the reader',
                            confirmLabel: 'Approve refund',
                            onSubmit: (n) => run(r.id, () => api.admin.approveRefund(r.id, n), 'Refunded. The creator’s share was reversed.'),
                          })
                        }
                      >
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setNote({
                            title: 'Decline refund',
                            label: 'Reason (emailed to the reader)',
                            confirmLabel: 'Decline',
                            minLength: 5,
                            onSubmit: (n) => run(r.id, () => api.admin.rejectRefund(r.id, n), 'Request declined.'),
                          })
                        }
                      >
                        Decline
                      </Button>
                    </div>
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

export function CommentsTab() {
  const list = useList<AdminCommentRow>((s) => api.admin.comments(s).then((r) => r.comments), 'all');
  const { run, busyId, feedback } = useAdminAction(() => list.reload());
  return (
    <div>
      {feedback}
      {list.error && <Alert tone="error" className="mb-3">{list.error}</Alert>}
      <Select value={list.filter} onChange={(e) => list.setFilter(e.target.value)} className="max-w-xs mb-3">
        <option value="all">All comments</option>
        <option value="visible">Visible</option>
        <option value="hidden">Hidden</option>
      </Select>
      {!list.rows ? (
        <Spinner />
      ) : list.rows.length === 0 ? (
        <EmptyState title="No comments" />
      ) : (
        <Table>
          <thead>
            <tr>
              <th>Comment</th>
              <th>Story</th>
              <th>Status</th>
              <th className="text-right">Action</th>
            </tr>
          </thead>
          <tbody>
            {list.rows.map((c) => (
              <tr key={c.id}>
                <td className="max-w-md">
                  <div className="text-xs font-semibold">{c.userName} · {timeAgo(c.createdAt)}</div>
                  <div className="text-sm whitespace-pre-line">{c.body}</div>
                </td>
                <td className="text-xs">{c.articleTitle}</td>
                <td><Badge tone={statusTone(c.status)}>{c.status}</Badge></td>
                <td className="text-right">
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={busyId === c.id}
                    onClick={() => run(c.id, () => api.admin.setCommentStatus(c.id, c.status === 'visible' ? 'hidden' : 'visible'), c.status === 'visible' ? 'Comment hidden.' : 'Comment visible again.')}
                  >
                    {c.status === 'visible' ? 'Hide' : 'Show'}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </div>
  );
}
