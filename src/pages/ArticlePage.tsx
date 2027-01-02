import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ArrowRight, Bookmark, Check, CheckCircle2, ChevronRight, Gift, Lock, Pencil, Trash2 } from 'lucide-react';
import { ArticleCard, CategoryLabel, FormatBadge, StoryCover } from '../components/ArticleCard.tsx';
import { FollowButton, RatingWidget, ReportLink, SponsoredSlot, StarsInline } from '../components/story/Engagement.tsx';
import { ShareMenu } from '../components/story/ShareMenu.tsx';
import { StoryAttachment, StoryGallery, StoryVideo } from '../components/story/StoryMedia.tsx';
import { Markdown } from '../components/Markdown.tsx';
import { VerifiedBadge } from '../components/VerifiedBadge.tsx';
import { Alert, Avatar, Badge, Button, buttonClass, EmptyState, errorMessage, Page, Skeleton, statusTone, Textarea } from '../components/ui.tsx';
import { api, ApiError } from '../lib/api.ts';
import { getCategoryTheme } from '../lib/categoryTheme.ts';
import { coverageLabel } from '../lib/coverage.ts';
import { ARTICLE_STATUS_LABEL, date, naira, timeAgo } from '../lib/format.ts';
import { useSession } from '../lib/session.tsx';
import { useDocumentTitle } from '../lib/useDocumentTitle.ts';
import type { ArticleComment, ArticleDetail, ArticleSummary } from '../types/mms.ts';
import { CREATOR_REVENUE_SHARE } from '../lib/walletEngine.ts';

export function ArticlePage() {
  const { slug = '' } = useParams();
  const { user, wallet, settings, setWallet, openAuth, openBuyCredits } = useSession();
  const [article, setArticle] = useState<ArticleDetail | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);
  const [justUnlocked, setJustUnlocked] = useState(false);
  const [paywallVisible, setPaywallVisible] = useState(false);
  const paywallRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  useDocumentTitle(article?.title);
  useReadTracking(article, bodyRef);

  const load = useCallback(async () => {
    try {
      setArticle((await api.article(slug)).article);
      setNotFound(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setNotFound(true);
      else setError(errorMessage(err));
    }
  }, [slug]);

  useEffect(() => {
    setArticle(null);
    setJustUnlocked(false);
    load();
  }, [load, user?.id]);

  // Hide the phone unlock bar while the full paywall card is on screen.
  useEffect(() => {
    const el = paywallRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setPaywallVisible(e.isIntersecting), { threshold: 0.2 });
    io.observe(el);
    return () => io.disconnect();
  }, [article?.access]);

  const unlock = async () => {
    if (!article) return;
    setUnlocking(true);
    setError(null);
    try {
      const r = await api.unlock(article.id);
      setArticle(r.article);
      setWallet(r.wallet);
      setJustUnlocked(true);
    } catch (err) {
      if (err instanceof ApiError && err.status === 402) openBuyCredits();
      setError(errorMessage(err));
    } finally {
      setUnlocking(false);
    }
  };

  const toggleBookmark = async () => {
    if (!article) return;
    if (!user) return openAuth('login');
    const next = !article.isBookmarked;
    setArticle({ ...article, isBookmarked: next });
    try {
      await (next ? api.addBookmark(article.id) : api.removeBookmark(article.id));
    } catch (err) {
      setArticle({ ...article, isBookmarked: !next });
      setError(errorMessage(err));
    }
  };

  if (notFound) {
    return (
      <Page narrow>
        <EmptyState
          title="This story isn’t available"
          action={
            <Link to="/" className={buttonClass('primary')}>
              Back to stories
            </Link>
          }
        >
          It may have been archived, or the link may be wrong.
        </EmptyState>
      </Page>
    );
  }
  if (!article) {
    return (
      <div className="max-w-[780px] mx-auto px-5 sm:px-8 pt-12">
        {error ? (
          <Alert tone="error">{error}</Alert>
        ) : (
          <div aria-busy="true" aria-label="Loading story">
            <Skeleton className="h-3 w-40" />
            <Skeleton className="h-12 w-full mt-6" />
            <Skeleton className="h-12 w-3/4 mt-3" />
            <Skeleton className="h-5 w-full mt-6" />
            <Skeleton className="h-5 w-5/6 mt-2" />
            <Skeleton className="aspect-[21/9] w-full mt-10" />
          </div>
        )}
      </div>
    );
  }

  const theme = getCategoryTheme(article.category);
  const isOwner = user?.id === article.authorId;
  const canRead = article.access !== 'locked';
  const isFree = article.access === 'free' || article.accessType === 'free';
  const toPaywall = () => paywallRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const media =
    article.contentType === 'video' && article.video ? (
      <StoryVideo article={article} onLockedClick={toPaywall} />
    ) : article.contentType === 'photo' && article.gallery.length ? (
      <StoryGallery article={article} onLockedClick={toPaywall} />
    ) : null;
  const balance = wallet?.totalCredits ?? 0;
  const value = settings?.creditValueNaira ?? 10;

  return (
    <>
      <ReadingProgress target={bodyRef} />
      <article className="pb-6">
        <header className="max-w-[860px] mx-auto px-5 sm:px-8 pt-10 sm:pt-14">
          <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-[13px] text-ink-3">
            <Link to="/" className="hover:text-ink">
              Stories
            </Link>
            <ChevronRight className="w-3.5 h-3.5" />
            <Link to={`/?category=${encodeURIComponent(article.category)}`} className={`hover:underline ${theme.text}`}>
              {theme.short}
            </Link>
            <span className="ml-2 inline-flex items-center gap-1.5">
              <FormatBadge type={article.contentType} />
              {isFree && (
                <span className="inline-flex items-center gap-1 rounded-full bg-positive-soft px-2 py-0.5 text-[11.5px] font-semibold text-positive">
                  <Gift className="w-3 h-3" aria-hidden="true" /> Free
                </span>
              )}
            </span>
          </nav>

          {article.status === 'taken_down' && (
            <Alert tone="error" className="mt-6">
              This story was taken down{article.takedownReason ? `: ${article.takedownReason}` : '.'} Readers cannot see it.
            </Alert>
          )}
          {article.status !== 'published' && article.status !== 'taken_down' && (
            <Alert tone="info" className="mt-6">
              This story is <strong>{ARTICLE_STATUS_LABEL[article.status]}</strong>.{' '}
              {article.status === 'archived' ? 'You can still read it because you unlocked it.' : 'Only you and the editors can see it.'}
            </Alert>
          )}

          <h1 className="mt-6 text-[36px] sm:text-[50px] leading-[1.04] font-normal tracking-[-0.022em] text-ink text-balance">{article.title}</h1>
          {article.subtitle && <p className="mt-5 font-serif text-[20px] sm:text-[23px] leading-[1.45] text-ink-2 text-pretty">{article.subtitle}</p>}

          <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-y border-line py-4">
            <div className="flex items-center gap-3 min-w-0">
              <Avatar name={article.authorName} size={42} />
              <div className="min-w-0">
                <Link to={`/authors/${article.authorId}`} className="text-[15px] font-semibold text-ink hover:underline underline-offset-2">
                  {article.authorName}
                </Link>
                {article.authorVerified && <VerifiedBadge className="ml-1" />}
                <div className="text-[13px] text-ink-3 flex flex-wrap items-center gap-x-1.5">
                  <span>
                    {date(article.publishedAt)} · {article.readTimeMinutes} min read
                    {article.commentCount > 0 && ` · ${article.commentCount} ${article.commentCount === 1 ? 'comment' : 'comments'}`}
                  </span>
                  {article.rating.count > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <StarsInline average={article.rating.average} count={article.rating.count} />
                    </>
                  )}
                </div>
              </div>
              <FollowButton
                creatorId={article.authorId}
                following={article.author.following}
                onChange={(f) => setArticle({ ...article, author: { ...article.author, following: f, followers: article.author.followers + (f ? 1 : -1) } })}
              />
            </div>
            <div className="flex items-center gap-1">
              {isOwner && (
                <Link to={`/studio/articles/${article.id}/edit`} className={buttonClass('secondary', 'sm')}>
                  <Pencil className="w-3.5 h-3.5" /> Edit
                </Link>
              )}
              <Button variant="ghost" size="sm" onClick={toggleBookmark} aria-pressed={article.isBookmarked}>
                <Bookmark className={`w-4 h-4 ${article.isBookmarked ? 'fill-current text-brass' : ''}`} />
                {article.isBookmarked ? 'Saved' : 'Save'}
              </Button>
              <ShareMenu
                title={article.title}
                text={article.subtitle}
                url={`${window.location.origin}/articles/${article.slug}`}
                onShare={() => api.track({ kind: 'share', articleId: article.id })}
              />
            </div>
          </div>
        </header>

        {media ?? (
          <figure className="max-w-[1080px] mx-auto px-5 sm:px-8 mt-10">
            <div className="relative overflow-hidden rounded-xl ring-1 ring-line bg-surface-2">
              <StoryCover article={article} labelAi className="w-full aspect-[16/9] sm:aspect-[21/9]" />
            </div>
          </figure>
        )}

        <div ref={bodyRef} className="max-w-[780px] mx-auto px-5 sm:px-8 mt-10 sm:mt-12">
          {error && <Alert tone="error" className="mb-6">{error}</Alert>}

          {canRead ? (
            <>
              {article.access === 'unlocked' && (
                <div className={`mb-6 inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-[13px] font-medium ${justUnlocked ? 'bg-positive-soft text-positive animate-fade-up' : 'bg-surface-2 text-ink-2'}`}>
                  <CheckCircle2 className="w-4 h-4 text-positive" />
                  {justUnlocked ? `Unlocked. ${article.creditCost} credits used, ${balance} left.` : 'In your library. You can read this story any time.'}
                </div>
              )}
              {article.access === 'free' && (
                <div className="mb-6 inline-flex items-center gap-2 rounded-full bg-positive-soft px-3 py-1.5 text-[13px] font-medium text-positive">
                  <Gift className="w-4 h-4" /> Free to read. {article.authorName} made this one open to everyone.
                </div>
              )}
              {article.access === 'owner' && <div className="mb-6 eyebrow text-ink-3">You wrote this story</div>}
              {article.access === 'admin' && <div className="mb-6 eyebrow text-ink-3">Editor view: full text</div>}
              <Markdown dropCap>{article.fullContent ?? ''}</Markdown>
              {article.attachment && <StoryAttachment article={article} onLockedClick={toPaywall} />}
              <div className="mt-12 flex justify-center text-brass" aria-hidden="true">
                <span className="font-serif text-2xl tracking-[0.6em]">· · ·</span>
              </div>
              {article.sourceReferences && (
                <section className="mt-10 border-t border-line pt-6" aria-labelledby="sources-h">
                  <h2 id="sources-h" className="eyebrow text-ink-3">
                    Sources and references
                  </h2>
                  <p className="mt-3 text-[14px] leading-relaxed text-ink-2 whitespace-pre-line">{article.sourceReferences}</p>
                </section>
              )}
            </>
          ) : (
            <>
              <div className="relative pb-8">
                <Markdown dropCap>{article.previewContent}</Markdown>
                {/* A soft edge that sits mostly below the text: every free line stays readable. */}
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-canvas to-transparent" />
              </div>
              {article.attachment && <StoryAttachment article={article} onLockedClick={toPaywall} />}

              <div ref={paywallRef} className="relative mt-2 rounded-2xl border border-line bg-surface shadow-[0_24px_60px_-30px_rgb(11_22_48/0.45)] overflow-hidden">
                <div className="grid sm:grid-cols-[1fr_200px]">
                  <div className="p-6 sm:p-8">
                    <div className="eyebrow text-brass-ink">Continue reading</div>
                    <h2 className="mt-3 text-[26px] sm:text-[30px] leading-tight font-normal">Unlock the full story</h2>
                    <p className="mt-2 text-[15px] leading-relaxed text-ink-2">Pay once and keep it in your library. No subscription.</p>

                    {user && article.lockedReason !== 'insufficient_credits' && (
                      <div className="mt-5 flex items-center justify-between gap-3 rounded-lg bg-surface-2/70 px-4 py-3 text-[13.5px]">
                        <span className="text-ink-2">Your balance</span>
                        <span className="font-mono tabular-nums text-ink">
                          {balance} <ArrowRight className="inline w-3.5 h-3.5 mx-1 text-ink-3" /> <strong>{balance - article.creditCost}</strong> credits
                        </span>
                      </div>
                    )}
                    {user && article.lockedReason === 'insufficient_credits' && (
                      <div className="mt-5 rounded-lg bg-caution-soft px-4 py-3 text-[13.5px] text-ink">
                        You have <strong className="font-mono">{balance}</strong> credits. Top up at least <strong className="font-mono">{article.shortfallCredits}</strong> more to unlock
                        this story.
                      </div>
                    )}

                    <div className="mt-6 flex flex-wrap gap-2.5">
                      {!user ? (
                        <>
                          <Button size="lg" onClick={() => openAuth('register', 'reader')}>
                            Create a free account
                          </Button>
                          <Button size="lg" variant="secondary" onClick={() => openAuth('login')}>
                            Sign in to unlock
                          </Button>
                        </>
                      ) : article.lockedReason === 'insufficient_credits' ? (
                        <Button size="lg" variant="gold" onClick={openBuyCredits}>
                          Buy credits
                        </Button>
                      ) : (
                        <Button size="lg" variant="gold" onClick={unlock} loading={unlocking}>
                          <Lock className="w-4 h-4" />
                          Unlock for {article.creditCost} credits
                        </Button>
                      )}
                    </div>

                    <ul className="mt-7 grid gap-2 text-[13.5px] text-ink-2">
                      <li className="flex gap-2.5">
                        <Check className="w-4 h-4 mt-0.5 text-positive shrink-0" strokeWidth={2.5} /> {naira(article.nairaEquivalent * CREATOR_REVENUE_SHARE)} of this goes to {article.authorName}
                      </li>
                      <li className="flex gap-2.5">
                        <Check className="w-4 h-4 mt-0.5 text-positive shrink-0" strokeWidth={2.5} /> Read on any device, as often as you like
                      </li>
                      {settings && (
                        <li className="flex gap-2.5">
                          <Check className="w-4 h-4 mt-0.5 text-positive shrink-0" strokeWidth={2.5} /> Something wrong? Ask for a refund within {settings.refundRequestWindowDays} days
                        </li>
                      )}
                    </ul>
                  </div>

                  {/* Ticket stub */}
                  <div className="relative hidden sm:flex flex-col justify-between bg-midnight text-paper p-6 border-l-2 border-dashed border-white/20">
                    <span className="absolute -left-[11px] -top-[11px] w-5 h-5 rounded-full bg-canvas border border-line" aria-hidden="true" />
                    <span className="absolute -left-[11px] -bottom-[11px] w-5 h-5 rounded-full bg-canvas border border-line" aria-hidden="true" />
                    <div className="eyebrow !text-[10px] text-gold-light/80">Admit one reader</div>
                    <div>
                      <div className="font-serif text-[64px] leading-none text-gold">{article.creditCost}</div>
                      <div className="mt-1 text-[13px] text-mist">credits · {naira(article.nairaEquivalent)}</div>
                    </div>
                    <div className="font-mono text-[10px] leading-relaxed tracking-[0.12em] text-mist/70">
                      {theme.short.toUpperCase()}
                      <br />1 CR = {naira(value)}
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}

          {article.tags.length > 0 && (
            <ul className="mt-10 flex flex-wrap gap-2" aria-label="Tags">
              {article.tags.map((t) => (
                <li key={t}>
                  <Link to={`/?tag=${encodeURIComponent(t)}`} className="inline-block rounded-full border border-line px-3 py-1 text-[13px] text-ink-2 hover:border-line-2 hover:text-ink">
                    {coverageLabel(t) ?? `#${t}`}
                  </Link>
                </li>
              ))}
            </ul>
          )}

          {article.status === 'published' && <RatingWidget article={article} onRated={(rating) => setArticle({ ...article, rating })} />}

          {article.access === 'unlocked' && <RefundRequestBox article={article} onSent={load} />}

          {article.status === 'published' && (
            <div className="mt-6 flex justify-end">
              <ReportLink target={{ type: 'article', id: article.id, title: article.title }} />
            </div>
          )}

          <SponsoredSlot placement="article_page" category={article.category} articleId={article.id} variant="wide" className="mt-10" />

          <AuthorCard article={article} onFollow={(f) => setArticle({ ...article, author: { ...article.author, following: f, followers: article.author.followers + (f ? 1 : -1) } })} />
          <Comments article={article} canComment={canRead} />
        </div>
      </article>

      <Related article={article} />

      {/* Phone unlock bar */}
      {!canRead && !paywallVisible && (
        <div className="sm:hidden fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 backdrop-blur-md px-4 py-3 flex items-center justify-between gap-3 animate-fade-up">
          <div>
            <div className="font-mono text-[15px] font-semibold text-ink">{article.creditCost} credits</div>
            <div className="text-xs text-ink-3">{naira(article.nairaEquivalent)} · keep forever</div>
          </div>
          <Button
            variant="gold"
            onClick={() => (!user ? openAuth('register', 'reader') : article.lockedReason === 'insufficient_credits' ? openBuyCredits() : unlock())}
            loading={unlocking}
          >
            {!user ? 'Start reading' : article.lockedReason === 'insufficient_credits' ? 'Buy credits' : 'Unlock'}
          </Button>
        </div>
      )}
    </>
  );
}

function ReadingProgress({ target }: { target: React.RefObject<HTMLDivElement | null> }) {
  const [p, setP] = useState(0);
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const el = target.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const total = rect.height - window.innerHeight * 0.6;
      setP(total > 0 ? Math.min(1, Math.max(0, -rect.top / total)) : 0);
    };
    const onScroll = () => (frame ||= requestAnimationFrame(update));
    window.addEventListener('scroll', onScroll, { passive: true });
    update();
    return () => {
      window.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
    };
  }, [target]);
  return (
    <div className="fixed left-0 right-0 top-16 z-30 h-[3px] pointer-events-none" aria-hidden="true">
      <div className="h-full bg-brass origin-left transition-transform duration-100" style={{ transform: `scaleX(${p})` }} />
    </div>
  );
}

function AuthorCard({ article, onFollow }: { article: ArticleDetail; onFollow: (following: boolean) => void }) {
  return (
    <aside className="mt-14 flex flex-wrap items-center gap-4 rounded-xl border border-line bg-surface p-5">
      <Avatar name={article.authorName} size={52} />
      <div className="min-w-0 flex-1">
        <div className="eyebrow text-ink-3">Written by</div>
        <div className="mt-1 font-serif text-[21px] leading-tight text-ink">
          {article.authorName}
          {article.authorVerified && <VerifiedBadge size="md" className="ml-1.5" />}
        </div>
        <div className="mt-0.5 text-[13px] text-ink-3">
          {article.author.followers.toLocaleString('en-NG')} {article.author.followers === 1 ? 'follower' : 'followers'}
        </div>
      </div>
      <div className="flex items-center gap-2">
        <FollowButton creatorId={article.authorId} following={article.author.following} onChange={onFollow} />
        <Link to={`/authors/${article.authorId}`} className={buttonClass('secondary', 'sm')}>
          More stories
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>
    </aside>
  );
}

/**
 * Counts an open when the story loads, and a qualified read once the reader has
 * spent 30 seconds on the page and scrolled through half the text. Each counts
 * once a day per reader on the server.
 */
function useReadTracking(article: ArticleDetail | null, bodyRef: React.RefObject<HTMLDivElement | null>) {
  const id = article?.id;
  const published = article?.status === 'published';
  const readable = article ? article.access !== 'locked' : false;
  useEffect(() => {
    if (!id || !published) return;
    api.track({ kind: 'open', articleId: id });
    if (!readable) return;
    let timeOk = false;
    let scrollOk = false;
    let sent = false;
    const check = () => {
      if (sent || !timeOk || !scrollOk) return;
      sent = true;
      api.track({ kind: 'qualified_read', articleId: id });
    };
    const timer = setTimeout(() => {
      timeOk = true;
      check();
    }, 30_000);
    const onScroll = () => {
      const el = bodyRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (window.innerHeight - rect.top >= rect.height * 0.5) {
        scrollOk = true;
        check();
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => {
      clearTimeout(timer);
      window.removeEventListener('scroll', onScroll);
    };
  }, [id, published, readable, bodyRef]);
}

const REFUND_LABEL: Record<string, string> = { open: 'Under review', approved: 'Approved, credits returned', rejected: 'Declined' };

function RefundRequestBox({ article, onSent }: { article: ArticleDetail; onSent: () => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);

  if (article.refundRequest) {
    return (
      <div className="mt-10 flex flex-wrap items-center gap-2 text-sm text-ink-2">
        Refund request:{' '}
        <Badge tone={statusTone(article.refundRequest.status)} dot>
          {REFUND_LABEL[article.refundRequest.status] ?? article.refundRequest.status}
        </Badge>
        <span className="text-xs text-ink-3">sent {timeAgo(article.refundRequest.createdAt)}</span>
      </div>
    );
  }
  if (!article.canRequestRefund) return null;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.requestRefund(article.id, reason);
      setSent(r.message);
      onSent();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-10">
      {sent ? (
        <Alert tone="success">{sent}</Alert>
      ) : !open ? (
        <button type="button" onClick={() => setOpen(true)} className="text-[13px] text-ink-3 hover:text-ink underline underline-offset-2 cursor-pointer">
          Problem with this story? Ask for your credits back
        </button>
      ) : (
        <div className="rounded-xl border border-line bg-surface p-5 space-y-3">
          <div className="text-[15px] font-semibold text-ink">What went wrong?</div>
          <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: the full text didn’t load, or the story is not what the preview described." />
          {error && <Alert tone="error">{error}</Alert>}
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={submit} loading={busy} disabled={reason.trim().length < 10}>
              Send to the MMS PLUS team
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
          <p className="text-xs text-ink-3">An editor reviews every request and emails you the outcome.</p>
        </div>
      )}
    </div>
  );
}

function Comments({ article, canComment }: { article: ArticleDetail; canComment: boolean }) {
  const { user, openAuth } = useSession();
  const [comments, setComments] = useState<ArticleComment[] | null>(null);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .comments(article.id)
      .then((r) => setComments(r.comments))
      .catch(() => setComments([]));
  }, [article.id, user?.id]);

  const post = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.addComment(article.id, body);
      setComments([...(comments ?? []), r.comment]);
      setBody('');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    await api.deleteComment(id).catch(() => undefined);
    setComments((c) => c?.filter((x) => x.id !== id) ?? null);
  };

  return (
    <section className="mt-14" aria-labelledby="discussion">
      <div className="flex items-end justify-between border-b-2 border-ink pb-2.5">
        <h2 id="discussion" className="text-[24px] font-medium">
          Discussion
        </h2>
        <span className="text-sm text-ink-3 tabular-nums">{comments?.length ? `${comments.length} ${comments.length === 1 ? 'comment' : 'comments'}` : ''}</span>
      </div>

      {canComment && user ? (
        <div className="mt-6 flex gap-3">
          <Avatar name={user.name} size={36} />
          <div className="flex-1 space-y-2.5">
            <Textarea rows={3} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Add a correction, a question or your view…" maxLength={2000} />
            {error && <Alert tone="error">{error}</Alert>}
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-ink-4 tabular-nums">{body.length}/2000</span>
              <Button size="sm" onClick={post} loading={busy} disabled={body.trim().length < 2}>
                Post comment
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <p className="mt-5 text-sm text-ink-3">
          Readers who unlock this story can join the discussion.
          {!user && (
            <>
              {' '}
              <button type="button" onClick={() => openAuth('login')} className="font-medium text-ink underline underline-offset-2 cursor-pointer">
                Sign in
              </button>
            </>
          )}
        </p>
      )}

      <ul className="mt-6 divide-y divide-line">
        {comments === null ? (
          <li className="py-4 space-y-2">
            <Skeleton className="h-3 w-40" />
            <Skeleton className="h-4 w-full" />
          </li>
        ) : comments.length === 0 ? (
          <li className="py-4 text-sm text-ink-3">No comments yet. Be the first to add context.</li>
        ) : (
          comments.map((c) => (
            <li key={c.id} className="py-5 flex gap-3">
              <Avatar name={c.userName} size={34} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex flex-wrap items-center gap-2 text-[13px]">
                    <strong className="font-semibold text-ink">{c.userName}</strong>
                    {c.userId === article.authorId && <Badge tone="gold">Author</Badge>}
                    <span className="text-ink-3">{timeAgo(c.createdAt)}</span>
                  </span>
                  {c.isOwn && (
                    <button type="button" onClick={() => remove(c.id)} aria-label="Delete comment" className="p-1.5 rounded text-ink-4 hover:text-negative cursor-pointer">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <p className="mt-1.5 text-[15px] leading-relaxed whitespace-pre-line text-ink">{c.body}</p>
              </div>
            </li>
          ))
        )}
      </ul>
    </section>
  );
}

function Related({ article }: { article: ArticleDetail }) {
  const [items, setItems] = useState<ArticleSummary[] | null>(null);
  useEffect(() => {
    api
      .articles({ category: article.category, limit: 4, offset: 0 })
      .then((r) => setItems(r.articles.filter((a) => a.id !== article.id).slice(0, 3)))
      .catch(() => setItems([]));
  }, [article.id, article.category]);
  if (!items?.length) return null;
  const theme = getCategoryTheme(article.category);
  return (
    <section aria-labelledby="related" className="border-t border-line bg-surface mt-10 -mb-16">
      <div className="max-w-page mx-auto px-5 sm:px-8 py-14">
        <div className="flex items-end justify-between gap-4 border-b-2 border-ink pb-2.5 mb-8">
          <h2 id="related" className="text-[24px] font-medium">
            More in <CategoryLabel category={article.category} className="!text-[13px] ml-1 align-middle" />
          </h2>
          <Link to={`/?category=${encodeURIComponent(article.category)}`} className="text-sm font-medium text-ink-2 hover:text-ink inline-flex items-center gap-1">
            All {theme.short.toLowerCase()} <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-12">
          {items.map((a) => (
            <ArticleCard key={a.id} article={a} />
          ))}
        </div>
      </div>
    </section>
  );
}
