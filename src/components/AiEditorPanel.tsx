import { useState } from 'react';
import { Link } from 'react-router';
import { BadgeCheck, Check, Lock, Sparkles } from 'lucide-react';
import { Alert, Badge, Button, buttonClass, Card, errorMessage } from './ui.tsx';
import { api, ApiError, type AiStoryInput } from '../lib/api.ts';
import { useSession } from '../lib/session.tsx';
import type { AiEditorReview } from '../types/mms.ts';

const VERDICT: Record<AiEditorReview['verdict'], { label: string; tone: 'green' | 'amber' | 'red' }> = {
  ready: { label: 'Ready for the editors', tone: 'green' },
  minor_changes: { label: 'A few changes', tone: 'amber' },
  major_changes: { label: 'Needs more work', tone: 'red' },
};

/**
 * The AI Editor, for Premium writers: a first read of the draft with a score, what works, what to
 * improve, line edits they can apply, headline ideas and a summary. It advises; the human editors
 * still decide. Free writers see what Premium adds instead.
 */
export function AiEditorPanel({
  story,
  onApplySummary,
  onApplyHeadline,
  onApplyLineEdit,
}: {
  story: AiStoryInput;
  onApplySummary: (s: string) => void;
  onApplyHeadline: (h: string) => void;
  /** Replaces the original sentence in the story; false when it is no longer there. */
  onApplyLineEdit: (original: string, suggestion: string) => boolean;
}) {
  const { user, settings } = useSession();
  const premium = Boolean(user?.premium?.active);
  const [review, setReview] = useState<AiEditorReview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [applied, setApplied] = useState<Set<string>>(new Set());
  const words = `${story.previewContent} ${story.fullContent}`.trim().split(/\s+/).filter(Boolean).length;

  if (!premium) {
    return (
      <Card className="p-5">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-brass-ink" />
          <h2 className="font-sans text-[13px] font-semibold uppercase tracking-[0.06em] text-ink">AI Editor</h2>
          <Badge tone="gold">Premium</Badge>
        </div>
        <p className="mt-2 text-[13.5px] text-ink-2 leading-relaxed">
          Get a detailed first read before you submit: a score, line edits you can apply, headline ideas and a summary. Your story still goes to our human editors either way.
        </p>
        <ul className="mt-3 space-y-1 text-[13px] text-ink-2">
          <li className="flex gap-2">
            <BadgeCheck className="w-4 h-4 text-info shrink-0" /> Verified badge beside your name
          </li>
          <li className="flex gap-2">
            <Lock className="w-4 h-4 text-ink-3 shrink-0" /> From {settings?.premiumPlan ? `₦${settings.premiumPlan.monthlyNaira.toLocaleString('en-NG')} a month` : 'a small monthly fee'}
          </li>
        </ul>
        <Link to="/premium" className={buttonClass('gold', 'sm', 'mt-4 w-full')}>
          Get Premium
        </Link>
      </Card>
    );
  }

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      setReview((await api.aiReview(story)).review);
      setApplied(new Set());
    } catch (err) {
      setError(err instanceof ApiError && err.data.needsPremium ? 'Your Premium has ended. Renew it to use the AI Editor.' : errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const mark = (k: string) => setApplied((s) => new Set(s).add(k));

  return (
    <Card className="p-5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-brass-ink" />
          <h2 className="font-sans text-[13px] font-semibold uppercase tracking-[0.06em] text-ink">AI Editor</h2>
        </div>
        {review && <span className="text-[11.5px] text-ink-4">{review.remainingToday} left today</span>}
      </div>
      {!settings?.aiEditorAvailable ? (
        <p className="mt-2 text-[13.5px] text-ink-3">The AI Editor is being set up. It will appear here shortly.</p>
      ) : !review ? (
        <>
          <p className="mt-2 text-[13.5px] text-ink-2 leading-relaxed">A first read of your draft with suggestions you can apply. It advises; our editors make the decision.</p>
          {words < 60 && <p className="mt-2 text-xs text-ink-3">Write at least 60 words first ({words} so far).</p>}
          {error && <Alert tone="error" className="mt-3">{error}</Alert>}
          <Button size="sm" variant="gold" className="mt-3 w-full" onClick={run} loading={busy} disabled={words < 60}>
            {busy ? 'Reading your story…' : 'Review my draft'}
          </Button>
          {busy && <p className="mt-2 text-center text-xs text-ink-3">This can take a minute for a long story.</p>}
        </>
      ) : (
        <div className="mt-3 space-y-4 text-[13.5px]">
          <div className="flex items-center gap-3">
            <div className="font-mono text-[28px] font-semibold text-ink leading-none">{review.score}</div>
            <div>
              <Badge tone={VERDICT[review.verdict].tone}>{VERDICT[review.verdict].label}</Badge>
              <div className="text-[11.5px] text-ink-4 mt-0.5">out of 100</div>
            </div>
          </div>
          <p className="text-ink-2 leading-relaxed">{review.overview}</p>

          {review.strengths.length > 0 && (
            <div>
              <div className="text-xs font-semibold text-ink-3 uppercase tracking-wide">Works well</div>
              <ul className="mt-1 space-y-1 text-ink-2">
                {review.strengths.map((s) => (
                  <li key={s} className="flex gap-1.5">
                    <Check className="w-3.5 h-3.5 mt-0.5 text-positive shrink-0" /> {s}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {review.improvements.length > 0 && (
            <div>
              <div className="text-xs font-semibold text-ink-3 uppercase tracking-wide">To improve</div>
              <ul className="mt-1 space-y-2">
                {review.improvements.map((m, i) => (
                  <li key={i}>
                    <span className="font-medium text-ink capitalize">{m.area}:</span> <span className="text-ink-2">{m.issue}</span>
                    <div className="text-ink-3">→ {m.suggestion}</div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {review.lineEdits.length > 0 && (
            <div>
              <div className="text-xs font-semibold text-ink-3 uppercase tracking-wide">Line edits</div>
              <ul className="mt-1 space-y-2.5">
                {review.lineEdits.map((e, i) => {
                  const key = `line-${i}`;
                  return (
                    <li key={key} className="rounded-md border border-line p-2.5">
                      <div className="text-ink-3 line-through decoration-negative/50">{e.original}</div>
                      <div className="mt-1 text-ink">{e.suggestion}</div>
                      <div className="mt-1 text-xs text-ink-4">{e.reason}</div>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="mt-1 !px-2"
                        disabled={applied.has(key)}
                        onClick={() => (onApplyLineEdit(e.original, e.suggestion) ? mark(key) : setError('That sentence has changed since the review, so it was not replaced.'))}
                      >
                        {applied.has(key) ? 'Applied' : 'Apply'}
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {review.headlines.length > 0 && (
            <div>
              <div className="text-xs font-semibold text-ink-3 uppercase tracking-wide">Headline ideas</div>
              <ul className="mt-1 space-y-1.5">
                {review.headlines.map((h, i) => (
                  <li key={h} className="flex items-start justify-between gap-2">
                    <span className="text-ink">{h}</span>
                    <button
                      type="button"
                      className="text-xs underline text-ink-3 hover:text-ink shrink-0 cursor-pointer"
                      onClick={() => {
                        onApplyHeadline(h);
                        mark(`h-${i}`);
                      }}
                    >
                      {applied.has(`h-${i}`) ? 'Used' : 'Use'}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {review.summary && (
            <div>
              <div className="flex items-center justify-between">
                <div className="text-xs font-semibold text-ink-3 uppercase tracking-wide">Suggested summary</div>
                <button
                  type="button"
                  className="text-xs underline text-ink-3 hover:text-ink cursor-pointer"
                  onClick={() => {
                    onApplySummary(review.summary);
                    mark('summary');
                  }}
                >
                  {applied.has('summary') ? 'Used' : 'Use as my summary'}
                </button>
              </div>
              <p className="mt-1 text-ink-2 leading-relaxed">{review.summary}</p>
            </div>
          )}

          {review.factChecks.length > 0 && (
            <div>
              <div className="text-xs font-semibold text-ink-3 uppercase tracking-wide">Check before you submit</div>
              <ul className="mt-1 list-disc pl-5 space-y-1 text-ink-2">
                {review.factChecks.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            </div>
          )}

          {error && <Alert tone="warning">{error}</Alert>}
          <div className="flex items-center justify-between gap-2 pt-1 border-t border-line">
            <span className="text-[11px] text-ink-4">{busy ? 'Reading your story again. This can take a minute.' : 'AI suggestions can be wrong. Check facts yourself.'}</span>
            <Button size="sm" variant="secondary" onClick={run} loading={busy} disabled={review.remainingToday <= 0}>
              Review again
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
