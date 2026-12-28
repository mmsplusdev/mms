import { Lock } from 'lucide-react';
import type { EmailPreferencesView } from '../types/mms.ts';

/** An on/off switch with the look used across the settings pages. */
export function Switch({ on, label, onChange, disabled = false }: { on: boolean; label: string; onChange: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={onChange}
      disabled={disabled}
      className={`relative mt-0.5 w-10 h-6 shrink-0 rounded-full transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${on ? 'bg-positive' : 'bg-line-2'}`}
    >
      <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-4' : ''}`} />
    </button>
  );
}

/**
 * The email categories with a switch each, a "pause all" switch, and the kinds of email
 * that always send. Shared by the account page and the page reached from an email link.
 */
export function EmailCategoryList({
  view,
  busy,
  onToggle,
  onPauseAll,
}: {
  view: EmailPreferencesView;
  busy: boolean;
  onToggle: (id: string, on: boolean) => void;
  onPauseAll: (paused: boolean) => void;
}) {
  return (
    <div className="space-y-6">
      <ul className="divide-y divide-line -my-2">
        {view.categories.map((c) => (
          <li key={c.id} className="flex items-start justify-between gap-4 py-3">
            <div className={view.paused ? 'opacity-55' : ''}>
              <div className="text-[14.5px] font-medium text-ink">{c.label}</div>
              <div className="text-[13px] text-ink-3">{c.hint}</div>
            </div>
            <Switch on={c.enabled && !view.paused} label={c.label} disabled={busy} onChange={() => onToggle(c.id, !(c.enabled && !view.paused))} />
          </li>
        ))}
      </ul>

      <div className="flex items-start justify-between gap-4 rounded-lg border border-line bg-surface-2/60 px-4 py-3.5">
        <div>
          <div className="text-[14.5px] font-medium text-ink">Pause all optional emails</div>
          <div className="text-[13px] text-ink-3">One switch for everything above. Your choices come back when you switch it off.</div>
        </div>
        <Switch on={view.paused} label="Pause all optional emails" disabled={busy} onChange={() => onPauseAll(!view.paused)} />
      </div>

      <div>
        <div className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-3">
          <Lock className="w-3.5 h-3.5" aria-hidden="true" />
          Always sent
        </div>
        <ul className="mt-2 space-y-1.5">
          {view.required.map((r) => (
            <li key={r.label} className="text-[13px] leading-relaxed text-ink-3">
              <span className="font-medium text-ink-2">{r.label}.</span> {r.hint}
            </li>
          ))}
        </ul>
        <p className="mt-2 text-[12.5px] leading-relaxed text-ink-3">These keep your account safe and your money traceable, so they cannot be switched off.</p>
      </div>
    </div>
  );
}
