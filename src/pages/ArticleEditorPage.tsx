import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AiSuggest, useAiAssist } from '../components/AiAssist.tsx';
import { AiEditorPanel } from '../components/AiEditorPanel.tsx';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { ArrowDown, ArrowUp, Check, CheckCircle2, ChevronLeft, Circle, ExternalLink, FileText, FileUp, Film, Image as ImageIcon, Lock, Newspaper, Trash2, Unlock, X } from 'lucide-react';
import { CoverArt } from '../components/art/CoverArt.tsx';
import { CategoryLabel } from '../components/ArticleCard.tsx';
import { ImageUploadButton } from '../components/ImageUpload.tsx';
import { AiCoverButton } from '../components/AiCoverButton.tsx';
import { AiCoverLabel } from '../components/ArticleCard.tsx';
import { isAiCover } from '../lib/aiCover.ts';
import { MarkdownEditor } from '../components/MarkdownEditor.tsx';
import { formatBytes, formatDuration, MediaUploadButton } from '../components/MediaUpload.tsx';
import { Alert, Badge, Button, buttonClass, Card, errorMessage, Field, Input, Page, Select, Skeleton, statusTone, Textarea } from '../components/ui.tsx';
import { convertDocx, MAX_DOCX_BYTES, type ImportedDoc } from '../lib/docx.ts';
import { getCategoryTheme } from '../lib/categoryTheme.ts';
import { COVERAGE_AREAS, coverageLabel } from '../lib/coverage.ts';
import { api, type ArticleInput } from '../lib/api.ts';
import { ARTICLE_STATUS_LABEL, date, naira } from '../lib/format.ts';
import { useSession } from '../lib/session.tsx';
import { useToast } from '../components/Toast.tsx';
import { countWords, FREE_PARAGRAPHS, freeOpening, stripMarkdown, wholeStory } from '../lib/text.ts';
import { CREATOR_REVENUE_SHARE, CREATOR_SHARE_PCT, estimateReadTimeMinutes } from '../lib/walletEngine.ts';
import { useDocumentTitle } from '../lib/useDocumentTitle.ts';
import {
  ARTICLE_CATEGORIES,
  CONTENT_TYPES,
  IN_EDITORIAL_REVIEW,
  STORY_FORMATS,
  SUBMISSION_DECLARATIONS,
  type ArticleCategory,
  type ArticleStatus,
  type ContentType,
  type EditableArticle,
  type MediaAssetDto,
} from '../types/mms.ts';

const EMPTY: Omit<ArticleInput, 'action'> = {
  title: '',
  subtitle: '',
  category: 'Single story',
  readTimeMinutes: 5,
  previewContent: '',
  fullContent: '',
  coverImageUrl: null,
  contentType: 'article',
  accessType: 'premium',
  tags: [],
  sourceReferences: '',
  gallery: [],
  video: null,
  attachmentAssetId: null,
  rightsDeclared: false,
  summary: '',
  storyFormat: null,
  isContinuation: false,
  chapterNumber: null,
  declarations: [],
};

const FORMAT_ICON: Record<ContentType, typeof Newspaper> = { article: Newspaper, photo: ImageIcon, video: Film, report: FileText };

export function ArticleEditorPage() {
  const { id } = useParams();
  const isNew = !id;
  useDocumentTitle(isNew ? 'New story' : 'Edit story');
  const navigate = useNavigate();
  const { user, settings } = useSession();
  const [params] = useSearchParams();
  // /studio/articles/new?type=video opens the editor with that format already chosen.
  const [form, setForm] = useState(() => {
    const type = params.get('type');
    return CONTENT_TYPES.some((t) => t.id === type) ? { ...EMPTY, contentType: type as ContentType } : EMPTY;
  });
  const [existing, setExisting] = useState<EditableArticle | null>(null);
  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState<'draft' | 'submit' | null>(null);
  /** Only for a story that could not be loaded; everything else pops up over the page. */
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const [assets, setAssets] = useState<{ attachment: MediaAssetDto | null; video: MediaAssetDto | null; captions: MediaAssetDto | null }>({
    attachment: null,
    video: null,
    captions: null,
  });

  useEffect(() => {
    if (!id) return;
    api
      .creatorArticle(id)
      .then(({ article }) => {
        setExisting(article);
        setForm({
          title: article.title,
          subtitle: article.subtitle,
          category: article.category,
          readTimeMinutes: article.readTimeMinutes,
          // One story text: an older story's separate preview is put back in front when it was not part of it.
          previewContent: '',
          fullContent: wholeStory(article.previewContent, article.fullContent),
          coverImageUrl: article.coverImageUrl,
          contentType: article.contentType,
          accessType: article.accessType,
          tags: article.tags,
          sourceReferences: article.sourceReferences,
          gallery: article.gallery,
          video: article.video,
          attachmentAssetId: article.attachment?.id ?? null,
          rightsDeclared: article.rightsDeclared,
          summary: article.summary,
          storyFormat: article.storyFormat,
          isContinuation: article.isContinuation,
          chapterNumber: article.chapterNumber,
          declarations: article.declarations,
        });
        setAssets({ attachment: article.attachment, video: article.videoAsset, captions: article.captionsAsset });
      })
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoading(false));
  }, [id]);

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }));

  const save = async (action: 'draft' | 'submit') => {
    setSaving(action);
    try {
      const input = { ...form, rightsDeclared: form.rightsDeclared || form.declarations.includes('ownership'), action };
      const r = isNew ? await api.createArticle(input) : await api.updateArticle(id!, input);
      if (isNew) {
        if (r.status === 'draft') {
          toast('Draft saved. Only you can see it until you submit it.');
          navigate(`/studio/articles/${r.articleId}/edit`, { replace: true });
        } else {
          toast(r.status === 'published' ? 'Your story is live.' : 'Submitted for editorial review. We have emailed you a receipt, and the editors have been told.');
          navigate('/studio?tab=stories');
        }
        return;
      }
      setExisting((e) => (e ? { ...e, status: r.status, reviewNote: r.status === 'pending_review' ? null : e.reviewNote } : e));
      toast(
        r.status === 'published'
          ? 'Saved. Your story is live.'
          : r.status === 'pending_review'
            ? 'Submitted for editorial review. We’ll email you when an editor has decided.'
            : 'Draft saved.'
      );
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setSaving(null);
    }
  };

  // Hooks run before the loading view returns early, so every render calls them in the same order.
  const aiStory = {
    articleId: existing?.id ?? null,
    title: form.title,
    subtitle: form.subtitle,
    summary: form.summary,
    previewContent: form.previewContent,
    fullContent: form.fullContent,
    category: form.category,
    contentType: form.contentType,
    sourceReferences: form.sourceReferences,
    tags: form.tags,
  };
  const { assist, upgradeModal } = useAiAssist(aiStory);

  if (loading)
    return (
      <Page>
        <div className="grid lg:grid-cols-[minmax(0,1fr)_320px] gap-8">
          <Skeleton className="h-[640px] rounded-xl" />
          <Skeleton className="h-[420px] rounded-xl" />
        </div>
      </Page>
    );

  const status = existing?.status ?? 'draft';
  const isFree = form.accessType === 'free';
  const cost = isFree ? 0 : (existing?.priceCredits ?? settings?.categoryCredits[form.category as ArticleCategory]);
  const hasMedia = form.gallery.length > 0 || Boolean(form.video) || Boolean(form.attachmentAssetId) || Boolean(form.coverImageUrl);
  const creditValue = settings?.creditValueNaira ?? 10;
  const submitLabel =
    status === 'published' ? 'Save changes' : IN_EDITORIAL_REVIEW.includes(status) ? 'Update submission' : 'Submit for editorial review';
  const summaryWords = countWords(form.summary);
  const needsChapter = form.storyFormat === 'chapter' || form.isContinuation;
  const words = `${form.previewContent} ${form.fullContent}`.trim().split(/\s+/).filter(Boolean).length;
  const locked = Boolean(saving) || status === 'archived' || status === 'taken_down' || status === 'declined';

  return (
    <>
      {upgradeModal}
      {/* Writing toolbar: where you are, the story's state and the two actions. */}
      <div className="sticky top-16 z-30 border-b border-line bg-canvas/90 backdrop-blur supports-[backdrop-filter]:bg-canvas/75">
        <div className="max-w-page mx-auto px-5 sm:px-8 h-14 flex items-center gap-3">
          <Link to="/studio" className="inline-flex items-center gap-1 text-sm text-ink-3 hover:text-ink shrink-0">
            <ChevronLeft className="w-4 h-4" /> <span className="hidden sm:inline">Studio</span>
          </Link>
          <span className="text-line-2 hidden sm:inline" aria-hidden="true">/</span>
          <h1 className="font-sans text-sm font-semibold text-ink truncate">{isNew ? 'New story' : form.title || 'Untitled story'}</h1>
          <Badge tone={statusTone(status)} dot>
            {ARTICLE_STATUS_LABEL[status]}
          </Badge>
          <span className="hidden md:inline text-xs text-ink-3 font-mono ml-1">{words.toLocaleString('en-NG')} words</span>
          <div className="ml-auto flex items-center gap-2">
            {existing?.status === 'published' && (
              <span className="hidden sm:inline-flex">
                <Link to={`/articles/${existing.slug}`} className={buttonClass('ghost', 'sm')}>
                  View live <ExternalLink className="w-3.5 h-3.5" />
                </Link>
              </span>
            )}
            {status !== 'published' && status !== 'approved' && (
              <Button variant="secondary" size="sm" onClick={() => save('draft')} loading={saving === 'draft'} disabled={locked}>
                Save draft
              </Button>
            )}
            <Button size="sm" onClick={() => save('submit')} loading={saving === 'submit'} disabled={locked}>
              {submitLabel}
            </Button>
          </div>
        </div>
      </div>

      <Page className="pt-8!">
        <div className="space-y-3 mb-6 empty:hidden">
          {user && !user.emailVerified && <Alert tone="warning">You can save drafts now. Confirm your email address before submitting a story for review.</Alert>}
          {existing?.status === 'rejected' && existing.reviewNote && (
            <Alert tone="warning">
              <strong>Revision required.</strong> {existing.reviewNote} Make the changes, then submit the story again.
            </Alert>
          )}
          {existing?.status === 'declined' && (
            <Alert tone="error">
              <strong>Not accepted.</strong> {existing.reviewNote ?? 'The editors decided not to publish this story.'} If you think this is wrong, appeal from{' '}
              <Link to="/studio?tab=stories" className="underline">
                My stories
              </Link>
              .
            </Alert>
          )}
          {existing?.status === 'approved' && <Alert tone="success">The editors approved this story. Changing it now sends it back to them for another look.</Alert>}
          {existing?.status === 'archived' && <Alert tone="info">This story is archived. Restore it from the studio to edit it.</Alert>}
          {existing?.status === 'taken_down' && (
            <Alert tone="error">
              <strong>Taken down:</strong> {existing.takedownReason ?? 'This story broke the content rules.'} It cannot be edited. If you think this is wrong, appeal from{' '}
              <Link to="/studio?tab=stories" className="underline">
                your studio
              </Link>
              .
            </Alert>
          )}
          {error && <Alert tone="error">{error}</Alert>}
        </div>

        <div className="grid lg:grid-cols-[minmax(0,1fr)_320px] gap-8 items-start">
          <div className="space-y-6 min-w-0">
            {/* The submission form, section by section */}
            <header className="rounded-xl bg-midnight text-paper px-6 py-6 sm:px-8 grain relative overflow-hidden">
              <div className="relative">
                <div className="eyebrow text-gold">MMS PLUS · Official submission form</div>
                <h2 className="mt-2 font-serif text-[28px] sm:text-[32px] leading-tight">Story submission</h2>
                <p className="mt-2 max-w-xl text-[14.5px] leading-relaxed text-mist">
                  Welcome to MMS PLUS. Complete the details below and attach your story for editorial review. You can save a draft at any point.
                </p>
              </div>
            </header>

            <FormSection n={1} title="Author details" note="From your profile. The editors use these to reach you.">
              <AuthorDetails />
            </FormSection>

            <FormSection n={2} title="Story details">
              <Field label="Story category">
                {(fid) => (
                  <Select id={fid} value={form.category} onChange={(e) => set('category', e.target.value as ArticleCategory)}>
                    {ARTICLE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {getCategoryTheme(c).short}
                        {isFree ? '' : ` · ${settings?.categoryCredits[c] ?? '—'} credits to unlock`}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <fieldset>
                <legend className="text-[13px] font-medium text-ink-2 mb-2">Story format</legend>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {STORY_FORMATS.map((f) => {
                    const on = form.storyFormat === f.id;
                    return (
                      <label
                        key={f.id}
                        className={`flex items-center justify-center text-center rounded-lg border px-3 py-2.5 text-[13.5px] cursor-pointer transition-colors ${on ? 'border-ink bg-surface-2/60 font-semibold text-ink' : 'border-line text-ink-2 hover:border-line-2'}`}
                      >
                        <input type="radio" name="story-format" value={f.id} checked={on} onChange={() => set('storyFormat', f.id)} className="sr-only" />
                        {f.label}
                      </label>
                    );
                  })}
                </div>
              </fieldset>
              <div className="grid sm:grid-cols-[minmax(0,1fr)_180px] gap-5 items-start">
                <fieldset>
                  <legend className="text-[13px] font-medium text-ink-2 mb-2">Is this a new story or a continuation?</legend>
                  <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-surface-2 p-1 max-w-sm">
                    {[false, true].map((cont) => (
                      <label key={String(cont)} className={`text-center rounded-md py-1.5 text-[13px] cursor-pointer ${form.isContinuation === cont ? 'bg-surface shadow-sm font-semibold text-ink' : 'text-ink-3'}`}>
                        <input type="radio" name="continuation" className="sr-only" checked={form.isContinuation === cont} onChange={() => set('isContinuation', cont)} />
                        {cont ? 'Continuation' : 'New story'}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <Field label={needsChapter ? 'Chapter number' : 'Chapter number (if applicable)'}>
                  {(fid) => (
                    <Input
                      id={fid}
                      type="number"
                      min={1}
                      max={999}
                      value={form.chapterNumber ?? ''}
                      onChange={(e) => set('chapterNumber', e.target.value ? Number(e.target.value) : null)}
                      placeholder={needsChapter ? 'Required' : '—'}
                    />
                  )}
                </Field>
              </div>
            </FormSection>

            <FormSection n={3} title="Story summary" note="Briefly describe your story in 100–200 words. Only the editors see it.">
              <Field
                label="Summary"
                hint={
                  <span className={summaryWords === 0 ? '' : summaryWords < 100 || summaryWords > 200 ? 'text-caution font-medium' : 'text-positive font-medium'}>
                    {summaryWords} of 100–200 words
                    {summaryWords > 0 && summaryWords < 100 ? ` · ${100 - summaryWords} more to go` : summaryWords > 200 ? ` · ${summaryWords - 200} too many` : ''}
                  </span>
                }
              >
                {(fid) => (
                  <Textarea id={fid} rows={6} value={form.summary} maxLength={2000} onChange={(e) => set('summary', e.target.value)} placeholder="Write your summary here: what the story is about, who is in it and why it matters now." />
                )}
              </Field>
              <AiSuggest assist={assist} action="summary" onUse={(t) => set('summary', t)} />
            </FormSection>

            <FormSection n={4} title="Your story" note="Upload your Word manuscript, or write and edit it here.">
              <WordImport
                hasText={Boolean(form.fullContent.trim())}
                disabled={locked}
                onImported={(doc) => {
                  setForm((f) => ({
                    ...f,
                    title: f.title || doc.title,
                    previewContent: '',
                    fullContent: wholeStory(doc.preview, doc.body),
                    readTimeMinutes: estimateReadTimeMinutes(`${doc.preview}\n${doc.body}`),
                  }));
                  toast(`Imported ${doc.fileName}: ${doc.words.toLocaleString('en-NG')} words. Check the story below: its first ${FREE_PARAGRAPHS} paragraphs are free for everyone.${doc.droppedImages ? ' Pictures in the file were not imported; add them as the cover or in a photo story.' : ''}`);
                }}
                onError={(message) => toast(message, 'error')}
              />
            </FormSection>

          {/* The manuscript */}
          <Card className="px-5 py-7 sm:px-10 sm:py-10">
            <CategoryLabel category={form.category} />
            <label className="sr-only" htmlFor="story-headline">
              Headline
            </label>
            <AutoTextarea
              id="story-headline"
              value={form.title}
              onChange={(v) => set('title', v.replace(/\n/g, ' '))}
              placeholder="Headline"
              className="mt-3 font-serif text-[32px] sm:text-[40px] leading-[1.1] font-medium text-ink"
            />
            {form.title.trim() && (
              <p className="mt-1 text-xs font-mono text-ink-3" aria-live="polite">
                {countWords(form.title)} {countWords(form.title) === 1 ? 'word' : 'words'}
              </p>
            )}
            <AiSuggest assist={assist} action="headline" onUse={(h) => set('title', h)} className="mt-1" />
            <label className="sr-only" htmlFor="story-subtitle">
              Subtitle
            </label>
            <AutoTextarea
              id="story-subtitle"
              value={form.subtitle}
              onChange={(v) => set('subtitle', v.replace(/\n/g, ' '))}
              placeholder="A subtitle: one or two sentences that make readers want more."
              className="mt-3 font-serif text-[19px] sm:text-[21px] leading-snug text-ink-2"
            />
            <AiSuggest assist={assist} action="subtitle" onUse={(t) => set('subtitle', t)} className="mt-1" />

            <div className="mt-8 pt-7 border-t border-line">
              <Field
                label={form.contentType === 'article' ? 'Your story' : 'Story text'}
                hint={isFree ? 'Free to read for everyone.' : `Everyone can read your first ${FREE_PARAGRAPHS} paragraphs free; readers unlock the rest.`}
              >
                {(fid) => (
                  <MarkdownEditor
                    id={fid}
                    value={form.fullContent}
                    onChange={(v) => set('fullContent', v)}
                    rows={form.contentType === 'article' ? 20 : 10}
                    ai={assist}
                    placeholder={`Write your story. Open with the news, the number or the question it answers: the first ${FREE_PARAGRAPHS} paragraphs are free for everyone.`}
                  />
                )}
              </Field>
            </div>

            {isFree ? (
              <div className="mt-6 flex items-center gap-3" aria-hidden="true">
                <span className="flex-1 border-t-2 border-dashed border-positive/40" />
                <span className="inline-flex items-center gap-2 rounded-full border border-positive/40 bg-positive-soft px-3 py-1 text-xs font-medium text-positive">
                  <Unlock className="w-3.5 h-3.5" />
                  Free story: everyone reads the whole thing
                </span>
                <span className="flex-1 border-t-2 border-dashed border-positive/40" />
              </div>
            ) : (
              <FreeOpening text={freeOpening(form.fullContent)} cost={cost} />
            )}

            {form.contentType === 'photo' && <GalleryEditor gallery={form.gallery} onChange={(g) => set('gallery', g)} locked={isFree ? null : 'Locked readers see the first photo only.'} />}
            {form.contentType === 'video' && (
              <VideoEditor
                value={form.video}
                asset={assets.video}
                captions={assets.captions}
                onChange={(v) => set('video', v)}
                onAsset={(kind, a) => setAssets((x) => ({ ...x, [kind]: a }))}
              />
            )}
            {form.contentType === 'report' && (
              <ReportEditor
                asset={assets.attachment}
                onAsset={(a) => {
                  setAssets((x) => ({ ...x, attachment: a }));
                  set('attachmentAssetId', a?.id ?? null);
                }}
              />
            )}

            <div className="mt-8 pt-7 border-t border-line">
              <Field label="Sources and references" hint="Data sources, documents and interviews. Readers see this at the end of the story.">
                {(fid) => (
                  <Textarea
                    id={fid}
                    rows={3}
                    value={form.sourceReferences}
                    maxLength={4000}
                    onChange={(e) => set('sourceReferences', e.target.value)}
                    placeholder="For example: NPA monthly throughput statistics, November 2026; interview with a terminal operator, 3 December."
                  />
                )}
              </Field>
            </div>

          </Card>

            <FormSection n={5} title="Author declaration" note="Please confirm each statement. All five are needed to submit.">
              <div className="space-y-2">
                {SUBMISSION_DECLARATIONS.map((d) => {
                  const on = form.declarations.includes(d.id);
                  return (
                    <label key={d.id} className={`flex items-start gap-3 rounded-lg border px-4 py-3 cursor-pointer ${on ? 'border-positive/40 bg-positive-soft/40' : 'border-line hover:border-line-2'}`}>
                      <input
                        type="checkbox"
                        className="mt-0.5 accent-[var(--color-brass)] w-4 h-4 shrink-0"
                        checked={on}
                        onChange={(e) => set('declarations', e.target.checked ? [...form.declarations, d.id] : form.declarations.filter((x) => x !== d.id))}
                      />
                      <span className="text-[14px] leading-snug text-ink">{d.label}</span>
                    </label>
                  );
                })}
              </div>
              {hasMedia && <p className="text-xs text-ink-3">The first statement covers every photo, video and file in the story too. Material that breaks copyright can be taken down.</p>}
            </FormSection>

            <FormSection n={6} title="Submit">
              <dl className="grid sm:grid-cols-2 gap-4">
                <div className="rounded-lg border border-line px-4 py-3">
                  <dt className="text-xs text-ink-3">Author's name</dt>
                  <dd className="mt-0.5 text-[15px] font-medium text-ink">{user?.penName || user?.name}</dd>
                </div>
                <div className="rounded-lg border border-line px-4 py-3">
                  <dt className="text-xs text-ink-3">Submission date</dt>
                  <dd className="mt-0.5 text-[15px] font-medium text-ink">{date(existing?.submittedAt ?? new Date().toISOString())}</dd>
                </div>
              </dl>
              <SubmitChecklist
                items={[
                  { label: 'Summary of 100–200 words', done: summaryWords >= 100 && summaryWords <= 200 },
                  { label: 'Story format chosen', done: Boolean(form.storyFormat) },
                  ...(needsChapter ? [{ label: 'Chapter number', done: Boolean(form.chapterNumber) }] : []),
                  { label: 'Story title and text', done: Boolean(form.title.trim() && form.fullContent.trim()) },
                  { label: 'All five declarations ticked', done: SUBMISSION_DECLARATIONS.every((d) => form.declarations.includes(d.id)) },
                ]}
              />
              <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
                {status !== 'published' && status !== 'approved' && (
                  <Button variant="secondary" onClick={() => save('draft')} loading={saving === 'draft'} disabled={locked}>
                    Save draft
                  </Button>
                )}
                <Button size="lg" onClick={() => save('submit')} loading={saving === 'submit'} disabled={locked} className="uppercase tracking-[0.06em]">
                  {submitLabel}
                </Button>
              </div>
            </FormSection>

            <p className="text-center text-[12.5px] text-ink-3 pb-2">
              <span className="eyebrow text-ink-2">MMS Editorial Department</span>
              <br />
              Your story. Our editorial process. Quality before publication.
            </p>
          </div>

          {/* Settings */}
          <aside className="space-y-4 min-w-0">
            <SubmissionTracker status={status} />
            <WhatHappensNext premium={Boolean(user?.premium?.active)} />
            <AiEditorPanel
              story={aiStory}
              onApplySummary={(t) => set('summary', t)}
              onApplyHeadline={(h) => set('title', h)}
              onApplyLineEdit={(original, suggestion) => {
                // Replace the first exact match, in the opening first, then the rest.
                for (const key of ['previewContent', 'fullContent'] as const) {
                  const at = form[key].indexOf(original);
                  if (at >= 0) {
                    set(key, form[key].slice(0, at) + suggestion + form[key].slice(at + original.length));
                    return true;
                  }
                }
                return false;
              }}
            />
            <Card className="p-5">
              <fieldset>
                <legend className="text-[13px] font-medium text-ink-2 mb-2.5">Story type</legend>
                <div className="grid grid-cols-2 gap-1.5">
                  {CONTENT_TYPES.map((t) => {
                    const Icon = FORMAT_ICON[t.id];
                    const on = form.contentType === t.id;
                    return (
                      <label
                        key={t.id}
                        className={`flex items-center gap-2 rounded-md border px-2.5 py-2 cursor-pointer text-[13px] transition-colors ${on ? 'border-ink bg-surface-2/50 font-semibold text-ink' : 'border-line text-ink-2 hover:border-line-2'}`}
                      >
                        <input type="radio" name="format" value={t.id} checked={on} onChange={() => set('contentType', t.id)} className="sr-only" disabled={Boolean(existing?.hasUnlocks)} />
                        <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                        {t.label}
                      </label>
                    );
                  })}
                </div>
              </fieldset>
              <fieldset className="mt-5">
                <legend className="text-[13px] font-medium text-ink-2 mb-2.5">Access</legend>
                <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-surface-2 p-1">
                  {(['premium', 'free'] as const).map((a) => (
                    <label key={a} className={`text-center rounded-md py-1.5 text-[13px] cursor-pointer ${form.accessType === a ? 'bg-surface shadow-sm font-semibold text-ink' : 'text-ink-3'}`}>
                      <input type="radio" name="access" className="sr-only" checked={form.accessType === a} onChange={() => set('accessType', a)} disabled={a === 'free' && Boolean(existing?.hasUnlocks)} />
                      {a === 'premium' ? 'Premium' : 'Free'}
                    </label>
                  ))}
                </div>
                <p className="mt-2 text-xs text-ink-3 leading-relaxed">
                  {isFree ? 'Free stories build your audience. They do not earn from unlocks.' : `Readers pay credits to unlock. You earn ${CREATOR_SHARE_PCT}% of each unlock.`}
                  {existing?.hasUnlocks && ' Readers have unlocked this story, so its format and access are fixed.'}
                </p>
                {existing?.priceCredits != null && !isFree && <p className="mt-2 text-xs text-ink-3">An editor set this story's price to {existing.priceCredits} credits.</p>}
              </fieldset>
            </Card>

            <Card className="p-5">
              <TagEditor tags={form.tags} onChange={(t) => set('tags', t)} />
            </Card>

            <Card className="p-5">
              <div>
                <Field label="Read time (minutes)">
                  {(fid) => (
                    <div className="flex gap-2">
                      <Input id={fid} type="number" min={1} max={120} value={form.readTimeMinutes} onChange={(e) => set('readTimeMinutes', Number(e.target.value))} />
                      <Button variant="secondary" onClick={() => set('readTimeMinutes', estimateReadTimeMinutes(`${form.previewContent}\n${form.fullContent}`))}>
                        Estimate
                      </Button>
                    </div>
                  )}
                </Field>
              </div>
            </Card>

            <Card className="p-5">
              <Field label="Cover image" hint={form.coverImageUrl ? 'Shown on cards and when the link is shared.' : "No image? We'll use cover art like this one, drawn for your section."}>
                {(fid) => (
                  <div className="space-y-2.5">
                    <div className="overflow-hidden rounded-md ring-1 ring-line">
                      {form.coverImageUrl ? (
                        <figure className="relative">
                          <img src={form.coverImageUrl} alt="" className="w-full aspect-[16/10] object-cover" />
                          {isAiCover(form.coverImageUrl) && <AiCoverLabel className="absolute left-2 bottom-2" />}
                        </figure>
                      ) : (
                        <CoverArt seed={existing?.id ?? form.title ?? 'new'} category={form.category} className="w-full aspect-[16/10] block" />
                      )}
                    </div>
                    <Input id={fid} value={form.coverImageUrl ?? ''} onChange={(e) => set('coverImageUrl', e.target.value || null)} placeholder="Paste an image link: https://…" />
                    <div className="flex flex-wrap items-start gap-2">
                      <ImageUploadButton kind="article" label="Upload cover" onUploaded={(url) => set('coverImageUrl', url)} />
                      <AiCoverButton
                        story={{ articleId: existing?.id ?? null, title: form.title, subtitle: form.subtitle, category: form.category }}
                        onCreated={(url) => set('coverImageUrl', url)}
                      />
                    </div>
                  </div>
                )}
              </Field>
            </Card>

            {cost !== undefined && !isFree && (
              <div className="rounded-xl bg-midnight text-paper p-5 grain relative overflow-hidden">
                <div className="relative">
                  <div className="eyebrow text-gold">Each unlock earns you</div>
                  <div className="mt-2 text-[30px] leading-none font-semibold tracking-tight">{naira(cost * creditValue * CREATOR_REVENUE_SHARE)}</div>
                  <p className="mt-2.5 text-xs leading-relaxed text-mist">
                    {CREATOR_SHARE_PCT}% of {cost} credits at {naira(creditValue)} a credit. An editor reviews new stories before they go live; edits to live stories publish straight away.
                  </p>
                </div>
              </div>
            )}
          </aside>
        </div>
      </Page>
    </>
  );
}

/** What every reader sees before paying: the story's first paragraphs, then the lock. */
function FreeOpening({ text, cost }: { text: string; cost: number | null | undefined }) {
  return (
    <div className="mt-6 rounded-lg border border-line bg-surface-2/50 px-4 py-4">
      <div className="flex items-center gap-2 text-xs font-medium text-positive">
        <Unlock className="w-3.5 h-3.5" /> Free for everyone
      </div>
      {text ? (
        <div className="mt-2 space-y-2 text-[14.5px] leading-relaxed text-ink-2">
          {text.split(/\n\s*\n/).map((p, i) => (
            <p key={i} className="line-clamp-4">
              {stripMarkdown(p, 600)}
            </p>
          ))}
        </div>
      ) : (
        <p className="mt-2 text-[14px] text-ink-3">Your first {FREE_PARAGRAPHS} paragraphs will show here. They are what every reader sees before paying.</p>
      )}
      <div className="mt-4 flex items-center gap-3" aria-hidden="true">
        <span className="flex-1 border-t-2 border-dashed border-brass/50" />
        <span className="inline-flex items-center gap-2 rounded-full border border-brass/50 bg-brass-soft px-3 py-1 text-xs font-medium text-brass-ink">
          <Lock className="w-3.5 h-3.5" />
          Readers unlock the rest{cost ? ` for ${cost} credits` : ''}
        </span>
        <span className="flex-1 border-t-2 border-dashed border-brass/50" />
      </div>
    </div>
  );
}

/** A textarea that grows with its content, for the headline and subtitle. */
function AutoTextarea({
  id,
  value,
  onChange,
  className = '',
  placeholder,
  maxLength,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  className?: string;
  placeholder?: string;
  maxLength?: number;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return (
    <textarea
      id={id}
      ref={ref}
      rows={1}
      value={value}
      maxLength={maxLength}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
      className={`block w-full resize-none overflow-hidden bg-transparent placeholder:text-ink-4 focus:outline-none ${className}`}
    />
  );
}

/** Up to eight lowercase topic tags; readers can browse stories by tag. */
function TagEditor({ tags, onChange }: { tags: string[]; onChange: (t: string[]) => void }) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const t = draft.trim().toLowerCase().replace(/\s+/g, '-').replace(/[^\p{L}\p{N}&-]/gu, '').slice(0, 32);
    if (t.length >= 2 && !tags.includes(t) && tags.length < 8) onChange([...tags, t]);
    setDraft('');
  };
  return (
    <Field label="Tags" hint="Up to 8. Pick the sector this story belongs to, so readers find it there, then add your own topics, for example lekki-port.">
      {(fid) => (
        <div>
          <div className="flex flex-wrap gap-1.5 empty:hidden mb-2">
            {tags.map((t) => (
              <span key={t} className="inline-flex items-center gap-1 rounded-full bg-surface-2 pl-2.5 pr-1 py-0.5 text-[12.5px] text-ink-2">
                {coverageLabel(t) ?? `#${t}`}
                <button type="button" onClick={() => onChange(tags.filter((x) => x !== t))} aria-label={`Remove tag ${t}`} className="p-0.5 rounded-full hover:bg-surface-3 cursor-pointer">
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
          <Input
            id={fid}
            value={draft}
            disabled={tags.length >= 8}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ',') {
                e.preventDefault();
                add();
              }
            }}
            onBlur={add}
            placeholder={tags.length >= 8 ? 'Eight tags is the limit' : 'Type a tag and press Enter'}
          />
          {tags.length < 8 && (
            <div className="mt-2.5 flex flex-wrap gap-1.5" aria-label="Add a sector">
              {COVERAGE_AREAS.filter((a) => !tags.includes(a.tag)).map((a) => (
                <button
                  key={a.tag}
                  type="button"
                  onClick={() => onChange([...tags, a.tag])}
                  className="rounded-full border border-line-2 px-2.5 py-0.5 text-[12px] text-ink-2 hover:border-ink-4 hover:text-ink cursor-pointer"
                >
                  + {a.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </Field>
  );
}

function GalleryEditor({ gallery, onChange, locked }: { gallery: EditableArticle['gallery']; onChange: (g: EditableArticle['gallery']) => void; locked: string | null }) {
  const [url, setUrl] = useState('');
  const update = (i: number, patch: Partial<EditableArticle['gallery'][number]>) => onChange(gallery.map((g, j) => (j === i ? { ...g, ...patch } : g)));
  const move = (i: number, d: -1 | 1) => {
    const next = [...gallery];
    const [item] = next.splice(i, 1);
    next.splice(i + d, 0, item);
    onChange(next);
  };
  const addUrl = (u: string, name = '') => {
    if (gallery.length >= 30) return;
    onChange([...gallery, { url: u, caption: '', alt: name }]);
  };
  return (
    <section className="mt-8 pt-7 border-t border-line" aria-labelledby="gallery-h">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 id="gallery-h" className="font-sans text-[15px] font-semibold text-ink">
            Photos <span className="font-normal text-ink-3">({gallery.length}/30)</span>
          </h2>
          <p className="text-xs text-ink-3 mt-0.5">Every photo needs alt text for readers using screen readers. {locked}</p>
        </div>
        <MediaUploadButton kind="gallery-image" label="Upload photos" multiple onImage={(u, name) => addUrl(u, name)} />
      </div>
      <ol className="mt-4 space-y-3">
        {gallery.map((g, i) => (
          <li key={`${g.url}-${i}`} className="grid grid-cols-[96px_1fr_auto] gap-3 rounded-lg border border-line p-3">
            <img src={g.url} alt="" className="w-24 h-[72px] object-cover rounded ring-1 ring-line bg-surface-2" />
            <div className="space-y-2 min-w-0">
              <Input value={g.alt} onChange={(e) => update(i, { alt: e.target.value })} placeholder="Alt text: what the photo shows (required)" aria-label={`Alt text for photo ${i + 1}`} aria-invalid={g.alt.trim().length < 3} />
              <Input value={g.caption} onChange={(e) => update(i, { caption: e.target.value })} placeholder="Caption and credit (optional)" aria-label={`Caption for photo ${i + 1}`} />
            </div>
            <div className="flex flex-col gap-1">
              <button type="button" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up" className="p-1.5 rounded text-ink-3 hover:text-ink disabled:opacity-30 cursor-pointer">
                <ArrowUp className="w-4 h-4" />
              </button>
              <button type="button" disabled={i === gallery.length - 1} onClick={() => move(i, 1)} aria-label="Move down" className="p-1.5 rounded text-ink-3 hover:text-ink disabled:opacity-30 cursor-pointer">
                <ArrowDown className="w-4 h-4" />
              </button>
              <button type="button" onClick={() => onChange(gallery.filter((_, j) => j !== i))} aria-label="Remove photo" className="p-1.5 rounded text-ink-3 hover:text-negative cursor-pointer">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </li>
        ))}
      </ol>
      <div className="mt-3 flex gap-2">
        <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Or paste an image link: https://…" aria-label="Image link" />
        <Button
          variant="secondary"
          disabled={!/^https:\/\//.test(url)}
          onClick={() => {
            addUrl(url);
            setUrl('');
          }}
        >
          Add
        </Button>
      </div>
    </section>
  );
}

function VideoEditor({
  value,
  asset,
  captions,
  onChange,
  onAsset,
}: {
  value: EditableArticle['video'];
  asset: MediaAssetDto | null;
  captions: MediaAssetDto | null;
  onChange: (v: EditableArticle['video']) => void;
  onAsset: (kind: 'video' | 'captions', a: MediaAssetDto | null) => void;
}) {
  const source = value?.source ?? 'upload';
  const patch = (p: Partial<NonNullable<EditableArticle['video']>>) => onChange({ source, ...value, ...p });
  return (
    <section className="mt-8 pt-7 border-t border-line space-y-4" aria-labelledby="video-h">
      <div>
        <h2 id="video-h" className="font-sans text-[15px] font-semibold text-ink">
          Video
        </h2>
        <p className="text-xs text-ink-3 mt-0.5">Upload a file (kept private and streamed only to readers with access) or link a YouTube or Vimeo video.</p>
      </div>
      <Field label="Where the video lives">
        {(fid) => (
          <Select id={fid} value={source} onChange={(e) => onChange({ ...value, source: e.target.value as 'upload' | 'youtube' | 'vimeo', url: undefined, assetId: undefined })}>
            <option value="upload">Upload a file</option>
            <option value="youtube">YouTube link</option>
            <option value="vimeo">Vimeo link</option>
          </Select>
        )}
      </Field>
      {source === 'upload' ? (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-line p-3">
          {asset ? (
            <div className="flex-1 min-w-0 text-sm">
              <div className="font-medium text-ink truncate">{asset.name}</div>
              <div className="text-xs text-ink-3">
                {formatBytes(asset.sizeBytes)}
                {asset.durationSeconds ? ` · ${formatDuration(asset.durationSeconds)}` : ''} · {asset.access === 'private' ? 'private storage' : 'stored'}
              </div>
            </div>
          ) : (
            <span className="flex-1 text-sm text-ink-3">No file yet. MP4 or WebM work in every browser.</span>
          )}
          <MediaUploadButton
            kind="video"
            label={asset ? 'Replace video' : 'Upload video'}
            onAsset={(a) => {
              onAsset('video', a);
              patch({ source: 'upload', assetId: a.id, durationSeconds: a.durationSeconds ?? value?.durationSeconds ?? null });
            }}
          />
        </div>
      ) : (
        <Field label={source === 'youtube' ? 'YouTube link' : 'Vimeo link'} hint="Shown with the privacy-enhanced player, and only after the reader unlocks the story.">
          {(fid) => <Input id={fid} value={value?.url ?? ''} onChange={(e) => patch({ url: e.target.value })} placeholder={source === 'youtube' ? 'https://www.youtube.com/watch?v=…' : 'https://vimeo.com/…'} />}
        </Field>
      )}
      <div className="grid sm:grid-cols-[1fr_140px] gap-3">
        <Field label="Thumbnail image link" hint="Leave empty to use the cover image.">
          {(fid) => <Input id={fid} value={value?.thumbnailUrl ?? ''} onChange={(e) => patch({ thumbnailUrl: e.target.value || null })} placeholder="https://…" />}
        </Field>
        <Field label="Length (seconds)">
          {(fid) => (
            <Input id={fid} type="number" min={1} value={value?.durationSeconds ?? ''} onChange={(e) => patch({ durationSeconds: e.target.value ? Number(e.target.value) : null })} />
          )}
        </Field>
      </div>
      {source === 'upload' && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-line p-3">
          <span className="flex-1 min-w-0 text-sm text-ink-2">
            {captions ? (
              <>
                Captions: <strong className="font-medium text-ink">{captions.name}</strong>
              </>
            ) : (
              'Captions (WebVTT) make the video usable without sound and for deaf readers.'
            )}
          </span>
          {captions && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                onAsset('captions', null);
                patch({ captionsAssetId: null });
              }}
            >
              Remove
            </Button>
          )}
          <MediaUploadButton
            kind="captions"
            label={captions ? 'Replace captions' : 'Add captions'}
            onAsset={(a) => {
              onAsset('captions', a);
              patch({ captionsAssetId: a.id });
            }}
          />
        </div>
      )}
      <p className="text-xs text-ink-4">Large videos play as uploaded. Adaptive streaming for slow connections needs a video provider; ask the MMS PLUS team.</p>
    </section>
  );
}

function ReportEditor({ asset, onAsset }: { asset: MediaAssetDto | null; onAsset: (a: MediaAssetDto | null) => void }) {
  return (
    <section className="mt-8 pt-7 border-t border-line" aria-labelledby="report-h">
      <h2 id="report-h" className="font-sans text-[15px] font-semibold text-ink">
        Report file
      </h2>
      <p className="text-xs text-ink-3 mt-0.5">A PDF readers download after unlocking. It is stored privately and opened through a short-lived link.</p>
      <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-line p-3">
        <FileText className="w-8 h-8 text-ink-3 shrink-0" aria-hidden="true" />
        <div className="flex-1 min-w-0 text-sm">
          {asset ? (
            <>
              <div className="font-medium text-ink truncate">{asset.name}</div>
              <div className="text-xs text-ink-3">{formatBytes(asset.sizeBytes)}</div>
            </>
          ) : (
            <span className="text-ink-3">No file attached yet.</span>
          )}
        </div>
        {asset && (
          <Button size="sm" variant="ghost" onClick={() => onAsset(null)}>
            Remove
          </Button>
        )}
        <MediaUploadButton kind="document" label={asset ? 'Replace PDF' : 'Upload PDF'} onAsset={onAsset} />
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* The submission form's parts.                                        */
/* ------------------------------------------------------------------ */

/** A numbered section of the submission form. */
function FormSection({ n, title, note, children }: { n: number; title: string; note?: string; children: React.ReactNode }) {
  return (
    <Card className="p-5 sm:p-7 space-y-5">
      <div className="flex items-start gap-3">
        <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-midnight text-gold text-[13px] font-semibold shrink-0" aria-hidden="true">
          {n}
        </span>
        <div>
          <h2 className="font-sans text-[15px] font-semibold uppercase tracking-[0.06em] text-ink">
            <span className="sr-only">{n}. </span>
            {title}
          </h2>
          {note && <p className="mt-0.5 text-[13px] text-ink-3">{note}</p>}
        </div>
      </div>
      {children}
    </Card>
  );
}

/** Section 1: the writer's details, from their profile. */
function AuthorDetails() {
  const { user } = useSession();
  if (!user) return null;
  const rows: Array<[string, string | null]> = [
    ['Full name', user.name],
    ['Pen name (optional)', user.penName || null],
    ['Email address', user.email],
    ['Phone number', user.phone || null],
  ];
  return (
    <div className="space-y-3">
      <dl className="grid sm:grid-cols-2 gap-3">
        {rows.map(([label, value]) => (
          <div key={label} className="rounded-lg border border-line px-4 py-3">
            <dt className="text-xs text-ink-3">{label}</dt>
            <dd className={`mt-0.5 text-[14.5px] ${value ? 'font-medium text-ink' : 'text-ink-4'}`}>{value ?? 'Not added'}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {!user.phone ? <p className="text-[13px] text-caution font-medium">Add a phone number so the editors can reach you about this story.</p> : <span />}
        {/* A new tab, so nothing typed here is lost. */}
        <a href="/account/profile" target="_blank" rel="noopener" className="inline-flex items-center gap-1 text-[13px] font-medium text-brass-ink hover:underline underline-offset-2">
          Edit in my profile <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>
    </div>
  );
}

/** Section 4: upload a Word manuscript; its text goes into the editor below. */
function WordImport({
  hasText,
  disabled,
  onImported,
  onError,
}: {
  hasText: boolean;
  disabled: boolean;
  onImported: (doc: ImportedDoc) => void;
  onError: (msg: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const pick = async (file: File | undefined) => {
    if (input.current) input.current.value = '';
    if (!file) return;
    if (!/\.docx$/i.test(file.name)) {
      onError('Choose a Word document that ends in .docx. For an older .doc file, open it in Word and use Save As, then Word Document (.docx).');
      return;
    }
    if (file.size > MAX_DOCX_BYTES) {
      onError('That Word document is over 15 MB. Remove large pictures from it (add them here instead) and try again.');
      return;
    }
    if (hasText && !window.confirm('Replace the free preview and story text below with this Word document?')) return;
    setBusy(true);
    try {
      onImported(await convertDocx(file));
    } catch {
      onError('We could not read that Word document. Check that it opens in Word, save it again as .docx and try once more.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rounded-lg border-2 border-dashed border-line-2 bg-canvas/60 p-5 sm:p-6">
      <div className="flex flex-wrap items-start gap-4">
        <span className="inline-flex items-center justify-center w-11 h-11 rounded-lg bg-brass-soft text-brass-ink shrink-0" aria-hidden="true">
          <FileUp className="w-5 h-5" />
        </span>
        <div className="flex-1 min-w-[220px]">
          <div className="text-[15px] font-semibold text-ink">Upload your story manuscript</div>
          <p className="mt-1 text-[13.5px] text-ink-2">
            Accepted format: <strong>Microsoft Word (.docx)</strong>. Its text goes into the editor below, so you can check it before you submit.
          </p>
          <div className="mt-3 text-[13px] text-ink-3">
            <div className="font-medium text-ink-2">Recommended formatting</div>
            <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5">
              <li>Font: Times New Roman</li>
              <li>Size: 12pt</li>
              <li>Line spacing: 1.5</li>
            </ul>
            <p className="mt-1.5">Ensure your document is readable and properly arranged before uploading.</p>
          </div>
        </div>
        <Button variant="secondary" onClick={() => input.current?.click()} loading={busy} disabled={disabled}>
          <FileUp className="w-4 h-4" /> Upload Word document
        </Button>
        <input
          ref={input}
          type="file"
          accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          className="sr-only"
          tabIndex={-1}
          aria-label="Word document"
          onChange={(e) => pick(e.target.files?.[0])}
        />
      </div>
    </div>
  );
}

/** What is still missing before the story can go to the editors. */
function SubmitChecklist({ items }: { items: Array<{ label: string; done: boolean }> }) {
  return (
    <ul className="grid sm:grid-cols-2 gap-x-6 gap-y-1.5" aria-label="Before you submit">
      {items.map((i) => (
        <li key={i.label} className={`flex items-center gap-2 text-[13.5px] ${i.done ? 'text-ink-2' : 'text-ink-3'}`}>
          {i.done ? <CheckCircle2 className="w-4 h-4 text-positive shrink-0" /> : <Circle className="w-4 h-4 text-line-2 shrink-0" />}
          {i.label}
          <span className="sr-only">{i.done ? '(done)' : '(not done yet)'}</span>
        </li>
      ))}
    </ul>
  );
}

const TRACK: Array<{ id: ArticleStatus; label: string; hint: string }> = [
  { id: 'pending_review', label: 'Submitted', hint: 'MMS has received your story.' },
  { id: 'in_review', label: 'Under Review', hint: 'An editor is reading it.' },
  { id: 'rejected', label: 'Revision Required', hint: 'Make the changes asked for, then resubmit.' },
  { id: 'approved', label: 'Approved', hint: 'Accepted and waiting to go live.' },
  { id: 'declined', label: 'Rejected', hint: 'Not accepted. You can appeal.' },
  { id: 'published', label: 'Published', hint: 'Live for readers.' },
];
const MAIN_PATH: ArticleStatus[] = ['pending_review', 'in_review', 'approved', 'published'];

/** Section 8: where the submission is. Every status a story can have, with the current one marked. */
function SubmissionTracker({ status }: { status: ArticleStatus }) {
  // Revision required and rejected both come after the review started.
  const reached = MAIN_PATH.indexOf(status === 'rejected' || status === 'declined' ? 'in_review' : status);
  return (
    <Card className="p-5">
      <h2 className="font-sans text-[13px] font-semibold uppercase tracking-[0.06em] text-ink">Track your submission</h2>
      <p className="mt-1 text-xs text-ink-3">{status === 'draft' ? 'Not submitted yet. Your draft is saved only for you.' : 'You will get an email at each decision.'}</p>
      <ol className="mt-4 space-y-3">
        {TRACK.map((t) => {
          const current = t.id === status;
          const done = !current && MAIN_PATH.includes(t.id) && MAIN_PATH.indexOf(t.id) <= reached && reached >= 0;
          const tone = current ? (t.id === 'declined' ? 'bg-negative' : t.id === 'rejected' ? 'bg-caution' : 'bg-gold') : done ? 'bg-positive' : 'bg-surface-2';
          return (
            <li key={t.id} className="flex items-start gap-3" aria-current={current ? 'step' : undefined}>
              <span className={`mt-0.5 inline-flex items-center justify-center w-5 h-5 rounded-full shrink-0 ${tone} ${current ? 'ring-4 ring-gold/20' : ''}`} aria-hidden="true">
                {done && <Check className="w-3 h-3 text-white" strokeWidth={3} />}
              </span>
              <div className="min-w-0">
                <div className={`text-[13.5px] ${current ? 'font-semibold text-ink' : done ? 'text-ink-2' : 'text-ink-3'}`}>
                  {t.label}
                  {current && <span className="ml-2 rounded bg-ink px-1.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-canvas">Now</span>}
                </div>
                {current && <div className="text-xs text-ink-3">{t.hint}</div>}
              </div>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

/** Section 7: what happens after the writer presses Submit. */
function WhatHappensNext({ premium }: { premium: boolean }) {
  const steps = [
    'MMS receives your story.',
    'The editor receives an email notification.',
    premium
      ? 'An automated quality check and an AI assessment (Premium) look at length, summary, clarity and originality.'
      : 'An automated quality check looks at length, summary and originality.',
    'The editor reviews the manuscript.',
    'You receive an approval or revision notification.',
    'Approved stories proceed to publication.',
  ];
  return (
    <Card className="p-5">
      <h2 className="font-sans text-[13px] font-semibold uppercase tracking-[0.06em] text-ink">What happens next?</h2>
      <ol className="mt-3 space-y-2">
        {steps.map((step, i) => (
          <li key={step} className="flex gap-2.5 text-[13px] leading-snug text-ink-2">
            <span className="font-mono text-[12px] text-brass-ink w-4 shrink-0">{i + 1}.</span>
            {step}
          </li>
        ))}
      </ol>
    </Card>
  );
}
