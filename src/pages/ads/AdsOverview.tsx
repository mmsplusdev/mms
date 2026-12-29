import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { AlertTriangle, Plus } from 'lucide-react';
import { DailyBars } from '../../components/DailyBars.tsx';
import { Alert, buttonClass, Card, EmptyState, errorMessage, Skeleton, Stat, Table } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { dateTime, naira } from '../../lib/format.ts';
import { AD_REJECTION_REASONS, type AdAccount, type AdOverview } from '../../types/mms.ts';
import { CampaignRow, VerificationBadge } from './shared.tsx';

const LEDGER_LABEL: Record<string, string> = {
  deposit: 'Payment',
  allocate: 'Budget for a campaign',
  release: 'Unspent budget returned',
  spend: 'Spend',
  refund: 'Refund to you',
  adjustment: 'Adjustment',
};

/**
 * The advertiser's home: money, campaigns, delivery and the verification state at a glance.
 * Everything here links on to the detail (Billing, a campaign's report, Business details).
 */
export function AdsOverviewPanel({ account, onEditBusiness }: { account: AdAccount; onEditBusiness: () => void }) {
  const [data, setData] = useState<AdOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showTable, setShowTable] = useState(false);

  useEffect(() => {
    setData(null);
    api.ads.overview(account.id).then(setData).catch((err) => setError(errorMessage(err)));
  }, [account.id]);

  if (error) return <Alert tone="error">{error}</Alert>;
  if (!data) return <Skeleton className="h-96 rounded-xl" />;
  const { totals: t, account: a } = data;
  const canManage = a.role === 'owner' || a.role === 'manager';
  const reasons = a.rejectionReasons.map((id) => AD_REJECTION_REASONS.find((r) => r.id === id)?.label ?? id);
  const points = data.daily.map((d) => ({
    label: new Date(d.date).toLocaleDateString('en-NG', { weekday: 'short', day: 'numeric', month: 'short' }),
    value: d.impressions,
    detail: `${d.clicks} clicks · ${naira(d.spendNaira)}`,
  }));
  const top = [...data.campaigns].sort((x, y) => y.metrics.impressions - x.metrics.impressions).slice(0, 5);

  return (
    <div className="space-y-6">
      {a.verificationStatus !== 'verified' && (
        <Alert tone={a.verificationStatus === 'pending' ? 'info' : 'warning'}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <strong>{a.businessName}</strong> <VerificationBadge status={a.verificationStatus} />
              </div>
              {a.verificationStatus === 'pending' && (
                <p>
                  {a.resubmissions ? 'We have your updated details.' : 'We are checking your business.'} Most are verified within one working day. You can prepare ads meanwhile.
                </p>
              )}
              {a.verificationStatus === 'rejected' && (
                <>
                  <p>Fix the points below and send the details back. Your ads can run once the business is verified.</p>
                  {reasons.length > 0 && (
                    <ul className="list-disc pl-5">
                      {reasons.map((r) => (
                        <li key={r}>{r}</li>
                      ))}
                    </ul>
                  )}
                  {a.verificationNote && <p className="italic">“{a.verificationNote}”</p>}
                </>
              )}
              {a.verificationStatus === 'suspended' && <p>{a.verificationNote ?? 'This account cannot run ads for now.'} You can appeal from Business details.</p>}
            </div>
            {a.role === 'owner' && a.verificationStatus === 'rejected' && (
              <button type="button" onClick={onEditBusiness} className={buttonClass('primary', 'sm')}>
                Fix and resubmit
              </button>
            )}
          </div>
        </Alert>
      )}

      {data.lowBalance && (
        <Alert tone="warning">
          <span className="inline-flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
            <span>
              Your live campaigns have {naira(t.balanceNaira + t.committedNaira)} left, below your {naira(a.lowBalanceNaira)} alert.{' '}
              {canManage && (
                <Link to="/ads?tab=billing" className="underline font-medium">
                  Top up
                </Link>
              )}{' '}
              so they keep running.
            </span>
          </span>
        </Alert>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Stat label="Ad balance" value={naira(t.balanceNaira)} hint={t.committedNaira ? `${naira(t.committedNaira)} more inside live campaigns` : 'Ready for new campaigns'} accent />
        <Stat label="Total spent" value={naira(t.spentNaira)} hint={`${naira(t.depositsNaira)} paid in${t.refundedNaira ? `, ${naira(t.refundedNaira)} refunded` : ''}`} />
        <Stat label="Valid impressions" value={t.impressions.toLocaleString('en-NG')} hint={`${t.reach.toLocaleString('en-NG')} different readers`} />
        <Stat label="Clicks" value={t.clicks.toLocaleString('en-NG')} hint={`${t.ctr.toFixed(2)}% click rate`} />
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {(
          [
            ['Running', t.active],
            ['Scheduled or paused', t.scheduled],
            ['In review', t.inReview],
            ['Completed', t.completed],
            ['Drafts', t.drafts],
          ] as const
        ).map(([label, n]) => (
          <div key={label} className="rounded-lg border border-line px-4 py-3">
            <div className="text-xs text-ink-3">{label}</div>
            <div className="mt-0.5 font-mono text-[22px] font-semibold text-ink">{n}</div>
          </div>
        ))}
      </div>

      <div className="grid lg:grid-cols-[minmax(0,1fr)_360px] gap-6 items-start">
        <div className="space-y-6 min-w-0">
          <Card className="p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-3 mb-3">
              <h2 className="font-sans text-[15px] font-semibold text-ink">Impressions, last 30 days</h2>
              <button type="button" className="text-xs text-ink-3 underline cursor-pointer" onClick={() => setShowTable((v) => !v)}>
                {showTable ? 'Show chart' : 'Show as table'}
              </button>
            </div>
            {t.impressions === 0 ? (
              <p className="text-sm text-ink-3 py-8 text-center">Nothing delivered yet. Impressions appear here once a campaign is running.</p>
            ) : showTable ? (
              <div className="max-h-72 overflow-auto">
                <Table>
                  <thead>
                    <tr>
                      <th>Day</th>
                      <th className="text-right">Impressions</th>
                      <th className="text-right">Clicks</th>
                      <th className="text-right">Spend</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...data.daily].reverse().map((d) => (
                      <tr key={d.date}>
                        <td>{new Date(d.date).toLocaleDateString('en-NG', { day: 'numeric', month: 'short' })}</td>
                        <td className="text-right font-mono">{d.impressions.toLocaleString('en-NG')}</td>
                        <td className="text-right font-mono">{d.clicks.toLocaleString('en-NG')}</td>
                        <td className="text-right font-mono">{naira(d.spendNaira)}</td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </div>
            ) : (
              <DailyBars points={points} format={(v) => v.toLocaleString('en-NG')} lastLabel="Today" ariaLabel={`Daily valid impressions over the last 30 days, ${t.impressions} in total.`} />
            )}
          </Card>

          {top.length ? (
            <Card className="p-2">
              <div className="flex items-center justify-between px-3 pt-3">
                <h2 className="font-sans text-[15px] font-semibold text-ink">Campaigns</h2>
                <Link to="/ads?tab=ads" className="text-xs text-ink-3 underline">
                  All campaigns
                </Link>
              </div>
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
                  {top.map((c) => (
                    <CampaignRow key={c.id} c={c} />
                  ))}
                </tbody>
              </Table>
            </Card>
          ) : (
            <EmptyState
              title="No campaigns yet"
              action={
                canManage && (
                  <Link to={`/ads/new?kind=ad&account=${a.id}`} className={buttonClass('primary')}>
                    <Plus className="w-4 h-4" /> Create an ad
                  </Link>
                )
              }
            >
              Promote a story or run a business ad. You set the budget and only pay for valid impressions.
            </EmptyState>
          )}
        </div>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-sans text-[15px] font-semibold text-ink">Recent money movements</h2>
            <Link to="/ads?tab=billing" className="text-xs text-ink-3 underline">
              Billing
            </Link>
          </div>
          {data.recent.length === 0 ? (
            <p className="mt-3 text-sm text-ink-3">Nothing yet. Payments, budgets and refunds appear here.</p>
          ) : (
            <ul className="mt-3 divide-y divide-line">
              {data.recent.map((l) => (
                <li key={l.id} className="py-2.5 flex items-start justify-between gap-3 text-[13.5px]">
                  <span className="min-w-0">
                    <span className="block text-ink truncate">{LEDGER_LABEL[l.entryType] ?? l.entryType}</span>
                    <span className="block text-xs text-ink-4 truncate">
                      {l.campaignName ?? l.description} · {dateTime(l.createdAt)}
                    </span>
                  </span>
                  <span className={`font-mono tabular-nums shrink-0 ${l.amountNaira > 0 ? 'text-positive' : 'text-ink-2'}`}>
                    {l.amountNaira > 0 ? '+' : ''}
                    {naira(l.amountNaira)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {data.refundRequest?.status === 'open' && (
            <Alert tone="info" className="mt-4">
              Refund request for {naira(data.refundRequest.amountNaira)} is with our finance team.
            </Alert>
          )}
        </Card>
      </div>
    </div>
  );
}
