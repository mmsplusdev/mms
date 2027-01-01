import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { ChevronLeft, Copy, Pause, Pencil, Play, Square } from 'lucide-react';
import { DailyBars } from '../../components/DailyBars.tsx';
import { Alert, Button, buttonClass, Card, errorMessage, Page, Skeleton, Stat, Table, Textarea } from '../../components/ui.tsx';
import { api, ApiError } from '../../lib/api.ts';
import { dateTime, naira } from '../../lib/format.ts';
import { useSession } from '../../lib/session.tsx';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import { AD_FORMATS, AD_OBJECTIVES, PLACEMENTS, PROMOTION_OBJECTIVES, type Campaign, type CampaignReport } from '../../types/mms.ts';
import { BudgetBar, CampaignStatusBadge, goToCheckout, SlotPreview } from './shared.tsx';

const INVALID_LABEL: Record<string, string> = {
  bot: 'Automated traffic',
  duplicate: 'Repeat of the same view',
  frequency_cap: 'Over the daily limit per reader',
  expired: 'Slot expired before it was seen',
  viewer_mismatch: 'Seen by a different session',
  budget_exhausted: 'Budget already used',
  daily_cap: 'Daily limit reached',
  not_active: 'Campaign not running',
  bad_token: 'Invalid or altered slot',
  no_impression: 'Click without a valid view',
  too_fast: 'Not on screen for a full second',
  automation: 'Automated browser',
  repeat_view: 'Same reader again within 10 minutes',
  repeat_click: 'Same reader clicked again today',
  excessive: 'Unusually many views from one reader',
};

const DEVICE_LABEL: Record<string, string> = { mobile: 'Phones and tablets', desktop: 'Computers', unknown: 'Not recorded' };

export function CampaignPage() {
  const { settings } = useSession();
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [data, setData] = useState<{ campaign: Campaign; report: CampaignReport } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>((location.state as { notice?: string } | null)?.notice ?? null);
  const [busy, setBusy] = useState<string | null>(null);
  const [appeal, setAppeal] = useState('');
  useDocumentTitle(data?.campaign.name ?? 'Campaign');

  const load = useCallback(() => {
    api.ads.campaign(id).then(setData).catch((err) => setError(errorMessage(err)));
  }, [id]);
  useEffect(load, [load]);

  const act = async (name: string, fn: () => Promise<unknown>, msg?: string) => {
    setBusy(name);
    setError(null);
    try {
      await fn();
      if (msg) setNotice(msg);
      load();
    } catch (err) {
      if (err instanceof ApiError && err.status === 402 && data) {
        const r = await api.ads.checkout(data.campaign.id);
        if ((await goToCheckout(r, settings?.paystackPublicKey)) === 'cancelled') {
          setNotice('Checkout closed. If you paid, for example by bank transfer, don’t pay again: the campaign updates by itself as soon as Paystack confirms the payment.');
          load();
        }
        return;
      }
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  if (!data) return <Page>{error ? <Alert tone="error">{error}</Alert> : <Skeleton className="h-96 rounded-xl" />}</Page>;
  const { campaign: c, report } = data;
  const objective = [...PROMOTION_OBJECTIVES, ...AD_OBJECTIVES].find((o) => o.id === c.objective);
  const editable = ['draft', 'paused', 'rejected', 'awaiting_payment'].includes(c.status);
  const points = report.daily.map((d) => ({
    label: new Date(d.date).toLocaleDateString('en-NG', { weekday: 'short', day: 'numeric', month: 'short' }),
    value: d.impressions,
    detail: `${d.reach.toLocaleString('en-NG')} readers · ${d.clicks} clicks · ${naira(d.spendNaira)}`,
  }));

  return (
    <Page>
      <Link to={c.kind === 'promotion' ? '/ads?tab=promotions' : '/ads?tab=ads'} className="inline-flex items-center gap-1 text-sm text-ink-3 hover:text-ink">
        <ChevronLeft className="w-4 h-4" /> Ads Manager
      </Link>
      <div className="mt-4 flex flex-wrap items-start justify-between gap-4 pb-6 border-b border-line">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <CampaignStatusBadge status={c.status} />
            <span className="font-mono text-xs text-ink-3">{c.ref}</span>
            <span className="text-xs text-ink-3">· {c.kind === 'promotion' ? 'Story promotion' : `Ad · ${AD_FORMATS.find((f) => f.id === c.format)?.label ?? c.format}`}</span>
          </div>
          <h1 className="mt-2 text-[32px] leading-tight font-medium text-balance">{c.name}</h1>
          <p className="mt-1 text-sm text-ink-2">
            Goal: {objective?.label} · {c.accountName}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {editable && (
            <Link to={`/ads/campaigns/${c.id}/edit`} className={buttonClass('secondary', 'sm')}>
              <Pencil className="w-3.5 h-3.5" /> Edit
            </Link>
          )}
          {(c.status === 'draft' || c.status === 'awaiting_payment') && (
            <Button size="sm" variant="gold" loading={busy === 'submit'} onClick={() => act('submit', () => api.ads.submit(c.id), 'Sent for review.')}>
              Pay and submit
            </Button>
          )}
          {(c.status === 'active' || c.status === 'scheduled') && (
            <Button size="sm" variant="secondary" loading={busy === 'pause'} onClick={() => act('pause', () => api.ads.pause(c.id), 'Paused. Nothing is spent while it is paused.')}>
              <Pause className="w-3.5 h-3.5" /> Pause
            </Button>
          )}
          {c.status === 'paused' && c.reviewedAt && (
            <Button size="sm" loading={busy === 'resume'} onClick={() => act('resume', () => api.ads.resume(c.id), 'Running again.')}>
              <Play className="w-3.5 h-3.5" /> Resume
            </Button>
          )}
          {['active', 'scheduled', 'paused', 'under_review'].includes(c.status) && (
            <Button
              size="sm"
              variant="ghost"
              loading={busy === 'end'}
              onClick={() => window.confirm('End this campaign? The unspent budget returns to your balance.') && act('end', () => api.ads.end(c.id), 'Ended. The unspent budget is back on your balance.')}
            >
              <Square className="w-3.5 h-3.5" /> End
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            loading={busy === 'dup'}
            onClick={async () => {
              setBusy('dup');
              try {
                const r = await api.ads.duplicate(c.id);
                navigate(`/ads/campaigns/${r.campaignId}/edit`);
              } catch (err) {
                setError(errorMessage(err));
                setBusy(null);
              }
            }}
          >
            <Copy className="w-3.5 h-3.5" /> Duplicate
          </Button>
        </div>
      </div>

      <div className="mt-6 space-y-3 empty:hidden">
        {notice && <Alert tone="success">{notice}</Alert>}
        {error && <Alert tone="error">{error}</Alert>}
        {c.status === 'under_review' && <Alert tone="info">An editor is checking this campaign. Most are reviewed within one working day.</Alert>}
        {c.status === 'rejected' && (
          <Alert tone="warning">
            <strong>Not approved:</strong> {c.reviewNote ?? 'It does not meet the advertising rules.'} The budget is back on your balance. Edit and resubmit, or appeal below.
          </Alert>
        )}
      </div>

      <div className="mt-8 grid grid-cols-2 lg:grid-cols-5 gap-4">
        <Stat label="Valid impressions" value={c.metrics.impressions.toLocaleString('en-NG')} hint={`≈ ${c.metrics.estimatedImpressions.toLocaleString('en-NG')} expected for the budget`} />
        <Stat label="Unique reach" value={c.metrics.reach.toLocaleString('en-NG')} hint={c.metrics.frequency ? `Seen ${c.metrics.frequency.toFixed(1)} times each on average` : 'Different readers'} />
        <Stat label="Clicks" value={c.metrics.clicks.toLocaleString('en-NG')} hint={`${c.metrics.ctr.toFixed(2)}% click rate`} />
        <Stat label="Cost per click" value={c.metrics.costPerClickNaira === null ? '—' : naira(c.metrics.costPerClickNaira)} hint={`${naira(c.cpmNaira)} per 1,000 impressions`} />
        <Stat label="Spent" value={naira(c.spentNaira)} hint={`${naira(c.remainingNaira)} left`} accent />
      </div>

      <div className="mt-8 grid lg:grid-cols-[minmax(0,1fr)_340px] gap-6 items-start">
        <div className="space-y-6">
          <Card className="p-5">
            <div className="flex items-baseline justify-between gap-3 mb-3">
              <h2 className="font-sans text-[15px] font-semibold text-ink">Impressions, last 14 days</h2>
              <span className="text-xs text-ink-3">Valid impressions only</span>
            </div>
            {points.length ? (
              <DailyBars points={points} format={(v) => v.toLocaleString('en-NG')} lastLabel="Today" ariaLabel={`Daily valid impressions over the last 14 days, ${c.metrics.impressions} in total.`} />
            ) : (
              <p className="text-sm text-ink-3 py-8 text-center">Nothing delivered yet.</p>
            )}
          </Card>
          <Card className="p-2">
            <h2 className="px-3 pt-3 font-sans text-[15px] font-semibold text-ink">By placement</h2>
            <Table>
              <thead>
                <tr>
                  <th>Placement</th>
                  <th className="text-right">Impressions</th>
                  <th className="text-right">Clicks</th>
                </tr>
              </thead>
              <tbody>
                {c.placements.map((p) => {
                  const row = report.placements.find((x) => x.placement === p);
                  return (
                    <tr key={p}>
                      <td>{PLACEMENTS.find((x) => x.id === p)?.label ?? p}</td>
                      <td className="text-right font-mono">{(row?.impressions ?? 0).toLocaleString('en-NG')}</td>
                      <td className="text-right font-mono">{(row?.clicks ?? 0).toLocaleString('en-NG')}</td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          </Card>
          {report.devices.length > 0 && (
            <Card className="p-2">
              <h2 className="px-3 pt-3 font-sans text-[15px] font-semibold text-ink">By device</h2>
              <Table>
                <thead>
                  <tr>
                    <th>Device</th>
                    <th className="text-right">Impressions</th>
                    <th className="text-right">Clicks</th>
                    <th className="text-right">CTR</th>
                  </tr>
                </thead>
                <tbody>
                  {report.devices.map((d) => (
                    <tr key={d.device}>
                      <td>{DEVICE_LABEL[d.device] ?? d.device}</td>
                      <td className="text-right font-mono">{d.impressions.toLocaleString('en-NG')}</td>
                      <td className="text-right font-mono">{d.clicks.toLocaleString('en-NG')}</td>
                      <td className="text-right font-mono">{d.impressions ? ((d.clicks / d.impressions) * 100).toFixed(2) : '0.00'}%</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </Card>
          )}
          {report.invalid.length > 0 && (
            <Card className="p-5">
              <h2 className="font-sans text-[15px] font-semibold text-ink">Filtered traffic (not charged)</h2>
              <p className="mt-1 text-xs text-ink-3">An impression counts only when half the ad is on screen for at least one second, once per reader in ten minutes. Everything else is filtered out.</p>
              <ul className="mt-3 space-y-1.5 text-sm">
                {report.invalid.map((r) => (
                  <li key={r.reason} className="flex justify-between gap-3">
                    <span className="text-ink-2">{INVALID_LABEL[r.reason] ?? r.reason}</span>
                    <span className="font-mono text-ink-3">{r.count.toLocaleString('en-NG')}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {c.status === 'rejected' && <AppealBox campaign={c} value={appeal} onChange={setAppeal} />}
        </div>
        <aside className="space-y-4">
          <SlotPreview
            slot={{
              kind: c.kind,
              label: c.kind === 'promotion' || c.format === 'sponsored_story' ? 'Sponsored' : 'Advertisement',
              format: c.format,
              headline: c.headline || c.article?.title || '',
              body: c.body,
              imageUrl: c.imageUrl ?? c.article?.coverImageUrl ?? null,
              videoUrl: c.videoUrl,
              ctaLabel: c.ctaLabel,
              advertiserName: c.kind === 'promotion' ? (c.article?.authorName ?? '') : c.accountName,
              cards: c.cards.map((x) => ({ imageUrl: x.imageUrl, headline: x.headline, clickUrl: '' })),
              articleTitle: c.article?.title,
            }}
          />
          <Card className="p-5 space-y-3 text-[13.5px]">
            <BudgetBar campaign={c} />
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 pt-2">
              <dt className="text-ink-3">Daily limit</dt>
              <dd className="text-right">{c.dailyCapNaira ? naira(c.dailyCapNaira) : 'None'}</dd>
              <dt className="text-ink-3">Starts</dt>
              <dd className="text-right">{c.startsAt ? dateTime(c.startsAt) : 'When approved'}</dd>
              <dt className="text-ink-3">Ends</dt>
              <dd className="text-right">{c.endsAt ? dateTime(c.endsAt) : 'When the budget is used'}</dd>
              <dt className="text-ink-3">Per reader</dt>
              <dd className="text-right">Up to {c.frequencyCap} a day</dd>
              {c.targetDevices.length > 0 && (
                <>
                  <dt className="text-ink-3">Devices</dt>
                  <dd className="text-right">{c.targetDevices.map((d) => DEVICE_LABEL[d]).join(', ')}</dd>
                </>
              )}
              {c.targetSectors.length > 0 && (
                <>
                  <dt className="text-ink-3">Sector topics</dt>
                  <dd className="text-right">{c.targetSectors.join(', ')}</dd>
                </>
              )}
              {c.targetCountries.length > 0 && (
                <>
                  <dt className="text-ink-3">Countries</dt>
                  <dd className="text-right">{c.targetCountries.join(', ')}</dd>
                </>
              )}
              <dt className="text-ink-3">Creative</dt>
              <dd className="text-right">Version {c.creativeVersion}</dd>
            </dl>
          </Card>
          {report.versions.length > 1 && (
            <Card className="p-5">
              <h3 className="font-sans text-[14px] font-semibold text-ink">Creative history</h3>
              <ol className="mt-2 space-y-1 text-[13px] text-ink-2">
                {report.versions.map((v) => (
                  <li key={v.version}>
                    v{v.version} · {dateTime(v.createdAt)} {v.headline && `· “${v.headline}”`}
                  </li>
                ))}
              </ol>
            </Card>
          )}
        </aside>
      </div>
    </Page>
  );
}

function AppealBox({ campaign, value, onChange }: { campaign: Campaign; value: string; onChange: (v: string) => void }) {
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    setError(null);
    try {
      setSent((await api.appeal({ targetType: 'campaign', targetId: campaign.id, message: value })).message);
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  return (
    <Card className="p-5 space-y-3">
      <h2 className="font-sans text-[15px] font-semibold text-ink">Appeal the decision</h2>
      {sent ? (
        <Alert tone="success">{sent}</Alert>
      ) : (
        <>
          <Textarea rows={3} value={value} onChange={(e) => onChange(e.target.value)} placeholder="Explain why the campaign meets the advertising rules." maxLength={4000} />
          {error && <Alert tone="error">{error}</Alert>}
          <Button size="sm" onClick={send} disabled={value.trim().length < 20}>
            Send appeal
          </Button>
        </>
      )}
    </Card>
  );
}
