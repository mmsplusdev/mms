import { useCallback, useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { DailyBars } from '../../components/DailyBars.tsx';
import { Alert, Button, buttonClass, Card, EmptyState, errorMessage, Field, Input, Spinner, Stat, Table } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { dateTime, naira } from '../../lib/format.ts';
import type { AdminReport, AuditLogEntry } from '../../types/mms.ts';
import { PLATFORM_SHARE_PCT } from '../../lib/walletEngine.ts';

const EXPORTS = [
  { type: 'payments', label: 'Payments' },
  { type: 'unlocks', label: 'Paid reads' },
  { type: 'earnings', label: 'Creator earnings' },
  { type: 'withdrawals', label: 'Payouts' },
  { type: 'ledger', label: 'Credit ledger' },
  { type: 'users', label: 'Users' },
];

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

export function ReportsTab() {
  const [from, setFrom] = useState(isoDay(new Date(Date.now() - 29 * 86_400_000)));
  const [to, setTo] = useState(isoDay(new Date()));
  const [report, setReport] = useState<AdminReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    setReport(null);
    try {
      setReport(await api.admin.report(from, to));
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [from, to]);
  useEffect(() => {
    load();
  }, []); // first load only; later loads use the button

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="From">{(id) => <Input id={id} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />}</Field>
        <Field label="To">{(id) => <Input id={id} type="date" value={to} onChange={(e) => setTo(e.target.value)} />}</Field>
        <Button onClick={load}>Run report</Button>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {!report ? (
        !error && <Spinner />
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Stat label="Payments received" value={naira(report.totals.paymentsNaira)} hint={`${report.totals.paymentsCount} payments`} />
            <Stat label="Paid reads" value={report.totals.unlocksCount.toLocaleString('en-NG')} hint={naira(report.totals.grossReadsNaira)} />
            <Stat label={`Platform ${PLATFORM_SHARE_PCT}%`} value={naira(report.totals.platformShareNaira)} hint={`${naira(report.totals.creatorShareNaira)} to creators`} />
            <Stat label="Paid out" value={naira(report.totals.paidOutNaira)} hint={`${report.totals.newUsers} new users`} />
          </div>
          <Card className="p-5 sm:p-6">
            <div className="mb-6">
              <h3 className="font-sans text-[15px] font-semibold text-ink">Read revenue by day</h3>
              <p className="mt-0.5 text-[13px] text-ink-3">Gross value of paid reads, Lagos time. The CSV exports below have every row.</p>
            </div>
            <DailyBars
              points={report.daily.map((d) => ({
                label: new Date(`${d.date}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: report.daily.length > 120 ? '2-digit' : undefined }),
                value: d.grossReadsNaira,
                detail: `${d.unlocks} paid reads · ${naira(d.paymentsNaira)} paid in`,
              }))}
              format={naira}
              ariaLabel={`Daily read revenue from ${report.from} to ${report.to}, ${naira(report.totals.grossReadsNaira)} in total.`}
            />
          </Card>
          <div className="grid lg:grid-cols-2 gap-4">
            <Card className="p-4">
              <h3 className="font-sans text-[15px] font-semibold text-ink mb-2 px-1">Top stories</h3>
              <Table>
                <thead><tr><th>Story</th><th>Reads</th><th>Gross</th></tr></thead>
                <tbody>
                  {report.topArticles.map((a) => (
                    <tr key={a.id}><td>{a.title}<div className="text-xs text-ink-3">{a.authorName}</div></td><td className="font-mono">{a.reads}</td><td className="font-mono">{naira(a.grossNaira)}</td></tr>
                  ))}
                </tbody>
              </Table>
            </Card>
            <Card className="p-4">
              <h3 className="font-sans text-[15px] font-semibold text-ink mb-2 px-1">Top creators</h3>
              <Table>
                <thead><tr><th>Creator</th><th>Reads</th><th>Earned</th></tr></thead>
                <tbody>
                  {report.topCreators.map((c) => (
                    <tr key={c.id}><td>{c.name}</td><td className="font-mono">{c.reads}</td><td className="font-mono">{naira(c.creatorShareNaira)}</td></tr>
                  ))}
                </tbody>
              </Table>
            </Card>
          </div>
        </>
      )}
      <Card className="p-5">
        <h3 className="font-sans text-[15px] font-semibold text-ink mb-1">CSV exports</h3>
        <p className="text-xs text-ink-3 mb-3">For the dates above. Money columns are in Naira.</p>
        <div className="flex flex-wrap gap-2">
          {EXPORTS.map((e) => (
            <a key={e.type} href={api.admin.exportUrl(e.type, from, to)} className={buttonClass('secondary', 'sm')}>
              <Download className="w-3.5 h-3.5" /> {e.label}
            </a>
          ))}
        </div>
      </Card>
    </div>
  );
}

export function AuditTab() {
  const [entries, setEntries] = useState<AuditLogEntry[] | null>(null);
  const [more, setMore] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const load = async (offset: number) => {
    try {
      const r = await api.admin.auditLog(offset);
      setEntries((prev) => (offset ? [...(prev ?? []), ...r.entries] : r.entries));
      setMore(r.entries.length === 50);
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  useEffect(() => {
    load(0);
  }, []);
  if (error) return <Alert tone="error">{error}</Alert>;
  if (!entries) return <Spinner />;
  if (entries.length === 0) return <EmptyState title="No admin actions yet" />;
  return (
    <div>
      <Table>
        <thead><tr><th>When</th><th>Admin</th><th>Action</th><th>Target</th><th>Details</th></tr></thead>
        <tbody>
          {entries.map((e) => (
            <tr key={e.id}>
              <td className="text-xs whitespace-nowrap">{dateTime(e.createdAt)}</td>
              <td>{e.adminName}</td>
              <td className="font-mono text-xs">{e.action}</td>
              <td className="font-mono text-xs">{e.targetType}:{e.targetId}</td>
              <td className="text-xs max-w-md break-words font-mono text-ink-3">{Object.keys(e.details).length ? JSON.stringify(e.details) : ''}</td>
            </tr>
          ))}
        </tbody>
      </Table>
      {more && (
        <div className="mt-4 text-center">
          <Button variant="secondary" onClick={() => load(entries.length)}>Load older</Button>
        </div>
      )}
    </div>
  );
}
