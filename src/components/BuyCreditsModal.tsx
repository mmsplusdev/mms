import { useEffect, useRef, useState } from 'react';
import { Check, CreditCard, Landmark, Lock, ShieldCheck, Smartphone } from 'lucide-react';
import { api } from '../lib/api.ts';
import { openCheckout, preloadCheckout } from '../lib/paystack.ts';
import { naira } from '../lib/format.ts';
import { useSession } from '../lib/session.tsx';
import type { CreditPackage } from '../types/mms.ts';
import { Alert, Button, errorMessage, Modal, Skeleton } from './ui.tsx';
import { useToast } from './Toast.tsx';

const METHODS = [
  { id: 'any', label: 'Any method', icon: ShieldCheck },
  { id: 'card', label: 'Card', icon: CreditCard },
  { id: 'bank_transfer', label: 'Bank transfer', icon: Landmark },
  { id: 'ussd', label: 'USSD', icon: Smartphone },
];

/** Package picker that hands the reader to Paystack's secure checkout. */
export function BuyCreditsModal() {
  const { buyCreditsOpen, closeBuyCredits, settings, wallet, setWallet } = useSession();
  const toast = useToast();
  /** The checkout being watched after the popup closed; cleared when another starts. */
  const watching = useRef<string | null>(null);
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
      watching.current = null;
      const outcome = await openCheckout(start, { publicKey: settings?.paystackPublicKey, callbackPath: '/payments/callback' });
      if (outcome === 'cancelled') {
        setBusy(false);
        // Closing the popup does not mean nothing was paid: a bank transfer or USSD payment can
        // still be on its way. Ask Paystack now, and keep asking for two minutes.
        setNotice(
          `Checkout closed. If you paid, for example by bank transfer, don’t pay again: we are checking with Paystack and your credits will appear on their own. Reference ${start.reference}.`
        );
        void watchPayment(start.reference);
      }
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  const watchPayment = async (reference: string) => {
    watching.current = reference;
    for (let i = 0; i < 13; i++) {
      if (i) await new Promise((resolve) => setTimeout(resolve, 10_000));
      if (watching.current !== reference) return;
      try {
        const r = await api.verifyPayment(reference);
        if (r.status === 'verified') {
          watching.current = null;
          setWallet(r.wallet);
          setNotice(null);
          toast(r.alreadyVerified ? 'Your payment is confirmed. The credits are in your wallet.' : `Payment confirmed. ${r.message}`);
          return;
        }
      } catch {
        // Nothing paid yet as far as Paystack knows; a transfer can still arrive, so keep asking.
      }
    }
  };
  // Stop watching when the window closes; the site keeps checking on the next visit and every half hour.
  useEffect(() => {
    if (!buyCreditsOpen) watching.current = null;
  }, [buyCreditsOpen]);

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

  const footer = packages ? (
    <>
      {error && (
        <Alert tone="error" className="mb-3">
          {error}
        </Alert>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        {pkg ? (
          <div className="text-sm min-w-0">
            <div className="text-ink-2">
              You get <strong className="text-ink">{pkg.credits + pkg.bonusCredits} credits</strong>
              {wallet && (
                <>
                  {' '}
                  · new balance <strong className="font-mono text-ink">{balance + pkg.credits + pkg.bonusCredits}</strong>
                </>
              )}
            </div>
            <div className="mt-0.5 flex items-start gap-1.5 text-xs text-ink-3">
              <Lock className="w-3 h-3 mt-0.5 shrink-0" />
              <span>
                {settings?.paystackPublicKey ? 'Secure Paystack checkout opens over this page.' : 'You’ll finish on Paystack’s secure page.'}
                <span className="hidden sm:inline"> Credits arrive as soon as Paystack confirms.</span>
              </span>
            </div>
          </div>
        ) : (
          <span className="text-sm text-ink-3">Choose a package</span>
        )}
        <Button variant="gold" size="lg" onClick={pay} loading={busy} disabled={!pkg || (settings ? !settings.paymentsEnabled : false)} className="w-full sm:w-auto">
          {pkg ? `Pay ${naira(pkg.priceNaira)}` : 'Choose a package'}
        </Button>
      </div>
    </>
  ) : undefined;

  return (
    <Modal open={buyCreditsOpen} onClose={closeBuyCredits} title="Top up your reading wallet" width="max-w-[760px]" footer={footer}>
      {settings && !settings.paymentsEnabled && (
        <Alert tone="warning" className="mb-4">
          Online payments aren’t switched on yet. Please check back soon.
        </Alert>
      )}
      {settings?.paymentsEnabled && settings.paymentsTestMode && (
        <Alert tone="info" className="mb-4">
          Test mode: payments use Paystack test cards and no real money moves.
        </Alert>
      )}
      {notice && (
        <Alert tone="info" className="mb-4">
          {notice}
        </Alert>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 mb-4">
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
          <div className="grid sm:grid-cols-3 gap-2 sm:gap-3">
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-16 sm:h-40" />
            ))}
          </div>
        )
      ) : (
        <>
          <div className="grid sm:grid-cols-3 gap-2 sm:gap-3 pt-1" role="radiogroup" aria-label="Credit package">
            {packages.map((p) => {
              const on = selected === p.id;
              const total = p.credits + p.bonusCredits;
              const stories = Math.max(1, Math.floor(total / typicalStory));
              const check = (
                <span className={`inline-flex items-center justify-center w-4.5 h-4.5 shrink-0 rounded-full border ${on ? 'bg-ink border-ink dark:bg-brass dark:border-brass' : 'border-line-2'}`} aria-hidden="true">
                  {on && <Check className="w-3 h-3 text-canvas dark:text-midnight" strokeWidth={3} />}
                </span>
              );
              return (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setSelected(p.id)}
                  className={`relative flex items-center gap-3 sm:block text-left rounded-xl border px-3.5 py-2.5 sm:p-3.5 transition-all cursor-pointer ${
                    on ? 'border-ink ring-1 ring-ink bg-surface dark:border-brass dark:ring-brass' : 'border-line-2 bg-surface hover:border-ink-4'
                  }`}
                >
                  {bestValue?.id === p.id && (
                    <span className="absolute -top-2 left-3 rounded-full bg-brass text-midnight px-2 py-px text-[10.5px] font-semibold">Best value</span>
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-[12.5px] font-semibold text-ink-2 truncate">{p.name}</div>
                      <span className="hidden sm:inline-flex">{check}</span>
                    </div>
                    <div className="mt-0.5 sm:mt-1 flex flex-wrap items-baseline gap-x-1.5 gap-y-1">
                      <span className="font-serif text-[24px] sm:text-[28px] leading-none text-ink">{total}</span>
                      <span className="text-[12.5px] text-ink-3">credits</span>
                      {p.bonusCredits > 0 && <span className="rounded-full bg-positive-soft text-positive px-1.5 py-px text-[10.5px] font-semibold">+{p.bonusCredits} bonus</span>}
                    </div>
                  </div>
                  <div className="shrink-0 text-right sm:text-left sm:mt-2.5 sm:pt-2.5 sm:border-t sm:border-line">
                    <div className="font-mono text-[15px] font-semibold text-ink">{naira(p.priceNaira)}</div>
                    <div className="mt-0.5 text-[11.5px] text-ink-3">
                      <span className="hidden sm:inline">{naira(Math.round(perCredit(p) * 100) / 100)}/credit · </span>about {stories} {stories > 1 ? 'stories' : 'story'}
                    </div>
                  </div>
                  {p.description && <div className="hidden sm:block mt-1 text-[11.5px] leading-snug text-ink-3 line-clamp-2" title={p.description}>{p.description}</div>}
                  <span className="sm:hidden">{check}</span>
                </button>
              );
            })}
          </div>

          <div className="mt-4 sm:flex sm:items-center sm:gap-3">
            <div className="text-[13px] font-medium text-ink-2 mb-2 sm:mb-0 shrink-0">Pay with</div>
            <div className="flex flex-wrap gap-1.5 sm:gap-2" role="radiogroup" aria-label="Payment method">
              {METHODS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  onClick={() => setMethod(m.id)}
                  aria-checked={method === m.id}
                  className={`inline-flex items-center gap-1.5 sm:gap-2 h-8 rounded-full border px-3 sm:px-3.5 text-[13px] font-medium transition-colors cursor-pointer ${
                    method === m.id ? 'bg-ink text-canvas border-ink' : 'border-line-2 text-ink-2 hover:border-ink-4 hover:text-ink'
                  }`}
                >
                  <m.icon className="w-4 h-4" /> {m.label}
                </button>
              ))}
            </div>
          </div>

        </>
      )}
    </Modal>
  );
}
