import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { Archive, ArchiveRestore, ArrowRight, BadgeCheck, Check, Film, Megaphone, Pencil, PenTool, Scale, Trash2, X } from 'lucide-react';
import { CategoryLabel } from '../components/ArticleCard.tsx';
import { DailyBars } from '../components/DailyBars.tsx';
import { SpotPayout } from '../components/art/Spots.tsx';
import {
  Alert,
  Badge,
  Button,
  buttonClass,
  Card,
  EmptyState,
  errorMessage,
  Field,
  IconButton,
  Input,
  Modal,
  Page,
  PageHeader,
  SectionTitle,
  Select,
  Skeleton,
  Spinner,
  Stat,
  statusTone,
  Table,
  Textarea,
} from '../components/ui.tsx';
import { formatDuration } from '../components/MediaUpload.tsx';
import { api } from '../lib/api.ts';
import { ARTICLE_STATUS_LABEL, dateTime, greeting, naira, plural, WITHDRAWAL_STATUS_LABEL } from '../lib/format.ts';
import { useSession } from '../lib/session.tsx';
import { useToast } from '../components/Toast.tsx';
import { useDocumentTitle } from '../lib/useDocumentTitle.ts';
import { IN_EDITORIAL_REVIEW, type AppealRecord, type Bank, type CreatorArticleRow, type CreatorDashboardData } from '../types/mms.ts';
import { CREATOR_SHARE_PCT } from '../lib/walletEngine.ts';

type View = 'overview' | 'stories' | 'audience' | 'earnings' | 'payouts';
const VIEWS: View[] = ['stories', 'audience', 'earnings', 'payouts'];
const VIEW_TITLE: Record<View, string> = { overview: 'Overview', stories: 'My stories', audience: 'Audience', earnings: 'Earnings', payouts: 'Payouts' };
const VIEW_INTRO: Record<View, string> = {
  overview: '',
  stories: 'Every story you have written and where it is in the editorial process: Submitted, Under review, Revision required, Approved, Rejected or Published.',
  audience: 'Who reads your work: views, qualified reads, video plays, shares and followers.',
  earnings: `Your ${CREATOR_SHARE_PCT}% share of every read, bonus-credit reads included. New earnings clear after a short hold.`,
  payouts: 'Withdraw what you have earned to a Nigerian bank account.',
};

export function StudioPage() {
  useDocumentTitle('Creator studio');
  const location = useLocation();
  const { user } = useSession();
  const [data, setData] = useState<CreatorDashboardData | null>(null);
  const [welcome] = useState(() => new URLSearchParams(location.search).get('welcome') === '1');
  const [error, setError] = useState<string | null>(null);
  // Results of actions pop up over the page, wherever the writer has scrolled to.
  const toast = useToast();
  const setNotice = (message: string) => toast(message);
  const [params, setParams] = useSearchParams();
  // The dashboard menu picks the view: /studio is the overview, /studio?tab=stories the full list, and so on.
  const view: View = VIEWS.includes(params.get('tab') as View) ? (params.get('tab') as View) : 'overview';
  const [appeals, setAppeals] = useState<AppealRecord[]>([]);
  const [appealFor, setAppealFor] = useState<CreatorArticleRow | null>(null);

  const load = useCallback(() => {
    api.appeals().then((r) => setAppeals(r.appeals.filter((a) => a.targetType === 'article'))).catch(() => undefined);
    return api.creatorDashboard().then(setData).catch((err) => setError(errorMessage(err)));
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const act = async (fn: () => Promise<unknown>, done: string) => {
    try {
      await fn();
      toast(done);
      await load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  const goToPayouts = () => setParams({ tab: 'payouts' });

  const firstName = user?.name.replace(/^(dr|mr|mrs|ms|engr|prof|capt)\.?\s+/i, '').split(/\s+/)[0] ?? '';
  const m = data?.metrics;
  const inReview = data?.articles.filter((a) => IN_EDITORIAL_REVIEW.includes(a.status)).length ?? 0;

  const storiesTable = (rows: CreatorArticleRow[]) => (
    <Card className="px-2 sm:px-3 py-1">
      <Table>
        <thead>
          <tr>
            <th>Story</th>
            <th>Status</th>
            <th className="text-right">Reads</th>
            <th className="text-right">Your share</th>
            <th>Updated</th>
            <th className="text-right">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((a) => (
            <tr key={a.id}>
              <td className="min-w-[260px] max-w-md">
                <CategoryLabel category={a.category} />
                <div className="mt-1">
                  {a.status === 'published' ? (
                    <Link to={`/articles/${a.slug}`} className="font-serif text-[17px] leading-snug text-ink hover:underline decoration-brass underline-offset-4">
                      {a.title || 'Untitled draft'}
                    </Link>
                  ) : (
                    <span className="font-serif text-[17px] leading-snug text-ink">{a.title || 'Untitled draft'}</span>
                  )}
                </div>
                <div className="mt-0.5 text-xs text-ink-3">
                  {a.accessType === 'free' ? 'Free to read' : `${a.creditCost} credits to unlock`}
                  {a.contentType !== 'article' && ` · ${a.contentType}`}
                </div>
                {(a.status === 'rejected' || a.status === 'declined') && a.reviewNote && (
                  <div className={`mt-2 rounded-md px-2.5 py-1.5 text-xs text-ink-2 ${a.status === 'declined' ? 'bg-negative-soft' : 'bg-caution-soft'}`}>
                    <span className={`font-semibold ${a.status === 'declined' ? 'text-negative' : 'text-caution'}`}>
                      {a.status === 'declined' ? 'Why it was not accepted:' : 'What to change:'}
                    </span>{' '}
                    {a.reviewNote}
                  </div>
                )}
                {a.status === 'taken_down' && (
                  <div className="mt-2 rounded-md bg-negative-soft px-2.5 py-1.5 text-xs text-ink-2">
                    <span className="font-semibold text-negative">Taken down:</span> {a.takedownReason ?? 'It broke the content rules.'}
                  </div>
                )}
                {(a.status === 'declined' || a.status === 'taken_down') &&
                  (appeals.some((x) => x.targetId === a.id && x.status === 'open') ? (
                    <div className="mt-1.5 text-xs text-ink-3">Appeal sent. A different editor will look at it.</div>
                  ) : (
                    <button type="button" onClick={() => setAppealFor(a)} className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-brass-ink hover:underline cursor-pointer">
                      <Scale className="w-3.5 h-3.5" /> Appeal this decision
                    </button>
                  ))}
              </td>
              <td>
                <Badge tone={statusTone(a.status)} dot>
                  {ARTICLE_STATUS_LABEL[a.status]}
                </Badge>
              </td>
              <td className="text-right font-mono tabular-nums">{a.readsCount}</td>
              <td className="text-right font-mono tabular-nums">{naira(a.creatorShareNaira)}</td>
              <td className="text-ink-3 whitespace-nowrap">{dateTime(a.updatedAt)}</td>
              <td>
                <div className="flex justify-end gap-0.5">
                  {a.status === 'published' && (
                    <Link
                      to={`/ads/new?kind=promotion&article=${a.id}`}
                      title="Promote"
                      aria-label={`Promote ${a.title || 'Untitled draft'}`}
                      className="inline-flex items-center justify-center w-9 h-9 rounded-md text-ink-2 hover:text-brass-ink hover:bg-surface-2"
                    >
                      <Megaphone className="w-4 h-4" />
                    </Link>
                  )}
                  {a.status !== 'archived' && a.status !== 'taken_down' && a.status !== 'declined' && (
                    <Link
                      to={`/studio/articles/${a.id}/edit`}
                      title="Edit"
                      aria-label={`Edit ${a.title || 'Untitled draft'}`}
                      className="inline-flex items-center justify-center w-9 h-9 rounded-md text-ink-2 hover:text-ink hover:bg-surface-2"
                    >
                      <Pencil className="w-4 h-4" />
                    </Link>
                  )}
                  {a.status === 'archived' ? (
                    <IconButton label={`Restore ${a.title || 'Untitled draft'}`} onClick={() => act(() => api.restoreArticle(a.id), 'Story restored.')}>
                      <ArchiveRestore className="w-4 h-4" />
                    </IconButton>
                  ) : (
                    <IconButton
                      label={`Archive ${a.title || 'Untitled draft'}`}
                      onClick={() => window.confirm('Archive this story? It leaves the catalog, but readers who paid keep access.') && act(() => api.archiveArticle(a.id), 'Story archived.')}
                    >
                      <Archive className="w-4 h-4" />
                    </IconButton>
                  )}
                  {a.readsCount === 0 && (
                    <IconButton
                      label={`Delete ${a.title || 'Untitled draft'}`}
                      className="text-negative hover:text-negative hover:bg-negative-soft"
                      onClick={() => window.confirm('Delete this story for good?') && act(() => api.deleteArticle(a.id), 'Story deleted.')}
                    >
                      <Trash2 className="w-4 h-4" />
                    </IconButton>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
    </Card>
  );

  const emptyStories = (
    <EmptyState
      title="You haven't written anything yet"
      action={
        <Link to="/studio/articles/new" className={buttonClass('primary')}>
          Submit your first story
        </Link>
      }
    >
      Fill in the submission form, write or upload your story from Word, and send it for editorial review. Editors usually reply within two working days.
    </EmptyState>
  );

  const submitButton = (
    <Link to="/studio/articles/new" className={buttonClass('gold', 'lg')}>
      <PenTool className="w-4 h-4" /> Submit a story
    </Link>
  );

  return (
    <Page>
      {view === 'overview' ? (
        <PageHeader
          eyebrow="Creator studio"
          title={`${greeting()}, ${firstName}`}
          actions={
            <>
              <Link to="/ads?tab=promotions" className={buttonClass('secondary', 'lg')}>
                <Megaphone className="w-4 h-4" /> Promotions
              </Link>
              {submitButton}
            </>
          }
        >
          Write, publish and keep {CREATOR_SHARE_PCT}% of every paid read.
          {inReview > 0 && ` ${plural(inReview, 'story is', 'stories are')} with the editors now.`}
        </PageHeader>
      ) : (
        <PageHeader eyebrow="Creator studio" title={VIEW_TITLE[view]} actions={view === 'stories' ? submitButton : undefined}>
          {VIEW_INTRO[view]}
        </PageHeader>
      )}

      {welcome && view === 'overview' && (
        <Alert tone="success" className="mb-6">
          Your creator account is ready. Follow the steps below to publish your first story.
        </Alert>
      )}
      {error && (
        <Alert tone="error" className="mb-6">
          {error}
        </Alert>
      )}

      {data && view === 'overview' && <GetStarted articles={data.articles} forceOpen={welcome} />}

      {!data || !m ? (
        !error && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-[104px] rounded-xl" />
              ))}
            </div>
            <Skeleton className="h-[300px] rounded-xl" />
          </div>
        )
      ) : (
        <>
          {view === 'overview' && (
            <>
              <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 mb-5">
                <Stat label="Paid reads" value={m.totalReads.toLocaleString('en-NG')} hint={`${m.totalCreditsConsumed.toLocaleString('en-NG')} credits spent on your work`} />
                <Stat label={`Your ${CREATOR_SHARE_PCT}% share`} value={naira(m.creatorShareNaira)} hint={`of ${naira(m.grossMonetaryNaira)} gross`} />
                <Stat label="Ready to withdraw" value={naira(m.withdrawableBalanceNaira)} hint={`${naira(m.pendingEarningsNaira)} clearing (${m.earningsHoldDays}-day hold)`} accent />
                <Stat label="Paid out to you" value={naira(m.totalWithdrawnNaira)} />
              </div>

              <div className="grid xl:grid-cols-[minmax(0,1fr)_320px] gap-5 mb-12">
                <EarningsChart earnings={data.earningsHistory} />
                <PayoutCard m={m} onRequest={goToPayouts} />
              </div>

              <SectionTitle
                title="Recent stories"
                action={
                  data.articles.length > 5 ? (
                    <Link to="/studio?tab=stories" className="text-[13.5px] font-medium text-brass-ink hover:underline underline-offset-2">
                      See all {data.articles.length} →
                    </Link>
                  ) : undefined
                }
              />
              {data.articles.length === 0 ? emptyStories : storiesTable(data.articles.slice(0, 5))}
            </>
          )}

          {view === 'stories' && (data.articles.length === 0 ? emptyStories : storiesTable(data.articles))}
          {view === 'stories' && appeals.length > 0 && <AppealList appeals={appeals} />}

          {view === 'audience' && <Audience data={data} />}

          {view === 'earnings' &&
            (data.earningsHistory.length === 0 ? (
              <EmptyState title="No paid reads yet">Each time a reader unlocks one of your stories, {CREATOR_SHARE_PCT}% of the price appears here.</EmptyState>
            ) : (
              <Card className="px-2 sm:px-3 py-1">
                <Table>
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>Story</th>
                      <th className="text-right">Reader paid</th>
                      <th className="text-right">Your {CREATOR_SHARE_PCT}%</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.earningsHistory.map((e) => (
                      <tr key={e.id}>
                        <td className="text-ink-3 whitespace-nowrap">{dateTime(e.createdAt)}</td>
                        <td className="text-ink">{e.articleTitle}</td>
                        <td className="text-right font-mono tabular-nums text-ink-2">{naira(e.grossNaira)}</td>
                        <td className="text-right font-mono tabular-nums text-ink">{naira(e.creatorShareNaira)}</td>
                        <td>
                          <Badge tone={e.status === 'pending' ? 'amber' : statusTone(e.status)} dot>
                            {e.status === 'pending' ? 'Clearing' : e.status === 'reversed' ? 'Refunded' : 'Available'}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </Card>
            ))}

          {view === 'payouts' && (
            <Payouts
              data={data}
              onRequested={async (msg) => {
                setNotice(msg);
                await load();
              }}
            />
          )}
        </>
      )}
      <AppealModal
        article={appealFor}
        onClose={() => setAppealFor(null)}
        onSent={async (msg) => {
          setAppealFor(null);
          setNotice(msg);
          await load();
        }}
      />
    </Page>
  );
}

/* ------------------------------------------------------------------ */
/* Audience: views, qualified reads, video, shares and followers.      */
/* ------------------------------------------------------------------ */

function Audience({ data }: { data: CreatorDashboardData }) {
  const m = data.metrics;
  const points = data.dailyAudience.map((d) => ({
    label: new Date(d.date).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }),
    value: d.views,
    detail: `${plural(d.qualifiedReads, 'qualified read')} · ${plural(d.unlocks, 'unlock')}`,
  }));
  const views30 = data.dailyAudience.reduce((s, d) => s + d.views, 0);
  const rows = data.articles.filter((a) => a.status === 'published' || a.views > 0);
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Views" value={m.totalViews.toLocaleString('en-NG')} hint="Story pages opened, one per reader per day" />
        <Stat label="Qualified reads" value={m.totalQualifiedReads.toLocaleString('en-NG')} hint="30 seconds and half the page read" />
        <Stat label="Followers" value={m.followers.toLocaleString('en-NG')} hint={`${m.profileVisits.toLocaleString('en-NG')} profile visits`} />
        <Stat label="Video views" value={m.totalVideoViews.toLocaleString('en-NG')} hint={m.totalWatchSeconds ? `${formatDuration(m.totalWatchSeconds)} watched` : 'Watched for 10 seconds or more'} />
      </div>
      <Card className="p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
          <div>
            <h2 className="font-sans text-[15px] font-semibold text-ink">Views, last 30 days</h2>
            <p className="mt-0.5 text-[13px] text-ink-3">Automated traffic and your own visits are not counted.</p>
          </div>
          <div className="text-right">
            <div className="text-[26px] leading-none font-semibold tracking-tight text-ink">{views30.toLocaleString('en-NG')}</div>
            <div className="mt-1 text-xs text-ink-3">{plural(m.totalShares, 'share')} in total</div>
          </div>
        </div>
        <DailyBars points={points} format={(v) => v.toLocaleString('en-NG')} lastLabel="Today" ariaLabel={`Story views over the last 30 days: ${views30} in total. The table below has the figures per story.`} />
      </Card>
      {rows.length > 0 && (
        <Card className="px-2 sm:px-3 py-1">
          <Table>
            <thead>
              <tr>
                <th>Story</th>
                <th className="text-right">Views</th>
                <th className="text-right">Qualified</th>
                <th className="text-right">Unlocks</th>
                <th className="text-right">Video</th>
                <th className="text-right">Shares</th>
                <th className="text-right">Comments</th>
                <th className="text-right">Rating</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id}>
                  <td className="min-w-[220px] max-w-sm text-ink">{a.title || 'Untitled draft'}</td>
                  <td className="text-right font-mono tabular-nums">{a.views}</td>
                  <td className="text-right font-mono tabular-nums">{a.qualifiedReads}</td>
                  <td className="text-right font-mono tabular-nums">{a.accessType === 'free' ? '—' : a.readsCount}</td>
                  <td className="text-right font-mono tabular-nums">{a.contentType === 'video' ? `${a.videoViews} · ${formatDuration(a.watchSeconds) || '0:00'}` : '—'}</td>
                  <td className="text-right font-mono tabular-nums">{a.shares}</td>
                  <td className="text-right font-mono tabular-nums">{a.comments}</td>
                  <td className="text-right font-mono tabular-nums whitespace-nowrap">{a.ratingAverage ? `${a.ratingAverage.toFixed(1)} ★ (${a.ratingCount})` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}
    </div>
  );
}

function AppealList({ appeals }: { appeals: AppealRecord[] }) {
  return (
    <section className="mt-8">
      <h2 className="font-sans text-[15px] font-semibold text-ink mb-3">Your appeals</h2>
      <ul className="space-y-2">
        {appeals.map((a) => (
          <li key={a.id} className="rounded-lg border border-line bg-surface px-4 py-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={statusTone(a.status)} dot>
                {a.status === 'open' ? 'Being reviewed' : a.status === 'overturned' ? 'Decision reversed' : 'Decision kept'}
              </Badge>
              <span className="text-ink">{a.targetTitle ?? 'Story'}</span>
              <span className="text-xs text-ink-3">· {dateTime(a.createdAt)}</span>
            </div>
            {a.adminNote && <p className="mt-1.5 text-ink-2">Editor's reply: {a.adminNote}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}

function AppealModal({ article, onClose, onSent }: { article: CreatorArticleRow | null; onClose: () => void; onSent: (msg: string) => Promise<void> }) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setMessage('');
    setError(null);
  }, [article]);
  const send = async () => {
    if (!article) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.appeal({ targetType: 'article', targetId: article.id, message });
      await onSent(r.message);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={Boolean(article)} onClose={onClose} title="Appeal this decision">
      <p className="text-sm text-ink-2">
        A different editor reviews <strong className="text-ink">{article?.title}</strong> and the reason you give.
      </p>
      <Textarea className="mt-4" rows={5} value={message} maxLength={4000} onChange={(e) => setMessage(e.target.value)} placeholder="What should the editor know? For example, where your facts come from, or that you hold the rights to the images." aria-label="Your appeal" />
      {error && (
        <Alert tone="error" className="mt-3">
          {error}
        </Alert>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={send} loading={busy} disabled={message.trim().length < 20}>
          Send appeal
        </Button>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Earnings over the last 30 days: one series, so no legend; the       */
/* Earnings tab is the table view of the same numbers.                 */
/* ------------------------------------------------------------------ */

const DAYS = 30;
const lagosKey = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });

function EarningsChart({ earnings }: { earnings: CreatorDashboardData['earningsHistory'] }) {
  const { points, total, reads } = useMemo(() => {
    const byDay = new Map<string, { amount: number; reads: number }>();
    for (const e of earnings) {
      if (e.status === 'reversed') continue;
      const k = lagosKey(new Date(e.createdAt));
      const cur = byDay.get(k) ?? { amount: 0, reads: 0 };
      cur.amount += e.creatorShareNaira;
      cur.reads += 1;
      byDay.set(k, cur);
    }
    const now = Date.now();
    const days = Array.from({ length: DAYS }, (_, i) => {
      const d = new Date(now - (DAYS - 1 - i) * 86_400_000);
      return { d, ...(byDay.get(lagosKey(d)) ?? { amount: 0, reads: 0 }) };
    });
    return {
      points: days.map(({ d, amount, reads }) => ({
        label: d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Africa/Lagos' }),
        value: amount,
        detail: plural(reads, 'paid read'),
      })),
      total: days.reduce((s, d) => s + d.amount, 0),
      reads: days.reduce((s, d) => s + d.reads, 0),
    };
  }, [earnings]);

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <h2 className="font-sans text-[15px] font-semibold text-ink">Your earnings, last 30 days</h2>
          <p className="mt-0.5 text-[13px] text-ink-3">Your {CREATOR_SHARE_PCT}% share by day, Lagos time. Refunded reads are left out.</p>
        </div>
        <div className="text-right">
          <div className="text-[26px] leading-none font-semibold tracking-tight text-ink">{naira(total)}</div>
          <div className="mt-1 text-xs text-ink-3">from {plural(reads, 'paid read')}</div>
        </div>
      </div>
      <DailyBars
        points={points}
        format={naira}
        lastLabel="Today"
        ariaLabel={`Earnings over the last 30 days: ${naira(total)} from ${plural(reads, 'paid read')}. Details are in the Earnings tab.`}
      />
    </Card>
  );
}

/** First-run checklist: the few things a new creator does before their first paid read. */
function GetStarted({ articles, forceOpen }: { articles: CreatorArticleRow[]; forceOpen: boolean }) {
  const { user, settings } = useSession();
  const key = `mms_getstarted_hidden_${user?.id ?? ''}`;
  const [hidden, setHidden] = useState(() => !forceOpen && window.localStorage.getItem(key) === '1');
  const [resend, setResend] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  if (!user) return null;

  const steps = [
    {
      done: user.emailVerified,
      title: 'Confirm your email',
      body: 'Open the link we emailed you. You need a confirmed email to send stories to the editors.',
      action:
        resend === 'sent' ? (
          <span className="text-[13px] text-positive">Link sent. Check your inbox and spam folder.</span>
        ) : (
          <Button
            variant="secondary"
            size="sm"
            loading={resend === 'sending'}
            onClick={async () => {
              setResend('sending');
              try {
                await api.resendVerification();
                setResend('sent');
              } catch {
                setResend('error');
              }
            }}
          >
            {resend === 'error' ? 'Try again' : 'Send the link again'}
          </Button>
        ),
    },
    {
      done: Boolean(user.avatarUrl && user.bio.trim()),
      title: 'Add your photo and biography',
      body: 'Readers see them on your author page and beside every story you publish.',
      action: (
        <Link to="/account/profile" className={buttonClass('secondary', 'sm')}>
          Add photo and bio
        </Link>
      ),
    },
    {
      done: articles.length > 0,
      title: 'Write your first story',
      body: 'An article, a photo story, a video or a research report. Save a draft any time.',
      action: (
        <div className="flex flex-wrap gap-2">
          <Link to="/studio/articles/new" className={buttonClass('gold', 'sm')}>
            <PenTool className="w-3.5 h-3.5" /> Write a story
          </Link>
          <Link to="/studio/articles/new?type=video" className={buttonClass('secondary', 'sm')}>
            <Film className="w-3.5 h-3.5" /> Upload a video
          </Link>
        </div>
      ),
    },
    {
      done: articles.some((a) => a.status === 'published'),
      title: 'Send it for review',
      body: 'An editor reads every story before it goes live. You get an email when it is published.',
      action: null,
    },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  if (hidden || doneCount === steps.length) return null;

  return (
    <section aria-labelledby="get-started" className="mb-8 rounded-xl border border-line bg-surface">
      <div className="flex items-start justify-between gap-4 px-5 sm:px-6 pt-5">
        <div>
          <h2 id="get-started" className="font-sans text-[17px] font-semibold text-ink">
            Get set up to publish
          </h2>
          <p className="mt-1 text-[13.5px] text-ink-3">
            {doneCount} of {steps.length} done. Payouts run every {settings?.withdrawalDay ?? 'Thursday'}; you add your bank account when you request one.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            window.localStorage.setItem(key, '1');
            setHidden(true);
          }}
          aria-label="Hide these steps"
          className="p-1.5 -mr-1.5 rounded-md text-ink-3 hover:text-ink hover:bg-surface-2 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="mx-5 sm:mx-6 mt-4 h-1.5 rounded-full bg-surface-2 overflow-hidden" aria-hidden="true">
        <div className="h-full bg-brass rounded-full transition-[width]" style={{ width: `${(doneCount / steps.length) * 100}%` }} />
      </div>
      <ol className="mt-2 divide-y divide-line">
        {steps.map((s, i) => (
          <li key={s.title} className="px-5 sm:px-6 py-4 flex flex-wrap items-center gap-x-4 gap-y-3">
            <span
              className={`inline-flex items-center justify-center w-7 h-7 shrink-0 rounded-full text-[12.5px] font-semibold ${
                s.done ? 'bg-positive text-white' : 'border border-line-2 text-ink-3'
              }`}
              aria-hidden="true"
            >
              {s.done ? <Check className="w-4 h-4" strokeWidth={3} /> : i + 1}
            </span>
            <div className="flex-1 min-w-[200px]">
              <div className={`text-[15px] font-semibold ${s.done ? 'text-ink-3 line-through decoration-ink-4' : 'text-ink'}`}>
                {s.title}
                <span className="sr-only">{s.done ? ' (done)' : ''}</span>
              </div>
              {!s.done && <p className="mt-0.5 text-[13.5px] leading-relaxed text-ink-2">{s.body}</p>}
            </div>
            {!s.done && s.action && <div className="w-full sm:w-auto pl-11 sm:pl-0">{s.action}</div>}
          </li>
        ))}
      </ol>
    </section>
  );
}

function PayoutCard({ m, onRequest }: { m: CreatorDashboardData['metrics']; onRequest: () => void }) {
  const ready = m.withdrawableBalanceNaira >= m.minWithdrawalNaira;
  const pct = Math.min(100, (m.withdrawableBalanceNaira / Math.max(1, m.minWithdrawalNaira)) * 100);
  return (
    <section aria-label="Next payout" className="relative overflow-hidden rounded-xl bg-midnight text-paper grain p-6 flex flex-col">
      <div className="absolute inset-0 bg-chart-grid" aria-hidden="true" />
      <SpotPayout className="absolute right-5 top-5 w-24 text-white/35" />
      <div className="relative">
        <div className="eyebrow text-gold">Next payout</div>
        <div className="mt-1 text-[15px] text-paper">{m.isWithdrawalDay ? 'Today is payout day' : m.nextThursdayLabel}</div>

        <div className="mt-6 text-[12.5px] text-mist">Ready to withdraw</div>
        <div className="mt-1 text-[34px] leading-none font-semibold tracking-tight">{naira(m.withdrawableBalanceNaira)}</div>

        {!ready && (
          <div className="mt-5">
            <div className="h-1.5 rounded-full bg-white/10 overflow-hidden" aria-hidden="true">
              <div className="h-full rounded-full bg-gold" style={{ width: `${pct}%` }} />
            </div>
            <p className="mt-2 text-xs text-mist">
              {naira(Math.max(0, m.minWithdrawalNaira - m.withdrawableBalanceNaira))} more to reach the {naira(m.minWithdrawalNaira)} minimum.
            </p>
          </div>
        )}
        <p className="mt-4 text-xs leading-relaxed text-mist">
          Paid every {m.withdrawalDay} by bank transfer. {naira(m.pendingEarningsNaira)} is still clearing; new earnings clear after {m.earningsHoldDays} days.
        </p>
      </div>
      <div className="relative mt-auto pt-6">
        <Button variant={ready ? 'gold' : 'outlineLight'} className="w-full" onClick={onRequest}>
          {ready ? 'Request a payout' : 'See payout details'} <ArrowRight className="w-4 h-4" />
        </Button>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */

function Payouts({ data, onRequested }: { data: CreatorDashboardData; onRequested: (msg: string) => Promise<void> }) {
  const { user } = useSession();
  const m = data.metrics;
  const [banks, setBanks] = useState<Bank[] | null>(null);
  const [verifyAvailable, setVerifyAvailable] = useState(false);
  const [amount, setAmount] = useState(String(Math.floor(m.withdrawableBalanceNaira)));
  const [bankCode, setBankCode] = useState('');
  const [bankName, setBankName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [accountName, setAccountName] = useState('');
  const [resolving, setResolving] = useState(false);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .banks()
      .then((r) => {
        setBanks(r.banks);
        setVerifyAvailable(r.verificationAvailable);
      })
      .catch(() => setBanks([]));
  }, []);

  // Look up the account holder's name as soon as we have a bank and 10 digits.
  useEffect(() => {
    if (!verifyAvailable || !bankCode || !/^\d{10}$/.test(accountNumber)) {
      if (verifyAvailable) setAccountName('');
      return;
    }
    let cancelled = false;
    setResolving(true);
    setResolveError(null);
    api
      .resolveAccount(accountNumber, bankCode)
      .then((r) => !cancelled && setAccountName(r.accountName))
      .catch((err) => !cancelled && (setAccountName(''), setResolveError(errorMessage(err))))
      .finally(() => !cancelled && setResolving(false));
    return () => {
      cancelled = true;
    };
  }, [verifyAvailable, bankCode, accountNumber]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api.requestWithdrawal({
        amountNaira: Number(amount),
        bankCode: bankCode || null,
        bankName: bankName || banks?.find((b) => b.code === bankCode)?.name || '',
        accountNumber,
        accountName,
      });
      await onRequested(`Payout ${r.withdrawalRef} requested. ${r.message}`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const canRequest = m.withdrawableBalanceNaira >= m.minWithdrawalNaira;

  return (
    <div className="grid lg:grid-cols-[380px_minmax(0,1fr)] gap-6 items-start">
      <Card className="p-5 sm:p-6">
        <h3 className="font-sans text-[15px] font-semibold text-ink">Request a payout</h3>
        <p className="mt-1 text-[13px] leading-relaxed text-ink-3">
          Payouts go out on <strong className="text-ink-2">{m.withdrawalDay}s</strong> (Lagos time).{' '}
          {m.isWithdrawalDay ? 'Today is payout day.' : `Requests made now are paid on ${m.nextThursdayLabel}.`} Minimum {naira(m.minWithdrawalNaira)}. New earnings clear after{' '}
          {m.earningsHoldDays} days.
        </p>
        <form onSubmit={submit} className="mt-5 space-y-4">
          {user && !user.emailVerified && <Alert tone="warning">Confirm your email address before requesting a payout.</Alert>}
          <Field label="Amount (₦)" hint={`Available: ${naira(m.withdrawableBalanceNaira)}`}>
            {(id) => (
              <Input id={id} type="number" min={m.minWithdrawalNaira} max={m.withdrawableBalanceNaira} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className="font-mono" />
            )}
          </Field>
          {banks === null ? (
            <Spinner label="Loading banks…" />
          ) : banks.length > 0 ? (
            <Field label="Bank">
              {(id) => (
                <Select id={id} value={bankCode} onChange={(e) => setBankCode(e.target.value)} required>
                  <option value="">Choose your bank</option>
                  {banks.map((b) => (
                    <option key={b.code} value={b.code}>
                      {b.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          ) : (
            <Field label="Bank name">{(id) => <Input id={id} value={bankName} onChange={(e) => setBankName(e.target.value)} required />}</Field>
          )}
          <Field label="Account number (NUBAN)">
            {(id) => (
              <Input
                id={id}
                inputMode="numeric"
                maxLength={10}
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, ''))}
                required
                className="font-mono tracking-wider"
                placeholder="0123456789"
              />
            )}
          </Field>
          {verifyAvailable ? (
            <div className="rounded-md bg-surface-2/60 px-3 py-2.5 text-sm">
              {resolving ? (
                <span className="text-ink-3">Checking the account name…</span>
              ) : accountName ? (
                <span className="inline-flex items-center gap-2 text-ink">
                  <BadgeCheck className="w-4 h-4 text-positive" aria-hidden="true" /> {accountName}
                </span>
              ) : resolveError ? (
                <span className="text-negative">{resolveError}</span>
              ) : (
                <span className="text-ink-3">We confirm the account name with your bank.</span>
              )}
            </div>
          ) : (
            <Field label="Account name">{(id) => <Input id={id} value={accountName} onChange={(e) => setAccountName(e.target.value)} required />}</Field>
          )}
          {error && <Alert tone="error">{error}</Alert>}
          <Button type="submit" size="lg" loading={busy} disabled={!canRequest || !user?.emailVerified || (verifyAvailable && !accountName)} className="w-full">
            Request payout
          </Button>
          {!canRequest && <p className="text-xs text-ink-3">You can request a payout once {naira(m.minWithdrawalNaira)} has cleared.</p>}
        </form>
      </Card>

      <div>
        <h3 className="font-sans text-[15px] font-semibold text-ink mb-3">Payout history</h3>
        {data.withdrawals.length === 0 ? (
          <Card>
            <EmptyState title="No payouts yet">Your requests and their progress will show here, from requested to paid.</EmptyState>
          </Card>
        ) : (
          <Card className="px-2 sm:px-3 py-1">
            <Table>
              <thead>
                <tr>
                  <th>Requested</th>
                  <th className="text-right">Amount</th>
                  <th>Account</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {data.withdrawals.map((w) => (
                  <tr key={w.id}>
                    <td className="whitespace-nowrap">
                      <div className="text-ink-2">{dateTime(w.requestedAt)}</div>
                      <div className="font-mono text-[10.5px] text-ink-4">{w.withdrawalRef}</div>
                    </td>
                    <td className="text-right font-mono tabular-nums text-ink">{naira(w.amountNaira)}</td>
                    <td>
                      <div className="text-ink">
                        {w.bankName} <span className="font-mono text-ink-3">••••{w.accountNumber.slice(-4)}</span>
                      </div>
                      <div className="text-xs text-ink-3">{w.accountName}</div>
                    </td>
                    <td>
                      <Badge tone={statusTone(w.status)} dot>
                        {WITHDRAWAL_STATUS_LABEL[w.status]}
                      </Badge>
                      {(w.failureReason || (w.status === 'rejected' && w.adminNote)) && <div className="mt-1.5 text-xs text-ink-3 max-w-[240px]">{w.failureReason ?? w.adminNote}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
        )}
      </div>
    </div>
  );
}
