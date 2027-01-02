import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { AlertTriangle, ArrowLeft, CheckCircle2, ExternalLink, Mail, PencilLine, Phone, ShieldCheck, Sparkles, XCircle } from 'lucide-react';
import { MarkdownEditor } from '../../components/MarkdownEditor.tsx';
import { FREE_PARAGRAPHS } from '../../lib/text.ts';
import { VerifiedBadge } from '../../components/VerifiedBadge.tsx';
import { CategoryLabel } from '../../components/ArticleCard.tsx';
import { Alert, Badge, Button, buttonClass, Card, EmptyState, errorMessage, Field, Input, Modal, Page, Select, Spinner, statusTone, Textarea } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { getCategoryTheme } from '../../lib/categoryTheme.ts';
import { ARTICLE_STATUS_LABEL, dateTime, timeAgo } from '../../lib/format.ts';
import { useSession } from '../../lib/session.tsx';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import {
  ARTICLE_CATEGORIES,
  CONTENT_TYPES,
  STORY_FORMATS,
  SUBMISSION_DECLARATIONS,
  type AdminArticleRow,
  type AiAssessment,
  type ArticleCategory,
  type ArticleStatus,
  type EditableStory,
  type QualityCheck,
} from '../../types/mms.ts';
import { NoteDialog, useAdminAction, type NoteRequest } from './shared.tsx';

/** The editorial process, in the order a story moves through it. */
const STAGES: Array<{ id: ArticleStatus; label: string; empty: string }> = [
  { id: 'pending_review', label: 'Submitted', empty: 'No new submissions. New stories arrive here, and you get an email for each one.' },
  { id: 'in_review', label: 'Under review', empty: 'Nothing is being reviewed right now. Pick a story up from Submitted.' },
  { id: 'rejected', label: 'Revision required', empty: 'No stories are waiting on their writers.' },
  { id: 'approved', label: 'Approved', empty: 'No approved stories are waiting to be published.' },
  { id: 'declined', label: 'Rejected', empty: 'No rejected stories.' },
  { id: 'published', label: 'Published', empty: 'Nothing has been published yet.' },
];

/** The MMS Editorial Department: every submission, the full submission form, the quality check and the decision. */
export function EditorialPage() {
  useDocumentTitle('Editorial desk');
  const { user } = useSession();
  const [params, setParams] = useSearchParams();
  const stage = (STAGES.find((s) => s.id === params.get('stage'))?.id ?? 'pending_review') as ArticleStatus;
  const [rows, setRows] = useState<AdminArticleRow[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [selectedId, setSelectedId] = useState<string | null>(params.get('story'));
  const [note, setNote] = useState<NoteRequest | null>(null);

  const load = useCallback(async () => {
    const [list, c] = await Promise.all([api.admin.articles(stage), api.admin.articleCounts()]);
    setRows(list.articles);
    setCounts(c.counts);
  }, [stage]);
  const { run, busyId, feedback, setError } = useAdminAction(load);

  useEffect(() => {
    setRows(null);
    load().catch((err) => setError(err instanceof Error ? err.message : 'Could not load the submissions.'));
  }, [load, setError]);

  const pickStage = (id: ArticleStatus) => {
    setSelectedId(null);
    setParams({ stage: id }, { replace: true });
  };
  const selected = rows?.find((r) => r.id === selectedId) ?? null;

  return (
    <Page>
      <div className="flex flex-wrap items-end justify-between gap-4 pb-6 mb-6 border-b border-line">
        <div>
          <div className="eyebrow text-brass-ink mb-3">MMS Editorial Department</div>
          <h1 className="text-[34px] sm:text-[42px] leading-[1.05] font-medium text-ink">Editorial desk</h1>
          <p className="mt-3 text-[15px] text-ink-2">Your story. Our editorial process. Quality before publication.</p>
        </div>
        <Link to="/admin" className={buttonClass('secondary')}>
          <ShieldCheck className="w-4 h-4" /> {user?.role === 'admin' ? 'Admin console' : 'Staff desk'}
        </Link>
      </div>

      {/* The pipeline: one tab per status, with how many stories are at each */}
      <div role="tablist" aria-label="Editorial stages" className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2 mb-6">
        {STAGES.map((s) => {
          const on = s.id === stage;
          const n = counts[s.id] ?? 0;
          return (
            <button
              key={s.id}
              role="tab"
              type="button"
              aria-selected={on}
              onClick={() => pickStage(s.id)}
              className={`rounded-lg border px-3.5 py-3 text-left cursor-pointer transition-colors ${on ? 'border-ink bg-ink text-canvas' : 'border-line bg-surface hover:border-line-2'}`}
            >
              <div className={`font-serif text-[26px] leading-none tabular-nums ${on ? '' : 'text-ink'}`}>{n}</div>
              <div className={`mt-1.5 text-[12.5px] font-medium ${on ? 'text-canvas/80' : 'text-ink-3'}`}>{s.label}</div>
            </button>
          );
        })}
      </div>

      {feedback}

      {!rows ? (
        <Spinner />
      ) : rows.length === 0 ? (
        <EmptyState title={`Nothing in ${STAGES.find((s) => s.id === stage)?.label}`}>{STAGES.find((s) => s.id === stage)?.empty}</EmptyState>
      ) : (
        <div className="grid lg:grid-cols-[340px_minmax(0,1fr)] gap-5 items-start">
          {/* The list; on phones it gives way to the open submission */}
          <ul className={`space-y-2 ${selected ? 'hidden lg:block' : ''}`}>
            {rows.map((a) => {
              const issues = a.qualityCheck?.checks.filter((c) => c.result !== 'pass').length ?? 0;
              const on = a.id === selectedId;
              return (
                <li key={a.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(a.id)}
                    aria-current={on ? 'true' : undefined}
                    className={`w-full text-left rounded-lg border px-4 py-3 cursor-pointer transition-colors ${on ? 'border-ink bg-surface shadow-sm' : 'border-line bg-surface hover:border-line-2'}`}
                  >
                    <CategoryLabel category={a.category} />
                    <div className="mt-1 font-serif text-[16.5px] leading-snug text-ink line-clamp-2">{a.title}</div>
                    <div className="mt-1 text-xs text-ink-3">
                      {a.authorName}
                      {a.authorPremium && <VerifiedBadge size="xs" className="ml-1" />} · {a.submittedAt ? timeAgo(a.submittedAt) : 'not submitted'}
                    </div>
                    {a.qualityCheck && (
                      <div className={`mt-1.5 text-xs font-medium ${issues ? 'text-caution' : 'text-positive'}`}>
                        {issues ? `${issues} quality note${issues === 1 ? '' : 's'}` : 'Quality check passed'}
                      </div>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>

          {selected ? (
            <SubmissionView
              a={selected}
              busy={busyId === selected.id}
              onBack={() => setSelectedId(null)}
              act={async (fn, done, to) => {
                // After a decision, follow the story to the stage it moved to.
                let moved = false;
                await run(
                  selected.id,
                  async () => {
                    await fn();
                    moved = true;
                  },
                  done
                );
                if (moved && to && to !== stage) setParams({ stage: to }, { replace: true });
              }}
              askNote={setNote}
            />
          ) : (
            <Card className="hidden lg:flex p-10 items-center justify-center text-center text-[14px] text-ink-3 min-h-[280px]">
              Choose a submission on the left to read the submission form, the quality check and decide.
            </Card>
          )}
        </div>
      )}
      <NoteDialog request={note} onClose={() => setNote(null)} />
    </Page>
  );
}

function SubmissionView({
  a,
  busy,
  onBack,
  act,
  askNote,
}: {
  a: AdminArticleRow;
  busy: boolean;
  onBack: () => void;
  act: (fn: () => Promise<unknown>, done: string, to?: ArticleStatus) => Promise<void>;
  askNote: (r: NoteRequest) => void;
}) {
  const [editing, setEditing] = useState(false);
  const format = STORY_FORMATS.find((f) => f.id === a.storyFormat)?.label ?? 'Not given';
  const type = CONTENT_TYPES.find((t) => t.id === a.contentType)?.label ?? a.contentType;
  const revision = () =>
    askNote({
      title: 'Revision required',
      label: 'What should the writer change? They see this note and can resubmit.',
      confirmLabel: 'Send for revision',
      minLength: 5,
      placeholder: 'For example: add the source for the 2025 figures and tighten the opening.',
      onSubmit: (n) => act(() => api.admin.rejectArticle(a.id, n), 'Sent back for revision. The writer has been emailed.', 'rejected'),
    });
  const reject = () =>
    askNote({
      title: 'Reject this submission',
      label: 'Why it will not be published (the writer sees this and can appeal)',
      confirmLabel: 'Reject',
      danger: true,
      minLength: 5,
      onSubmit: (n) => act(() => api.admin.declineArticle(a.id, n), 'Submission rejected. The writer has been emailed.', 'declined'),
    });

  return (
    <div className="space-y-4 min-w-0">
      <button type="button" onClick={onBack} className="lg:hidden inline-flex items-center gap-1.5 text-sm text-ink-3 hover:text-ink cursor-pointer">
        <ArrowLeft className="w-4 h-4" /> All submissions
      </button>

      <Card className="p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={statusTone(a.status)} dot>
            {ARTICLE_STATUS_LABEL[a.status]}
          </Badge>
          {a.submittedAt && <span className="text-xs text-ink-3">Submitted {dateTime(a.submittedAt)}</span>}
        </div>
        <h2 className="mt-3 font-serif text-[26px] sm:text-[30px] leading-tight text-ink">{a.title}</h2>
        <p className="mt-1.5 text-[15px] text-ink-2">{a.subtitle}</p>
        {a.reviewNote && (
          <div className="mt-3 rounded-md bg-caution-soft px-3 py-2 text-[13px] text-ink-2">
            <span className="font-semibold text-caution">Editor’s note:</span> {a.reviewNote}
          </div>
        )}

        {/* The decision */}
        <div className="mt-5 flex flex-wrap gap-2">
          {a.status === 'pending_review' && (
            <Button loading={busy} onClick={() => act(() => api.admin.startReview(a.id), 'Marked as under review. The writer can see it.', 'in_review')}>
              Start review
            </Button>
          )}
          {(a.status === 'pending_review' || a.status === 'in_review' || a.status === 'rejected') && (
            <>
              <Button variant={a.status === 'pending_review' ? 'secondary' : 'primary'} loading={busy && a.status !== 'pending_review'} onClick={() => act(() => api.admin.approveArticle(a.id), `Approved and published “${a.title}”.`, 'published')}>
                Approve and publish
              </Button>
              <Button variant="secondary" onClick={() => act(() => api.admin.approveArticle(a.id, false), 'Approved. Publish it when you are ready.', 'approved')}>
                Approve, publish later
              </Button>
            </>
          )}
          {a.status === 'approved' && (
            <Button loading={busy} onClick={() => act(() => api.admin.approveArticle(a.id), `Published “${a.title}”.`, 'published')}>
              Publish now
            </Button>
          )}
          {(a.status === 'pending_review' || a.status === 'in_review' || a.status === 'approved') && (
            <Button variant="secondary" onClick={revision}>
              Request revision
            </Button>
          )}
          {(a.status === 'pending_review' || a.status === 'in_review' || a.status === 'approved' || a.status === 'rejected') && (
            <Button variant="danger" onClick={reject}>
              Reject
            </Button>
          )}
          {['pending_review', 'in_review', 'approved', 'rejected', 'published'].includes(a.status) && (
            <Button variant="secondary" onClick={() => setEditing(true)}>
              <PencilLine className="w-4 h-4" /> Edit story
            </Button>
          )}
          <Link to={`/articles/${a.slug}`} target="_blank" rel="noopener" className={buttonClass('ghost')}>
            Read the full story <ExternalLink className="w-3.5 h-3.5" />
          </Link>
        </div>
      </Card>
      {editing && (
        <StoryEditDialog
          key={`edit-${a.id}`}
          article={a}
          onClose={() => setEditing(false)}
          onSaved={(changed) => {
            setEditing(false);
            void act(async () => undefined, changed.length ? `Saved your edits (${changed.join(', ')}). They are in the audit log.` : 'No changes to save.');
          }}
        />
      )}

      <QualityPanel q={a.qualityCheck} />
      {a.authorPremium && <AiAssessmentPanel key={a.id} articleId={a.id} initial={a.aiAssessment} />}

      <Card className="p-5 sm:p-6">
        <SectionHead n={1} title="Author details" />
        <dl className="mt-3 grid sm:grid-cols-2 gap-x-6 gap-y-3 text-[14px]">
          <Item label="Full name" value={a.authorFullName} />
          <Item label="Pen name" value={a.authorName !== a.authorFullName ? a.authorName : '—'} />
          <Item
            label="Email address"
            value={
              <a href={`mailto:${a.authorEmail}`} className="inline-flex items-center gap-1.5 text-brass-ink hover:underline">
                <Mail className="w-3.5 h-3.5" /> {a.authorEmail}
              </a>
            }
          />
          <Item
            label="Phone number"
            value={
              a.authorPhone ? (
                <a href={`tel:${a.authorPhone.replace(/[^\d+]/g, '')}`} className="inline-flex items-center gap-1.5 text-brass-ink hover:underline">
                  <Phone className="w-3.5 h-3.5" /> {a.authorPhone}
                </a>
              ) : (
                <span className="text-ink-4">Not added</span>
              )
            }
          />
        </dl>
        <Link to={`/authors/${a.authorId}`} target="_blank" rel="noopener" className="mt-3 inline-flex items-center gap-1 text-[13px] font-medium text-ink-3 hover:text-ink">
          Author page <ExternalLink className="w-3.5 h-3.5" />
        </Link>
      </Card>

      <Card className="p-5 sm:p-6">
        <SectionHead n={2} title="Story details" />
        <dl className="mt-3 grid sm:grid-cols-2 gap-x-6 gap-y-3 text-[14px]">
          <Item label="Story category" value={getCategoryTheme(a.category).short} />
          <Item label="Story format" value={format} />
          <Item label="New or continuation" value={a.isContinuation ? 'Continuation' : 'New story'} />
          <Item label="Chapter number" value={a.chapterNumber ? String(a.chapterNumber) : '—'} />
          <Item label="Story type" value={type} />
          <Item label="Access" value={a.accessType === 'free' ? 'Free' : `Premium${a.priceCredits ? ` · ${a.priceCredits} credits (set by an editor)` : ''}`} />
        </dl>
      </Card>

      <Card className="p-5 sm:p-6">
        <SectionHead n={3} title="Story summary" />
        {a.summary ? (
          <p className="mt-3 text-[15px] leading-relaxed text-ink-2 whitespace-pre-line">{a.summary}</p>
        ) : (
          <p className="mt-3 text-[14px] text-ink-4">No summary. This story was sent before the submission form asked for one.</p>
        )}
      </Card>

      <Card className="p-5 sm:p-6">
        <SectionHead n={5} title="Author declaration" />
        <ul className="mt-3 space-y-2">
          {SUBMISSION_DECLARATIONS.map((d) => {
            const ok = a.declarationsAccepted || (d.id === 'ownership' && a.rightsDeclared);
            return (
              <li key={d.id} className="flex items-start gap-2.5 text-[14px] text-ink-2">
                {ok ? <CheckCircle2 className="w-4 h-4 mt-0.5 text-positive shrink-0" /> : <XCircle className="w-4 h-4 mt-0.5 text-negative shrink-0" />}
                {d.label}
                <span className="sr-only">{ok ? '(confirmed)' : '(not confirmed)'}</span>
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}

const RECOMMENDATION: Record<AiAssessment['recommendation'], { label: string; tone: 'green' | 'amber' | 'red' }> = {
  approve: { label: 'Suggests approving', tone: 'green' },
  revise: { label: 'Suggests a revision', tone: 'amber' },
  decline: { label: 'Suggests declining', tone: 'red' },
};

/**
 * For Premium writers: the AI's first assessment of the submission, run in the background when it
 * arrives. It is advice for the editor, who makes the decision; it is never shown to the writer.
 */
function AiAssessmentPanel({ articleId, initial }: { articleId: string; initial: AiAssessment | null }) {
  const [a, setA] = useState<AiAssessment | null>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rerun = async () => {
    setBusy(true);
    setError(null);
    try {
      setA((await api.admin.runAiAssessment(articleId)).assessment);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-sans text-[13px] font-semibold uppercase tracking-[0.06em] text-ink inline-flex items-center gap-1.5">
          <Sparkles className="w-4 h-4 text-brass-ink" /> AI assessment <VerifiedBadge size="xs" className="ml-0.5" />
        </h3>
        <div className="flex items-center gap-2">
          {a?.ranAt && (
            <span className="text-xs text-ink-3">
              {a.provider} · {timeAgo(a.ranAt)}
            </span>
          )}
          <Button size="sm" variant="ghost" onClick={rerun} loading={busy}>
            {a ? 'Run again' : 'Run now'}
          </Button>
        </div>
      </div>
      {error && <Alert tone="error" className="mt-3">{error}</Alert>}
      {!a ? (
        <p className="mt-2 text-[13.5px] text-ink-3">The writer is a Premium member. Their assessment runs in the background when the story is submitted; refresh in a minute, or run it now.</p>
      ) : a.status === 'failed' ? (
        <p className="mt-2 text-[13.5px] text-negative">The assessment did not finish: {a.error ?? 'the AI provider did not answer'}. Run it again, or review as usual.</p>
      ) : (
        <div className="mt-3 space-y-3 text-[13.5px]">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-mono text-[26px] font-semibold text-ink leading-none">{a.score}</span>
            <Badge tone={RECOMMENDATION[a.recommendation].tone}>{RECOMMENDATION[a.recommendation].label}</Badge>
          </div>
          <p className="text-ink-2 leading-relaxed">{a.summary}</p>
          <div className="grid sm:grid-cols-2 gap-4">
            {a.strengths.length > 0 && (
              <div>
                <div className="text-xs font-semibold text-ink-3 uppercase tracking-wide">Strengths</div>
                <ul className="mt-1 list-disc pl-5 space-y-0.5 text-ink-2">
                  {a.strengths.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              </div>
            )}
            {a.concerns.length > 0 && (
              <div>
                <div className="text-xs font-semibold text-ink-3 uppercase tracking-wide">Concerns</div>
                <ul className="mt-1 list-disc pl-5 space-y-0.5 text-ink-2">
                  {a.concerns.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          {a.policyFlags.length > 0 && (
            <div className="rounded-md bg-negative-soft px-3 py-2">
              <div className="text-xs font-semibold text-negative uppercase tracking-wide">Policy flags</div>
              <ul className="mt-1 list-disc pl-5 space-y-0.5 text-ink-2">
                {a.policyFlags.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </div>
          )}
          {a.factChecks.length > 0 && (
            <div>
              <div className="text-xs font-semibold text-ink-3 uppercase tracking-wide">Claims to verify</div>
              <ul className="mt-1 list-disc pl-5 space-y-0.5 text-ink-2">
                {a.factChecks.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-[11.5px] text-ink-4">AI advice can be wrong. The decision is yours.</p>
        </div>
      )}
    </Card>
  );
}

/**
 * The editor's pen: headline, subtitle, summary, section and the story text. The first paragraphs
 * stay the free part for readers. For a live story, the changes show straight away.
 */
function StoryEditDialog({ article, onClose, onSaved }: { article: AdminArticleRow; onClose: () => void; onSaved: (changed: string[]) => void }) {
  const [story, setStory] = useState<EditableStory | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    api.admin
      .storyContent(article.id)
      .then((r) => setStory(r.story))
      .catch((err) => setError(errorMessage(err)));
  }, [article.id]);
  const set = <K extends keyof EditableStory>(k: K, v: EditableStory[K]) => setStory((s) => (s ? { ...s, [k]: v } : s));
  const save = async () => {
    if (!story) return;
    setSaving(true);
    setError(null);
    try {
      const r = await api.admin.editStory(article.id, { ...story, note });
      onSaved(r.changed);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={`Edit “${article.title}”`}
      width="max-w-3xl"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-ink-3">{article.status === 'published' ? 'This story is live: readers see your changes straight away.' : 'The writer sees your changes in their studio.'}</span>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={save} loading={saving} disabled={!story}>
              Save changes
            </Button>
          </div>
        </div>
      }
    >
      {!story ? (
        error ? <Alert tone="error">{error}</Alert> : <Spinner />
      ) : (
        <div className="space-y-4">
          <Field label="Headline">{(id) => <Textarea id={id} rows={2} value={story.title} onChange={(e) => set('title', e.target.value.replace(/\n/g, ' '))} className="font-serif text-[18px]" />}</Field>
          <Field label="Subtitle">{(id) => <Textarea id={id} rows={2} value={story.subtitle} onChange={(e) => set('subtitle', e.target.value.replace(/\n/g, ' '))} />}</Field>
          <Field label="Section">
            {(id) => (
              <Select id={id} value={story.category} onChange={(e) => set('category', e.target.value as ArticleCategory)}>
                {ARTICLE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Story" hint={`The first ${FREE_PARAGRAPHS} paragraphs are free for every reader; the rest is for readers who unlock the story.`}>
            {(id) => <MarkdownEditor id={id} value={story.fullContent} onChange={(v) => set('fullContent', v)} rows={16} allowImages={false} />}
          </Field>
          <Field label="Summary for the editors" hint="The writer’s 100 to 200 word summary.">
            {(id) => <Textarea id={id} rows={4} value={story.summary} onChange={(e) => set('summary', e.target.value)} />}
          </Field>
          <Field label="Note for the audit log (optional)" hint="What you changed and why. Only staff see it.">
            {(id) => <Input id={id} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="For example: tightened the opening, fixed the port names." />}
          </Field>
          {error && <Alert tone="error">{error}</Alert>}
        </div>
      )}
    </Modal>
  );
}

/** The automated first look, so the editor knows where to read closely. */
function QualityPanel({ q }: { q: QualityCheck | null }) {
  if (!q) {
    return (
      <Card className="p-5 text-[13.5px] text-ink-3">The automated quality check runs when a story is submitted. This one was sent before it existed.</Card>
    );
  }
  const issues = q.checks.filter((c) => c.result !== 'pass').length;
  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-sans text-[13px] font-semibold uppercase tracking-[0.06em] text-ink">Automated quality check</h3>
        <span className="text-xs text-ink-3">
          {q.wordCount.toLocaleString('en-NG')} words · {issues ? `${issues} to look at` : 'all clear'} · {timeAgo(q.ranAt)}
        </span>
      </div>
      <ul className="mt-3 divide-y divide-line">
        {q.checks.map((c) => (
          <li key={c.id} className="flex items-start gap-3 py-2.5">
            {c.result === 'pass' ? (
              <CheckCircle2 className="w-4 h-4 mt-0.5 text-positive shrink-0" />
            ) : c.result === 'warn' ? (
              <AlertTriangle className="w-4 h-4 mt-0.5 text-caution shrink-0" />
            ) : (
              <XCircle className="w-4 h-4 mt-0.5 text-negative shrink-0" />
            )}
            <div className="min-w-0 text-[13.5px]">
              <span className="font-semibold text-ink">{c.label}</span> <span className="text-ink-2">{c.detail}</span>
              {c.id === 'originality' && q.closestMatch && (
                <Link to={`/articles/${q.closestMatch.slug}`} target="_blank" rel="noopener" className="ml-1.5 inline-flex items-center gap-1 text-brass-ink hover:underline">
                  Compare <ExternalLink className="w-3 h-3" />
                </Link>
              )}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function SectionHead({ n, title }: { n: number; title: string }) {
  return (
    <h3 className="flex items-center gap-2.5 font-sans text-[13px] font-semibold uppercase tracking-[0.06em] text-ink">
      <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-midnight text-gold text-[11.5px]" aria-hidden="true">
        {n}
      </span>
      {title}
    </h3>
  );
}

function Item({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-ink-3">{label}</dt>
      <dd className="mt-0.5 text-ink">{value}</dd>
    </div>
  );
}
