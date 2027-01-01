import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { ChevronLeft, Monitor, Plus, Search, Smartphone, Trash2, X } from 'lucide-react';
import { getCategoryTheme } from '../../lib/categoryTheme.ts';
import { MediaUploadButton } from '../../components/MediaUpload.tsx';
import { Alert, Button, Card, errorMessage, Field, Input, Page, Select, Skeleton, Textarea } from '../../components/ui.tsx';
import { api, ApiError, type AudienceEstimate } from '../../lib/api.ts';
import { BUSINESS_COUNTRIES, checkAdLink } from '../../lib/businessValidation.ts';
import { naira } from '../../lib/format.ts';
import { useSession } from '../../lib/session.tsx';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import {
  AD_FORMATS,
  AD_OBJECTIVES,
  ARTICLE_CATEGORIES,
  PLACEMENTS,
  PROMOTION_OBJECTIVES,
  type AdAccount,
  type ArticleCategory,
  type ArticleSummary,
  type CampaignFormat,
  type CampaignInput,
  type CampaignKind,
  type CampaignObjective,
  type CreatorArticleRow,
  type DeviceTarget,
  type Placement,
} from '../../types/mms.ts';
import { AdCopyAssist } from './AdAi.tsx';
import { goToCheckout, SlotPreview } from './shared.tsx';

type Form = Omit<CampaignInput, 'startsAt' | 'endsAt'> & { startsAt: string; endsAt: string };

/** Sector topics advertisers pick most; any story tag works. */
const SECTOR_SUGGESTIONS = ['shipping', 'ports', 'logistics', 'customs', 'oil and gas', 'power', 'aviation', 'banking', 'insurance', 'agriculture', 'trade', 'infrastructure'];

const blank = (kind: CampaignKind, accountId?: string, minBudget = 5000): Form => ({
  kind,
  accountId,
  name: '',
  objective: kind === 'promotion' ? 'reads' : 'website_visits',
  format: kind === 'promotion' ? 'sponsored_story' : 'image',
  articleId: null,
  placements: ['home_feed', 'article_page'],
  targetCategories: [],
  targetCountries: [],
  targetDevices: [],
  targetSectors: [],
  budgetNaira: minBudget,
  dailyCapNaira: null,
  startsAt: '',
  endsAt: '',
  headline: '',
  body: '',
  imageUrl: null,
  videoUrl: null,
  ctaLabel: kind === 'promotion' ? 'Read the story' : 'Learn more',
  destinationUrl: null,
  cards: [],
  utm: {},
});

const toLocal = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : '');
const toIso = (local: string) => (local ? new Date(local).toISOString() : null);

export function CampaignEditorPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { user, settings } = useSession();
  const kind = (params.get('kind') === 'ad' ? 'ad' : 'promotion') as CampaignKind;
  const [form, setForm] = useState<Form | null>(
    id ? null : { ...blank(kind, params.get('account') ?? undefined, settings?.campaignMinBudgetNaira), articleId: params.get('article') },
  );
  const [stories, setStories] = useState<CreatorArticleRow[] | null>(null);
  const [accounts, setAccounts] = useState<AdAccount[]>([]);
  const [status, setStatus] = useState<string>('draft');
  const [busy, setBusy] = useState<'draft' | 'submit' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<ArticleSummary | null>(null);
  const [phoneView, setPhoneView] = useState(true);
  const [audience, setAudience] = useState<AudienceEstimate | null>(null);
  const [sectorDraft, setSectorDraft] = useState('');
  useDocumentTitle(id ? 'Edit campaign' : kind === 'promotion' ? 'Promote a story' : 'New ad');

  useEffect(() => {
    if (!id) return;
    api.ads
      .campaign(id)
      .then(({ campaign: c }) => {
        setStatus(c.status);
        setForm({
          kind: c.kind,
          accountId: c.accountId,
          name: c.name,
          objective: c.objective,
          format: c.format,
          articleId: c.articleId,
          placements: c.placements,
          targetCategories: c.targetCategories,
          targetCountries: c.targetCountries,
          targetDevices: c.targetDevices,
          targetSectors: c.targetSectors,
          budgetNaira: c.budgetNaira,
          dailyCapNaira: c.dailyCapNaira,
          startsAt: toLocal(c.startsAt),
          endsAt: toLocal(c.endsAt),
          headline: c.headline,
          body: c.body,
          imageUrl: c.imageUrl,
          videoUrl: c.videoUrl,
          ctaLabel: c.ctaLabel,
          destinationUrl: c.destinationUrl,
          cards: c.cards,
          utm: c.utm,
        });
        if (c.kind === 'ad' && c.format === 'sponsored_story' && c.article) {
          setPicked({ id: c.articleId ?? '', title: c.article.title, coverImageUrl: c.article.coverImageUrl, authorName: c.article.authorName } as ArticleSummary);
        }
      })
      .catch((err) => setError(errorMessage(err)));
  }, [id]);

  const k = form?.kind ?? kind;
  useEffect(() => {
    if (k === 'promotion') {
      api
        .creatorDashboard()
        .then((d) => setStories(d.articles.filter((a) => a.status === 'published')))
        .catch(() => setStories([]));
    } else {
      api.ads.accounts().then((r) => setAccounts(r.accounts.filter((a) => a.kind === 'business' && a.role !== 'viewer')));
    }
  }, [k]);

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => (f ? { ...f, [key]: value } : f));

  // A rough audience size for the targeting, refreshed a moment after it changes.
  const audienceKey = form ? `${form.targetCategories.join(',')}|${form.targetSectors.join(',')}|${form.targetDevices.join(',')}` : '';
  useEffect(() => {
    if (!form) return;
    const t = setTimeout(() => {
      api.ads
        .audience({ categories: form.targetCategories.join(','), sectors: form.targetSectors.join(','), devices: form.targetDevices.join(',') })
        .then(setAudience)
        .catch(() => setAudience(null));
    }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audienceKey]);
  const story = useMemo(() => stories?.find((s) => s.id === form?.articleId), [stories, form?.articleId]);
  const account = accounts.find((a) => a.id === form?.accountId);
  const cpm = k === 'promotion' ? (settings?.promotionCpmNaira ?? 1500) : (settings?.adCpmNaira ?? 2500);
  const estimate = form ? Math.floor((form.budgetNaira / cpm) * 1000) : 0;

  const paused = status === 'paused';
  if (!form) return <Page>{error ? <Alert tone="error">{error}</Alert> : <Skeleton className="h-96 rounded-xl" />}</Page>;

  const sponsoredAd = k === 'ad' && form.format === 'sponsored_story';
  const link = form.destinationUrl ? checkAdLink(form.destinationUrl) : null;
  const addSector = (raw: string) => {
    const t = raw.trim().toLowerCase().replace(/[^\p{L}\p{N} &-]/gu, '').slice(0, 32);
    if (t.length >= 2 && !form.targetSectors.includes(t) && form.targetSectors.length < 8) set('targetSectors', [...form.targetSectors, t]);
    setSectorDraft('');
  };
  const input = (): CampaignInput => ({
    ...form,
    name: form.name || (story ? `Promote: ${story.title}`.slice(0, 120) : picked ? `Sponsored: ${picked.title}`.slice(0, 120) : form.headline || 'Untitled campaign'),
    destinationUrl: sponsoredAd ? null : link?.ok ? link.value : form.destinationUrl,
    articleId: k === 'promotion' || sponsoredAd ? form.articleId : null,
    startsAt: toIso(form.startsAt),
    endsAt: toIso(form.endsAt),
    dailyCapNaira: form.dailyCapNaira || null,
  });

  const save = async (submit: boolean) => {
    setBusy(submit ? 'submit' : 'draft');
    setError(null);
    try {
      const c = id ? (await api.ads.update(id, input())).campaign : (await api.ads.create(input())).campaign;
      if (!submit || paused) return navigate(`/ads/campaigns/${c.id}`);
      try {
        await api.ads.submit(c.id);
        navigate(`/ads/campaigns/${c.id}`, { state: { notice: 'Sent for review. We will let you know when it is approved.' } });
      } catch (err) {
        if (err instanceof ApiError && err.status === 402) {
          const r = await api.ads.checkout(c.id);
          if ((await goToCheckout(r, settings?.paystackPublicKey)) === 'cancelled') {
            navigate(`/ads/campaigns/${c.id}`, { state: { notice: 'Saved. Checkout was closed. If you paid, don’t pay again: this page updates when Paystack confirms it. Otherwise, pay from here when you are ready.' } });
          }
          return;
        }
        throw err;
      }
    } catch (err) {
      setError(errorMessage(err));
      setBusy(null);
    }
  };

  const objectives = k === 'promotion' ? PROMOTION_OBJECTIVES : AD_OBJECTIVES;

  return (
    <Page>
      <Link to={id ? `/ads/campaigns/${id}` : '/ads'} className="inline-flex items-center gap-1 text-sm text-ink-3 hover:text-ink">
        <ChevronLeft className="w-4 h-4" /> {id ? 'Back to campaign' : 'Ads Manager'}
      </Link>
      <h1 className="mt-4 text-[34px] leading-tight font-medium">{id ? 'Edit campaign' : k === 'promotion' ? 'Promote a story' : 'Create an ad'}</h1>
      <p className="mt-2 text-[15px] text-ink-2 max-w-2xl">
        {k === 'promotion'
          ? 'Your story appears as a Sponsored card in the places you choose. An editor checks it before it runs.'
          : 'Your ad appears labelled Advertisement. An editor checks it before it runs, and your business must be verified.'}
      </p>
      {paused && <Alert tone="info" className="mt-5">This campaign is paused. Changing the creative sends it back for review; the budget is fixed once paid.</Alert>}

      <div className="mt-8 grid lg:grid-cols-[minmax(0,1fr)_360px] gap-8 items-start">
        <div className="space-y-6">
          <Card className="p-6 space-y-5">
            <h2 className="font-sans text-[15px] font-semibold text-ink">1. Goal</h2>
            {k === 'ad' && (
              <Field label="Business account">
                {(fid) => (
                  <Select id={fid} value={form.accountId ?? ''} onChange={(e) => set('accountId', e.target.value)} disabled={Boolean(id)}>
                    <option value="">Choose…</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.businessName}
                        {a.verificationStatus !== 'verified' ? ' (not verified yet)' : ''}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            )}
            <fieldset>
              <legend className="text-[13px] font-medium text-ink-2 mb-2">What do you want?</legend>
              <div className="grid sm:grid-cols-2 gap-2">
                {objectives.map((o) => (
                  <label key={o.id} className={`rounded-lg border p-3 cursor-pointer ${form.objective === o.id ? 'border-ink bg-surface-2/50' : 'border-line hover:border-line-2'}`}>
                    <input type="radio" className="sr-only" checked={form.objective === o.id} onChange={() => set('objective', o.id as CampaignObjective)} />
                    <div className="text-[14px] font-semibold text-ink">{o.label}</div>
                    <div className="text-xs text-ink-3">Measured by: {o.metric}</div>
                  </label>
                ))}
              </div>
            </fieldset>
            <Field label="Campaign name" hint="Only you see this.">
              {(fid) => <Input id={fid} value={form.name} maxLength={120} onChange={(e) => set('name', e.target.value)} placeholder={story ? `Promote: ${story.title}` : 'December launch'} />}
            </Field>
          </Card>

          <Card className="p-6 space-y-5">
            <h2 className="font-sans text-[15px] font-semibold text-ink">2. {k === 'promotion' ? 'Story' : 'Creative'}</h2>
            {k === 'promotion' ? (
              !stories ? (
                <Skeleton className="h-10" />
              ) : stories.length === 0 ? (
                <Alert tone="info">You need a published story to promote. Drafts and stories in review cannot be promoted.</Alert>
              ) : (
                <Field label="Story to promote">
                  {(fid) => (
                    <Select id={fid} value={form.articleId ?? ''} onChange={(e) => set('articleId', e.target.value || null)}>
                      <option value="">Choose a published story…</option>
                      {stories.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.title}
                          {s.contentType === 'video' ? ' (video)' : ''}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
              )
            ) : (
              <>
                <fieldset>
                  <legend className="text-[13px] font-medium text-ink-2 mb-2">Format</legend>
                  <div className="flex flex-wrap gap-2">
                    {AD_FORMATS.map((f) => (
                      <label key={f.id} title={f.hint} className={`rounded-full border px-3 py-1.5 text-[13px] cursor-pointer ${form.format === f.id ? 'border-ink bg-ink text-canvas' : 'border-line-2 text-ink-2'}`}>
                        <input type="radio" className="sr-only" checked={form.format === f.id} onChange={() => set('format', f.id as CampaignFormat)} />
                        {f.label}
                      </label>
                    ))}
                  </div>
                </fieldset>
                {sponsoredAd && (
                  <StoryPicker
                    picked={picked}
                    onPick={(a) => {
                      setPicked(a);
                      set('articleId', a?.id ?? null);
                    }}
                  />
                )}
                <AdCopyAssist
                  request={{
                    accountId: form.accountId ?? '',
                    objective: form.objective,
                    format: form.format,
                    headline: form.headline,
                    body: form.body,
                    ctaLabel: form.ctaLabel,
                    destinationUrl: form.destinationUrl,
                    articleId: sponsoredAd ? (form.articleId ?? null) : null,
                  }}
                  blocked={!form.accountId ? 'Choose the business account in step 1 first.' : sponsoredAd && !form.articleId ? 'Choose the story to sponsor first.' : null}
                  onUse={(o) => setForm((f) => (f ? { ...f, headline: o.headline, body: o.body, ctaLabel: o.ctaLabel } : f))}
                />
                <Field label={sponsoredAd ? 'Headline (optional)' : 'Headline'} hint={sponsoredAd ? 'Leave empty to use the story’s own title.' : `${90 - form.headline.length} characters left`}>
                  {(fid) => <Input id={fid} value={form.headline} maxLength={90} onChange={(e) => set('headline', e.target.value)} placeholder={sponsoredAd ? picked?.title : undefined} />}
                </Field>
                <Field label="Text" hint="One or two lines.">
                  {(fid) => <Textarea id={fid} rows={2} value={form.body} maxLength={240} onChange={(e) => set('body', e.target.value)} />}
                </Field>
                {(form.format === 'image' || form.format === 'profile') && (
                  <Field label="Image" hint="1200 × 675 works best.">
                    {(fid) => (
                      <div className="flex flex-wrap items-center gap-3">
                        <Input id={fid} className="flex-1 min-w-[220px]" value={form.imageUrl ?? ''} onChange={(e) => set('imageUrl', e.target.value || null)} placeholder="https://…" />
                        <MediaUploadButton kind="ad-image" label="Upload image" onImage={(u) => set('imageUrl', u)} />
                      </div>
                    )}
                  </Field>
                )}
                {form.format === 'video' && (
                  <>
                    <Field label="Video" hint="Upload an MP4 or WebM up to 50 MB (15 to 30 seconds suits phones), or paste a direct link. It plays muted until the reader taps.">
                      {(fid) => (
                        <div className="flex flex-wrap items-center gap-3">
                          <Input id={fid} className="flex-1 min-w-[220px]" value={form.videoUrl ?? ''} onChange={(e) => set('videoUrl', e.target.value || null)} placeholder="https://…/ad.mp4" inputMode="url" autoCapitalize="none" />
                          <MediaUploadButton kind="ad-video" label="Upload video" onImage={(u) => set('videoUrl', u)} />
                        </div>
                      )}
                    </Field>
                    <Field label="Cover image (optional)" hint="Shown before the video plays.">
                      {(fid) => (
                        <div className="flex flex-wrap items-center gap-3">
                          <Input id={fid} className="flex-1 min-w-[220px]" value={form.imageUrl ?? ''} onChange={(e) => set('imageUrl', e.target.value || null)} placeholder="https://…" inputMode="url" autoCapitalize="none" />
                          <MediaUploadButton kind="ad-image" label="Upload image" onImage={(u) => set('imageUrl', u)} />
                        </div>
                      )}
                    </Field>
                  </>
                )}
                {form.format === 'carousel' && (
                  <div className="space-y-3">
                    <div className="text-[13px] font-medium text-ink-2">Cards (2 to 6)</div>
                    {form.cards.map((c, i) => (
                      <div key={i} className="grid sm:grid-cols-[1fr_1fr_1fr_auto] gap-2 items-start rounded-lg border border-line p-2 sm:border-0 sm:p-0">
                        <div className="flex gap-2 items-start">
                          <Input aria-label={`Card ${i + 1} image link`} value={c.imageUrl} placeholder="Image https://…" onChange={(e) => set('cards', form.cards.map((x, j) => (j === i ? { ...x, imageUrl: e.target.value } : x)))} />
                          <MediaUploadButton kind="ad-image" label="Upload" onImage={(u) => set('cards', form.cards.map((x, j) => (j === i ? { ...x, imageUrl: u } : x)))} />
                        </div>
                        <Input aria-label={`Card ${i + 1} headline`} value={c.headline} placeholder="Headline" maxLength={60} onChange={(e) => set('cards', form.cards.map((x, j) => (j === i ? { ...x, headline: e.target.value } : x)))} />
                        <Input aria-label={`Card ${i + 1} link`} value={c.destinationUrl} placeholder="Link https://…" onChange={(e) => set('cards', form.cards.map((x, j) => (j === i ? { ...x, destinationUrl: e.target.value } : x)))} />
                        <button type="button" aria-label="Remove card" onClick={() => set('cards', form.cards.filter((_, j) => j !== i))} className="p-2 text-ink-3 hover:text-negative cursor-pointer">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                    {form.cards.length < 6 && (
                      <Button size="sm" variant="secondary" onClick={() => set('cards', [...form.cards, { imageUrl: '', headline: '', destinationUrl: '' }])}>
                        <Plus className="w-3.5 h-3.5" /> Add card
                      </Button>
                    )}
                  </div>
                )}
                <div className="grid sm:grid-cols-[1fr_200px] gap-3">
                  {form.format !== 'carousel' && !sponsoredAd && (
                    <Field
                      label={form.objective === 'messages' ? 'WhatsApp or contact page link' : 'Where readers go'}
                      error={link && !link.ok ? link.error : null}
                      hint={link?.ok && link.value !== form.destinationUrl?.trim() ? `Saved as ${link.value}` : 'A secure https:// link. You can leave out https://'}
                    >
                      {(fid) => (
                        <Input id={fid} value={form.destinationUrl ?? ''} onChange={(e) => set('destinationUrl', e.target.value || null)} placeholder="www.yourbusiness.com/offer" inputMode="url" autoCapitalize="none" spellCheck={false} />
                      )}
                    </Field>
                  )}
                  <Field label="Button">{(fid) => <Input id={fid} value={form.ctaLabel} maxLength={24} onChange={(e) => set('ctaLabel', e.target.value)} />}</Field>
                </div>
                <details className="rounded-lg border border-line p-3">
                  <summary className="text-[13px] font-medium text-ink-2 cursor-pointer">Tracking tags (UTM)</summary>
                  <div className="mt-3 grid sm:grid-cols-3 gap-3">
                    <Field label="Source">{(fid) => <Input id={fid} value={form.utm.source ?? ''} placeholder="mmsplus" onChange={(e) => set('utm', { ...form.utm, source: e.target.value || undefined })} />}</Field>
                    <Field label="Medium">{(fid) => <Input id={fid} value={form.utm.medium ?? ''} placeholder="display" onChange={(e) => set('utm', { ...form.utm, medium: e.target.value || undefined })} />}</Field>
                    <Field label="Campaign">{(fid) => <Input id={fid} value={form.utm.campaign ?? ''} placeholder="campaign reference" onChange={(e) => set('utm', { ...form.utm, campaign: e.target.value || undefined })} />}</Field>
                  </div>
                </details>
              </>
            )}
          </Card>

          <Card className="p-6 space-y-5">
            <h2 className="font-sans text-[15px] font-semibold text-ink">3. Where and who</h2>
            <fieldset>
              <legend className="text-[13px] font-medium text-ink-2 mb-2">Placements</legend>
              <div className="grid sm:grid-cols-2 gap-2">
                {PLACEMENTS.map((p) => {
                  const on = form.placements.includes(p.id);
                  return (
                    <label key={p.id} className={`flex items-start gap-2.5 rounded-lg border p-3 cursor-pointer ${on ? 'border-ink bg-surface-2/50' : 'border-line'}`}>
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        checked={on}
                        onChange={() => set('placements', on ? form.placements.filter((x) => x !== p.id) : ([...form.placements, p.id] as Placement[]))}
                      />
                      <span>
                        <span className="block text-[14px] font-medium text-ink">{p.label}</span>
                        <span className="block text-xs text-ink-3">{p.hint}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
            <fieldset>
              <legend className="text-[13px] font-medium text-ink-2 mb-2">Readers of these sections (leave empty for all)</legend>
              <div className="flex flex-wrap gap-2">
                {ARTICLE_CATEGORIES.map((c) => {
                  const on = form.targetCategories.includes(c);
                  return (
                    <button
                      key={c}
                      type="button"
                      aria-pressed={on}
                      onClick={() => set('targetCategories', on ? form.targetCategories.filter((x) => x !== c) : ([...form.targetCategories, c] as ArticleCategory[]))}
                      className={`rounded-full border px-3 py-1.5 text-[13px] cursor-pointer ${on ? 'border-ink bg-ink text-canvas' : 'border-line-2 text-ink-2'}`}
                    >
                      {getCategoryTheme(c).short}
                    </button>
                  );
                })}
              </div>
            </fieldset>
            <fieldset>
              <legend className="text-[13px] font-medium text-ink-2 mb-2">Devices</legend>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    [[], 'All devices', null],
                    [['mobile'], 'Phones and tablets', Smartphone],
                    [['desktop'], 'Computers', Monitor],
                  ] as Array<[DeviceTarget[], string, typeof Smartphone | null]>
                ).map(([value, label, Icon]) => {
                  const on = form.targetDevices.join() === value.join();
                  return (
                    <button
                      key={label}
                      type="button"
                      aria-pressed={on}
                      onClick={() => set('targetDevices', value)}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] cursor-pointer ${on ? 'border-ink bg-ink text-canvas' : 'border-line-2 text-ink-2'}`}
                    >
                      {Icon && <Icon className="w-3.5 h-3.5" />} {label}
                    </button>
                  );
                })}
              </div>
            </fieldset>
            <div>
              <div className="text-[13px] font-medium text-ink-2">Sector topics (optional)</div>
              <p className="mt-0.5 text-xs text-ink-3">Show only beside stories tagged with these topics, and on their topic pages. Leave empty to show on all stories.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {form.targetSectors.map((t) => (
                  <span key={t} className="inline-flex items-center gap-1 rounded-full bg-ink text-canvas pl-3 pr-1.5 py-1 text-[13px]">
                    {t}
                    <button type="button" aria-label={`Remove ${t}`} onClick={() => set('targetSectors', form.targetSectors.filter((x) => x !== t))} className="p-0.5 rounded-full hover:bg-canvas/20 cursor-pointer">
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
                {form.targetSectors.length < 8 && (
                  <Input
                    aria-label="Add a sector topic"
                    value={sectorDraft}
                    onChange={(e) => setSectorDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ',') {
                        e.preventDefault();
                        addSector(sectorDraft);
                      }
                    }}
                    onBlur={() => sectorDraft && addSector(sectorDraft)}
                    placeholder="Type a topic and press Enter"
                    className="!h-8 !w-56 text-[13px]"
                  />
                )}
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {SECTOR_SUGGESTIONS.filter((x) => !form.targetSectors.includes(x)).map((x) => (
                  <button key={x} type="button" onClick={() => addSector(x)} className="rounded-full border border-dashed border-line-2 px-2.5 py-1 text-xs text-ink-3 hover:text-ink cursor-pointer">
                    + {x}
                  </button>
                ))}
              </div>
            </div>
            <fieldset>
              <legend className="text-[13px] font-medium text-ink-2 mb-2">Countries (leave empty for everywhere)</legend>
              <div className="flex flex-wrap gap-2">
                {BUSINESS_COUNTRIES.map((c) => {
                  const on = form.targetCountries.includes(c.code);
                  return (
                    <button
                      key={c.code}
                      type="button"
                      aria-pressed={on}
                      onClick={() => set('targetCountries', on ? form.targetCountries.filter((x) => x !== c.code) : [...form.targetCountries, c.code])}
                      className={`rounded-full border px-3 py-1.5 text-[13px] cursor-pointer ${on ? 'border-ink bg-ink text-canvas' : 'border-line-2 text-ink-2'}`}
                    >
                      {c.name}
                    </button>
                  );
                })}
              </div>
            </fieldset>
            {audience && (
              <p className="rounded-lg bg-surface-2 px-4 py-3 text-[13.5px] text-ink-2">
                {audience.readers > 0 ? (
                  <>
                    About <strong className="text-ink">{audience.lowEstimate.toLocaleString('en-NG')} to {audience.highEstimate.toLocaleString('en-NG')}</strong> readers matched
                    these sections, topics and devices in the last 30 days.
                  </>
                ) : (
                  'Few readers matched this targeting in the last 30 days. Widen it to reach more people.'
                )}
              </p>
            )}
          </Card>

          <Card className="p-6 space-y-5">
            <h2 className="font-sans text-[15px] font-semibold text-ink">4. Budget and dates</h2>
            <div className="grid sm:grid-cols-2 gap-4">
              <Field label="Total budget (₦)" hint={settings ? `At least ${naira(settings.campaignMinBudgetNaira)}.` : undefined}>
                {(fid) => <Input id={fid} type="number" min={settings?.campaignMinBudgetNaira ?? 5000} step={500} value={form.budgetNaira} disabled={paused} onChange={(e) => set('budgetNaira', Number(e.target.value))} />}
              </Field>
              <Field label="Daily limit (₦, optional)">
                {(fid) => <Input id={fid} type="number" min={100} step={100} value={form.dailyCapNaira ?? ''} onChange={(e) => set('dailyCapNaira', e.target.value ? Number(e.target.value) : null)} />}
              </Field>
              <Field label="Start (optional)" hint="Leave empty to start once approved.">
                {(fid) => <Input id={fid} type="datetime-local" value={form.startsAt} onChange={(e) => set('startsAt', e.target.value)} />}
              </Field>
              <Field label="End (optional)" hint="It also ends when the budget runs out.">
                {(fid) => <Input id={fid} type="datetime-local" value={form.endsAt} onChange={(e) => set('endsAt', e.target.value)} />}
              </Field>
            </div>
          </Card>
        </div>

        <aside className="space-y-4 lg:sticky lg:top-24">
          <div className="flex items-center justify-between gap-2">
            <div className="eyebrow text-ink-3">Preview</div>
            <div className="inline-flex rounded-md border border-line p-0.5" role="group" aria-label="Preview size">
              {(
                [
                  [true, 'Phone', Smartphone],
                  [false, 'Computer', Monitor],
                ] as const
              ).map(([v, label, Icon]) => (
                <button
                  key={label}
                  type="button"
                  aria-pressed={phoneView === v}
                  onClick={() => setPhoneView(v)}
                  className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs cursor-pointer ${phoneView === v ? 'bg-ink text-canvas' : 'text-ink-3'}`}
                >
                  <Icon className="w-3.5 h-3.5" /> {label}
                </button>
              ))}
            </div>
          </div>
          <SlotPreview
            compact={phoneView}
            slot={{
              kind: k,
              label: k === 'promotion' || sponsoredAd ? 'Sponsored' : 'Advertisement',
              format: form.format,
              headline: form.headline || (sponsoredAd ? (picked?.title ?? '') : ''),
              body: form.body || (sponsoredAd ? (picked?.subtitle ?? '') : ''),
              imageUrl: form.imageUrl ?? (sponsoredAd ? (picked?.coverImageUrl ?? null) : null),
              videoUrl: form.videoUrl,
              ctaLabel: form.ctaLabel,
              advertiserName: k === 'promotion' ? (user?.name ?? '') : (account?.businessName ?? 'Your business'),
              cards: form.cards.map((c) => ({ imageUrl: c.imageUrl, headline: c.headline || 'Card', clickUrl: '' })),
              articleTitle: story?.title,
            }}
          />
          <p className="text-xs text-ink-4">
            This is how it looks to readers{phoneView ? ' on a phone' : ''}. It is labelled {k === 'promotion' || sponsoredAd ? 'Sponsored' : 'Advertisement'} wherever it appears.
          </p>
          <Card className="p-5 space-y-2 text-[13.5px]">
            <div className="flex justify-between">
              <span className="text-ink-3">Price</span>
              <span className="font-mono">{naira(cpm)} / 1,000 impressions</span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-3">Estimated reach</span>
              <span className="font-mono">≈ {estimate.toLocaleString('en-NG')} impressions</span>
            </div>
            <p className="text-xs text-ink-4 pt-1">
              An estimate, not a promise: delivery depends on how many readers match. Each reader sees it at most {settings?.adFrequencyCap ?? 3} times a day, and no more than once in ten
              minutes. You pay only when half the ad is on screen for a second.
            </p>
          </Card>
          {error && <Alert tone="error">{error}</Alert>}
          <div className="flex flex-col gap-2">
            <Button
              variant="gold"
              onClick={() => save(true)}
              loading={busy === 'submit'}
              disabled={Boolean(busy) || (k === 'promotion' && !form.articleId) || (k === 'ad' && !form.accountId) || (sponsoredAd && !form.articleId)}
            >
              {paused ? 'Save changes' : `Pay ${naira(form.budgetNaira)} and submit`}
            </Button>
            {!paused && (
              <Button variant="secondary" onClick={() => save(false)} loading={busy === 'draft'} disabled={Boolean(busy) || (k === 'promotion' && !form.articleId) || (k === 'ad' && !form.accountId)}>
                Save as draft
              </Button>
            )}
            <p className="text-xs text-ink-4">Your ad balance pays first. If it is short, you pay the rest with Paystack. Unspent budget comes back when the campaign ends.</p>
          </div>
        </aside>
      </div>
    </Page>
  );
}

/** A business picks any published MMS PLUS story to sponsor, such as coverage of its own work. */
function StoryPicker({ picked, onPick }: { picked: ArticleSummary | null; onPick: (a: ArticleSummary | null) => void }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<ArticleSummary[] | null>(null);
  useEffect(() => {
    if (picked) return;
    const t = setTimeout(() => {
      api
        .articles({ q: q.trim() || undefined, limit: 8 })
        .then((r) => setResults(r.articles))
        .catch(() => setResults([]));
    }, 300);
    return () => clearTimeout(t);
  }, [q, picked]);
  if (picked) {
    return (
      <div className="flex items-center gap-3 rounded-lg border border-ink p-3">
        {picked.coverImageUrl && <img src={picked.coverImageUrl} alt="" className="w-16 h-12 rounded object-cover shrink-0" />}
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-medium text-ink line-clamp-2">{picked.title}</div>
          <div className="text-xs text-ink-3">{picked.authorName}</div>
        </div>
        <Button size="sm" variant="ghost" onClick={() => onPick(null)}>
          Change
        </Button>
      </div>
    );
  }
  return (
    <div>
      <label className="text-[13px] font-medium text-ink-2" htmlFor="story-search">
        Story to sponsor
      </label>
      <div className="mt-1.5 relative">
        <Search className="w-4 h-4 absolute left-3 top-3 text-ink-4" aria-hidden="true" />
        <Input id="story-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search published stories" className="pl-9" />
      </div>
      <ul className="mt-2 max-h-64 overflow-auto divide-y divide-line rounded-lg border border-line">
        {!results ? (
          <li className="p-3 text-sm text-ink-3">Loading…</li>
        ) : results.length === 0 ? (
          <li className="p-3 text-sm text-ink-3">No published stories match.</li>
        ) : (
          results.map((a) => (
            <li key={a.id}>
              <button type="button" onClick={() => onPick(a)} className="w-full text-left flex items-center gap-3 p-2.5 hover:bg-surface-2 cursor-pointer">
                {a.coverImageUrl ? <img src={a.coverImageUrl} alt="" className="w-12 h-9 rounded object-cover shrink-0" /> : <span className="w-12 h-9 rounded bg-surface-2 shrink-0" />}
                <span className="min-w-0">
                  <span className="block text-[13.5px] text-ink line-clamp-1">{a.title}</span>
                  <span className="block text-xs text-ink-4">{a.authorName}</span>
                </span>
              </button>
            </li>
          ))
        )}
      </ul>
      <p className="mt-1.5 text-xs text-ink-3">Readers who tap go to the story. It is labelled Sponsored, with your business name.</p>
    </div>
  );
}
