import { Fragment, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ArrowRight, BookOpenCheck, Coins, Gift, Hash, Landmark, PenTool, RotateCcw, Search, Users, X } from 'lucide-react';
import { ArticleCard } from '../components/ArticleCard.tsx';
import { SponsoredSlot } from '../components/story/Engagement.tsx';
import { HeroFrontPage } from '../components/art/HeroFrontPage.tsx';
import { CoverArt } from '../components/art/CoverArt.tsx';
import { SpotPayout, SpotTopUp, SpotUnlock } from '../components/art/Spots.tsx';
import { Alert, Button, buttonClass, EmptyState, errorMessage, Skeleton } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { getCategoryTheme } from '../lib/categoryTheme.ts';
import { COVERAGE_AREAS, coverageLabel } from '../lib/coverage.ts';
import { greeting, longDate, naira } from '../lib/format.ts';
import { useDocumentTitle } from '../lib/useDocumentTitle.ts';
import { isPublisherRole, useSession } from '../lib/session.tsx';
import { CREATOR_REVENUE_SHARE, CREATOR_SHARE_PCT, PLATFORM_REVENUE_SHARE } from '../lib/walletEngine.ts';
import { ARTICLE_CATEGORIES, CONTENT_TYPES, type ArticleCategory, type ArticleSummary, type ContentType } from '../types/mms.ts';

const PAGE_SIZE = 12;

export function CatalogPage() {
  const { user, wallet, pendingInvite, openAuth, openBuyCredits, settings, loading } = useSession();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const category = (params.get('category') ?? '') as ArticleCategory | '';
  const type = (CONTENT_TYPES.some((t) => t.id === params.get('type')) ? params.get('type') : '') as ContentType | '';
  const tag = params.get('tag') ?? '';
  const free = params.get('free') === '1';
  const following = params.get('following') === '1';
  const filters = { q, category, type: type || undefined, tag: tag || undefined, free: free ? (1 as const) : undefined, following: following ? (1 as const) : undefined };
  const filterKey = JSON.stringify(filters);
  useDocumentTitle(category ? getCategoryTheme(category).short : tag ? `#${tag}` : type ? CONTENT_TYPES.find((t) => t.id === type)!.plural : q ? `Search: ${q}` : null);
  const [draft, setDraft] = useState(q);
  const [articles, setArticles] = useState<ArticleSummary[] | null>(null);
  const [total, setTotal] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  useEffect(() => setDraft(q), [q]);

  useEffect(() => {
    const id = ++requestId.current;
    setArticles(null);
    setError(null);
    api
      .articles({ ...filters, limit: PAGE_SIZE, offset: 0 })
      .then((r) => {
        if (id !== requestId.current) return;
        setArticles(r.articles);
        setTotal(r.total);
      })
      .catch((err) => id === requestId.current && setError(errorMessage(err)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterKey, user?.id]);

  // Search as you type, with a short pause.
  useEffect(() => {
    if (draft === q) return;
    const t = setTimeout(() => update({ q: draft.trim() }), 350);
    return () => clearTimeout(t);
  }, [draft]);

  const update = (next: { q?: string; category?: string; type?: string; tag?: string; free?: string; following?: string }) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) (v ? p.set(k, v) : p.delete(k));
    setParams(p, { replace: true });
  };

  const loadMore = async () => {
    if (!articles) return;
    setLoadingMore(true);
    try {
      const r = await api.articles({ ...filters, limit: PAGE_SIZE, offset: articles.length });
      setArticles([...articles, ...r.articles]);
      setTotal(r.total);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoadingMore(false);
    }
  };

  const browsing = !q && !category && !type && !tag && !free && !following;
  const placement = type === 'video' ? 'video_discovery' : category ? 'category_feed' : 'home_feed';
  const lead = browsing && articles?.length ? (articles.find((a) => a.isFeatured) ?? articles[0]) : null;
  const rest = (articles ?? []).filter((a) => a !== lead);
  const minCredits = settings ? Math.min(...Object.values(settings.categoryCredits)) : null;
  const creditValue = settings?.creditValueNaira ?? 10;

  return (
    <>
      {browsing && !loading && !user && <Hero />}
      {browsing && !loading && !user && <FactStrip minCredits={minCredits} creditValue={creditValue} />}
      {browsing && user && <Greeting />}
      {!browsing && (
        <ResultsHeader q={q} category={category} type={type} tag={tag} free={free} following={following} total={articles ? total : null} onClear={() => setParams(new URLSearchParams(), { replace: true })} />
      )}

      <div className="max-w-page mx-auto px-5 sm:px-8">
        {!user && pendingInvite && (
          <Alert tone="success" className="mt-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>
                <Gift className="inline w-4 h-4 mr-1.5 -mt-0.5" />
                <strong>{pendingInvite.referrerName}</strong> invited you. Create an account and get {pendingInvite.referredWelcomeCredits} welcome credits.
              </span>
              <Button size="sm" onClick={() => openAuth('register', 'reader')}>
                Claim your credits
              </Button>
            </div>
          </Alert>
        )}
        {user && wallet?.isExhausted && !isPublisherRole(user.role) && (
          <Alert tone="info" className="mt-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>Your wallet has 0 credits. Top up to unlock full stories. Every story’s preview is free.</span>
              <Button size="sm" variant="gold" onClick={openBuyCredits}>
                Buy credits
              </Button>
            </div>
          </Alert>
        )}

        {/* Lead story */}
        {browsing && (
          <section aria-labelledby="front-page" className="pt-12 sm:pt-14">
            <div className="flex items-end justify-between gap-4 border-b-2 border-ink pb-3 mb-8">
              <h2 id="front-page" className="text-[26px] sm:text-[30px] font-medium leading-none">
                Front page
              </h2>
              <span className="eyebrow text-ink-3 hidden sm:block">{longDate()}</span>
            </div>
            {!articles ? (
              <div className="grid md:grid-cols-12 gap-8">
                <Skeleton className="md:col-span-7 aspect-[16/10]" />
                <div className="md:col-span-5 space-y-4 pt-4">
                  <Skeleton className="h-3 w-32" />
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-4/5" />
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-4 w-2/3" />
                </div>
              </div>
            ) : lead ? (
              <ArticleCard article={lead} variant="lead" />
            ) : null}
          </section>
        )}

        {/* Filters and grid */}
        <section id="stories" aria-label="Stories" className={`scroll-mt-16 ${browsing ? 'pt-16' : 'pt-2'}`}>
          <div className="sticky top-16 z-20 -mx-5 sm:-mx-8 px-5 sm:px-8 py-3 bg-canvas/90 backdrop-blur-md">
            <div className="flex flex-col md:flex-row md:items-center gap-3">
              <label className="relative md:w-72 shrink-0">
                <span className="sr-only">Search stories</span>
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-4" />
                <input
                  type="search"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="Search stories or writers"
                  className="w-full h-10 rounded-md border border-line-2 bg-surface pl-9 pr-9 text-sm text-ink placeholder:text-ink-4 focus:outline-none focus:border-ink-2 focus:ring-4 focus:ring-ink/8 dark:focus:border-brass"
                />
                {draft && (
                  <button type="button" aria-label="Clear search" onClick={() => setDraft('')} className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded text-ink-3 hover:text-ink cursor-pointer">
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </label>
              <div className="flex gap-1.5 overflow-x-auto [scrollbar-width:none] -mx-1 px-1" role="group" aria-label="Filter by section">
                <Chip active={!category} onClick={() => update({ category: '' })}>
                  All stories
                </Chip>
                {ARTICLE_CATEGORIES.map((c) => (
                  <Chip key={c} active={category === c} onClick={() => update({ category: c })} dot={getCategoryTheme(c).dot}>
                    {getCategoryTheme(c).short}
                  </Chip>
                ))}
              </div>
            </div>
            <div className="mt-2.5 flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] -mx-1 px-1" role="group" aria-label="Filter by format and access">
              <span className="text-[12px] text-ink-4 pr-1 shrink-0">Format</span>
              {CONTENT_TYPES.map((t) => (
                <Chip key={t.id} small active={type === t.id} onClick={() => update({ type: type === t.id ? '' : t.id })}>
                  {t.plural}
                </Chip>
              ))}
              <span className="mx-1.5 h-5 w-px bg-line shrink-0" aria-hidden="true" />
              <Chip small active={free} onClick={() => update({ free: free ? '' : '1' })}>
                <Gift className="w-3.5 h-3.5" /> Free to read
              </Chip>
              {user && (
                <Chip small active={following} onClick={() => update({ following: following ? '' : '1' })}>
                  <Users className="w-3.5 h-3.5" /> Writers I follow
                </Chip>
              )}
              {tag && (
                <Chip small active onClick={() => update({ tag: '' })}>
                  {coverageLabel(tag) ? null : <Hash className="w-3.5 h-3.5" />}
                  {coverageLabel(tag) ?? tag}
                  <X className="w-3.5 h-3.5" aria-label="Remove tag filter" />
                </Chip>
              )}
            </div>
          </div>

          {error && <Alert tone="error" className="mt-6">{error}</Alert>}

          <div className="pt-8">
            {!articles ? (
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-12">
                {Array.from({ length: 6 }, (_, i) => (
                  <div key={i}>
                    <Skeleton className="aspect-[16/10]" />
                    <Skeleton className="h-3 w-24 mt-5" />
                    <Skeleton className="h-6 w-full mt-3" />
                    <Skeleton className="h-6 w-3/4 mt-2" />
                  </div>
                ))}
              </div>
            ) : articles.length === 0 && browsing ? (
              <EmptyState
                title="The first stories are on their way"
                action={
                  !user || user.role === 'reader' ? (
                    <Button variant="secondary" onClick={() => openAuth('register', 'creator')}>
                      Apply to write
                    </Button>
                  ) : undefined
                }
              >
                Editors review every story before it goes live. Check back soon, or write for MMS PLUS and be among the first published.
              </EmptyState>
            ) : articles.length === 0 ? (
              <EmptyState
                title={q ? `Nothing found for “${q}”` : following ? 'Nothing new from writers you follow' : 'No stories here yet'}
                action={
                  <Button variant="secondary" onClick={() => setParams(new URLSearchParams(), { replace: true })}>
                    See all stories
                  </Button>
                }
              >
                {following
                  ? 'Follow writers from their stories or profile pages to see their work here.'
                  : tag && coverageLabel(tag) && !q
                    ? `Nothing in ${coverageLabel(tag)} yet. Writers file a story here by picking the sector when they publish.`
                    : 'Try another word, a name or a company, or browse a different section.'}
              </EmptyState>
            ) : (
              <>
                {browsing && rest.length > 0 && <h2 className="sr-only">Latest stories</h2>}
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-12">
                  {rest.map((a, i) => (
                    <Fragment key={a.id}>
                      <ArticleCard article={a} />
                      {/* One labelled slot in the feed, after the first row. */}
                      {i === Math.min(2, rest.length - 1) && <SponsoredSlot placement={placement} category={category || undefined} tag={tag || undefined} />}
                    </Fragment>
                  ))}
                </div>
                {articles.length < total && (
                  <div className="mt-14 flex justify-center">
                    <Button variant="secondary" size="lg" onClick={loadMore} loading={loadingMore}>
                      Load more stories
                      <span className="text-ink-3 font-normal tabular-nums">
                        ({articles.length} of {total})
                      </span>
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>
        </section>

        {browsing && <Sections />}
      </div>

      {browsing && !loading && !user && <HowItWorks />}
      {browsing && !loading && !user && <WritersBand />}
    </>
  );
}

function Chip({ active, onClick, children, dot, small = false }: { active: boolean; onClick: () => void; children: React.ReactNode; dot?: string; small?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex items-center gap-1.5 ${small ? 'h-8 px-3 text-[12.5px]' : 'h-9 px-3.5 text-[13px] gap-2'} rounded-full font-medium whitespace-nowrap border transition-colors cursor-pointer ${
        active ? 'bg-ink text-canvas border-ink' : 'bg-surface text-ink-2 border-line-2 hover:border-ink-4 hover:text-ink'
      }`}
    >
      {dot && <span className={`w-1.5 h-1.5 rounded-full ${active ? 'bg-current' : dot}`} aria-hidden="true" />}
      {children}
    </button>
  );
}

function Hero() {
  const { startCreating, settings } = useSession();
  // The lead story in the illustration is a special report, priced as the admin set it.
  const storyCredits = settings?.categoryCredits['Special reports'] ?? 20;
  const writerShare = Math.round(storyCredits * (settings?.creditValueNaira ?? 10) * CREATOR_REVENUE_SHARE);
  return (
    <section className="grain relative overflow-hidden border-b border-line bg-[linear-gradient(180deg,#ffffff_0%,#fbf9f4_55%,var(--color-canvas)_100%)] text-ink dark:border-transparent dark:bg-none dark:bg-midnight dark:text-paper">
      <div
        className="absolute inset-0 bg-chart-grid-ink dark:bg-chart-grid opacity-70 dark:opacity-60 [mask-image:radial-gradient(ellipse_at_70%_40%,black,transparent_75%)] dark:[mask-image:linear-gradient(to_bottom,black,transparent)]"
        aria-hidden="true"
      />
      <div className="relative max-w-page mx-auto px-5 sm:px-8 pt-14 pb-16 lg:pt-20 lg:pb-24 grid lg:grid-cols-12 gap-12 lg:gap-10 items-center">
        <div className="lg:col-span-5 animate-fade-up">
          <div className="eyebrow text-brass-ink dark:text-gold-light">Welcome to MMS Plus</div>
          <p className="mt-3 font-mono text-[12px] sm:text-[13px] font-semibold uppercase tracking-[0.18em] text-ink-3 dark:text-mist">News. Intelligence. Research.</p>
          <h1 className="mt-5 text-[44px] sm:text-[58px] lg:text-[64px] leading-[0.98] font-normal tracking-[-0.025em] text-balance text-ink dark:text-paper">
            Your voice has value. <em className="text-brass-ink dark:text-gold-light">Get paid for it.</em>
          </h1>
          <p className="mt-6 text-[17px] sm:text-[18px] leading-relaxed text-ink-2 dark:text-mist max-w-[34rem] text-pretty">
            MMS Plus is an AI-powered digital publishing and media platform built for writers, creators, storytellers, journalists and media professionals.
          </p>
          <p className="mt-4 text-[16px] sm:text-[17px] leading-relaxed text-ink-2 dark:text-mist max-w-[34rem] text-pretty">
            Publish your articles, news reports, research, stories and creative work. Build a loyal audience, grow your influence and earn from your valuable
            content.
          </p>
          <p className="mt-4 text-[16px] sm:text-[17px] leading-relaxed text-ink-2 dark:text-mist max-w-[34rem] text-pretty">
            For readers, MMS Plus is a destination to discover compelling stories, trusted journalism, valuable research and fresh perspectives while
            supporting the people behind the content.
          </p>
          <div className="mt-9 text-[12px] font-semibold uppercase tracking-[0.14em] text-ink-3 dark:text-mist/80">Create and Monetize</div>
          <div className="mt-3 flex flex-wrap gap-3">
            <Button variant="gold" size="lg" onClick={() => startCreating()}>
              Start Creating
              <ArrowRight className="w-4 h-4" />
            </Button>
            <Link to="/#stories" className={buttonClass('secondary', 'lg', 'dark:bg-transparent dark:text-paper dark:border-white/25 dark:hover:bg-white/10')}>
              Explore Stories
            </Link>
          </div>
        </div>
        {/* On wide screens the art grows into the page's outer margin, so it can be larger without squeezing the text. */}
        <div className="lg:col-span-7 lg:-mr-[min(96px,calc(max(0px,(100vw_-_1240px)/2)_+_16px))] animate-fade-up [animation-delay:120ms]">
          <div className="relative">
            <div className="absolute -inset-6 bg-[radial-gradient(closest-side,rgb(212_175_55/0.12),transparent)] dark:bg-[radial-gradient(closest-side,rgb(212_175_55/0.14),transparent)]" aria-hidden="true" />
            <HeroFrontPage
              storyCredits={storyCredits}
              writerShareNaira={writerShare}
              payoutDay={settings?.withdrawalDay ?? 'Thursday'}
              className="relative w-full h-auto drop-shadow-[0_24px_48px_rgb(11_25_51/0.12)] dark:drop-shadow-[0_30px_60px_rgb(0_0_0/0.45)]"
            />
          </div>
        </div>
      </div>
    </section>
  );
}

function FactStrip({ minCredits, creditValue }: { minCredits: number | null; creditValue: number }) {
  const facts = [
    { icon: BookOpenCheck, title: 'Free preview on every story', body: 'Read the first three paragraphs before you spend a credit.' },
    { icon: Coins, title: minCredits ? `From ${naira(minCredits * creditValue)} a story` : 'Pay per story', body: 'Prepaid credits. No subscription, no auto-renewal.' },
    { icon: Landmark, title: 'Card, transfer or USSD', body: 'Top up in naira, secured by Paystack.' },
    { icon: RotateCcw, title: 'Not what you expected?', body: 'Ask for your credits back and an editor will review it.' },
  ];
  return (
    <div className="border-b border-line bg-surface">
      <div className="max-w-page mx-auto px-5 sm:px-8 grid sm:grid-cols-2 lg:grid-cols-4">
        {facts.map((f, i) => (
          <div key={f.title} className={`flex gap-3.5 py-6 lg:px-6 ${i > 0 ? 'lg:border-l border-line' : 'lg:pl-0'} ${i > 0 ? 'border-t sm:border-t-0' : ''} ${i === 2 ? 'sm:border-t lg:border-t-0' : ''} ${i === 3 ? 'sm:border-t lg:border-t-0' : ''} border-line`}>
            <f.icon className="w-5 h-5 text-brass-ink shrink-0 mt-0.5" strokeWidth={1.75} />
            <div>
              <div className="text-[14.5px] font-semibold text-ink">{f.title}</div>
              <div className="mt-0.5 text-[13px] leading-relaxed text-ink-3">{f.body}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Greeting() {
  const { user, wallet, settings, openBuyCredits, startCreating } = useSession();
  if (!user) return null;
  const creator = isPublisherRole(user.role);
  const first = user.name.replace(/^(dr|mr|mrs|ms|engr|prof|capt)\.?\s+/i, '').split(/\s+/)[0];
  const value = settings?.creditValueNaira ?? 10;
  return (
    <section className="border-b border-line bg-surface">
      <div className="max-w-page mx-auto px-5 sm:px-8 py-8 sm:py-10 flex flex-wrap items-end justify-between gap-6">
        <div>
          <div className="eyebrow text-ink-3">{longDate()}</div>
          <h1 className="mt-3 text-[34px] sm:text-[44px] leading-[1.02] font-normal tracking-[-0.02em]">
            {greeting()}, <em className="text-brass-ink">{first}</em>.
          </h1>
          <p className="mt-2 text-[15px] text-ink-2">Here is what’s new on MMS PLUS.</p>
        </div>
        {creator ? (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-xl border border-line bg-canvas/60 pl-5 pr-3 py-3">
            <div>
              <div className="text-xs text-ink-3">Creator studio</div>
              <div className="mt-0.5 text-[15px] font-semibold text-ink">Write, publish and earn</div>
            </div>
            <div className="flex gap-2">
              <Link to="/studio" className={buttonClass('secondary', 'sm')}>
                Studio
              </Link>
              <Link to="/studio/articles/new" className={buttonClass('gold', 'sm')}>
                <PenTool className="w-3.5 h-3.5" /> Write a story
              </Link>
            </div>
          </div>
        ) : wallet && (
          <div>
          <div className="flex items-center gap-5 rounded-xl border border-line bg-canvas/60 pl-5 pr-3 py-3">
            <div>
              <div className="text-xs text-ink-3">Reading balance</div>
              <div className="mt-0.5 flex items-baseline gap-2">
                <span className="font-mono text-[22px] font-semibold tabular-nums text-ink">{wallet.totalCredits}</span>
                <span className="text-sm text-ink-3">credits{wallet.purchasedCredits > 0 ? ` · ${naira(wallet.monetaryEquivalentNaira)} paid` : ''}</span>
              </div>
            </div>
            <div className="flex gap-2">
              <Link to="/wallet" className={buttonClass('secondary', 'sm')}>
                Library
              </Link>
              <Button variant="gold" size="sm" onClick={openBuyCredits}>
                Top up
              </Button>
            </div>
          </div>
          <button
            type="button"
            onClick={() => startCreating()}
            className="mt-2.5 inline-flex items-center gap-1.5 text-[13.5px] font-medium text-brass-ink hover:text-ink cursor-pointer"
          >
            <PenTool className="w-3.5 h-3.5" /> Want to write? Start creating <ArrowRight className="w-3.5 h-3.5" />
          </button>
          </div>
        )}
      </div>
    </section>
  );
}

function ResultsHeader({
  q,
  category,
  type,
  tag,
  free,
  following,
  total,
  onClear,
}: {
  q: string;
  category: ArticleCategory | '';
  type: ContentType | '';
  tag: string;
  free: boolean;
  following: boolean;
  total: number | null;
  onClear: () => void;
}) {
  const { settings } = useSession();
  const t = category ? getCategoryTheme(category) : null;
  const format = type ? CONTENT_TYPES.find((x) => x.id === type)! : null;
  const sector = tag ? coverageLabel(tag) : null;
  const eyebrow = category ? 'Section' : tag ? (sector ? 'Sector' : 'Topic') : following ? 'Following' : format ? 'Format' : free ? 'Free to read' : 'Search';
  const title = category ? t!.short : tag ? (sector ?? `#${tag}`) : following ? 'Writers you follow' : format ? format.plural : free ? 'Free stories' : `“${q}”`;
  const count = total === null ? 'Loading…' : `${total} ${total === 1 ? 'story' : 'stories'}${q ? ` match “${q}”` : ''}.`;
  return (
    <section className="border-b border-line bg-surface">
      <div className="max-w-page mx-auto px-5 sm:px-8 py-10 flex flex-wrap items-end justify-between gap-6">
        <div className="max-w-2xl">
          <div className={`eyebrow ${t ? t.text : 'text-ink-3'}`}>{eyebrow}</div>
          <h1 className="mt-3 text-[36px] sm:text-[46px] leading-[1.02] font-normal tracking-[-0.02em] text-balance">{title}</h1>
          <p className="mt-3 text-[15px] text-ink-2">
            {category && `${t!.blurb} `}
            {category && settings && `Stories here cost ${settings.categoryCredits[category]} credits (${naira(settings.categoryCredits[category] * settings.creditValueNaira)}). `}
            {free && !category && 'Open to everyone, no credits needed. '}
            {count}
          </p>
        </div>
        <button type="button" onClick={onClear} className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-2 hover:text-ink cursor-pointer">
          <X className="w-4 h-4" /> Clear and see all stories
        </button>
      </div>
    </section>
  );
}

function Sections() {
  const { settings } = useSession();
  return (
    <section aria-labelledby="sections" className="pt-24">
      <div className="flex items-end justify-between gap-4 border-b-2 border-ink pb-3 mb-8">
        <h2 id="sections" className="text-[26px] sm:text-[30px] font-medium leading-none">
          Sections
        </h2>
        <span className="eyebrow text-ink-3 hidden sm:block">Priced per story</span>
      </div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-5">
        {ARTICLE_CATEGORIES.map((c) => {
          const t = getCategoryTheme(c);
          const credits = settings?.categoryCredits[c];
          return (
            <Link key={c} to={`/?category=${encodeURIComponent(c)}`} className="group rounded-xl border border-line bg-surface overflow-hidden hover:border-line-2 hover:shadow-[0_12px_30px_-16px_rgb(11_22_48/0.35)] transition-all">
              <CoverArt seed={`section-${c}`} category={c} label={false} className="w-full aspect-[16/9] transition-transform duration-500 group-hover:scale-[1.04]" />
              <div className="p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-serif text-[19px] font-medium text-ink leading-tight">{t.short}</span>
                  <ArrowRight className="w-4 h-4 text-ink-4 group-hover:text-ink group-hover:translate-x-0.5 transition-all shrink-0" />
                </div>
                <p className="mt-1.5 text-[13px] leading-relaxed text-ink-3">{t.blurb}</p>
                {credits !== undefined && settings && (
                  <div className="mt-3 font-mono text-[11.5px] text-ink-2">
                    {credits} credits · {naira(credits * settings.creditValueNaira)}
                  </div>
                )}
              </div>
            </Link>
          );
        })}
      </div>
      <div className="mt-8 flex flex-wrap items-center gap-2">
        <span className="eyebrow text-ink-3 mr-1.5">Coverage</span>
        {COVERAGE_AREAS.map((a) => (
          <Link
            key={a.tag}
            to={`/?tag=${a.tag}`}
            className="rounded-full border border-line-2 bg-surface px-3 py-1.5 text-[13px] font-medium text-ink-2 hover:border-ink-4 hover:text-ink transition-colors"
          >
            {a.label}
          </Link>
        ))}
        <Link to="/about#coverage" className="ml-1 inline-flex items-center gap-1 text-[13px] font-medium text-brass-ink hover:text-ink">
          About our coverage <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>
    </section>
  );
}

function HowItWorks() {
  const { user, settings, openAuth, openBuyCredits } = useSession();
  const value = settings?.creditValueNaira ?? 10;
  const steps = [
    {
      n: '01',
      Art: SpotTopUp,
      title: 'Top up your wallet',
      body: `Buy a credit bundle by card, bank transfer or USSD. One credit is ${naira(value)}, and credits you buy never expire.`,
    },
    {
      n: '02',
      Art: SpotUnlock,
      title: 'Unlock the stories you need',
      body: 'Every story opens with a free preview. Unlock the full piece once and it stays in your library for good.',
    },
    {
      n: '03',
      Art: SpotPayout,
      title: 'The writer gets paid',
      body: `${CREATOR_SHARE_PCT}% of every read goes straight to the writer, paid out every ${settings?.withdrawalDay ?? 'Thursday'}. That keeps specialist reporting alive.`,
    },
  ];
  return (
    <section id="how-it-works" aria-labelledby="how-title" className="scroll-mt-20 mt-24 border-y border-line bg-surface">
      <div className="max-w-page mx-auto px-5 sm:px-8 py-20">
        <div className="grid lg:grid-cols-12 gap-10">
          <div className="lg:col-span-4">
            <div className="eyebrow text-brass-ink">How pay-per-read works</div>
            <h2 id="how-title" className="mt-4 text-[34px] sm:text-[40px] leading-[1.05] font-normal tracking-[-0.02em] text-balance">
              Pay for the story, <em>not</em> the subscription.
            </h2>
            <p className="mt-4 text-[15px] leading-relaxed text-ink-2">
              Most premium journalism and industry research sits behind expensive annual plans. MMS PLUS lets you pay a few hundred naira for exactly the story you
              need.
            </p>
            <div className="mt-7">
              {user && isPublisherRole(user.role) ? (
                <Link to="/studio" className={buttonClass('secondary')}>
                  Open your studio
                </Link>
              ) : user ? (
                <Button variant="gold" onClick={openBuyCredits}>
                  Top up credits
                </Button>
              ) : (
                <Button onClick={() => openAuth('register', 'reader')}>Create a free account</Button>
              )}
            </div>
            {settings && (
              <p className="mt-6 text-[13px] leading-relaxed text-ink-3">
                Something wrong with a story you unlocked? Ask for a refund within {settings.refundRequestWindowDays} days and an editor will review it.
              </p>
            )}
          </div>
          <ol className="lg:col-span-8 grid sm:grid-cols-3 gap-px bg-line border border-line rounded-xl overflow-hidden">
            {steps.map((s) => (
              <li key={s.n} className="bg-surface p-6 flex flex-col">
                <s.Art className="w-28 h-auto text-ink-2" />
                <div className="mt-6 font-mono text-[12px] text-brass-ink">{s.n}</div>
                <h3 className="mt-1.5 text-[21px] font-medium leading-snug">{s.title}</h3>
                <p className="mt-2 text-[14px] leading-relaxed text-ink-2">{s.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

function WritersBand() {
  const { startCreating, settings } = useSession();
  const exampleCredits = settings?.categoryCredits['Research/business intelligence'] ?? 20;
  const gross = exampleCredits * (settings?.creditValueNaira ?? 10);
  return (
    <section id="write" className="scroll-mt-16 grain relative overflow-hidden bg-midnight text-paper -mb-16">
      <div className="absolute inset-0 bg-chart-grid opacity-50 [mask-image:radial-gradient(ellipse_at_right,black,transparent_70%)]" aria-hidden="true" />
      <div className="relative max-w-page mx-auto px-5 sm:px-8 py-20 grid lg:grid-cols-12 gap-10 items-center">
        <div className="lg:col-span-7">
          <div className="eyebrow text-gold-light">For writers and journalists</div>
          <h2 className="mt-4 text-[34px] sm:text-[44px] leading-[1.04] font-normal tracking-[-0.02em] text-balance">
            Your stories. Your voice. <em className="text-gold-light">Your earnings.</em>
          </h2>
          <p className="mt-5 text-[16px] leading-relaxed text-mist max-w-xl">
            Stop giving your valuable stories, news reports and intellectual work away for free.
          </p>
          <p className="mt-3 text-[16px] leading-relaxed text-paper max-w-xl font-medium">Publish your work. Build your audience. Get rewarded.</p>
          <ul className="mt-7 grid sm:grid-cols-2 gap-x-8 gap-y-3 text-[14.5px] text-paper/90 max-w-xl">
            {[
              'Monetize your intellectual content directly',
              `Keep ${CREATOR_SHARE_PCT}% of every paid read`,
              'Real-time earnings dashboard',
              'Analytics and readership tracking',
              'You keep your intellectual property',
              `Payouts every ${settings?.withdrawalDay ?? 'Thursday'} to any Nigerian bank`,
            ].map((item) => (
              <li key={item} className="flex gap-2.5">
                <span className="text-gold">—</span> {item}
              </li>
            ))}
          </ul>
          <div className="mt-9">
            <Button variant="gold" size="lg" onClick={() => startCreating()}>
              Start creating
              <ArrowRight className="w-4 h-4" />
            </Button>
          </div>
          <p className="mt-8 font-serif text-[19px] italic text-gold-light">Welcome to MMS Plus — where quality content meets opportunity.</p>
        </div>
        <div className="lg:col-span-5">
          <div className="relative rounded-2xl border border-white/12 bg-white/[0.03] p-8">
            <div className="font-serif text-[120px] sm:text-[150px] leading-[0.8] text-gold tracking-[-0.04em]">{CREATOR_SHARE_PCT}%</div>
            <div className="mt-6 grid grid-cols-[1fr_auto] gap-y-2.5 text-[14px] text-mist">
              <span>A reader unlocks a {exampleCredits}-credit story</span>
              <span className="font-mono text-paper">{naira(gross)}</span>
              <span>Your share</span>
              <span className="font-mono text-gold-light">{naira(gross * CREATOR_REVENUE_SHARE)}</span>
              <span>Platform</span>
              <span className="font-mono text-paper/70">{naira(gross * PLATFORM_REVENUE_SHARE)}</span>
            </div>
            <div className="mt-6 h-2 rounded-full bg-white/10 overflow-hidden" aria-hidden="true">
              <div className="h-full bg-gold" style={{ width: `${CREATOR_SHARE_PCT}%` }} />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
