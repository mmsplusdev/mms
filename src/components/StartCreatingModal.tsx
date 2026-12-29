import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { Building2, Check, PenTool } from 'lucide-react';
import { api } from '../lib/api.ts';
import { type CreatorRole, useSession } from '../lib/session.tsx';
import { CREATOR_REVENUE_SHARE } from '../lib/walletEngine.ts';
import { Alert, Button, errorMessage, Modal } from './ui.tsx';
import { profileReminderSnoozed, profileSetupPath } from '../lib/profile.ts';

const CHOICES: Array<{ id: CreatorRole; label: string; blurb: string; icon: typeof PenTool }> = [
  { id: 'creator', label: 'Creator', blurb: 'I write under my own name', icon: PenTool },
  { id: 'publisher', label: 'Publisher', blurb: 'I publish for an organisation', icon: Building2 },
];

/** Lets a signed-in reader turn their account into a creator account in one step. */
export function StartCreatingModal() {
  const { switchTo, closeSwitch, applySession, settings } = useSession();
  const navigate = useNavigate();
  const [role, setRole] = useState<CreatorRole>('creator');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!switchTo) return;
    setRole(switchTo);
    setError(null);
  }, [switchTo]);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      const session = await api.startCreating(role);
      applySession(session);
      closeSwitch();
      // A writer's photo and biography appear on every story, so an unfinished profile comes first.
      const u = session.user;
      navigate(u && !u.profileCompleted && !profileReminderSnoozed(u.id) ? profileSetupPath('/studio?welcome=1') : '/studio?welcome=1');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const share = Math.round(CREATOR_REVENUE_SHARE * 100);
  const points = [
    'Write articles, photo stories, videos and research reports',
    'An editor reviews each story before it goes live',
    `Keep ${share}% of every paid read, paid every ${settings?.withdrawalDay ?? 'Thursday'}`,
    'Your wallet, library and follows stay exactly as they are',
  ];

  return (
    <Modal open={switchTo !== null} onClose={closeSwitch} title="Start creating on MMS PLUS" width="max-w-[520px]">
      <p className="text-[15px] leading-relaxed text-ink-2">Your reader account becomes a creator account, and your creator studio opens straight away.</p>

      <div className="mt-5 grid grid-cols-2 gap-2.5" role="radiogroup" aria-label="Account type">
        {CHOICES.map((c) => {
          const on = role === c.id;
          return (
            <button
              key={c.id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => setRole(c.id)}
              className={`rounded-xl border p-3.5 text-left transition-colors cursor-pointer ${
                on ? 'border-ink bg-surface ring-1 ring-ink dark:border-brass dark:ring-brass' : 'border-line-2 hover:border-ink-4'
              }`}
            >
              <c.icon className={`w-5 h-5 ${on ? 'text-brass-ink' : 'text-ink-3'}`} strokeWidth={1.75} />
              <div className="mt-2 text-[14px] font-semibold text-ink">{c.label}</div>
              <div className="text-[12.5px] leading-snug text-ink-3">{c.blurb}</div>
            </button>
          );
        })}
      </div>

      <ul className="mt-5 space-y-2 text-[14px] text-ink-2">
        {points.map((p) => (
          <li key={p} className="flex gap-2.5">
            <Check className="w-4 h-4 mt-0.5 shrink-0 text-positive" strokeWidth={2.5} />
            {p}
          </li>
        ))}
      </ul>

      {error && (
        <Alert tone="error" className="mt-5">
          {error}
        </Alert>
      )}

      <div className="mt-6 flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onClick={closeSwitch}>
          Not now
        </Button>
        <Button variant="gold" onClick={confirm} loading={busy}>
          Open my creator studio
        </Button>
      </div>
    </Modal>
  );
}
