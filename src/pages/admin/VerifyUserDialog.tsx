import { useEffect, useState } from 'react';
import { Alert, Button, errorMessage, Field, Input, Modal } from '../../components/ui.tsx';
import { VerifiedBadge } from '../../components/VerifiedBadge.tsx';
import { api } from '../../lib/api.ts';
import { date } from '../../lib/format.ts';

export interface VerifyTarget {
  userId: string;
  name: string;
  /** When their current verification ends; null when they are not verified. */
  verifiedUntil: string | null;
}

const QUICK = [1, 3, 6, 12];

/** Adds months the way the server does (1 month after 31 Jan is the end of February). */
function addMonths(from: Date, months: number): Date {
  const d = new Date(from);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return d;
}

/**
 * Verifies a person, adds months to their verification, or ends it. Verification is
 * complimentary Premium: the badge and the AI Editor, with no payment taken.
 */
export function VerifyUserDialog({ target, onClose, onDone }: { target: VerifyTarget | null; onClose: () => void; onDone: (message: string) => unknown }) {
  const [months, setMonths] = useState('3');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'grant' | 'end' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setMonths('3');
    setNote('');
    setError(null);
  }, [target?.userId]);

  if (!target) return null;
  const verified = Boolean(target.verifiedUntil && new Date(target.verifiedUntil) > new Date());
  const n = Math.min(24, Math.max(0, Math.floor(Number(months) || 0)));
  const start = verified ? new Date(target.verifiedUntil!) : new Date();
  const newEnd = n ? addMonths(start, n) : null;
  const reasonOk = note.trim().length >= 5;
  const label = `${n} month${n === 1 ? '' : 's'}`;

  const act = async (kind: 'grant' | 'end') => {
    setBusy(kind);
    setError(null);
    try {
      if (kind === 'grant') {
        const r = await api.admin.grantPremium({ userId: target.userId }, n, note.trim());
        await onDone(`${target.name} is verified until ${date(r.until)}. We emailed and notified them.`);
      } else {
        await api.admin.revokePremium(target.userId, note.trim());
        await onDone(`${target.name} is no longer verified.`);
      }
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal open onClose={onClose} title={verified ? `Add months for ${target.name}` : `Verify ${target.name}`} width="max-w-md">
      <div className="space-y-4">
        <p className="flex items-center gap-1.5 text-sm text-ink-2">
          {verified ? (
            <>
              <VerifiedBadge /> Verified until <strong className="text-ink">{date(target.verifiedUntil)}</strong>
            </>
          ) : (
            'Not verified yet.'
          )}
        </p>
        <Field label={verified ? 'Months to add' : 'Verify for'} hint="Up to 24 months at a time. No payment is taken.">
          {(id) => (
            <div className="flex flex-wrap items-center gap-2">
              {QUICK.map((q) => (
                <button
                  key={q}
                  type="button"
                  aria-pressed={n === q}
                  onClick={() => setMonths(String(q))}
                  className={`h-8 rounded-full border px-3 text-xs font-semibold cursor-pointer ${n === q ? 'border-ink bg-ink text-canvas' : 'border-line-2 text-ink-2 hover:text-ink'}`}
                >
                  {q} mo
                </button>
              ))}
              <Input id={id} type="number" min={1} max={24} value={months} onChange={(e) => setMonths(e.target.value)} className="w-24!" aria-label="Months" />
            </div>
          )}
        </Field>
        {newEnd && (
          <p className="text-[13px] text-ink-3">
            {verified ? 'New end date' : 'Verified until'}: <strong className="text-ink">{date(newEnd.toISOString())}</strong>
          </p>
        )}
        <Field label="Why" hint="Kept in the audit log.">
          {(id) => <Input id={id} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="For example: partner organisation, staff writer" />}
        </Field>
        <p className="text-[13px] text-ink-3">They get the verified badge beside their name and the AI Editor, and we email and notify them.</p>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          {verified ? (
            <Button size="sm" variant="ghost" className="text-[#B42318]!" disabled={!reasonOk || busy !== null} loading={busy === 'end'} onClick={() => window.confirm(`End ${target.name}'s verification now?`) && act('end')}>
              End verification
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button size="sm" disabled={!n || !reasonOk || busy !== null} loading={busy === 'grant'} onClick={() => act('grant')}>
              {verified ? `Add ${label}` : `Verify for ${label}`}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
