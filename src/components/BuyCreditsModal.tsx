import { useEffect, useState } from 'react';
import { Check, CreditCard, Landmark, Lock, ShieldCheck, Smartphone } from 'lucide-react';
import { api } from '../lib/api.ts';
import { openCheckout, preloadCheckout } from '../lib/paystack.ts';
import { naira } from '../lib/format.ts';
import { useSession } from '../lib/session.tsx';
import type { CreditPackage } from '../types/mms.ts';
import { Alert, Button, errorMessage, Modal, Skeleton } from './ui.tsx';

const METHODS = [
  { id: 'any', label: 'Any method', icon: ShieldCheck },
  { id: 'card', label: 'Card', icon: CreditCard },
  { id: 'bank_transfer', label: 'Bank transfer', icon: Landmark },
  { id: 'ussd', label: 'USSD', icon: Smartphone },
];

/** Package picker that hands the reader to Paystack's secure checkout. */
export function BuyCreditsModal() {
  const { buyCreditsOpen, closeBuyCredits, settings, wallet } = useSession();
  const [packages, setPackages] = useState<CreditPackage[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [method, setMethod] = useState('any');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!buyCreditsOpen) return;
    setError(null);
    setNotice(null);
    preloadCheckout(settings?.paystackPublicKey);
    api
      .packages()
      .then((r) => {
        setPackages(r.packages);
        setSelected((s) => s ?? r.packages[1]?.id ?? r.packages[0]?.id ?? null);
      })
      .catch((err) => setError(errorMessage(err)));
  }, [buyCreditsOpen, settings?.paystackPublicKey]);

  const pay = async () => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      const start = await api.initiatePayment(selected, method);
      // Paystack's popup (or its own page) hands the reader to /payments/callback?reference=… when done.
      const outcome = await openCheckout(start, { publicKey: settings?.paystackPublicKey, callbackPath: '/payments/callback' });
      if (outcome === 'cancelled') {
        setBusy(false);
        setNotice('Checkout closed. Nothing was charged. Pick a package to try again.');
      }
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  const pkg = packages?.find((p) => p.id === selected);
  const perCredit = (p: CreditPackage) => p.priceNaira / (p.credits + p.bonusCredits);
  // "Best value" only when exactly one package is cheaper per credit than the rest.
  const bestValue = (() => {
    if (!packages || packages.length < 2) return null;
    const rates = packages.map(perCredit);
    const min = Math.min(...rates);
    const cheapest = packages.filter((p) => perCredit(p) === min);
    return cheapest.length === 1 && min < Math.max(...rates) ? cheapest[0] : null;
  })();
  const typicalStory = settings ? settings.categoryCredits['Research/business intelligence'] : 20;
  const balance = wallet?.totalCredits ?? 0;

  return (
    <Modal open={buyCreditsOpen} onClose={closeBuyCredits} title="Top up your reading wallet" width="max-w-[760px]">
      {settings && !settings.paymentsEnabled && (
        <Alert tone="warning" className="mb-5">
          Online payments aren’t switched on yet. Please check back soon.
        </Alert>
      )}
      {settings?.paymentsEnabled && settings.paymentsTestMode && (
        <Alert tone="info" className="mb-5">
          Test mode: payments use Paystack test cards and no real money moves.
        </Alert>
      )}
      {notice && (
        <Alert tone="info" className="mb-5">
          {notice}
        </Alert>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        {wallet && (
          <p className="text-sm text-ink-2">
            Current balance <strong className="font-mono text-ink">{balance}</strong> credits · {naira(balance * wallet.creditValueNaira)}
          </p>
        )}
        {settings && <p className="text-xs text-ink-3">1 credit = {naira(settings.creditValueNaira)} · credits never expire</p>}
      </div>

      {!packages ? (
        error ? (
          <Alert tone="error">{error}</Alert>
        ) : (
          <div className="grid sm:grid-cols-2 gap-3">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-32" />
            ))}
          </div>
        )
      ) : (
        <>
          <div className="grid sm:grid-cols-2 gap-3" role="radiogroup" aria-label="Credit package">
            {packages.map((p) => {
              const on = selected === p.id;
              const total = p.credits + p.bonusCredits;
              return (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setSelected(p.id)}
                  className={`relative text-left rounded-xl border p-4 transition-all cursor-pointer ${
                    on ? 'border-ink ring-1 ring-ink bg-surface dark:border-brass dark:ring-brass' : 'border-line-2 bg-surface hover:border-ink-4'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-[13px] font-semibold text-ink-2">{p.name}</div>
                      <div className="mt-1 flex items-baseline gap-1.5">
                        <span className="font-serif text-[36px] leading-none text-ink">{total}</span>
                        <span className="text-sm text-ink-3">credits</span>
                      </div>
                    </div>
                    <span className={`inline-flex items-center justify-center w-5 h-5 rounded-full border ${on ? 'bg-ink border-ink dark:bg-brass dark:border-brass' : 'border-line-2'}`} aria-hidden="true">
                      {on && <Check className="w-3 h-3 text-canvas dark:text-midnight" strokeWidth={3} />}
                    </span>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    {p.bonusCredits > 0 && <span className="rounded-full bg-positive-soft text-positive px-2 py-0.5 text-[11px] font-semibold">+{p.bonusCredits} bonus</span>}
                    {bestValue?.id === p.id && <span className="rounded-full bg-brass text-midnight px-2 py-0.5 text-[11px] font-semibold">Best value</span>}
                  </div>
                  <div className="mt-3 pt-3 border-t border-line flex items-baseline justify-between gap-2">
                    <span className="font-mono text-[17px] font-semibold text-ink">{naira(p.priceNaira)}</span>
                    <span className="text-xs text-ink-3">
                      {naira(Math.round(perCredit(p) * 100) / 100)}/credit · about {Math.max(1, Math.floor(total / typicalStory))} {Math.floor(total / typicalStory) > 1 ? 'stories' : 'story'}
                    </span>
                  </div>
                  {p.description && <div className="mt-1.5 text-xs text-ink-3">{p.description}</div>}
                </button>
              );
            })}
          </div>

          <div className="mt-6">
            <div className="text-[13px] font-medium text-ink-2 mb-2">Pay with</div>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Payment method">
              {METHODS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  onClick={() => setMethod(m.id)}
                  aria-checked={method === m.id}
                  className={`inline-flex items-center gap-2 h-9 rounded-full border px-3.5 text-[13px] font-medium transition-colors cursor-pointer ${
                    method === m.id ? 'bg-ink text-canvas border-ink' : 'border-line-2 text-ink-2 hover:border-ink-4 hover:text-ink'
                  }`}
                >
                  <m.icon className="w-4 h-4" /> {m.label}
                </button>
              ))}
            </div>
          </div>

          {error && <Alert tone="error" className="mt-5">{error}</Alert>}

          <div className="mt-6 -mx-6 -mb-6 px-6 py-5 border-t border-line bg-surface-2/60 flex flex-wrap items-center justify-between gap-4">
            {pkg ? (
              <div className="text-sm">
                <div className="text-ink-2">
                  You get <strong className="text-ink">{pkg.credits + pkg.bonusCredits} credits</strong>
                  {wallet && (
                    <>
                      {' '}
                      · new balance <strong className="font-mono text-ink">{balance + pkg.credits + pkg.bonusCredits}</strong>
                    </>
                  )}
                </div>
                <div className="mt-1 inline-flex items-center gap-1.5 text-xs text-ink-3">
                  <Lock className="w-3 h-3" /> {settings?.paystackPublicKey ? 'Paystack’s secure checkout opens over this page.' : 'You’ll finish on Paystack’s secure page.'} Credits arrive as soon as Paystack confirms.
                </div>
              </div>
            ) : (
              <span className="text-sm text-ink-3">Choose a package</span>
            )}
            <Button variant="gold" size="lg" onClick={pay} loading={busy} disabled={!pkg || (settings ? !settings.paymentsEnabled : false)}>
              {pkg ? `Pay ${naira(pkg.priceNaira)}` : 'Choose a package'}
            </Button>
          </div>
        </>
      )}
    </Modal>
  );
}
