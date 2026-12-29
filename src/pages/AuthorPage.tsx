import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ExternalLink, MapPin } from 'lucide-react';
import { ArticleCard, CategoryLabel } from '../components/ArticleCard.tsx';
import { Avatar, buttonClass, EmptyState, Page, SectionTitle, Skeleton } from '../components/ui.tsx';
import { VerifiedBadge } from '../components/VerifiedBadge.tsx';
import { api } from '../lib/api.ts';
import { coverageLabel } from '../lib/coverage.ts';
import { date } from '../lib/format.ts';
import { useDocumentTitle } from '../lib/useDocumentTitle.ts';
import type { ArticleCategory, ArticleSummary, AuthorProfile } from '../types/mms.ts';

const ROLE_LINE: Record<string, string> = {
  creator: 'Independent writer',
  publisher: 'Publisher',
  admin: 'MMS PLUS editorial',
  reader: 'Contributor',
};

export function AuthorPage() {
  const { id = '' } = useParams();
  const [data, setData] = useState<{ author: AuthorProfile; articles: ArticleSummary[] } | null>(null);
  const [missing, setMissing] = useState(false);
  useDocumentTitle(data?.author.name);

  useEffect(() => {
    setData(null);
    setMissing(false);
    api.author(id).then(setData).catch(() => setMissing(true));
  }, [id]);

  if (missing)
    return (
      <Page narrow>
        <EmptyState
          title="We couldn't find that writer"
          action={
            <Link to="/" className={buttonClass('primary')}>
              Back to stories
            </Link>
          }
        >
          The profile may have moved, or the link is mistyped.
        </EmptyState>
      </Page>
    );

  if (!data)
    return (
      <div className="border-b border-line">
        <div className="max-w-page mx-auto px-5 sm:px-8 py-14 flex gap-6 items-center">
          <Skeleton className="w-28 h-28 rounded-full" />
          <div className="space-y-3 flex-1">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-10 w-72" />
            <Skeleton className="h-4 w-full max-w-lg" />
          </div>
        </div>
      </div>
    );

  const { author, articles } = data;
  const sections = [...new Set(articles.map((a) => a.category))] as ArticleCategory[];
  const firstName = author.name.replace(/^(dr|mr|mrs|ms|engr|prof|capt)\.?\s+/i, '').split(/\s+/)[0];
  const links = [
    author.websiteUrl && { label: 'Website', href: author.websiteUrl },
    author.socialLinks.linkedin && { label: 'LinkedIn', href: author.socialLinks.linkedin },
    author.socialLinks.x && { label: 'X', href: author.socialLinks.x },
    author.socialLinks.facebook && { label: 'Facebook', href: author.socialLinks.facebook },
    author.socialLinks.instagram && { label: 'Instagram', href: author.socialLinks.instagram },
    author.socialLinks.youtube && { label: 'YouTube', href: author.socialLinks.youtube },
  ].filter((l): l is { label: string; href: string } => Boolean(l));

  return (
    <>
      <header className="relative overflow-hidden border-b border-line bg-surface">
        <div className="absolute inset-y-0 right-0 w-1/2 opacity-60 [mask-image:linear-gradient(to_left,black,transparent)] pointer-events-none" aria-hidden="true">
          <svg className="w-full h-full text-line" preserveAspectRatio="xMaxYMid slice" viewBox="0 0 600 300">
            {Array.from({ length: 9 }, (_, i) => (
              <circle key={i} cx="560" cy="150" r={40 + i * 34} fill="none" stroke="currentColor" strokeDasharray={i % 2 ? '2 6' : undefined} />
            ))}
          </svg>
        </div>
        <div className="relative max-w-page mx-auto px-5 sm:px-8 py-12 sm:py-16 grid md:grid-cols-[auto_minmax(0,1fr)_auto] gap-7 md:gap-10 items-center">
          <div className="rounded-full p-1 ring-1 ring-brass/60 w-fit">
            {author.avatarUrl ? (
              <img src={author.avatarUrl} alt="" className="w-24 h-24 sm:w-28 sm:h-28 rounded-full object-cover" />
            ) : (
              <Avatar name={author.name} size={112} className="font-serif" />
            )}
          </div>
          <div className="min-w-0">
            <div className="eyebrow text-brass-ink">{ROLE_LINE[author.role] ?? 'Writer'}</div>
            <h1 className="mt-2 text-[38px] sm:text-[48px] leading-[1.02] font-medium text-ink text-balance">
              {author.name}
              {author.verified && <VerifiedBadge size="md" className="ml-2 [&>svg]:w-7 [&>svg]:h-7" />}
            </h1>
            {author.verified && <div className="mt-1 text-[13px] text-info">Verified MMS PLUS Premium member</div>}
            {(author.headline || author.location) && (
              <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[15px] text-ink-2">
                {author.headline && <span className="font-medium">{author.headline}</span>}
                {author.location && (
                  <span className="inline-flex items-center gap-1 text-ink-3">
                    <MapPin className="w-4 h-4" aria-hidden="true" /> {author.location}
                  </span>
                )}
              </div>
            )}
            {author.bio && <p className="mt-4 max-w-2xl text-[16px] leading-relaxed text-ink-2 text-pretty">{author.bio}</p>}
            {author.expertise.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-1.5" aria-label="Areas covered">
                {author.expertise.map((t) => (
                  <Link key={t} to={`/?tag=${encodeURIComponent(t)}`} className="rounded-full border border-line bg-canvas px-3 py-1 text-[12.5px] text-ink-2 hover:border-line-2 hover:text-ink">
                    {coverageLabel(t) ?? t}
                  </Link>
                ))}
              </div>
            )}
            {links.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5">
                {links.map((l) => (
                  <a key={l.label} href={l.href} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-[13.5px] font-medium text-brass-ink hover:underline underline-offset-2">
                    {l.label} <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                ))}
              </div>
            )}
            {sections.length > 0 && (
              <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2">
                {sections.map((c) => (
                  <CategoryLabel key={c} category={c} />
                ))}
              </div>
            )}
          </div>
          <dl className="flex md:flex-col gap-8 md:gap-5 md:pl-10 md:border-l border-line">
            <div>
              <dt className="eyebrow text-ink-3">Stories</dt>
              <dd className="mt-1 font-serif text-[34px] leading-none text-ink tabular-nums">{author.articleCount}</dd>
            </div>
            <div>
              <dt className="eyebrow text-ink-3">Writing here since</dt>
              <dd className="mt-1.5 text-[15px] font-medium text-ink">{date(author.joinedAt)}</dd>
            </div>
          </dl>
        </div>
      </header>

      <Page>
        <SectionTitle title={`Stories by ${firstName}`} />
        {articles.length === 0 ? (
          <EmptyState title="No published stories yet">When {firstName} publishes, new stories will appear here first.</EmptyState>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-10">
            {articles.map((a, i) => (
              <ArticleCard key={a.id} article={a} index={i} />
            ))}
          </div>
        )}
      </Page>
    </>
  );
}
