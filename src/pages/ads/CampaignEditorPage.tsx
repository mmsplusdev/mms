import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { ChevronLeft, Plus, Trash2 } from 'lucide-react';
import { getCategoryTheme } from '../../lib/categoryTheme.ts';
import { MediaUploadButton } from '../../components/MediaUpload.tsx';
import { Alert, Button, Card, errorMessage, Field, Input, Page, Select, Skeleton, Textarea } from '../../components/ui.tsx';
import { api, ApiError } from '../../lib/api.ts';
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
  type CampaignFormat,
  type CampaignInput,
  type CampaignKind,
  type CampaignObjective,
  type CreatorArticleRow,
  type Placement,
} from '../../types/mms.ts';
import { goToCheckout, SlotPreview } from './shared.tsx';

type Form = Omit<CampaignInput, 'startsAt' | 'endsAt'> & { startsAt: string; endsAt: string; countries: string };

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
  countries: '',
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
          countries: c.targetCountries.join(', '),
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
  const story = useMemo(() => stories?.find((s) => s.id === form?.articleId), [stories, form?.articleId]);
  const account = accounts.find((a) => a.id === form?.accountId);
  const cpm = k === 'promotion' ? (settings?.promotionCpmNaira ?? 1500) : (settings?.adCpmNaira ?? 2500);
  const estimate = form ? Math.floor((form.budgetNaira / cpm) * 1000) : 0;

  const paused = status === 'paused';
  if (!form) return <Page>{error ? <Alert tone="error">{error}</Alert> : <Skeleton className="h-96 rounded-xl" />}</Page>;

  const input = (): CampaignInput => ({
    ...form,
    name: form.name || (story ? `Promote: ${story.title}`.slice(0, 120) : form.headline || 'Untitled campaign'),
    targetCountries: form.countries
      .split(/[\s,]+/)
      .map((c) => c.trim().toUpperCase())
      .filter((c) => /^[A-Z]{2}$/.test(c)),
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
            navigate(`/ads/campaigns/${c.id}`, { state: { notice: 'Saved. Checkout was closed, so nothing was charged. Pay from here when you are ready.' } });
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
                <Field label="Headline" hint={`${90 - form.headline.length} characters left`}>
                  {(fid) => <Input id={fid} value={form.headline} maxLength={90} onChange={(e) => set('headline', e.target.value)} />}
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
                  <Field label="Video link" hint="A direct link to an MP4 file. It plays muted on a loop.">
                    {(fid) => <Input id={fid} value={form.videoUrl ?? ''} onChange={(e) => set('videoUrl', e.target.value || null)} placeholder="https://…/ad.mp4" />}
                  </Field>
                )}
                {form.format === 'carousel' && (
                  <div className="space-y-3">
                    <div className="text-[13px] font-medium text-ink-2">Cards (2 to 6)</div>
                    {form.cards.map((c, i) => (
                      <div key={i} className="grid sm:grid-cols-[1fr_1fr_1fr_auto] gap-2 items-start">
                        <Input aria-label={`Card ${i + 1} image link`} value={c.imageUrl} placeholder="Image https://…" onChange={(e) => set('cards', form.cards.map((x, j) => (j === i ? { ...x, imageUrl: e.target.value } : x)))} />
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
                  {form.format !== 'carousel' && (
                    <Field label={form.objective === 'messages' ? 'WhatsApp or contact page link' : 'Where readers go'}>
                      {(fid) => <Input id={fid} value={form.destinationUrl ?? ''} onChange={(e) => set('destinationUrl', e.target.value || null)} placeholder="https://…" />}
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
            <Field label="Countries (optional)" hint="Two-letter codes, for example NG, GH, CI. Leave empty to show everywhere.">
              {(fid) => <Input id={fid} value={form.countries} onChange={(e) => set('countries', e.target.value)} placeholder="NG, GH" />}
            </Field>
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
          <div className="eyebrow text-ink-3">Preview</div>
          <SlotPreview
            slot={{
              kind: k,
              label: k === 'promotion' ? 'Sponsored' : 'Advertisement',
              format: form.format,
              headline: form.headline,
              body: form.body,
              imageUrl: form.imageUrl,
              ctaLabel: form.ctaLabel,
              advertiserName: k === 'promotion' ? (user?.name ?? '') : (account?.businessName ?? 'Your business'),
              cards: form.cards.map((c) => ({ imageUrl: c.imageUrl, headline: c.headline || 'Card', clickUrl: '' })),
              articleTitle: story?.title,
            }}
          />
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
              An estimate, not a promise: delivery depends on how many readers match. Each reader sees it at most {settings?.adFrequencyCap ?? 3} times a day.
            </p>
          </Card>
          {error && <Alert tone="error">{error}</Alert>}
          <div className="flex flex-col gap-2">
            <Button variant="gold" onClick={() => save(true)} loading={busy === 'submit'} disabled={Boolean(busy) || (k === 'promotion' && !form.articleId) || (k === 'ad' && !form.accountId)}>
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
