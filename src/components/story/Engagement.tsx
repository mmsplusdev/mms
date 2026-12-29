import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Check, Flag, Megaphone, Plus, Star } from 'lucide-react';
import { api } from '../../lib/api.ts';
import { useSession } from '../../lib/session.tsx';
import { REPORT_REASON_LABELS, type AdSlot, type ArticleDetail, type CampaignKind, type Placement, type ReportReason } from '../../types/mms.ts';
import { ArticleCard } from '../ArticleCard.tsx';
import { Alert, Button, errorMessage, Field, Input, Modal, Select, Textarea } from '../ui.tsx';

export function FollowButton({ creatorId, following, followers, onChange, size = 'sm' }: { creatorId: string; following: boolean; followers?: number; onChange?: (following: boolean) => void; size?: 'sm' | 'md' }) {
  const { user, openAuth } = useSession();
  const [on, setOn] = useState(following);
  const [busy, setBusy] = useState(false);
  useEffect(() => setOn(following), [following]);
  if (user?.id === creatorId) return null;
  const toggle = async () => {
    if (!user) return openAuth('login');
    setBusy(true);
    const next = !on;
    setOn(next);
    try {
      await (next ? api.follow(creatorId) : api.unfollow(creatorId));
      onChange?.(next);
    } catch {
      setOn(!next);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button variant={on ? 'secondary' : 'primary'} size={size} onClick={toggle} loading={busy} aria-pressed={on}>
      {on ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
      {on ? 'Following' : 'Follow'}
      {followers !== undefined && <span className="font-mono text-[11.5px] opacity-70 ml-0.5">{followers.toLocaleString('en-NG')}</span>}
    </Button>
  );
}

/** Five-star rating. Only readers who can read the story may rate it, once (they can change it). */
export function RatingWidget({ article, onRated }: { article: ArticleDetail; onRated: (r: ArticleDetail['rating']) => void }) {
  const [hover, setHover] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { average, count, mine } = article.rating;
  const rate = async (n: number) => {
    setError(null);
    try {
      onRated((await api.rate(article.id, n)).rating);
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  const shown = hover ?? mine ?? 0;
  return (
    <section className="mt-12 rounded-xl border border-line bg-surface p-5 flex flex-wrap items-center gap-x-6 gap-y-3" aria-labelledby="rating-h">
      <div className="min-w-0">
        <h2 id="rating-h" className="font-sans text-[15px] font-semibold text-ink">
          {article.canRate ? (mine ? 'Your rating' : 'Was this worth it?') : 'Reader rating'}
        </h2>
        <p className="text-[13px] text-ink-3">
          {count ? `${average?.toFixed(1)} out of 5 from ${count} ${count === 1 ? 'reader' : 'readers'}.` : 'No ratings yet.'}
          {!article.canRate && ' Readers who unlock the story can rate it.'}
        </p>
      </div>
      {article.canRate && (
        <div className="flex items-center gap-0.5 ml-auto" role="radiogroup" aria-label="Rate this story" onMouseLeave={() => setHover(null)}>
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={mine === n}
              aria-label={`${n} star${n === 1 ? '' : 's'}`}
              onMouseEnter={() => setHover(n)}
              onFocus={() => setHover(n)}
              onBlur={() => setHover(null)}
              onClick={() => rate(n)}
              className="p-1 cursor-pointer"
            >
              <Star className={`w-6 h-6 transition-colors ${n <= shown ? 'fill-brass text-brass' : 'text-line-2'}`} />
            </button>
          ))}
        </div>
      )}
      {error && <p className="w-full text-xs text-negative">{error}</p>}
    </section>
  );
}

export function StarsInline({ average, count }: { average: number | null; count: number }) {
  if (!count || average === null) return null;
  return (
    <span className="inline-flex items-center gap-1" aria-label={`Rated ${average.toFixed(1)} out of 5 by ${count} readers`}>
      <Star className="w-3.5 h-3.5 fill-brass text-brass" aria-hidden="true" />
      <span className="tabular-nums">{average.toFixed(1)}</span>
      <span className="text-ink-4">({count})</span>
    </span>
  );
}

/** Report a story, comment or campaign. Copyright owners can report without an account. */
export function ReportDialog({ open, onClose, target }: { open: boolean; onClose: () => void; target: { type: 'article' | 'comment' | 'campaign'; id: string; title: string } }) {
  const { user } = useSession();
  const [reason, setReason] = useState<ReportReason>(user ? 'misleading' : 'copyright');
  const [details, setDetails] = useState('');
  const [evidence, setEvidence] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setDone(null);
      setError(null);
    }
  }, [open]);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.report({
        targetType: target.type,
        targetId: target.id,
        reason,
        details,
        evidenceUrl: evidence || undefined,
        claimantName: name || undefined,
        claimantEmail: email || undefined,
      });
      setDone(r.message);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const reasons = (Object.keys(REPORT_REASON_LABELS) as ReportReason[]).filter((r) => user || r === 'copyright');
  return (
    <Modal open={open} onClose={onClose} title="Report a problem">
      {done ? (
        <div className="space-y-4">
          <Alert tone="success">{done}</Alert>
          <Button onClick={onClose}>Close</Button>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-[13.5px] text-ink-2">
            About: <strong className="text-ink">{target.title}</strong>
          </p>
          <Field label="What is wrong?">
            {(id) => (
              <Select id={id} value={reason} onChange={(e) => setReason(e.target.value as ReportReason)}>
                {reasons.map((r) => (
                  <option key={r} value={r}>
                    {REPORT_REASON_LABELS[r]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {!user && <p className="text-xs text-ink-3">Sign in to report other problems. Copyright owners can report without an account.</p>}
          {reason === 'copyright' && (
            <>
              <Field label="Link to your original work" hint="We compare the two before acting.">
                {(id) => <Input id={id} value={evidence} onChange={(e) => setEvidence(e.target.value)} placeholder="https://…" />}
              </Field>
              {!user && (
                <div className="grid sm:grid-cols-2 gap-3">
                  <Field label="Your name or company">{(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
                  <Field label="Email for our reply">{(id) => <Input id={id} type="email" value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
                </div>
              )}
            </>
          )}
          <Field label="Details" hint={reason === 'copyright' ? 'Say what was copied and confirm you own the rights (at least 20 characters).' : 'Optional, but it helps the editor.'}>
            {(id) => <Textarea id={id} rows={4} value={details} onChange={(e) => setDetails(e.target.value)} maxLength={3000} />}
          </Field>
          {error && <Alert tone="error">{error}</Alert>}
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={submit} loading={busy}>
              Send report
            </Button>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
          </div>
          <p className="text-xs text-ink-4">
            Editors review every report. See the{' '}
            <Link to="/terms#content" className="underline" onClick={onClose}>
              content rules
            </Link>
            .
          </p>
        </div>
      )}
    </Modal>
  );
}

export function ReportLink({ target, className = '' }: { target: { type: 'article' | 'comment' | 'campaign'; id: string; title: string }; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={`inline-flex items-center gap-1.5 text-[13px] text-ink-3 hover:text-ink cursor-pointer ${className}`}>
        <Flag className="w-3.5 h-3.5" /> Report
      </button>
      <ReportDialog open={open} onClose={() => setOpen(false)} target={target} />
    </>
  );
}

/**
 * One labelled campaign slot. It counts an impression only once half the slot
 * has been on screen for a second, and the server re-checks every rule.
 */
export function SponsoredSlot({
  placement,
  kind,
  category,
  articleId,
  tag,
  variant = 'card',
  className = '',
}: {
  placement: Placement;
  kind?: CampaignKind;
  category?: string;
  articleId?: string;
  /** The topic a feed is filtered by, for sector-targeted ads. */
  tag?: string;
  variant?: 'card' | 'wide';
  className?: string;
}) {
  const [slot, setSlot] = useState<AdSlot | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const { user } = useSession();

  useEffect(() => {
    let live = true;
    setSlot(null);
    api.ads.serve({ placement, kind, category, articleId, tag }).then((r) => live && setSlot(r.slot));
    return () => {
      live = false;
    };
  }, [placement, kind, category, articleId, tag, user?.id]);

  // An impression counts once half the slot has been on screen for a full second while the
  // page is in front. Switching tabs or scrolling away restarts the second.
  useEffect(() => {
    const el = ref.current;
    if (!el || !slot) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let sent = false;
    let visible = false;
    const stop = () => {
      if (timer) clearTimeout(timer);
      timer = undefined;
    };
    const start = () => {
      if (sent || timer || !visible || document.hidden) return;
      timer = setTimeout(() => {
        timer = undefined;
        if (!visible || document.hidden) return;
        sent = true;
        api.ads.impression(slot.token, navigator.webdriver === true);
        io.disconnect();
      }, 1000);
    };
    const io = new IntersectionObserver(
      ([e]) => {
        visible = e.isIntersecting;
        if (visible) start();
        else stop();
      },
      { threshold: 0.5 }
    );
    const onVisibility = () => (document.hidden ? stop() : start());
    io.observe(el);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      io.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      stop();
    };
  }, [slot]);

  if (!slot) return null;

  const label = (
    <div className="flex items-center justify-between gap-2 text-[11.5px]">
      <span className="inline-flex items-center gap-1.5 font-semibold uppercase tracking-[0.12em] text-ink-3">
        <Megaphone className="w-3 h-3" aria-hidden="true" />
        {slot.label}
      </span>
      <span className="text-ink-4 truncate">{slot.kind === 'promotion' || slot.format === 'sponsored_story' ? `Promoted by ${slot.advertiserName}` : slot.advertiserName}</span>
    </div>
  );

  if ((slot.kind === 'promotion' || slot.format === 'sponsored_story') && slot.article) {
    return (
      <div ref={ref} className={`relative rounded-xl ring-1 ring-brass/30 bg-brass-soft/30 p-3 ${className}`} data-sponsored>
        <div className="px-1 pb-3">{label}</div>
        <div className="relative">
          {/* The card's own links are inert; one overlay link records the click and opens the story. */}
          <div inert className="pointer-events-none">
            <ArticleCard article={slot.article} />
          </div>
          <a href={slot.clickUrl} className="absolute inset-0 rounded-lg focus-visible:outline-2 focus-visible:outline-brass" aria-label={`Sponsored: ${slot.article.title}`} />
        </div>
      </div>
    );
  }

  return (
    <div ref={ref} className={`relative rounded-xl border border-line bg-surface overflow-hidden ${className}`} data-sponsored>
      <div className="px-4 pt-3">{label}</div>
      {slot.format === 'carousel' && slot.cards.length ? (
        <div className="flex gap-3 overflow-x-auto p-4 snap-x">
          {slot.cards.map((c, i) => (
            <a key={i} href={c.clickUrl} rel="sponsored noopener" target="_blank" className="snap-start shrink-0 w-56 rounded-lg ring-1 ring-line overflow-hidden hover:ring-line-2">
              <img src={c.imageUrl} alt="" className="w-full aspect-[4/3] object-cover bg-surface-2" />
              <div className="p-3 text-[14px] font-medium text-ink">{c.headline}</div>
            </a>
          ))}
        </div>
      ) : (
        <a href={slot.clickUrl} rel="sponsored noopener" target="_blank" className={`group grid ${variant === 'wide' ? 'sm:grid-cols-[minmax(0,280px)_1fr]' : ''} gap-4 p-4`}>
          {slot.format === 'video' && slot.videoUrl ? (
            <video
              src={slot.videoUrl}
              poster={slot.imageUrl ?? undefined}
              muted
              playsInline
              loop
              autoPlay={!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches}
              preload="metadata"
              className="w-full aspect-video rounded-lg bg-black object-cover"
            />
          ) : (
            slot.imageUrl && <img src={slot.imageUrl} alt="" className="w-full aspect-[16/9] rounded-lg object-cover bg-surface-2" />
          )}
          <div className="min-w-0 self-center">
            <div className="font-serif text-[20px] leading-snug text-ink group-hover:underline underline-offset-2 decoration-1">{slot.headline}</div>
            {slot.body && <p className="mt-1.5 text-[14px] leading-relaxed text-ink-2">{slot.body}</p>}
            <span className="mt-3 inline-flex items-center rounded-md bg-ink text-canvas px-3 py-1.5 text-[13px] font-medium">{slot.ctaLabel}</span>
          </div>
        </a>
      )}
    </div>
  );
}
