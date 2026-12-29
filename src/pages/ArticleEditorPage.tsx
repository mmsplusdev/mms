import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { ArrowDown, ArrowUp, ChevronLeft, ExternalLink, FileText, Film, Image as ImageIcon, Lock, Newspaper, Trash2, Unlock, X } from 'lucide-react';
import { CoverArt } from '../components/art/CoverArt.tsx';
import { CategoryLabel } from '../components/ArticleCard.tsx';
import { ImageUploadButton } from '../components/ImageUpload.tsx';
import { MarkdownEditor } from '../components/MarkdownEditor.tsx';
import { formatBytes, formatDuration, MediaUploadButton } from '../components/MediaUpload.tsx';
import { Alert, Badge, Button, buttonClass, Card, errorMessage, Field, Input, Page, Select, Skeleton, statusTone, Textarea } from '../components/ui.tsx';
import { getCategoryTheme } from '../lib/categoryTheme.ts';
import { COVERAGE_AREAS, coverageLabel } from '../lib/coverage.ts';
import { api, type ArticleInput } from '../lib/api.ts';
import { ARTICLE_STATUS_LABEL, naira } from '../lib/format.ts';
import { useSession } from '../lib/session.tsx';
import { estimateReadTimeMinutes } from '../lib/walletEngine.ts';
import { useDocumentTitle } from '../lib/useDocumentTitle.ts';
import { ARTICLE_CATEGORIES, CONTENT_TYPES, type ArticleCategory, type ContentType, type EditableArticle, type MediaAssetDto } from '../types/mms.ts';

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
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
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
          previewContent: article.previewContent,
          fullContent: article.fullContent,
          coverImageUrl: article.coverImageUrl,
          contentType: article.contentType,
          accessType: article.accessType,
          tags: article.tags,
          sourceReferences: article.sourceReferences,
          gallery: article.gallery,
          video: article.video,
          attachmentAssetId: article.attachment?.id ?? null,
          rightsDeclared: article.rightsDeclared,
        });
        setAssets({ attachment: article.attachment, video: article.videoAsset, captions: article.captionsAsset });
      })
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoading(false));
  }, [id]);

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }));

  const save = async (action: 'draft' | 'submit') => {
    setSaving(action);
    setError(null);
    setNotice(null);
    try {
      const input = { ...form, action };
      const r = isNew ? await api.createArticle(input) : await api.updateArticle(id!, input);
      if (isNew) {
        if (r.status === 'draft') navigate(`/studio/articles/${r.articleId}/edit`, { replace: true });
        else navigate('/studio', { state: { notice: r.status === 'published' ? 'Your story is live.' : 'Story sent for review.' } });
        return;
      }
      setExisting((e) => (e ? { ...e, status: r.status, reviewNote: r.status === 'pending_review' ? null : e.reviewNote } : e));
      setNotice(
        r.status === 'published'
          ? 'Saved. Your story is live.'
          : r.status === 'pending_review'
            ? 'Sent for review. We’ll email you when an editor has looked at it.'
            : 'Draft saved.'
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(null);
    }
  };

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
  const submitLabel = status === 'published' ? 'Save changes' : status === 'pending_review' ? 'Update submission' : 'Submit for review';
  const words = `${form.previewContent} ${form.fullContent}`.trim().split(/\s+/).filter(Boolean).length;
  const locked = Boolean(saving) || status === 'archived' || status === 'taken_down';

  return (
    <>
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
            {status !== 'published' && (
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
              <strong>Editor's note:</strong> {existing.reviewNote}
            </Alert>
          )}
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
          {notice && <Alert tone="success">{notice}</Alert>}
        </div>

        <div className="grid lg:grid-cols-[minmax(0,1fr)_320px] gap-8 items-start">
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
              maxLength={200}
              placeholder="Headline"
              className="mt-3 font-serif text-[32px] sm:text-[40px] leading-[1.1] font-medium text-ink"
            />
            <label className="sr-only" htmlFor="story-subtitle">
              Subtitle
            </label>
            <AutoTextarea
              id="story-subtitle"
              value={form.subtitle}
              onChange={(v) => set('subtitle', v.replace(/\n/g, ' '))}
              maxLength={400}
              placeholder="A subtitle: one or two sentences that make readers want more."
              className="mt-3 font-serif text-[19px] sm:text-[21px] leading-snug text-ink-2"
            />

            <div className="mt-8 pt-7 border-t border-line">
              <Field label="Free preview" hint="Everyone can read this part, so make it count. At least 20 characters.">
                {(fid) => (
                  <MarkdownEditor
                    id={fid}
                    value={form.previewContent}
                    onChange={(v) => set('previewContent', v)}
                    rows={6}
                    allowImages={false}
                    placeholder="Open with the news, the number or the question your story answers."
                  />
                )}
              </Field>
            </div>

            <div className="my-8 flex items-center gap-3" aria-hidden="true">
              <span className={`flex-1 border-t-2 border-dashed ${isFree ? 'border-positive/40' : 'border-brass/50'}`} />
              {isFree ? (
                <span className="inline-flex items-center gap-2 rounded-full border border-positive/40 bg-positive-soft px-3 py-1 text-xs font-medium text-positive">
                  <Unlock className="w-3.5 h-3.5" />
                  Free story: everyone reads the whole thing
                </span>
              ) : (
                <span className="inline-flex items-center gap-2 rounded-full border border-brass/50 bg-brass-soft px-3 py-1 text-xs font-medium text-brass-ink">
                  <Lock className="w-3.5 h-3.5" />
                  Readers unlock below this line{cost ? ` for ${cost} credits` : ''}
                </span>
              )}
              <span className={`flex-1 border-t-2 border-dashed ${isFree ? 'border-positive/40' : 'border-brass/50'}`} />
            </div>

            <Field label={form.contentType === 'article' ? 'Full story' : 'Story text'} hint={isFree ? 'Free to read for everyone.' : 'Only readers who unlock the story see this.'}>
              {(fid) => <MarkdownEditor id={fid} value={form.fullContent} onChange={(v) => set('fullContent', v)} rows={form.contentType === 'article' ? 20 : 10} placeholder="The rest of your story." />}
            </Field>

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

            <label className={`mt-6 flex items-start gap-3 rounded-lg border p-4 cursor-pointer ${form.rightsDeclared ? 'border-positive/40 bg-positive-soft/40' : 'border-line'}`}>
              <input type="checkbox" className="mt-1 accent-[var(--color-brass)] w-4 h-4" checked={form.rightsDeclared} onChange={(e) => set('rightsDeclared', e.target.checked)} />
              <span className="text-[13.5px] leading-relaxed text-ink-2">
                <strong className="text-ink">I own or have permission to publish everything in this story</strong>, including photos, video and files. Material that breaks
                copyright can be taken down. {hasMedia ? 'Required for stories with images, video or files.' : ''}
              </span>
            </label>
          </Card>

          {/* Settings */}
          <aside className="space-y-4 lg:sticky lg:top-[8.5rem]">
            <Card className="p-5">
              <fieldset>
                <legend className="text-[13px] font-medium text-ink-2 mb-2.5">Format</legend>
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
                  {isFree ? 'Free stories build your audience. They do not earn from unlocks.' : 'Readers pay credits to unlock. You earn 80% of each unlock.'}
                  {existing?.hasUnlocks && ' Readers have unlocked this story, so its format and access are fixed.'}
                </p>
                {existing?.priceCredits != null && !isFree && <p className="mt-2 text-xs text-ink-3">An editor set this story's price to {existing.priceCredits} credits.</p>}
              </fieldset>
            </Card>

            <Card className="p-5">
              <TagEditor tags={form.tags} onChange={(t) => set('tags', t)} />
            </Card>

            <Card className="p-5">
              <fieldset>
                <legend className="text-[13px] font-medium text-ink-2 mb-2.5">Section</legend>
                <div className="space-y-1.5">
                  {ARTICLE_CATEGORIES.map((c) => {
                    const t = getCategoryTheme(c);
                    const on = form.category === c;
                    return (
                      <label
                        key={c}
                        className={`flex items-center gap-3 rounded-md border px-3 py-2 cursor-pointer transition-colors ${on ? 'border-ink bg-surface-2/50' : 'border-line hover:border-line-2'}`}
                      >
                        <input type="radio" name="category" value={c} checked={on} onChange={() => set('category', c)} className="sr-only" />
                        <span className={`w-2 h-2 rounded-full ${t.dot}`} aria-hidden="true" />
                        <span className={`flex-1 text-sm ${on ? 'font-semibold text-ink' : 'text-ink-2'}`}>{t.short}</span>
                        <span className="font-mono text-xs text-ink-3">{isFree ? 'free' : `${settings?.categoryCredits[c] ?? '—'} cr`}</span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              <div className="mt-5">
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
                        <img src={form.coverImageUrl} alt="" className="w-full aspect-[16/10] object-cover" />
                      ) : (
                        <CoverArt seed={existing?.id ?? form.title ?? 'new'} category={form.category} className="w-full aspect-[16/10] block" />
                      )}
                    </div>
                    <Input id={fid} value={form.coverImageUrl ?? ''} onChange={(e) => set('coverImageUrl', e.target.value || null)} placeholder="Paste an image link: https://…" />
                    <ImageUploadButton kind="article" label="Upload cover" onUploaded={(url) => set('coverImageUrl', url)} />
                  </div>
                )}
              </Field>
            </Card>

            {cost !== undefined && !isFree && (
              <div className="rounded-xl bg-midnight text-paper p-5 grain relative overflow-hidden">
                <div className="relative">
                  <div className="eyebrow text-gold">Each unlock earns you</div>
                  <div className="mt-2 text-[30px] leading-none font-semibold tracking-tight">{naira(cost * creditValue * 0.8)}</div>
                  <p className="mt-2.5 text-xs leading-relaxed text-mist">
                    80% of {cost} credits at {naira(creditValue)} a credit. An editor reviews new stories before they go live; edits to live stories publish straight away.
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
