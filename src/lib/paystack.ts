import type { CheckoutStart } from './api.ts';

/**
 * Paystack checkout. The server starts every payment with the secret key, so the amount and the
 * reference are fixed before the browser sees them. With a public key set, checkout opens as
 * Paystack's popup on our page; without one, or if the popup cannot load, the browser goes to
 * Paystack's own checkout page. Either way the reader ends on our callback page, which confirms
 * the payment with Paystack on the server before anything is credited.
 */

interface PaystackPopup {
  resumeTransaction(
    accessCode: string,
    callbacks?: { onSuccess?: (t: unknown) => void; onCancel?: () => void; onLoad?: () => void; onError?: (e: unknown) => void }
  ): unknown;
}

declare global {
  interface Window {
    PaystackPop?: new () => PaystackPopup;
  }
}

const SCRIPT = 'https://js.paystack.co/v2/inline.js';
let loading: Promise<boolean> | null = null;

function loadPopup(): Promise<boolean> {
  if (window.PaystackPop) return Promise.resolve(true);
  loading ??= new Promise<boolean>((resolve) => {
    const script = document.createElement('script');
    script.src = SCRIPT;
    script.async = true;
    const fail = () => {
      loading = null;
      resolve(false);
    };
    const timer = window.setTimeout(fail, 8000);
    script.onload = () => {
      window.clearTimeout(timer);
      resolve(Boolean(window.PaystackPop));
    };
    script.onerror = () => {
      window.clearTimeout(timer);
      script.remove();
      fail();
    };
    document.head.appendChild(script);
  });
  return loading;
}

/** Fetches the popup script ahead of time, so checkout opens without a wait. */
export function preloadCheckout(publicKey: string | null | undefined) {
  if (publicKey) void loadPopup();
}

/**
 * Opens checkout for a payment the server has started. Resolves 'cancelled' when the reader closes
 * the popup; otherwise the page navigates away (to the callback page, or to Paystack).
 */
export async function openCheckout(start: CheckoutStart, opts: { publicKey: string | null | undefined; callbackPath: string }): Promise<'leaving' | 'cancelled'> {
  const toPaystack = () => {
    window.location.assign(start.authorizationUrl);
    return 'leaving' as const;
  };
  if (!opts.publicKey || !start.accessCode || !(await loadPopup())) return toPaystack();
  return new Promise((resolve) => {
    try {
      new window.PaystackPop!().resumeTransaction(start.accessCode, {
        onSuccess: () => {
          window.location.assign(`${opts.callbackPath}?reference=${encodeURIComponent(start.reference)}`);
          resolve('leaving');
        },
        onCancel: () => resolve('cancelled'),
        onError: () => resolve(toPaystack()),
      });
    } catch {
      resolve(toPaystack());
    }
  });
}
