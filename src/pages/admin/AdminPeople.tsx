import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Avatar, Badge, Button, EmptyState, Input, Select, statusTone, Table, Tabs } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { VerifiedBadge } from '../../components/VerifiedBadge.tsx';
import { date, dateTime, naira, timeAgo } from '../../lib/format.ts';
import type { AdminOverviewData, AdminUserRow } from '../../types/mms.ts';
import { NoteDialog, type NoteRequest, useAdminAction } from './shared.tsx';
import { type VerifyTarget, VerifyUserDialog } from './VerifyUserDialog.tsx';

export function UsersTab({ data, onChange }: { data: AdminOverviewData; onChange: () => unknown }) {
  const [q, setQ] = useState('');
  const { run, busyId, feedback, setNotice } = useAdminAction(onChange);
  const [grantFor, setGrantFor] = useState<{ userId: string; name: string } | null>(null);
  const [credits, setCredits] = useState('10');
  const [note, setNote] = useState<NoteRequest | null>(null);
  const [verify, setVerify] = useState<VerifyTarget | null>(null);
  // The overview lists 300 accounts; a search asks the server, so anyone can be found.
  const [found, setFound] = useState<{ q: string; users: AdminUserRow[] } | null>(null);
  const needle = q.trim();

  useEffect(() => {
    if (needle.length < 2) return setFound(null);
    let live = true;
    const t = setTimeout(() => {
      api.admin
        .searchUsers(needle)
        .then((r) => live && setFound({ q: needle, users: r.users }))
        .catch(() => undefined);
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [needle, data]);

  const rows = useMemo(() => {
    if (found && found.q === needle) return found.users;
    const n = needle.toLowerCase();
    return n ? data.wallets.filter((w) => `${w.name} ${w.email} ${w.referralCode}`.toLowerCase().includes(n)) : data.wallets;
  }, [data.wallets, needle, found]);

  return (
    <div>
      {feedback}
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search every account by name, email or referral code" className="max-w-sm mb-3" aria-label="Search users" />
      {grantFor && (
        <div className="mb-4 flex flex-wrap items-end gap-2 rounded-lg border border-brass/50 p-3 bg-brass-soft">
          <div className="text-sm font-semibold w-full">Grant bonus credits to {grantFor.name}</div>
          <Input type="number" min={1} max={5000} value={credits} onChange={(e) => setCredits(e.target.value)} className="w-28" aria-label="Credits" />
          <Button
            size="sm"
            onClick={() =>
              setNote({
                title: `Grant ${credits} credits to ${grantFor.name}`,
                label: 'Reason (kept in the ledger and audit log)',
                confirmLabel: 'Grant credits',
                minLength: 3,
                onSubmit: (n) =>
                  run(grantFor.userId, () => api.admin.grantCredits(grantFor.userId, Number(credits), n), `${credits} bonus credits granted.`).then(() => setGrantFor(null)),
              })
            }
          >
            Continue
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setGrantFor(null)}>Cancel</Button>
        </div>
      )}
      {rows.length === 0 ? (
        <EmptyState title="No matching users" />
      ) : (
        <Table>
          <thead>
            <tr>
              <th>User</th>
              <th>Role</th>
              <th>Staff access</th>
              <th>Verified</th>
              <th>Credits</th>
              <th>Status</th>
              <th className="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((w) => (
              <tr key={w.userId}>
                <td>
                  <div className="flex items-center gap-3">
                    <Avatar name={w.name} size={32} />
                    <div className="min-w-0">
                      <div className="font-semibold text-ink">{w.name}</div>
                      <div className="text-xs text-ink-3">
                        {w.email} · <span className="font-mono">{w.referralCode}</span>
                      </div>
                    </div>
                  </div>
                </td>
                <td>
                  {w.role === 'admin' ? (
                    <Badge tone="gold">admin</Badge>
                  ) : (
                    <Select
                      value={w.role}
                      aria-label={`Role for ${w.name}`}
                      className="h-8! text-xs! w-28!"
                      onChange={(e) => run(w.userId, () => api.admin.setUserRole(w.userId, e.target.value as 'reader' | 'creator' | 'publisher'), `${w.name} is now a ${e.target.value}.`)}
                    >
                      <option value="reader">reader</option>
                      <option value="creator">creator</option>
                      <option value="publisher">publisher</option>
                    </Select>
                  )}
                </td>
                <td>
                  {w.role === 'admin' ? (
                    <span className="text-xs text-ink-3">Everything</span>
                  ) : (
                    <div className="flex flex-wrap gap-1">
                      {(['editor', 'finance'] as const).map((r) => {
                        const on = w.staffRoles.includes(r);
                        return (
                          <button
                            key={r}
                            type="button"
                            aria-pressed={on}
                            title={r === 'editor' ? 'Review stories, reports, appeals, campaigns and advertisers; answer support' : 'Payouts, refunds, payments, ad billing; answer support'}
                            disabled={busyId === w.userId}
                            onClick={() => {
                              const next = on ? w.staffRoles.filter((x) => x !== r) : [...w.staffRoles, r];
                              if (!on && !window.confirm(`Give ${w.name} ${r} access to the admin console?`)) return;
                              run(w.userId, () => api.admin.setStaffRoles(w.userId, next), on ? `${w.name} no longer has ${r} access.` : `${w.name} now has ${r} access.`);
                            }}
                            className={`rounded-full border px-2 h-6 text-[11px] font-medium cursor-pointer disabled:opacity-50 ${on ? 'border-ink bg-ink text-canvas' : 'border-line-2 text-ink-3 hover:text-ink'}`}
                          >
                            {r}
                          </button>
                        );
                      })}
                      {w.staffRoles.includes('advertiser') && <Badge tone="neutral">advertiser</Badge>}
                    </div>
                  )}
                </td>
                <td>
                  {w.verifiedUntil ? (
                    <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs text-ink-2">
                      <VerifiedBadge size="xs" /> until {date(w.verifiedUntil)}
                    </span>
                  ) : (
                    <span className="text-xs text-ink-4">Not verified</span>
                  )}
                </td>
                <td className="font-mono text-xs">
                  {w.totalCredits}
                  <div className="text-ink-3">{w.purchasedCredits} paid · {w.promoCredits} bonus</div>
                </td>
                <td><Badge tone={statusTone(w.status)} dot>{w.status}</Badge></td>
                <td>
                  <div className="flex justify-end gap-1.5">
                    {w.status === 'active' && (
                      <Button size="sm" variant="secondary" onClick={() => setVerify({ userId: w.userId, name: w.name, verifiedUntil: w.verifiedUntil })}>
                        {w.verifiedUntil ? 'Add months' : 'Verify'}
                      </Button>
                    )}
                    <Button size="sm" variant="secondary" onClick={() => setGrantFor({ userId: w.userId, name: w.name })}>Bonus</Button>
                    {w.role !== 'admin' && (
                      <Button
                        size="sm"
                        variant={w.status === 'active' ? 'ghost' : 'secondary'}
                        loading={busyId === w.userId}
                        onClick={() =>
                          (w.status === 'suspended' || window.confirm(`Suspend ${w.name}? They will be signed out everywhere.`)) &&
                          run(w.userId, () => api.admin.setUserStatus(w.userId, w.status === 'active' ? 'suspended' : 'active'), w.status === 'active' ? `${w.name} suspended.` : `${w.name} restored.`)
                        }
                      >
                        {w.status === 'active' ? 'Suspend' : 'Restore'}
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
      <VerifyUserDialog
        target={verify}
        onClose={() => setVerify(null)}
        onDone={async (message) => {
          setNotice(message);
          await onChange();
        }}
      />
    </div>
  );
}

export function PaymentsTab({ data, onChange }: { data: AdminOverviewData; onChange: () => unknown }) {
  const [view, setView] = useState<'payments' | 'unlocks' | 'ledger'>('payments');
  const { run, busyId, feedback, setNotice } = useAdminAction(onChange);
  /** A payment nobody confirmed: ask Paystack now. The buyer is credited if it was paid. */
  const checkPayment = async (ref: string) => {
    let said: string | null = null;
    await run(ref, async () => {
      const r = await api.admin.checkPayment(ref);
      said = r.credited ? `Paystack confirmed ${ref}. ${r.message}` : `Paystack's answer for ${ref}: ${r.status}. ${r.message}`;
    }, '');
    if (said) setNotice(said);
  };
  const [note, setNote] = useState<NoteRequest | null>(null);
  return (
    <div>
      {feedback}
      <Tabs
        value={view}
        onChange={setView}
        tabs={[
          { id: 'payments', label: 'Payments' },
          { id: 'unlocks', label: 'Paid reads' },
          { id: 'ledger', label: 'Credit ledger' },
        ]}
      />
      {view === 'payments' && (
        <Table>
          <thead>
            <tr><th>Reference</th><th>Reader</th><th>Package</th><th>Amount</th><th>Status</th><th>Created</th><th /></tr>
          </thead>
          <tbody>
            {data.payments.map((p) => (
              <tr key={p.id}>
                <td className="font-mono text-xs">{p.transactionRef}<div className="text-ink-4">{p.gatewayReference}</div></td>
                <td>{p.userName}</td>
                <td>{p.packageName}<div className="text-xs text-ink-3">{p.paymentMethod}{p.gatewayChannel ? ` · ${p.gatewayChannel}` : ''}</div></td>
                <td className="font-mono">{naira(p.amountNaira)}</td>
                <td><Badge tone={statusTone(p.status)}>{p.status}</Badge>{p.failureReason && <div className="text-xs text-ink-3 mt-1">{p.failureReason}</div>}</td>
                <td className="text-xs whitespace-nowrap">{dateTime(p.createdAt)}</td>
                <td className="text-right">
                  {p.status !== 'verified' && p.status !== 'refunded' && (
                    <Button size="sm" variant="secondary" loading={busyId === p.transactionRef} onClick={() => checkPayment(p.transactionRef)}>
                      Check with Paystack
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {view === 'unlocks' && (
        <Table>
          <thead>
            <tr><th>Reader</th><th>Story</th><th>Credits</th><th>Value</th><th>Status</th><th className="text-right">Action</th></tr>
          </thead>
          <tbody>
            {data.unlocks.map((u) => (
              <tr key={u.id}>
                <td>{u.readerName}<div className="text-xs text-ink-3">{timeAgo(u.unlockedAt)}</div></td>
                <td><Link to={`/articles/${u.articleSlug}`} className="hover:underline">{u.articleTitle}</Link><div className="text-xs text-ink-3">{u.authorName}</div></td>
                <td className="font-mono text-xs">{u.creditsCharged}<div className="text-ink-3">{u.purchasedCreditsUsed} paid · {u.promoCreditsUsed} bonus</div></td>
                <td className="font-mono">{naira(u.monetaryValueNaira)}</td>
                <td><Badge tone={statusTone(u.status)}>{u.status}</Badge></td>
                <td className="text-right">
                  {u.status === 'unlocked' && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setNote({
                          title: `Refund ${u.creditsCharged} credits to ${u.readerName}`,
                          label: 'Reason',
                          confirmLabel: 'Refund',
                          danger: true,
                          minLength: 3,
                          onSubmit: (n) => run(u.id, () => api.admin.refundUnlock(u.readingTxId, n), 'Credits returned and creator share reversed.'),
                        })
                      }
                    >
                      Refund
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {view === 'ledger' && (
        <Table>
          <thead>
            <tr><th>When</th><th>User</th><th>Entry</th><th>Paid Δ</th><th>Bonus Δ</th><th>Balance after</th></tr>
          </thead>
          <tbody>
            {data.ledger.map((l) => (
              <tr key={l.id}>
                <td className="text-xs whitespace-nowrap">{dateTime(l.createdAt)}</td>
                <td>{l.userName}</td>
                <td className="text-xs">{l.description}<div className="font-mono text-ink-4">{l.referenceId}</div></td>
                <td className="font-mono">{l.deltaPurchased}</td>
                <td className="font-mono">{l.deltaPromo}</td>
                <td className="font-mono text-xs">{l.balancePurchasedAfter} / {l.balancePromoAfter}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      <NoteDialog request={note} onClose={() => setNote(null)} />
    </div>
  );
}

export function FraudTab({ data, onChange }: { data: AdminOverviewData; onChange: () => unknown }) {
  const { run, busyId, feedback } = useAdminAction(onChange);
  if (data.fraudAlerts.length === 0) return <EmptyState title="No fraud alerts" />;
  return (
    <div>
      {feedback}
      <Table>
        <thead>
          <tr><th>Alert</th><th>User</th><th>Details</th><th>Status</th><th className="text-right">Action</th></tr>
        </thead>
        <tbody>
          {data.fraudAlerts.map((f) => (
            <tr key={f.id}>
              <td>
                <Badge tone={f.severity === 'high' ? 'red' : f.severity === 'medium' ? 'amber' : 'neutral'}>{f.severity}</Badge>
                <div className="mt-1 font-mono text-xs">{f.alertType}</div>
                <div className="text-xs text-ink-3">{timeAgo(f.createdAt)}</div>
              </td>
              <td>{f.userName}</td>
              <td className="text-xs max-w-md">{f.details}<div className="font-mono text-ink-4">{f.referenceId}</div></td>
              <td><Badge tone={statusTone(f.status)}>{f.status}</Badge></td>
              <td className="text-right">
                <Button size="sm" variant="secondary" loading={busyId === f.id} onClick={() => run(f.id, () => api.admin.setFraudAlert(f.id, f.status === 'open' ? 'resolved' : 'open'), f.status === 'open' ? 'Alert resolved.' : 'Alert reopened.')}>
                  {f.status === 'open' ? 'Resolve' : 'Reopen'}
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}
