import { useState } from 'react';
import { ArrowLeft, Send } from 'lucide-react';
import { Button, Card, errorMessage, Field, Input } from './ui.tsx';
import { useToast } from './Toast.tsx';
import { api } from '../lib/api.ts';
import { naira, plural } from '../lib/format.ts';
import type { CreditTransferCheck, WalletSummary } from '../types/mms.ts';

/**
 * Send credits to a friend, under the wallet balance. Two steps: the reader enters the email and
 * the amount, sees whose account it is, then sends. Only paid credits can be sent.
 */
export function SendCreditsCard({ wallet, onSent }: { wallet: WalletSummary; onSent: (wallet: WalletSummary) => void }) {
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [credits, setCredits] = useState('');
  const [note, setNote] = useState('');
  const [check, setCheck] = useState<(CreditTransferCheck & { key: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const amount = Number(credits);
  const sendable = wallet.purchasedCredits;
  const value = sendable > 0 ? (wallet.monetaryEquivalentNaira * Math.min(amount || 0, sendable)) / sendable : 0;

  const reset = () => {
    setCheck(null);
    setError(null);
  };

  const review = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!email.trim()) return setError('Enter your friend’s email address.');
    if (!Number.isInteger(amount) || amount < 1) return setError('Enter how many credits to send: a whole number, at least 1.');
    setBusy(true);
    try {
      const r = await api.checkTransfer({ email: email.trim(), credits: amount });
      // One key per confirmed send, so pressing Send twice (or a retry) moves the credits once.
      setCheck({ ...r, key: crypto.randomUUID() });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const send = async () => {
    if (!check) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.sendCredits({ email: email.trim(), credits: amount, note: note.trim(), idempotencyKey: check.key });
      toast(`Sent ${plural(r.transfer.credits, 'credit')} to ${r.transfer.recipientName}. We have told them.`);
      onSent(r.wallet);
      setEmail('');
      setCredits('');
      setNote('');
      setCheck(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 inline-flex items-center justify-center w-9 h-9 rounded-full bg-brass-soft text-brass-ink shrink-0" aria-hidden="true">
          <Send className="w-4 h-4" />
        </span>
        <div className="min-w-0">
          <h2 className="text-[17px] font-semibold text-ink">Send credits to a friend</h2>
          <p className="mt-1 text-[13.5px] leading-relaxed text-ink-3">
            Share paid credits with another MMS PLUS reader so they can unlock stories too. Bonus credits stay in your wallet.
          </p>
        </div>
      </div>

      {check ? (
        <div className="mt-5 rounded-lg border border-line bg-surface-2/50 p-4">
          <p className="text-[15px] leading-relaxed text-ink">
            Send <strong>{plural(check.credits, 'credit')}</strong>
            {value > 0 && <span className="text-ink-3"> (worth {naira(Math.round(value))})</span>} to <strong>{check.recipient.name}</strong>?
          </p>
          <p className="mt-1 text-xs text-ink-3">{email.trim()}. Sent credits cannot be taken back, so check the name.</p>
          {note.trim() && <p className="mt-2 text-[13px] text-ink-2 italic">“{note.trim()}”</p>}
          {error && <p className="mt-3 text-sm text-negative">{error}</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button onClick={send} loading={busy}>
              <Send className="w-4 h-4" /> Send credits
            </Button>
            <Button variant="secondary" onClick={reset} disabled={busy}>
              <ArrowLeft className="w-4 h-4" /> Change
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={review} className="mt-5 grid gap-4 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <Field label="Friend’s email">
            {(id) => <Input id={id} type="email" inputMode="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="friend@example.com" />}
          </Field>
          <Field label="Credits" hint={sendable > 0 ? `You can send up to ${sendable}.` : 'You have no paid credits to send yet.'}>
            {(id) => (
              <Input
                id={id}
                type="number"
                inputMode="numeric"
                min={1}
                max={sendable || undefined}
                step={1}
                value={credits}
                onChange={(e) => setCredits(e.target.value)}
                placeholder="50"
              />
            )}
          </Field>
          <div className="sm:col-span-2">
            <Field label="Message (optional)">
              {(id) => <Input id={id} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="Read this one, it’s worth it." />}
            </Field>
          </div>
          {error && <p className="sm:col-span-2 text-sm text-negative">{error}</p>}
          <div className="sm:col-span-2">
            <Button type="submit" variant="secondary" loading={busy} disabled={sendable === 0}>
              Continue
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}
