import { useCallback, useRef, useState } from 'react';
import { Check, ExternalLink, Loader2, Sparkles } from 'lucide-react';
import { Alert, Button, buttonClass, errorMessage, Modal } from './ui.tsx';
import { api, ApiError, type AiStoryInput } from '../lib/api.ts';
import { useSession } from '../lib/session.tsx';
import { VerifiedMark } from './VerifiedBadge.tsx';
import type { AiAssistAction, AiAssistResult } from '../types/mms.ts';

/**
 * Every AI tool is part of Premium, for writers and advertisers alike. Everyone sees the tools;
 * anyone without Premium who presses one is invited to upgrade. The server decides who is
 * Premium, so someone who has just paid in another tab is let straight in.
 */
export function usePremiumAi(audience: UpgradeAudience = 'writer') {
  const { user, settings, refresh } = useSession();
  const premium = Boolean(user?.premium?.active);
  const hadPremium = premium || Boolean(user?.premium?.until);
  const [upgrade, setUpgrade] = useState<'new' | 'ended' | null>(null);

  /** Runs an AI request; null when the member was asked to upgrade instead. Throws on any other problem. */
  const gate = useCallback(
    async <T,>(call: () => Promise<T>): Promise<T | null> => {
      try {
        const r = await call();
        if (!premium) void refresh();
        return r;
      } catch (err) {
        if (err instanceof ApiError && err.data.needsPremium) {
          setUpgrade(hadPremium ? 'ended' : 'new');
          if (premium) void refresh();
          return null;
        }
        throw err;
      }
    },
    [premium, hadPremium, refresh]
  );
  /** For when the request cannot even be sent yet: invite the member to upgrade straight away. */
  const askToUpgrade = useCallback(() => setUpgrade(hadPremium ? 'ended' : 'new'), [hadPremium]);

  return {
    available: Boolean(settings?.aiEditorAvailable),
    premium,
    gate,
    askToUpgrade,
    upgradeModal: <PremiumUpgradeModal reason={upgrade} audience={audience} onClose={() => setUpgrade(null)} />,
  };
}

/** AI writing help in the story editor. */
export interface AiAssistApi {
  /** False until an administrator has switched an AI provider on. */
  available: boolean;
  premium: boolean;
  /** Null when the writer was asked to upgrade instead; throws on any other problem. */
  run: (action: AiAssistAction, passage?: string) => Promise<AiAssistResult | null>;
}

export function useAiAssist(story: AiStoryInput): { assist: AiAssistApi; upgradeModal: React.ReactNode } {
  const { available, premium, gate, upgradeModal } = usePremiumAi('writer');
  // Always the latest draft, without re-creating the callback on every keystroke.
  const storyRef = useRef(story);
  storyRef.current = story;
  const run = useCallback(
    (action: AiAssistAction, passage = '') => gate(async () => (await api.aiAssist(action, storyRef.current, passage)).assist),
    [gate]
  );
  return { assist: { available, premium, run }, upgradeModal };
}

type UpgradeAudience = 'writer' | 'advertiser';

const UPGRADE_COPY: Record<UpgradeAudience, { intro: string; perks: string[]; without: string; stays: string }> = {
  writer: {
    intro: 'The AI tools in the editor are part of Premium:',
    perks: [
      'Headline, subtitle and summary ideas from your story',
      'Improve, correct, shorten, expand or continue any passage',
      'A full review of your draft, with line edits you can apply',
      'Cover pictures made with AI from your headline',
    ],
    without: 'Without Premium, your story still gets a full review by our human editors.',
    stays: 'this draft stays open',
  },
  advertiser: {
    intro: 'The AI tools for advertisers are part of Premium:',
    perks: [
      'Your ad drafted in three versions: headline, text and button',
      'Your own draft improved, keeping your facts',
      'Your business description written or polished',
    ],
    without: 'Without Premium, you can still write your ads yourself. Our editors review every ad before it runs.',
    stays: 'this page stays open',
  },
};

/** The invitation to upgrade, shared by every AI tool. */
export function PremiumUpgradeModal({ reason, onClose, audience = 'writer' }: { reason: 'new' | 'ended' | null; onClose: () => void; audience?: UpgradeAudience }) {
  const { settings } = useSession();
  const plan = settings?.premiumPlan;
  const copy = UPGRADE_COPY[audience];
  return (
    <Modal open={reason !== null} onClose={onClose} title={reason === 'ended' ? 'Renew Premium to use the AI tools' : 'Upgrade to use the AI tools'} width="max-w-md">
      <div className="space-y-4 text-[14px] text-ink-2">
        <p className="leading-relaxed">
          {reason === 'ended' ? 'Your Premium has ended. ' : ''}
          {copy.intro}
        </p>
        <ul className="space-y-1.5">
          {copy.perks.map((x) => (
            <li key={x} className="flex gap-2">
              <Check className="w-4 h-4 mt-0.5 text-positive shrink-0" /> {x}
            </li>
          ))}
          <li className="flex gap-2">
            <VerifiedMark className="w-4 h-4 mt-0.5" /> A verified badge beside your name
          </li>
        </ul>
        {plan && (
          <div className="rounded-lg border border-brass/40 bg-brass-soft px-4 py-3 text-ink">
            <span className="font-semibold">₦{plan.monthlyNaira.toLocaleString('en-NG')} a month</span>
            <span className="text-ink-2">
              {' '}
              · from {plan.minMonths} months (₦{(plan.monthlyNaira * plan.minMonths).toLocaleString('en-NG')})
            </span>
          </div>
        )}
        <p className="text-[13px] text-ink-3">{copy.without}</p>
        <div className="space-y-2">
          <a href="/premium" target="_blank" rel="noopener" className={buttonClass('gold', 'md', 'w-full')} onClick={onClose}>
            {reason === 'ended' ? 'Renew Premium' : 'Get Premium'}
            <ExternalLink className="w-4 h-4 ml-1.5" aria-hidden="true" />
          </a>
          <p className="text-center text-xs text-ink-3">Opens in a new tab, so {copy.stays}. Come back when you are done and try again: Premium switches on as soon as the payment is confirmed.</p>
          <Button variant="ghost" size="sm" className="w-full" onClick={onClose}>
            Not now
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/** The small gold pill that starts an AI action. Shows "Premium" to members without it. */
export function AiButton({
  assist,
  busy,
  onClick,
  children,
  pressed,
  disabled,
}: {
  assist: Pick<AiAssistApi, 'available' | 'premium'>;
  busy?: boolean;
  onClick: () => void;
  children: React.ReactNode;
  pressed?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy || disabled || !assist.available}
      aria-pressed={pressed}
      title={assist.available ? undefined : 'The AI tools are being set up.'}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-sans text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
        pressed ? 'border-brass bg-brass text-midnight' : 'border-brass/40 bg-brass-soft/60 text-brass-ink hover:bg-brass-soft hover:border-brass/70'
      }`}
    >
      {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />}
      {children}
      {!assist.premium && <span className={`rounded px-1 text-[10px] uppercase tracking-wide ${pressed ? 'bg-midnight/15' : 'bg-brass/20'}`}>Premium</span>}
    </button>
  );
}

const FIELD_COPY: Record<'headline' | 'subtitle' | 'summary', { button: string; title: string; use: string }> = {
  headline: { button: 'Suggest headlines', title: 'Headline ideas', use: 'Use' },
  subtitle: { button: 'Suggest subtitles', title: 'Subtitle ideas', use: 'Use' },
  summary: { button: 'Draft a summary', title: 'Suggested summary', use: 'Use as my summary' },
};

/** Ideas for one field, worked out from the story. The writer picks one or closes the box. */
export function AiSuggest({
  assist,
  action,
  onUse,
  className = '',
}: {
  assist: AiAssistApi;
  action: 'headline' | 'subtitle' | 'summary';
  onUse: (text: string) => void;
  className?: string;
}) {
  const copy = FIELD_COPY[action];
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<AiAssistResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [used, setUsed] = useState<number | null>(null);

  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await assist.run(action);
      if (r) {
        setResult(r);
        setUsed(null);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`font-sans ${className}`}>
      <div className="flex justify-end">
        <AiButton assist={assist} busy={busy} onClick={go}>
          {busy ? 'Thinking…' : copy.button}
        </AiButton>
      </div>
      {error && (
        <Alert tone="warning" className="mt-2">
          {error}
        </Alert>
      )}
      {result && (
        <div className="mt-2 rounded-lg border border-brass/40 bg-brass-soft/30 p-3" role="region" aria-label={copy.title}>
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-semibold uppercase tracking-wide text-ink-3">{copy.title}</div>
            <span className="text-[11px] text-ink-4">{result.remainingToday} left today</span>
          </div>
          <ul className="mt-2 space-y-2">
            {result.options.map((o, i) => (
              <li key={o} className="flex items-start justify-between gap-3 rounded-md bg-surface px-3 py-2 border border-line">
                <span className={`text-ink ${action === 'summary' ? 'text-[13.5px] leading-relaxed' : 'text-[14px]'}`}>{o}</span>
                <Button
                  size="sm"
                  variant={used === i ? 'ghost' : 'secondary'}
                  className="shrink-0"
                  onClick={() => {
                    onUse(o);
                    setUsed(i);
                  }}
                >
                  {used === i ? 'Used' : copy.use}
                </Button>
              </li>
            ))}
          </ul>
          {result.note && <p className="mt-2 text-xs text-ink-3">{result.note}</p>}
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="text-[11px] text-ink-4">AI suggestions can be wrong. Check facts yourself.</span>
            <span className="flex gap-1">
              <Button size="sm" variant="ghost" onClick={go} loading={busy} disabled={result.remainingToday <= 0}>
                Try again
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setResult(null)}>
                Close
              </Button>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

export const WRITE_ACTIONS: Array<{ action: Exclude<AiAssistAction, 'headline' | 'subtitle' | 'summary'>; label: string; working: string }> = [
  { action: 'improve', label: 'Improve writing', working: 'Improving' },
  { action: 'grammar', label: 'Fix grammar', working: 'Correcting' },
  { action: 'shorten', label: 'Make shorter', working: 'Shortening' },
  { action: 'expand', label: 'Expand', working: 'Expanding' },
  { action: 'continue', label: 'Continue writing', working: 'Writing on' },
];
