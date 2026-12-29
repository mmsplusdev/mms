import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Clock, XCircle } from 'lucide-react';
import { VerifiedBadge } from '../components/VerifiedBadge.tsx';
import { Alert, Button, buttonClass, errorMessage, Spinner } from '../components/ui.tsx';
import { api, type PremiumPaymentResult } from '../lib/api.ts';
import { date } from '../lib/format.ts';
import { useSession } from '../lib/session.tsx';
import { useDocumentTitle } from '../lib/useDocumentTitle.ts';

/**
 * Paystack sends members back here after paying for Premium. The server confirms the
 * payment with Paystack itself before adding any months; the URL is never trusted.
 */
export function PremiumCallbackPage() {
  useDocumentTitle('Premium payment');
  const [params] = useSearchParams();
  const reference = params.get('reference') ?? params.get('trxref') ?? '';
  const { user, loading, openAuth, refresh } = useSession();
  const [result, setResult] = useState<PremiumPaymentResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const attempts = useRef(0);

  useEffect(() => {
    if (loading || !user || !reference) return;
    let timer: ReturnType<typeof setTimeout>;
    let cancelled = false;
    const check = async () => {
      attempts.current += 1;
      try {
        const r = await api.premium.verify(reference);
        if (cancelled) return;
        setResult(r);
        if (r.status === 'verified') void refresh();
        // Every 5 seconds for a minute, then every 20 seconds for about ten minutes in all.
        if (r.status === 'pending' && attempts.current < 40) timer = setTimeout(check, attempts.current < 12 ? 5000 : 20000);
      } catch (err) {
        if (cancelled) return;
        const data = (err as { data?: Partial<PremiumPaymentResult> }).data;
        if (data?.status) setResult(data as PremiumPaymentResult);
        else setError(errorMessage(err));
      }
    };
    check();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, user?.id, reference]);

  return (
    <div className="min-h-[70vh] grid place-items-center px-5 py-16">
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-8 text-center shadow-sm">
        {!reference ? (
          <>
            <h1 className="text-[26px] font-medium text-ink">No payment to show</h1>
            <p className="mt-2 text-[15px] text-ink-2">Open this page from the link Paystack sends you back to, or see your payments on the Premium page.</p>
            <Link to="/premium" className={buttonClass('primary', 'lg', 'mt-7 w-full')}>
              Go to Premium
            </Link>
          </>
        ) : !loading && !user ? (
          <>
            <h1 className="text-[26px] font-medium text-ink">Sign in to see this payment</h1>
            <p className="mt-2 text-[15px] text-ink-2">Use the account you paid with.</p>
            <Button size="lg" className="mt-7 w-full" onClick={() => openAuth('login')}>
              Sign in
            </Button>
          </>
        ) : error ? (
          <>
            <XCircle className="w-12 h-12 mx-auto text-negative" />
            <h1 className="mt-4 text-[24px] font-medium text-ink">We could not check this payment</h1>
            <Alert tone="error" className="mt-4 text-left">
              {error}
            </Alert>
            <Link to="/premium" className={buttonClass('secondary', 'lg', 'mt-6 w-full')}>
              Go to Premium
            </Link>
          </>
        ) : !result || result.status === 'pending' ? (
          <>
            {result ? <Clock className="w-12 h-12 mx-auto text-caution" /> : <div className="flex justify-center"><Spinner /></div>}
            <h1 className="mt-4 text-[24px] font-medium text-ink">{result ? 'Waiting for your bank' : 'Confirming your payment…'}</h1>
            <p className="mt-2 text-[15px] text-ink-2">{result?.message ?? 'This takes a few seconds.'}</p>
            {result && (
              <p className="mt-3 text-[13.5px] text-ink-3">
                You can close this page. Premium switches on by itself as soon as Paystack confirms the payment, and we email you a receipt.
              </p>
            )}
          </>
        ) : result.status === 'verified' ? (
          <>
            <VerifiedBadge size="md" className="!w-12 !h-12 justify-center [&>svg]:w-12 [&>svg]:h-12" />
            <h1 className="mt-4 text-[24px] font-medium text-ink">You’re verified</h1>
            <p className="mt-2 text-[15px] text-ink-2">
              Premium is active{result.until ? ` until ${date(result.until)}` : ''}. Your badge now shows beside your name, and the AI Editor is in your writing studio.
            </p>
            <div className="mt-7 grid gap-2">
              <Link to="/studio/articles/new" className={buttonClass('primary', 'lg', 'w-full')}>
                Write with the AI Editor
              </Link>
              <Link to="/premium" className={buttonClass('ghost', 'md', 'w-full')}>
                See your receipt
              </Link>
            </div>
          </>
        ) : (
          <>
            <XCircle className="w-12 h-12 mx-auto text-negative" />
            <h1 className="mt-4 text-[24px] font-medium text-ink">Payment not completed</h1>
            <p className="mt-2 text-[15px] text-ink-2">{result.message || 'Nothing was charged. You can try again.'}</p>
            <Link to="/premium" className={buttonClass('primary', 'lg', 'mt-7 w-full')}>
              Back to Premium
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
