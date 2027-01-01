import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Check, Receipt, Sparkles, UserRoundCheck } from 'lucide-react';
import { VerifiedBadge, VerifiedMark } from '../components/VerifiedBadge.tsx';
import { Alert, Badge, Button, Card, errorMessage, Page, PageHeader, Skeleton, statusTone, Table } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { date, naira } from '../lib/format.ts';
import { openCheckout } from '../lib/paystack.ts';
import { isPublisherRole, useSession } from '../lib/session.tsx';
import { useDocumentTitle } from '../lib/useDocumentTitle.ts';
import type { PremiumView } from '../types/mms.ts';

const usd = (n: number) => `$${n.toFixed(n % 1 ? 2 : 0)}`;

/**
 * Premium: the verified badge and the AI Editor, bought by the month. Members choose how many
 * months on a bar, from the shortest plan up; time is added after any time they still have.
 */
export function PremiumPage() {
  useDocumentTitle('Premium');
  const { user, settings, startCreating } = useSession();
  const [view, setView] = useState<PremiumView | null>(null);
  const [months, setMonths] = useState<number | null>(null);
  const [currency, setCurrency] = useState<'NGN' | 'USD'>('NGN');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    api.premium
      .view()
      .then((v) => {
        setView(v);
        setMonths((m) => m ?? v.plan.minMonths);
      })
      .catch((err) => setError(errorMessage(err)));
  }, []);

  const plan = view?.plan;
  const m = months ?? plan?.minMonths ?? 3;
  const total = useMemo(() => (plan ? (currency === 'USD' ? plan.monthlyUsd * m : plan.monthlyNaira * m) : 0), [plan, currency, m]);
  const writer = isPublisherRole(user?.role);

  if (!view || !plan) return <Page>{error ? <Alert tone="error">{error}</Alert> : <Skeleton className="h-96 rounded-xl" />}</Page>;

  const quick = [plan.minMonths, 6, 12].filter((x, i, all) => x >= plan.minMonths && x <= plan.maxMonths && all.indexOf(x) === i);
  const active = view.status.active;
  const pay = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const start = await api.premium.checkout(m, currency);
      if ((await openCheckout(start, { publicKey: settings?.paystackPublicKey, callbackPath: '/premium/payment-callback' })) === 'cancelled') {
        setNotice('Checkout closed. If you paid, for example by bank transfer, don’t pay again: Premium switches on by itself as soon as Paystack confirms the payment.');
        setBusy(false);
      }
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };
  const fmt = (n: number) => (currency === 'USD' ? usd(n) : naira(n));

  return (
    <Page>
      <PageHeader eyebrow="Premium" title={active ? 'Your Premium membership' : 'Get verified with Premium'}>
        A verified badge beside your name across MMS PLUS, and the AI tools: the AI Editor in your writing studio, and AI ad writing in the Ads Manager. Free writers
        keep the human editors; Premium adds an AI first read and stays with the same editors for the final decision.
      </PageHeader>

      {active && (
        <Alert tone="success" className="mb-6">
          <span className="inline-flex items-center gap-2">
            <VerifiedBadge /> Premium until <strong>{date(view.status.until!)}</strong> ({view.status.daysLeft} days left). Buying more adds the months after that date.
          </span>
        </Alert>
      )}
      {notice && <Alert tone="info" className="mb-6">{notice}</Alert>}

      <div className="grid lg:grid-cols-[minmax(0,1fr)_380px] gap-8 items-start">
        <div className="space-y-6">
          <div className="grid sm:grid-cols-3 gap-4">
            {[
              { icon: null, title: 'Verified badge', text: 'Shown beside your name on stories, your author page and in search.' },
              {
                icon: Sparkles,
                title: 'AI tools',
                text: settings?.aiEditorAvailable
                  ? `A detailed AI review of your draft (up to ${view.ai.dailyLimit} a day) and writing help in the editor. For businesses, your ads and business description drafted for you.`
                  : 'The AI Editor for your drafts, and AI ad writing for businesses. Switching on soon.',
              },
              { icon: UserRoundCheck, title: 'Faster editorial read', text: 'Editors see an AI assessment of your submission next to it, so they can decide sooner.' },
            ].map((b) => (
              <Card key={b.title} className="p-5">
                {b.icon ? <b.icon className="w-5 h-5 text-brass-ink" /> : <VerifiedMark className="w-5 h-5" />}
                <div className="mt-3 text-[15px] font-semibold text-ink">{b.title}</div>
                <p className="mt-1 text-[13.5px] text-ink-2 leading-relaxed">{b.text}</p>
              </Card>
            ))}
          </div>

          {!writer && (
            <Alert tone="info">
              The AI Editor works inside the writing studio.{' '}
              <button type="button" onClick={() => startCreating()} className="underline cursor-pointer">
                Start creating
              </button>{' '}
              to use it; the badge shows on your profile either way.
            </Alert>
          )}

          {view.payments.length > 0 && (
            <Card className="p-2">
              <h2 className="px-3 pt-3 font-sans text-[15px] font-semibold text-ink">Payments</h2>
              <Table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Months</th>
                    <th>Period</th>
                    <th>Status</th>
                    <th className="text-right">Amount</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {view.payments.map((p) => (
                    <tr key={p.id}>
                      <td className="text-ink-3 whitespace-nowrap">{date(p.createdAt)}</td>
                      <td className="font-mono">{p.months}</td>
                      <td className="text-xs text-ink-3 whitespace-nowrap">{p.periodStart && p.periodEnd ? `${date(p.periodStart)} – ${date(p.periodEnd)}` : '—'}</td>
                      <td>
                        <Badge tone={statusTone(p.status)}>{p.source === 'admin_grant' ? 'added by MMS PLUS' : p.status === 'verified' ? 'paid' : p.status}</Badge>
                      </td>
                      <td className="text-right font-mono">{p.source === 'admin_grant' ? '—' : p.currency === 'USD' ? usd(p.amount) : naira(p.amount)}</td>
                      <td className="text-right">
                        {p.status === 'verified' && (
                          <Link to={`/receipts/${encodeURIComponent(p.ref)}`} className="inline-flex items-center gap-1 text-xs underline text-ink-2">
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

        <Card className="p-6 lg:sticky lg:top-24">
          <div className="text-[13px] text-ink-3">{active ? 'Add months' : 'Choose your plan'}</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-mono text-[34px] font-semibold tracking-tight text-ink">{fmt(total)}</span>
            <span className="text-sm text-ink-3">
              for {m} month{m === 1 ? '' : 's'}
            </span>
          </div>
          <div className="text-xs text-ink-3">
            {fmt(currency === 'USD' ? plan.monthlyUsd : plan.monthlyNaira)} a month · at least {plan.minMonths} months
          </div>

          {plan.usdEnabled && (
            <div className="mt-5 inline-flex rounded-md border border-line p-0.5" role="group" aria-label="Currency">
              {(['NGN', 'USD'] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={currency === c}
                  onClick={() => setCurrency(c)}
                  className={`rounded px-3 py-1 text-[13px] cursor-pointer ${currency === c ? 'bg-ink text-canvas' : 'text-ink-2'}`}
                >
                  {c === 'NGN' ? 'Naira (₦)' : 'US dollars ($)'}
                </button>
              ))}
            </div>
          )}

          <div className="mt-5">
            <label htmlFor="premium-months" className="flex items-center justify-between text-[13px] font-medium text-ink-2">
              <span>Number of months</span>
              <span className="font-mono text-ink">{m}</span>
            </label>
            <input
              id="premium-months"
              type="range"
              min={plan.minMonths}
              max={plan.maxMonths}
              step={1}
              value={m}
              onChange={(e) => setMonths(Number(e.target.value))}
              className="mt-2 w-full accent-[var(--brass)] h-6 cursor-pointer"
              aria-valuetext={`${m} months, ${fmt(total)}`}
            />
            <div className="flex justify-between text-[11px] text-ink-4 font-mono">
              <span>{plan.minMonths}</span>
              <span>{plan.maxMonths}</span>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {quick.map((q) => (
                <button
                  key={q}
                  type="button"
                  aria-pressed={m === q}
                  onClick={() => setMonths(q)}
                  className={`rounded-full border px-3 py-1.5 text-[13px] cursor-pointer ${m === q ? 'border-ink bg-ink text-canvas' : 'border-line-2 text-ink-2'}`}
                >
                  {q} months · {fmt((currency === 'USD' ? plan.monthlyUsd : plan.monthlyNaira) * q)}
                </button>
              ))}
            </div>
          </div>

          <ul className="mt-5 space-y-1.5 text-[13.5px] text-ink-2">
            <li className="flex gap-2">
              <Check className="w-4 h-4 text-positive shrink-0 mt-0.5" /> One payment, no automatic renewal
            </li>
            <li className="flex gap-2">
              <Check className="w-4 h-4 text-positive shrink-0 mt-0.5" /> We remind you five days before it ends
            </li>
            <li className="flex gap-2">
              <Check className="w-4 h-4 text-positive shrink-0 mt-0.5" /> A receipt for every payment
            </li>
          </ul>

          {error && <Alert tone="error" className="mt-4">{error}</Alert>}
          {!user?.emailVerified && <Alert tone="warning" className="mt-4">Confirm your email address first. Check your inbox for the link.</Alert>}
          <Button variant="gold" size="lg" className="mt-5 w-full" onClick={pay} loading={busy} disabled={!settings?.paymentsEnabled || !user?.emailVerified}>
            Pay {fmt(total)} with Paystack
          </Button>
          {!settings?.paymentsEnabled && <p className="mt-2 text-xs text-ink-3">Payments are not switched on yet.</p>}
          {settings?.paymentsTestMode && <p className="mt-2 text-xs text-caution">Test mode: no real money moves.</p>}
        </Card>
      </div>
    </Page>
  );
}
