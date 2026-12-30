import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { AiButton, usePremiumAi } from '../../components/AiAssist.tsx';
import { Alert, Button, errorMessage, Textarea } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import type { AdCopyOption, AdCopyRequest, AdCopyResult, BusinessBlurbRequest, BusinessBlurbResult } from '../../types/mms.ts';

/**
 * AI writing help for advertisers. Like every AI tool it is part of Premium: every business sees
 * it, and anyone without Premium who presses it is invited to upgrade.
 */

/** Drafts the ad: three headline, text and button options from the business details and a brief. */
export function AdCopyAssist({
  request,
  blocked,
  onUse,
}: {
  /** Everything but the brief, which the advertiser types here. */
  request: Omit<AdCopyRequest, 'brief'>;
  /** Why the AI cannot run yet, for example no business account chosen. */
  blocked: string | null;
  onUse: (option: AdCopyOption) => void;
}) {
  const ai = usePremiumAi('advertiser');
  const [brief, setBrief] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<AdCopyResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [used, setUsed] = useState<number | null>(null);
  const drafted = Boolean(request.headline.trim() || request.body.trim());

  const go = async () => {
    // Without Premium, the invitation to upgrade comes first, whatever else is missing.
    if (blocked) return ai.premium ? setError(blocked) : ai.askToUpgrade();
    setBusy(true);
    setError(null);
    try {
      const r = await ai.gate(async () => (await api.ads.aiCopy({ ...request, brief })).copy);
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
    <div className="rounded-xl border border-brass/40 bg-brass-soft/25 p-4 sm:p-5 space-y-3" role="region" aria-label="Write the ad with AI">
      {ai.upgradeModal}
      <div>
        <h3 className="font-sans text-[14.5px] font-semibold text-ink flex items-center gap-1.5">
          <Sparkles className="w-4 h-4 text-brass-ink" aria-hidden="true" /> Write the ad with AI
        </h3>
        <p className="mt-1 text-[13px] text-ink-2 leading-relaxed">
          {ai.premium ? '' : 'Part of Premium. '}Say what you are promoting and the AI drafts three versions from your business details
          {drafted ? ', building on what you have written' : ''}. You choose one and can change any word.
        </p>
      </div>
      {!ai.available && <p className="text-xs text-ink-3">The AI is being set up. You can write the ad yourself meanwhile.</p>}
      <Textarea
        aria-label="What are you promoting?"
        rows={3}
        maxLength={600}
        value={brief}
        onChange={(e) => setBrief(e.target.value)}
        placeholder="What are you promoting? For example: our new Lagos to Onne barge service, with bookings open for January."
        disabled={!ai.available}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <AiButton assist={ai} busy={busy} onClick={go}>
          {busy ? 'Writing…' : result ? 'Write 3 more' : drafted ? 'Improve my ad' : 'Write 3 options'}
        </AiButton>
        {result && <span className="text-[11px] text-ink-4">{result.remainingToday} left today</span>}
      </div>
      {error && <Alert tone="warning">{error}</Alert>}
      {result && (
        <div className="space-y-2">
          <ul className="space-y-2">
            {result.options.map((o, i) => (
              <li key={`${o.headline}-${i}`} className="rounded-lg border border-line bg-surface p-3">
                <div className="text-[14.5px] font-semibold text-ink leading-snug">{o.headline}</div>
                <p className="mt-1 text-[13.5px] text-ink-2 leading-relaxed">{o.body}</p>
                <div className="mt-2.5 flex items-center justify-between gap-3">
                  <span className="inline-flex items-center rounded-md border border-line-2 px-2 py-0.5 text-xs font-medium text-ink-2">{o.ctaLabel}</span>
                  <Button
                    size="sm"
                    variant={used === i ? 'ghost' : 'secondary'}
                    onClick={() => {
                      onUse(o);
                      setUsed(i);
                    }}
                  >
                    {used === i ? 'Used' : 'Use this'}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          {result.note && <p className="text-xs text-ink-3">{result.note}</p>}
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-ink-4">Check every claim before you submit. Editors review each ad.</span>
            <Button size="sm" variant="ghost" onClick={() => setResult(null)}>
              Close
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Drafts, or improves, the "About the business" text. */
export function BusinessBlurbAssist({ request, onUse }: { request: BusinessBlurbRequest; onUse: (text: string) => void }) {
  const ai = usePremiumAi('advertiser');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<BusinessBlurbResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [used, setUsed] = useState<number | null>(null);
  const ready = request.businessName.trim().length >= 2 && Boolean(request.category) && (request.category !== 'Other' || request.categoryOther.trim().length >= 3);

  const go = async () => {
    // Members without Premium are asked to upgrade before anything else (the server checks first).
    if (!ready && ai.premium) return setError('Enter the business name and choose what it does first, so the AI has something to work from.');
    setBusy(true);
    setError(null);
    try {
      const r = await ai.gate(async () => (await api.ads.aiDescribe(request)).blurb);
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
    <div className="font-sans">
      {ai.upgradeModal}
      <div className="flex justify-end">
        <AiButton assist={ai} busy={busy} onClick={go}>
          {busy ? 'Writing…' : request.description.trim() ? 'Improve with AI' : 'Write it with AI'}
        </AiButton>
      </div>
      {error && (
        <Alert tone="warning" className="mt-2">
          {error}
        </Alert>
      )}
      {result && (
        <div className="mt-2 rounded-lg border border-brass/40 bg-brass-soft/30 p-3" role="region" aria-label="Suggested descriptions">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-semibold uppercase tracking-wide text-ink-3">Suggested descriptions</div>
            <span className="text-[11px] text-ink-4">{result.remainingToday} left today</span>
          </div>
          <ul className="mt-2 space-y-2">
            {result.options.map((o, i) => (
              <li key={`${i}-${o.slice(0, 20)}`} className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 sm:gap-3 rounded-md bg-surface px-3 py-2 border border-line">
                <span className="text-[13.5px] leading-relaxed text-ink">{o}</span>
                <Button
                  size="sm"
                  variant={used === i ? 'ghost' : 'secondary'}
                  className="shrink-0 self-end sm:self-start"
                  onClick={() => {
                    onUse(o);
                    setUsed(i);
                  }}
                >
                  {used === i ? 'Used' : 'Use this'}
                </Button>
              </li>
            ))}
          </ul>
          {result.note && <p className="mt-2 text-xs text-ink-3">{result.note}</p>}
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="text-[11px] text-ink-4">Editors read this when they verify you. Check it is accurate.</span>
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
