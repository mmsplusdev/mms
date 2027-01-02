import { Link } from 'react-router';
import { Bookmark, Check, FileText, Film, Gift, Images, Lock, MessageSquare, Sparkles } from 'lucide-react';
import { CoverArt } from './art/CoverArt.tsx';
import { getCategoryTheme } from '../lib/categoryTheme.ts';
import { date, naira } from '../lib/format.ts';
import { isAiCover } from '../lib/aiCover.ts';
import { stripMarkdown } from '../lib/text.ts';
import type { ArticleCategory, ArticleSummary, ContentType } from '../types/mms.ts';
import { VerifiedBadge } from './VerifiedBadge.tsx';

const FORMAT: Record<Exclude<ContentType, 'article'>, { label: string; Icon: typeof Film }> = {
  photo: { label: 'Photo story', Icon: Images },
  video: { label: 'Video', Icon: Film },
  report: { label: 'Report', Icon: FileText },
};

/** Marks stories that are not plain articles. */
export function FormatBadge({ type, overlay = false }: { type: ContentType; overlay?: boolean }) {
  if (type === 'article') return null;
  const { label, Icon } = FORMAT[type];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${overlay ? 'bg-midnight/80 text-paper backdrop-blur-sm' : 'bg-surface-2 text-ink-2'}`}
    >
      <Icon className="w-3 h-3" aria-hidden="true" />
      {label}
    </span>
  );
}

/** Cover with the format badge in the corner. */
function CoverWithBadge({ article, className }: { article: ArticleSummary; className: string }) {
  return (
    <div className="relative">
      <StoryCover article={article} className={className} />
      {article.contentType !== 'article' && (
        <span className="absolute left-2.5 top-2.5">
          <FormatBadge type={article.contentType} overlay />
        </span>
      )}
    </div>
  );
}

/** Shown on covers made with "Create with AI", so no reader takes one for a news photograph. */
export function AiCoverLabel({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur-sm ${className}`}>
      <Sparkles className="w-3 h-3" aria-hidden="true" />
      Illustration made with AI
    </span>
  );
}

export function StoryCover({
  article,
  className = '',
  labelAi = false,
}: {
  article: Pick<ArticleSummary, 'id' | 'category' | 'coverImageUrl'>;
  className?: string;
  /** Adds the "made with AI" label on AI covers; the parent must be positioned. */
  labelAi?: boolean;
}) {
  return article.coverImageUrl ? (
    <>
      <img src={article.coverImageUrl} alt="" loading="lazy" className={`object-cover ${className}`} />
      {labelAi && isAiCover(article.coverImageUrl) && <AiCoverLabel className="absolute left-3 bottom-3" />}
    </>
  ) : (
    <CoverArt seed={article.id} category={article.category} className={className} />
  );
}

export function CategoryLabel({ category, className = '' }: { category: ArticleCategory; className?: string }) {
  const t = getCategoryTheme(category);
  return (
    <span className={`inline-flex items-center gap-1.5 eyebrow ${t.text} ${className}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${t.dot}`} aria-hidden="true" />
      {t.short}
    </span>
  );
}

export function PriceTag({ article, size = 'sm' }: { article: Pick<ArticleSummary, 'isUnlocked' | 'creditCost' | 'nairaEquivalent'> & { accessType?: ArticleSummary['accessType'] }; size?: 'sm' | 'md' }) {
  const pad = size === 'md' ? 'px-2.5 py-1 text-xs' : 'px-2 py-0.5 text-[11px]';
  if (article.accessType === 'free') {
    return (
      <span className={`inline-flex items-center gap-1 rounded-full bg-positive-soft text-positive font-semibold ${pad}`}>
        <Gift className="w-3 h-3" aria-hidden="true" /> Free
      </span>
    );
  }
  return article.isUnlocked ? (
    <span className={`inline-flex items-center gap-1 rounded-full bg-positive-soft text-positive font-semibold ${pad}`}>
      <Check className="w-3 h-3" strokeWidth={3} aria-hidden="true" /> In your library
    </span>
  ) : (
    <span className={`inline-flex items-center gap-1 rounded-full border border-line-2 text-ink font-mono font-medium tabular-nums ${pad}`} title={`${naira(article.nairaEquivalent)} to unlock`}>
      <Lock className="w-3 h-3 text-brass-ink" aria-hidden="true" />
      {article.creditCost} cr
    </span>
  );
}

function Meta({ article, className = '' }: { article: ArticleSummary; className?: string }) {
  return (
    <div className={`flex flex-wrap items-center gap-x-1.5 text-[13px] text-ink-3 ${className}`}>
      <Link to={`/authors/${article.authorId}`} className="relative z-10 font-medium text-ink-2 hover:text-ink hover:underline underline-offset-2">
        {article.authorName}
        {article.authorVerified && <VerifiedBadge size="xs" className="ml-1" />}
      </Link>
      <span aria-hidden="true">·</span>
      <span>{date(article.publishedAt)}</span>
      <span aria-hidden="true">·</span>
      <span>{article.readTimeMinutes} min read</span>
    </div>
  );
}

function Extras({ article }: { article: ArticleSummary }) {
  return (
    <span className="inline-flex items-center gap-2.5 text-ink-3">
      {article.commentCount > 0 && (
        <span className="inline-flex items-center gap-1 text-xs" title={`${article.commentCount} comments`}>
          <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
          {article.commentCount}
        </span>
      )}
      {article.isBookmarked && <Bookmark className="w-3.5 h-3.5 fill-current text-brass" aria-label="Saved" />}
      <PriceTag article={article} />
    </span>
  );
}

const titleLink = 'after:absolute after:inset-0 after:z-0 focus-visible:outline-none decoration-brass/70 decoration-2 underline-offset-[5px] group-hover:underline';

export function ArticleCard({ article, variant = 'grid', index }: { article: ArticleSummary; variant?: 'grid' | 'lead' | 'list' | 'row'; featured?: boolean; index?: number }) {
  const excerpt = article.subtitle || stripMarkdown(article.previewContent, 180);
  const href = `/articles/${article.slug}`;

  if (variant === 'lead') {
    return (
      <article className="group relative grid md:grid-cols-12 gap-6 md:gap-8 items-center">
        <div className="md:col-span-7 overflow-hidden rounded-lg bg-surface-2 ring-1 ring-line">
          <CoverWithBadge article={article} className="w-full aspect-[16/10] transition-transform duration-500 group-hover:scale-[1.025]" />
        </div>
        <div className="md:col-span-5">
          <div className="flex items-center gap-3">
            <CategoryLabel category={article.category} />
            {article.isFeatured && <span className="eyebrow text-ink-3">· Editor’s pick</span>}
          </div>
          <h3 className="mt-4 text-[30px] sm:text-[38px] leading-[1.08] font-medium text-ink text-balance">
            <Link to={href} className={titleLink}>
              {article.title}
            </Link>
          </h3>
          <p className="mt-4 text-[17px] leading-relaxed text-ink-2 line-clamp-3 text-pretty">{excerpt}</p>
          <Meta article={article} className="mt-5" />
          <div className="mt-5 flex items-center gap-3">
            <Extras article={article} />
          </div>
        </div>
      </article>
    );
  }

  if (variant === 'list') {
    return (
      <article className="group relative flex gap-4 py-4 border-t border-line first:border-t-0 first:pt-0">
        {index !== undefined && <span className="font-mono text-sm text-brass-ink tabular-nums pt-0.5">{String(index).padStart(2, '0')}</span>}
        <div className="min-w-0 flex-1">
          <CategoryLabel category={article.category} className="!text-[10px]" />
          <h3 className="mt-1.5 text-[18px] leading-snug font-medium text-ink text-pretty">
            <Link to={href} className={titleLink}>
              {article.title}
            </Link>
          </h3>
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="text-xs text-ink-3 truncate">
              {article.authorName}
              {article.authorVerified && <VerifiedBadge size="xs" className="ml-1" />} · {article.readTimeMinutes} min
            </span>
            <PriceTag article={article} />
          </div>
        </div>
      </article>
    );
  }

  if (variant === 'row') {
    return (
      <article className="group relative flex gap-4 sm:gap-5 py-5 border-t border-line first:border-t-0">
        <div className="w-28 sm:w-40 shrink-0 overflow-hidden rounded-md ring-1 ring-line">
          <CoverWithBadge article={article} className="w-full aspect-[16/10]" />
        </div>
        <div className="min-w-0 flex-1">
          <CategoryLabel category={article.category} className="!text-[10px]" />
          <h3 className="mt-1.5 text-[18px] sm:text-[20px] leading-snug font-medium text-ink text-pretty">
            <Link to={href} className={titleLink}>
              {article.title}
            </Link>
          </h3>
          <p className="hidden sm:block mt-1.5 text-sm text-ink-2 line-clamp-2">{excerpt}</p>
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
            <Meta article={article} className="!text-xs" />
            <Extras article={article} />
          </div>
        </div>
      </article>
    );
  }

  return (
    <article className="group relative flex flex-col">
      <div className="overflow-hidden rounded-lg bg-surface-2 ring-1 ring-line">
        <CoverWithBadge article={article} className="w-full aspect-[16/10] transition-transform duration-500 group-hover:scale-[1.03]" />
      </div>
      <div className="flex flex-col flex-1 pt-4">
        <CategoryLabel category={article.category} />
        <h3 className="mt-2.5 text-[21px] leading-[1.22] font-medium text-ink text-pretty">
          <Link to={href} className={titleLink}>
            {article.title}
          </Link>
        </h3>
        <p className="mt-2 text-[14.5px] leading-relaxed text-ink-2 line-clamp-2">{excerpt}</p>
        <div className="mt-auto pt-4 flex items-end justify-between gap-3">
          <div className="min-w-0 text-[13px] leading-snug">
            <Link to={`/authors/${article.authorId}`} className="relative z-10 font-medium text-ink-2 hover:text-ink hover:underline underline-offset-2">
              {article.authorName}
              {article.authorVerified && <VerifiedBadge size="xs" className="ml-1" />}
            </Link>
            <div className="text-ink-3">
              {date(article.publishedAt)} · {article.readTimeMinutes} min
            </div>
          </div>
          <Extras article={article} />
        </div>
      </div>
    </article>
  );
}
