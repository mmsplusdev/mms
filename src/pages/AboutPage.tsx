import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { ArrowRight, BookOpen, Megaphone, PenTool } from 'lucide-react';
import { Button, buttonClass } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { getCategoryTheme } from '../lib/categoryTheme.ts';
import { COVERAGE_AREAS } from '../lib/coverage.ts';
import { naira } from '../lib/format.ts';
import { isPublisherRole, useSession } from '../lib/session.tsx';
import { useDocumentTitle } from '../lib/useDocumentTitle.ts';
import { CREATOR_REVENUE_SHARE } from '../lib/walletEngine.ts';
import { ARTICLE_CATEGORIES, type CreditPackage } from '../types/mms.ts';

/** The share figures come from the same constant the wallet uses to split each reading fee. */
const CREATOR_PCT = Math.round(CREATOR_REVENUE_SHARE * 100);
const PLATFORM_PCT = 100 - CREATOR_PCT;

export function AboutPage() {
  useDocumentTitle('About us');
  const { user, settings, openAuth, openBuyCredits } = useSession();
  const navigate = useNavigate();
  const [packages, setPackages] = useState<CreditPackage[] | null>(null);
  useEffect(() => {
    let live = true;
    api
      .packages()
      .then((r) => live && setPackages(r.packages))
      .catch(() => live && setPackages([]));
    return () => {
      live = false;
    };
  }, []);

  const writer = isPublisherRole(user?.role);
  const startCreating = () => (writer ? navigate('/studio') : openAuth('register', 'creator'));

  return (
    <>
      <section className="border-b border-line bg-surface">
        <div className="max-w-page mx-auto px-5 sm:px-8 pt-12 pb-14 sm:pt-16 sm:pb-20 grid lg:grid-cols-12 gap-10 lg:gap-14 items-center">
          <div className="lg:col-span-7">
            <div className="eyebrow text-brass-ink">About us · Executive summary</div>
            <h1 className="mt-4 text-[42px] sm:text-[58px] leading-[1.0] font-normal tracking-[-0.025em] text-balance">
              MMS PLUS <em>Newspapers</em>
            </h1>
            <p className="mt-6 text-[17px] sm:text-[18.5px] leading-relaxed text-ink-2 max-w-2xl">
              MMS PLUS Newspapers is a digital media and content monetization platform designed to revolutionize journalism, research publishing, opinion writing
              and investigative reporting in Nigeria and Africa. The platform enables journalists, writers, researchers, analysts and industry experts to publish
              content and earn revenue based on readership engagement through a Pay-and-Read-Per-Click model.
            </p>
            <p className="mt-4 text-[16px] leading-relaxed text-ink-2 max-w-2xl">
              MMS PLUS Newspapers operates as a digital marketplace where readers pay to access premium content, while writers earn income from every verified
              reader click.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button variant="gold" size="lg" onClick={startCreating}>
                {writer ? 'Open your studio' : 'Start Creating'}
              </Button>
              <Link to="/#stories" className={buttonClass('secondary', 'lg')}>
                Explore Stories
              </Link>
            </div>
          </div>

          <aside className="lg:col-span-5" aria-labelledby="split-title">
            <div className="rounded-2xl border border-line bg-canvas p-7 sm:p-8">
              <div id="split-title" className="eyebrow text-ink-3">
                Where every reading fee goes
              </div>
              <div className="mt-5 flex items-end gap-3">
                <span className="font-serif text-[96px] sm:text-[112px] leading-[0.8] tracking-[-0.04em] text-ink">{CREATOR_PCT}%</span>
                <span className="pb-1 text-[15px] leading-snug text-ink-2">
                  to the
                  <br />
                  content creator
                </span>
              </div>
              <div className="mt-7 flex h-2.5 rounded-full overflow-hidden gap-0.5" aria-hidden="true">
                <div className="bg-gold rounded-l-full" style={{ width: `${CREATOR_PCT}%` }} />
                <div className="bg-ink/70 dark:bg-paper/50 rounded-r-full flex-1" />
              </div>
              <dl className="mt-5 grid grid-cols-[1fr_auto] gap-x-4 gap-y-2.5 text-[14px]">
                <dt className="flex items-center gap-2 text-ink-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-gold" aria-hidden="true" /> Content creators
                </dt>
                <dd className="font-mono text-ink">{CREATOR_PCT}%</dd>
                <dt className="flex items-center gap-2 text-ink-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-ink/70 dark:bg-paper/50" aria-hidden="true" /> Platform maintenance and operations
                </dt>
                <dd className="font-mono text-ink">{PLATFORM_PCT}%</dd>
              </dl>
              <p className="mt-6 pt-5 border-t border-line text-[13.5px] leading-relaxed text-ink-3">
                MMS PLUS Newspapers retains {PLATFORM_PCT}% of the reading fee as platform maintenance and operational revenue, while content creators receive{' '}
                {CREATOR_PCT}%.
              </p>
            </div>
          </aside>
        </div>
      </section>

      <section aria-labelledby="concept" className="max-w-page mx-auto px-5 sm:px-8 pt-20">
        <SectionHead id="concept" eyebrow="Business concept" title="Core value proposition" />
        <div className="grid md:grid-cols-3 gap-5">
          <AudienceCard
            icon={PenTool}
            audience="For writers and journalists"
            lead="Monetize intellectual content directly"
            items={['Real-time earnings dashboard', 'Analytics and readership tracking', 'Intellectual property ownership', 'Monthly and weekly automated payments']}
            action={
              <Button variant="gold" onClick={startCreating}>
                {writer ? 'Open your studio' : 'Start Creating'} <ArrowRight className="w-4 h-4" />
              </Button>
            }
          />
          <AudienceCard
            icon={BookOpen}
            audience="For readers"
            lead="Access to exclusive content"
            items={['News reports', 'Investigative reports', 'Industry intelligence', 'Expert opinions', 'Research publications', 'Seminar papers', 'Podcasts']}
            action={
              <Link to="/#stories" className={buttonClass('secondary')}>
                Explore Stories <ArrowRight className="w-4 h-4" />
              </Link>
            }
          />
          <AudienceCard
            icon={Megaphone}
            audience="For advertisers"
            lead="Access to premium audiences"
            items={['Targeted advertisement opportunities', 'Sponsored Special Report placement', 'Corporate branding', 'Subscription packages']}
            action={
              <Link to="/ads" className={buttonClass('secondary')}>
                Advertise with us <ArrowRight className="w-4 h-4" />
              </Link>
            }
          />
        </div>
      </section>

      <section id="coverage" aria-labelledby="coverage-title" className="scroll-mt-20 max-w-page mx-auto px-5 sm:px-8 pt-20">
        <SectionHead id="coverage-title" eyebrow={`${COVERAGE_AREAS.length} sectors`} title="Sectoral coverage areas" />
        <ul className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-line border border-line rounded-xl overflow-hidden">
          {COVERAGE_AREAS.map((a, i) => (
            <li key={a.tag} className="bg-surface">
              <Link to={`/?tag=${a.tag}`} className="group h-full flex items-start justify-between gap-3 px-4 sm:px-5 py-4 hover:bg-surface-2 transition-colors">
                <span className="flex items-baseline gap-3 min-w-0">
                  <span className="font-mono text-[11.5px] text-brass-ink shrink-0">{String(i + 1).padStart(2, '0')}</span>
                  <span className="text-[14.5px] sm:text-[15px] font-medium leading-snug text-ink">{a.label}</span>
                </span>
                <ArrowRight className="mt-0.5 w-4 h-4 shrink-0 text-ink-4 group-hover:text-ink group-hover:translate-x-0.5 transition-all" />
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section id="pricing" aria-labelledby="pricing-title" className="scroll-mt-20 mt-20 border-y border-line bg-surface">
        <div className="max-w-page mx-auto px-5 sm:px-8 py-16 sm:py-20 grid lg:grid-cols-12 gap-10">
          <div className="lg:col-span-4">
            <div className="eyebrow text-brass-ink">Pay and read per click</div>
            <h2 id="pricing-title" className="mt-4 text-[32px] sm:text-[38px] leading-[1.05] font-normal tracking-[-0.02em] text-balance">
              Reader payment structure
            </h2>
            <p className="mt-4 text-[15px] leading-relaxed text-ink-2">
              Readers top up a wallet with credits and pay only for the stories they open. One credit is {naira(settings?.creditValueNaira ?? 10)}, and credits
              you buy never expire. Every story opens with a free preview, and a story you unlock stays in your library.
            </p>
            <p className="mt-3 text-[15px] leading-relaxed text-ink-2">
              Of every reading fee, {CREATOR_PCT}% goes to the writer and {PLATFORM_PCT}% to MMS PLUS Newspapers.
            </p>
            {settings && (
              <p className="mt-3 text-[13px] leading-relaxed text-ink-3">
                Something wrong with a story you unlocked? Ask for a refund within {settings.refundRequestWindowDays} days and an editor will review it.
              </p>
            )}
            <div className="mt-7">
              {user ? (
                <Button variant="gold" onClick={openBuyCredits}>
                  Top up credits
                </Button>
              ) : (
                <Button onClick={() => openAuth('register', 'reader')}>Create a free account</Button>
              )}
            </div>
          </div>

          <div className="lg:col-span-8 grid sm:grid-cols-2 gap-5 content-start">
            <PriceTable title="Price per story" head={['Story type', 'Credits', 'Price']}>
              {ARTICLE_CATEGORIES.map((c) => {
                const credits = settings?.categoryCredits[c];
                return (
                  <tr key={c}>
                    <td className="py-2.5 pr-3 text-ink-2">{getCategoryTheme(c).short}</td>
                    <td className="py-2.5 px-3 text-right font-mono text-ink">{credits ?? '—'}</td>
                    <td className="py-2.5 pl-3 text-right font-mono text-ink">{credits !== undefined && settings ? naira(credits * settings.creditValueNaira) : '—'}</td>
                  </tr>
                );
              })}
            </PriceTable>
            <PriceTable title="Credit packages" head={['Package', 'Credits', 'Price']}>
              {packages === null ? (
                <tr>
                  <td colSpan={3} className="py-2.5 text-ink-3">
                    Loading packages…
                  </td>
                </tr>
              ) : packages.length === 0 ? (
                <tr>
                  <td colSpan={3} className="py-2.5 text-ink-3">
                    Packages will be listed here soon.
                  </td>
                </tr>
              ) : (
                packages.map((p) => (
                  <tr key={p.id}>
                    <td className="py-2.5 pr-3 text-ink-2">{p.name}</td>
                    <td className="py-2.5 px-3 text-right font-mono text-ink whitespace-nowrap">
                      {p.credits + p.bonusCredits}
                      {p.bonusCredits > 0 && <span className="ml-1.5 text-[11px] text-positive">+{p.bonusCredits}</span>}
                    </td>
                    <td className="py-2.5 pl-3 text-right font-mono text-ink">{naira(p.priceNaira)}</td>
                  </tr>
                ))
              )}
            </PriceTable>
          </div>
        </div>
      </section>

      <section className="grain relative overflow-hidden bg-midnight text-paper -mb-16 border-b border-white/10">
        <div className="relative max-w-page mx-auto px-5 sm:px-8 py-16 sm:py-20 flex flex-wrap items-end justify-between gap-8">
          <div className="max-w-2xl">
            <div className="eyebrow text-gold-light">Create and Monetize</div>
            <h2 className="mt-4 text-[34px] sm:text-[44px] leading-[1.04] font-normal tracking-[-0.02em] text-balance">
              Your voice has value. <em className="text-gold">Get paid for it.</em>
            </h2>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button variant="gold" size="lg" onClick={startCreating}>
              {writer ? 'Open your studio' : 'Start Creating'}
            </Button>
            <Link to="/#stories" className={buttonClass('outlineLight', 'lg')}>
              Explore Stories
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}

function SectionHead({ id, eyebrow, title }: { id: string; eyebrow: string; title: string }) {
  return (
    <div className="flex items-end justify-between gap-4 border-b-2 border-ink pb-3 mb-8">
      <h2 id={id} className="text-[26px] sm:text-[30px] font-medium leading-none">
        {title}
      </h2>
      <span className="eyebrow text-ink-3 hidden sm:block">{eyebrow}</span>
    </div>
  );
}

function AudienceCard({
  icon: Icon,
  audience,
  lead,
  items,
  action,
}: {
  icon: typeof PenTool;
  audience: string;
  lead: string;
  items: string[];
  action: React.ReactNode;
}) {
  return (
    <article className="rounded-xl border border-line bg-surface p-6 flex flex-col">
      <div className="flex items-center gap-3">
        <span className="inline-flex items-center justify-center w-10 h-10 rounded-lg bg-surface-2 text-brass-ink" aria-hidden="true">
          <Icon className="w-5 h-5" />
        </span>
        <h3 className="eyebrow text-ink-2">{audience}</h3>
      </div>
      <p className="mt-5 font-serif text-[23px] leading-snug text-ink">{lead}</p>
      <ul className="mt-4 mb-7 space-y-2 text-[14.5px] text-ink-2">
        {items.map((item) => (
          <li key={item} className="flex gap-2.5">
            <span className="text-brass-ink" aria-hidden="true">
              —
            </span>
            {item}
          </li>
        ))}
      </ul>
      <div className="mt-auto">{action}</div>
    </article>
  );
}

function PriceTable({ title, head, children }: { title: string; head: [string, string, string]; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-line bg-canvas p-5">
      <h3 className="font-sans text-[15px] font-semibold text-ink">{title}</h3>
      <table className="mt-3 w-full text-[14px]">
        <thead>
          <tr className="text-[11.5px] uppercase tracking-[0.08em] text-ink-3 border-b border-line">
            <th className="pb-2 pr-3 text-left font-medium">{head[0]}</th>
            <th className="pb-2 px-3 text-right font-medium">{head[1]}</th>
            <th className="pb-2 pl-3 text-right font-medium">{head[2]}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">{children}</tbody>
      </table>
    </div>
  );
}
