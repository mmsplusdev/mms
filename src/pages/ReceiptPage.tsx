import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ChevronLeft, Printer } from 'lucide-react';
import { BrandLogo } from '../components/brand/Logo.tsx';
import { Alert, Button, errorMessage, Skeleton } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { dateTime } from '../lib/format.ts';
import { useDocumentTitle } from '../lib/useDocumentTitle.ts';
import type { Receipt } from '../types/mms.ts';

/** A printable receipt for an advertising or Premium payment that Paystack confirmed. */
export function ReceiptPage() {
  const { ref = '' } = useParams();
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [error, setError] = useState<string | null>(null);
  useDocumentTitle(receipt ? `Receipt ${receipt.ref}` : 'Receipt');
  useEffect(() => {
    api
      .receipt(ref)
      .then((r) => setReceipt(r.receipt))
      .catch((err) => setError(errorMessage(err)));
  }, [ref]);

  const back = receipt?.kind === 'premium' ? '/premium' : '/ads?tab=billing';
  return (
    <div className="mx-auto max-w-2xl px-5 py-10 print:py-0 print:max-w-none">
      <div className="flex items-center justify-between gap-3 mb-6 print:hidden">
        <Link to={back} className="inline-flex items-center gap-1 text-sm text-ink-3 hover:text-ink">
          <ChevronLeft className="w-4 h-4" /> Back
        </Link>
        {receipt && (
          <Button size="sm" variant="secondary" onClick={() => window.print()}>
            <Printer className="w-4 h-4" /> Print or save as PDF
          </Button>
        )}
      </div>
      {error ? (
        <Alert tone="error">{error}</Alert>
      ) : !receipt ? (
        <Skeleton className="h-96 rounded-xl" />
      ) : (
        <article className="rounded-2xl border border-line bg-surface p-6 sm:p-10 print:border-0 print:p-0 print:shadow-none shadow-sm">
          <header className="flex flex-wrap items-start justify-between gap-4 pb-6 border-b border-line">
            <div>
              <BrandLogo className="w-24 h-auto" />
              <div className="mt-2 text-xs text-ink-3">MMS PLUS · mmsplus.online</div>
            </div>
            <div className="text-right">
              <div className="eyebrow text-ink-3">Receipt</div>
              <div className="font-mono text-[13px] text-ink">{receipt.ref}</div>
              <div className="text-xs text-ink-3">{dateTime(receipt.paidAt)}</div>
            </div>
          </header>
          <h1 className="mt-6 text-[24px] font-medium text-ink">{receipt.title}</h1>
          <div className="mt-4 grid sm:grid-cols-2 gap-4 text-[14px]">
            <div>
              <div className="text-xs text-ink-3">Paid by</div>
              <div className="text-ink">{receipt.payerName}</div>
              <div className="text-ink-2">{receipt.payerEmail}</div>
            </div>
            <div className="sm:text-right">
              <div className="text-xs text-ink-3">Paid with</div>
              <div className="text-ink capitalize">{receipt.channel ? receipt.channel.replace(/_/g, ' ') : 'Paystack'}</div>
            </div>
          </div>
          <table className="mt-6 w-full text-[14px]">
            <tbody>
              {receipt.lines.map((l, i) => (
                <tr key={i} className="border-b border-line">
                  <td className="py-2.5 text-ink-2">{l.label}</td>
                  <td className="py-2.5 text-right font-mono text-ink">{l.amount}</td>
                </tr>
              ))}
              <tr>
                <td className="pt-3 font-semibold text-ink">Total paid</td>
                <td className="pt-3 text-right font-mono text-[18px] font-semibold text-ink">{receipt.total}</td>
              </tr>
            </tbody>
          </table>
          {receipt.details.length > 0 && (
            <dl className="mt-6 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-[13px]">
              {receipt.details.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-ink-3">{k}</dt>
                  <dd className="text-ink text-right">{v}</dd>
                </div>
              ))}
            </dl>
          )}
          <p className="mt-8 text-xs text-ink-4 leading-relaxed">
            This receipt confirms a payment processed by Paystack for MMS PLUS. Keep it for your records. Questions about this payment: open a request in Help and
            support and quote the reference above.
          </p>
        </article>
      )}
    </div>
  );
}
