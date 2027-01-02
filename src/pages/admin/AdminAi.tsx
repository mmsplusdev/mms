import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Eye, EyeOff, KeyRound, Plus, Sparkles, XCircle } from 'lucide-react';
import { Alert, Badge, Button, Card, errorMessage, Field, Input, Select, Spinner, Stat, statusTone, Table } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { copyText } from '../../lib/clipboard.ts';
import { date, dateTime, naira, timeAgo } from '../../lib/format.ts';
import type { AdminPremiumData, AiAdminData, AiProviderDto } from '../../types/mms.ts';
import { NoteDialog, type NoteRequest, useAdminAction } from './shared.tsx';
import { type VerifyTarget, VerifyUserDialog } from './VerifyUserDialog.tsx';
import { COVER_IMAGES_PER_DAY, SITE_COVER_IMAGES_PER_DAY } from '../../lib/aiCover.ts';

const FEATURE_LABEL: Record<string, string> = {
  editor_review: 'AI Editor review',
  editor_assist: 'Writing help',
  ad_assist: 'Ad writing help',
  cover_image: 'AI cover picture',
  editorial_assessment: 'Submission assessment',
  connection_test: 'Connection test',
};

/**
 * The AI provider (Meta Muse by default; switchable at any time), the AI Editor's limits,
 * and Premium: its price, the months a member can buy, and the members themselves.
 * API keys are write-only here: the server keeps them encrypted and only ever sends back
 * the last four characters.
 */
export function AiPremiumTab() {
  const [data, setData] = useState<AiAdminData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preset, setPreset] = useState('');
  const load = useCallback(async () => {
    try {
      setData(await api.admin.ai());
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  const { run, busyId, feedback } = useAdminAction(load);

  if (error && !data) return <Alert tone="error">{error}</Alert>;
  if (!data) return <Spinner />;
  const active = data.providers.find((p) => p.isActive);

  return (
    <div className="space-y-8">
      {feedback}
      <Card className="p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-sans text-[16px] font-semibold text-ink flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-brass-ink" /> AI provider
            </h2>
            <p className="mt-1 text-[13.5px] text-ink-2 max-w-2xl">
              The AI Editor (for Premium writers) and the submission assessment (for editors) use the active provider. Switch at any time: the next request uses the new one.
            </p>
          </div>
          {active ? (
            <Badge tone={active.lastTestOk === false ? 'red' : active.hasKey ? 'green' : 'amber'} dot>
              Active: {active.label} · {active.model || 'no model'}
            </Badge>
          ) : (
            <Badge tone="amber" dot>
              No active provider
            </Badge>
          )}
        </div>
        {active && (!active.hasKey || active.keyUnreadable) && (
          <Alert tone="warning" className="mt-4">
            {active.keyUnreadable
              ? 'The saved key for the active provider cannot be read with the current server secret. Enter it again.'
              : 'The active provider has no API key yet, so the AI Editor is switched off. Add the key below.'}
          </Alert>
        )}
      </Card>

      <div className="space-y-4">
        {data.providers.map((p) => (
          <ProviderCard key={p.id} provider={p} presetNote={data.presets.find((x) => x.preset === p.preset)} busy={busyId === p.id} run={run} />
        ))}
        <Card className="p-5 flex flex-wrap items-end gap-3">
          <Field label="Add another provider">
            {(id) => (
              <Select id={id} value={preset} onChange={(e) => setPreset(e.target.value)} className="min-w-[260px]">
                <option value="">Choose…</option>
                {data.presets.map((x) => (
                  <option key={x.preset} value={x.preset}>
                    {x.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Button variant="secondary" disabled={!preset} loading={busyId === 'add'} onClick={() => run('add', () => api.admin.addAiProvider(preset), 'Added. Paste its API key and choose a model.').then(() => setPreset(''))}>
            <Plus className="w-4 h-4" /> Add
          </Button>
        </Card>
      </div>

      <p className="text-[13px] leading-relaxed text-ink-3 max-w-3xl">
        “Create with AI” cover pictures are drawn by Meta’s Muse Image model with the Meta Muse key above, even when another provider is active for writing. Meta charges
        about $0.01 a picture; each Premium writer can make {COVER_IMAGES_PER_DAY} a day, and {SITE_COVER_IMAGES_PER_DAY} a day across the site.
      </p>

      <PremiumSettings data={data} onSaved={load} />

      <section>
        <h2 className="font-sans text-[15px] font-semibold text-ink mb-3">AI usage</h2>
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
          <Stat label="Requests, last 30 days" value={data.usage.last30.total.toLocaleString('en-NG')} hint={`${data.usage.today} today`} />
          <Stat label="AI Editor reviews" value={data.usage.last30.editorReviews.toLocaleString('en-NG')} hint={`${data.usage.last30.assists.toLocaleString('en-NG')} writing helps · ${data.usage.last30.adAssists.toLocaleString('en-NG')} for advertisers · ${(data.usage.last30.coverImages ?? 0).toLocaleString('en-NG')} cover pictures`} />
          <Stat label="Submission assessments" value={data.usage.last30.assessments.toLocaleString('en-NG')} />
          <Stat
            label="Failed"
            value={data.usage.last30.failed.toLocaleString('en-NG')}
            hint={`${(data.usage.last30.inputTokens + data.usage.last30.outputTokens).toLocaleString('en-NG')} tokens used`}
          />
        </div>
        {data.recent.length > 0 && (
          <div className="mt-4">
            <Table>
              <thead>
                <tr>
                  <th>When</th>
                  <th>What</th>
                  <th>Who</th>
                  <th>Provider</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {data.recent.map((r) => (
                  <tr key={r.id}>
                    <td className="text-xs text-ink-3 whitespace-nowrap">{dateTime(r.createdAt)}</td>
                    <td className="text-[13px]">{FEATURE_LABEL[r.feature] ?? r.feature}</td>
                    <td className="text-[13px]">{r.userName ?? '—'}</td>
                    <td className="text-xs text-ink-2">
                      {r.providerLabel} · <span className="font-mono">{r.model}</span>
                    </td>
                    <td className="text-xs">
                      {r.ok ? (
                        <span className="text-positive">OK · {(r.durationMs / 1000).toFixed(1)}s</span>
                      ) : (
                        <span className="text-negative">{r.error ?? 'Failed'}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        )}
      </section>

      <PremiumMembers />
    </div>
  );
}

function ProviderCard({
  provider: p,
  presetNote,
  busy,
  run,
}: {
  provider: AiProviderDto;
  presetNote?: AiAdminData['presets'][number];
  busy: boolean;
  run: (id: string, fn: () => Promise<unknown>, done: string) => Promise<void>;
}) {
  const [label, setLabel] = useState(p.label);
  const [model, setModel] = useState(p.model);
  const [baseUrl, setBaseUrl] = useState(p.baseUrl);
  const [key, setKey] = useState('');
  const [reveal, setReveal] = useState(false);
  const [models, setModels] = useState<string[] | null>(null);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [loadingModels, setLoadingModels] = useState(false);
  useEffect(() => {
    setLabel(p.label);
    setModel(p.model);
    setBaseUrl(p.baseUrl);
  }, [p.label, p.model, p.baseUrl]);

  const dirty = label !== p.label || model !== p.model || baseUrl !== p.baseUrl || key.trim() !== '';
  const save = () =>
    run(
      p.id,
      async () => {
        await api.admin.updateAiProvider(p.id, {
          label: label !== p.label ? label : undefined,
          model: model !== p.model ? model : undefined,
          baseUrl: presetNote?.editableBaseUrl && baseUrl !== p.baseUrl ? baseUrl : undefined,
          apiKey: key.trim() || undefined,
        });
        setKey('');
        setReveal(false);
      },
      key.trim() ? 'Saved. The key is stored encrypted; only its last four characters are shown.' : 'Saved.'
    );
  const loadModels = async () => {
    setLoadingModels(true);
    setModelsError(null);
    try {
      setModels((await api.admin.aiModels(p.id)).models);
    } catch (err) {
      setModelsError(errorMessage(err));
    } finally {
      setLoadingModels(false);
    }
  };

  return (
    <Card className={`p-5 sm:p-6 ${p.isActive ? 'ring-2 ring-brass/50' : ''}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-sans text-[15px] font-semibold text-ink">{p.label}</h3>
            {p.isActive && <Badge tone="gold">Active</Badge>}
            <span className="text-xs text-ink-4 font-mono">{p.protocol === 'anthropic' ? 'Anthropic Messages API' : 'OpenAI-compatible'}</span>
          </div>
          {presetNote?.note && <p className="mt-1 text-[12.5px] text-ink-3 max-w-2xl">{presetNote.note}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" loading={busy} disabled={!p.hasKey || p.keyUnreadable} onClick={() => run(p.id, () => api.admin.testAiProvider(p.id), 'Test finished. See the result on the card.')}>
            Test connection
          </Button>
          {!p.isActive && (
            <Button size="sm" disabled={!p.hasKey || p.keyUnreadable || !p.model} onClick={() => run(p.id, () => api.admin.activateAiProvider(p.id), `${p.label} is now the active provider.`)}>
              Make active
            </Button>
          )}
        </div>
      </div>

      {p.lastTestAt && (
        <p className={`mt-3 inline-flex items-start gap-1.5 text-[13px] ${p.lastTestOk ? 'text-positive' : 'text-negative'}`}>
          {p.lastTestOk ? <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" /> : <XCircle className="w-4 h-4 mt-0.5 shrink-0" />}
          <span>
            {p.lastTestMessage} <span className="text-ink-4">({dateTime(p.lastTestAt)})</span>
          </span>
        </p>
      )}

      <div className="mt-4 grid md:grid-cols-2 gap-4">
        <Field
          label="API key"
          hint={
            <>
              {p.hasKey
                ? `Saved key ${p.keyHint ?? ''}${p.keyUpdatedAt ? `, added ${date(p.keyUpdatedAt)}` : ''}. Paste a new one to replace it.`
                : 'No key saved yet.'}{' '}
              {presetNote?.keyUrl && (
                <a href={presetNote.keyUrl} target="_blank" rel="noopener noreferrer" className="underline">
                  {presetNote.keyHelp || 'Get a key'}
                </a>
              )}
            </>
          }
          error={p.keyUnreadable ? 'The saved key cannot be read. Enter it again.' : null}
        >
          {(id) => (
            <div className="relative">
              <KeyRound className="w-4 h-4 absolute left-3 top-3 text-ink-4" aria-hidden="true" />
              <Input
                id={id}
                type={reveal ? 'text' : 'password'}
                value={key}
                onChange={(e) => setKey(e.target.value)}
                placeholder={p.hasKey ? `${p.keyHint ?? '••••'} (saved)` : 'Paste the API key'}
                autoComplete="new-password"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                data-1p-ignore
                data-lpignore="true"
                className="pl-9 pr-10 font-mono"
              />
              {key && (
                <button
                  type="button"
                  onClick={() => setReveal((v) => !v)}
                  aria-label={reveal ? 'Hide the key you typed' : 'Show the key you typed'}
                  className="absolute right-2 top-2 p-1 text-ink-3 hover:text-ink cursor-pointer"
                >
                  {reveal ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              )}
            </div>
          )}
        </Field>
        <Field label="Model" hint={modelsError ?? (presetNote?.model ? `Suggested: ${presetNote.model}` : 'Load the list from the provider, or type the model name.')} error={modelsError}>
          {(id) => (
            <div className="flex gap-2">
              {models && models.length > 0 ? (
                <Select id={id} value={model} onChange={(e) => setModel(e.target.value)} className="flex-1">
                  {!models.includes(model) && <option value={model}>{model || 'Choose a model'}</option>}
                  {models.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </Select>
              ) : (
                <Input id={id} value={model} onChange={(e) => setModel(e.target.value)} placeholder="model name" className="flex-1 font-mono" autoCapitalize="none" spellCheck={false} />
              )}
              <Button size="sm" variant="secondary" className="!h-10" disabled={!p.hasKey || p.keyUnreadable} loading={loadingModels} onClick={loadModels}>
                Load models
              </Button>
            </div>
          )}
        </Field>
        <Field label="Name shown in the admin">{(id) => <Input id={id} value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} />}</Field>
        <Field label="API address" hint={presetNote?.editableBaseUrl ? 'An OpenAI-compatible /v1 address, https only.' : 'Fixed for this provider.'}>
          {(id) => <Input id={id} value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} disabled={!presetNote?.editableBaseUrl} className="font-mono text-[13px]" spellCheck={false} />}
        </Field>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={save} disabled={!dirty} loading={busy}>
          Save
        </Button>
        {p.hasKey && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => window.confirm(`Remove the saved API key for ${p.label}?${p.isActive ? ' The AI Editor stops working until a key is added.' : ''}`) && run(p.id, () => api.admin.updateAiProvider(p.id, { clearKey: true }), 'Key removed.')}
          >
            Remove key
          </Button>
        )}
        {!p.isActive && (
          <Button size="sm" variant="ghost" className="text-negative ml-auto" onClick={() => window.confirm(`Delete ${p.label}?`) && run(p.id, () => api.admin.deleteAiProvider(p.id), 'Provider deleted.')}>
            Delete
          </Button>
        )}
      </div>
    </Card>
  );
}

function PremiumSettings({ data, onSaved }: { data: AiAdminData; onSaved: () => Promise<void> }) {
  const [f, setF] = useState({
    monthlyNaira: String(data.plan.monthlyNaira),
    monthlyUsd: String(data.plan.monthlyUsd),
    minMonths: String(data.plan.minMonths),
    maxMonths: String(data.plan.maxMonths),
    usdEnabled: data.plan.usdEnabled,
    aiDailyLimit: String(data.aiDailyLimit),
  });
  const { run, busyId, feedback } = useAdminAction(onSaved);
  const set = (k: keyof typeof f, v: string | boolean) => setF((x) => ({ ...x, [k]: v }));
  const min = Number(f.minMonths) || 1;
  return (
    <Card className="p-5 sm:p-6">
      <h2 className="font-sans text-[16px] font-semibold text-ink">Premium: verified badge and AI Editor</h2>
      <p className="mt-1 text-[13.5px] text-ink-2 max-w-2xl">
        Members choose how many months to buy, from the shortest plan up. At these prices the shortest plan is {naira(Number(f.monthlyNaira) * min)}
        {f.usdEnabled ? ` or $${(Number(f.monthlyUsd) * min).toFixed(2)}` : ''}. Free writers keep the human editors.
      </p>
      {feedback}
      <div className="mt-4 grid sm:grid-cols-3 gap-4">
        <Field label="Price per month (₦)">{(id) => <Input id={id} type="number" min={100} step={100} value={f.monthlyNaira} onChange={(e) => set('monthlyNaira', e.target.value)} />}</Field>
        <Field label="Price per month (US$)">{(id) => <Input id={id} type="number" min={0.5} step={0.5} value={f.monthlyUsd} onChange={(e) => set('monthlyUsd', e.target.value)} />}</Field>
        <Field label="AI Editor reviews per member per day" hint={`Writing help in the editor: ${(Number(f.aiDailyLimit) || 0) * 10} a day, ten for each review. Premium advertisers get the same number for their ads.`}>
          {(id) => <Input id={id} type="number" min={1} max={500} value={f.aiDailyLimit} onChange={(e) => set('aiDailyLimit', e.target.value)} />}
        </Field>
        <Field label="Shortest plan (months)">{(id) => <Input id={id} type="number" min={1} max={24} value={f.minMonths} onChange={(e) => set('minMonths', e.target.value)} />}</Field>
        <Field label="Longest plan (months)">{(id) => <Input id={id} type="number" min={1} max={60} value={f.maxMonths} onChange={(e) => set('maxMonths', e.target.value)} />}</Field>
        <label className="flex items-start gap-2.5 text-[13.5px] text-ink-2 cursor-pointer self-end pb-2">
          <input type="checkbox" className="mt-0.5" checked={f.usdEnabled} onChange={(e) => set('usdEnabled', e.target.checked)} />
          <span>
            Offer payment in US dollars
            <span className="block text-xs text-ink-3">Your Paystack account must accept USD first.</span>
          </span>
        </label>
      </div>
      <Button
        className="mt-4"
        size="sm"
        loading={busyId === 'premium'}
        onClick={() =>
          run(
            'premium',
            () =>
              api.admin.savePremiumSettings({
                monthlyNaira: Number(f.monthlyNaira),
                monthlyUsd: Number(f.monthlyUsd),
                minMonths: Number(f.minMonths),
                maxMonths: Number(f.maxMonths),
                usdEnabled: f.usdEnabled,
                aiDailyLimit: Number(f.aiDailyLimit),
              }),
            'Premium settings saved.'
          )
        }
      >
        Save Premium settings
      </Button>
    </Card>
  );
}

function PremiumMembers() {
  const [data, setData] = useState<AdminPremiumData | null>(null);
  const [grant, setGrant] = useState({ email: '', months: '3', note: '' });
  const [note, setNote] = useState<NoteRequest | null>(null);
  const [verify, setVerify] = useState<VerifyTarget | null>(null);
  const load = useCallback(async () => setData(await api.admin.premium()), []);
  useEffect(() => {
    load();
  }, [load]);
  const { run, busyId, feedback, setNotice } = useAdminAction(load);
  if (!data) return <Spinner />;
  const t = data.totals;
  const waiting = data.payments.filter((p) => p.source === 'paystack' && p.status !== 'verified' && p.status !== 'abandoned').length;
  return (
    <section className="space-y-4">
      <h2 className="font-sans text-[15px] font-semibold text-ink">Premium members</h2>
      {feedback}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        <Stat label="Active members" value={t.active} hint={`${t.expiringSoon} end in the next 7 days`} accent />
        <Stat label="Revenue, last 30 days" value={naira(t.last30Naira)} hint={t.last30Usd ? `and $${t.last30Usd.toFixed(2)}` : undefined} />
        <Stat label="Revenue, all time" value={naira(t.revenueNaira)} hint={t.revenueUsd ? `and $${t.revenueUsd.toFixed(2)}` : undefined} />
        <Stat label="Price" value={`${naira(data.plan.monthlyNaira)}/mo`} hint={`From ${data.plan.minMonths} months`} />
      </div>
      <div className="grid lg:grid-cols-[minmax(0,1fr)_320px] gap-4 items-start">
        <div className="min-w-0">
          {data.members.length === 0 ? (
            <p className="text-sm text-ink-3">No Premium members yet.</p>
          ) : (
            <Table>
              <thead>
                <tr>
                  <th>Member</th>
                  <th>Since</th>
                  <th>Until</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.members.map((m) => (
                  <tr key={m.userId}>
                    <td>
                      <div>{m.name}</div>
                      <div className="text-xs text-ink-3">
                        {m.email} · {m.role}
                      </div>
                    </td>
                    <td className="text-xs text-ink-3">{m.since ? date(m.since) : '—'}</td>
                    <td className="text-xs">{date(m.until)}</td>
                    <td className="text-right whitespace-nowrap">
                      <Button size="sm" variant="secondary" onClick={() => setVerify({ userId: m.userId, name: m.name, verifiedUntil: m.until })}>
                        Add months
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="ml-1"
                        onClick={() =>
                          setNote({
                            title: `End Premium for ${m.name}`,
                            label: 'Why (kept in the audit log and shown to the member)',
                            confirmLabel: 'End Premium now',
                            danger: true,
                            minLength: 5,
                            onSubmit: (n) => run(m.userId, () => api.admin.revokePremium(m.userId, n), 'Premium ended.'),
                          })
                        }
                      >
                        End
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </div>
        <Card className="p-5 space-y-3">
          <h3 className="font-sans text-[14px] font-semibold text-ink">Verify someone</h3>
          <p className="text-[13px] text-ink-3">
            Gives the verified badge and the AI Editor to a partner, staff writer or notable voice, with no payment taken. If they are already verified, the months are added to the time they have left. You can also verify people from Users &amp; roles.
          </p>
          <Field label="Their account email">{(id) => <Input id={id} type="email" value={grant.email} onChange={(e) => setGrant({ ...grant, email: e.target.value })} />}</Field>
          <Field label="Months">{(id) => <Input id={id} type="number" min={1} max={24} value={grant.months} onChange={(e) => setGrant({ ...grant, months: e.target.value })} />}</Field>
          <Field label="Why">{(id) => <Input id={id} value={grant.note} onChange={(e) => setGrant({ ...grant, note: e.target.value })} maxLength={300} />}</Field>
          <Button
            size="sm"
            disabled={!grant.email.includes('@') || grant.note.trim().length < 5 || !Number(grant.months)}
            loading={busyId === 'grant'}
            onClick={() =>
              run('grant', () => api.admin.grantPremium({ email: grant.email.trim() }, Number(grant.months), grant.note.trim()), 'Verified. We emailed and notified them.').then(() =>
                setGrant({ email: '', months: '3', note: '' })
              )
            }
          >
            Verify
          </Button>
        </Card>
      </div>
      <PaystackHealth webhook={data.webhook} mode={data.paystackMode} />
      {data.payments.length > 0 && (
        <details className="rounded-lg border border-line p-3" open={waiting > 0}>
          <summary className="text-[13px] font-medium text-ink-2 cursor-pointer">
            Recent Premium payments ({data.payments.length}){waiting > 0 ? ` · ${waiting} not through yet` : ''}
          </summary>
          <p className="mt-2 text-[12.5px] text-ink-3">
            Payments that are not through are checked with Paystack automatically: when the member visits, every 30 minutes, and when this page opens. Paystack decides; nobody needs to confirm them by hand.
          </p>
          <div className="mt-3">
            <Table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Member</th>
                  <th>Months</th>
                  <th>Status</th>
                  <th className="text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {data.payments.map((p) => {
                  const open = p.source === 'paystack' && p.status !== 'verified';
                  return (
                    <tr key={p.id}>
                      <td className="text-xs text-ink-3 whitespace-nowrap">
                        {dateTime(p.createdAt)}
                        <div className="font-mono text-[11px] text-ink-4">{p.ref}</div>
                      </td>
                      <td className="text-[13px]">
                        {p.userName}
                        <div className="text-xs text-ink-3">{p.userEmail}</div>
                      </td>
                      <td className="font-mono">{p.months}</td>
                      <td className="min-w-[200px]">
                        <Badge tone={statusTone(p.status)}>{p.source === 'admin_grant' ? 'given' : p.status === 'verified' ? 'paid' : p.status}</Badge>
                        {open && (
                          <div className="mt-1.5 space-y-1.5 text-xs text-ink-3">
                            <div>
                              {p.paystackStatus ? (
                                <>
                                  Paystack says <strong className="text-ink-2">{PAYSTACK_WORDS[p.paystackStatus] ?? p.paystackStatus}</strong>
                                  {p.paystackMessage ? ` (${p.paystackMessage})` : ''}
                                  {p.checkedAt ? ` · checked ${timeAgo(p.checkedAt)}` : ''}
                                </>
                              ) : (
                                'Not checked with Paystack yet.'
                              )}
                              {p.failureReason && <div>{p.failureReason}</div>}
                            </div>
                            <Button
                              size="sm"
                              variant="secondary"
                              loading={busyId === p.ref}
                              onClick={async () => {
                                let said = '';
                                await run(
                                  p.ref,
                                  async () => {
                                    const r = await api.admin.checkPremiumPayment(p.ref);
                                    said =
                                      r.status === 'verified'
                                        ? `Paystack confirmed ${p.ref}. ${p.userName} now has Premium.`
                                        : `Paystack says ${PAYSTACK_WORDS[r.paystackStatus ?? ''] ?? r.paystackStatus ?? r.status} for ${p.ref}. Premium switches on by itself if it is paid.`;
                                  },
                                  ''
                                );
                                if (said) setNotice(said);
                              }}
                            >
                              Check with Paystack
                            </Button>
                          </div>
                        )}
                      </td>
                      <td className="text-right font-mono">{p.source === 'admin_grant' ? '—' : p.currency === 'USD' ? `$${p.amount.toFixed(2)}` : naira(p.amount)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          </div>
        </details>
      )}
      <NoteDialog request={note} onClose={() => setNote(null)} />
      <VerifyUserDialog
        target={verify}
        onClose={() => setVerify(null)}
        onDone={async (message) => {
          setNotice(message);
          await load();
        }}
      />
    </section>
  );
}

/** Paystack's words for a payment, in plain English for staff. */
const PAYSTACK_WORDS: Record<string, string> = {
  success: 'paid',
  abandoned: 'not completed (the customer did not finish paying)',
  ongoing: 'in progress (waiting for the customer or their bank)',
  pending: 'waiting for the bank',
  processing: 'processing',
  queued: 'queued',
  failed: 'declined',
  reversed: 'reversed',
};

/** Whether Paystack's payment notices reach the site, and the exact address to give Paystack. */
function PaystackHealth({ webhook, mode }: { webhook: AdminPremiumData['webhook']; mode: AdminPremiumData['paystackMode'] }) {
  const [copied, setCopied] = useState(false);
  const recent = webhook.lastReceivedAt && Date.now() - new Date(webhook.lastReceivedAt).getTime() < 7 * 86_400_000;
  const rejectedLater = webhook.lastRejectedAt && (!webhook.lastReceivedAt || webhook.lastRejectedAt > webhook.lastReceivedAt);
  return (
    <Card className="p-4 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-sans text-[14px] font-semibold text-ink">Paystack payment notices</h3>
        {mode && <Badge tone={mode === 'live' ? 'green' : 'amber'}>{mode} keys</Badge>}
        {recent ? <Badge tone="green">Arriving</Badge> : <Badge tone="neutral">None this week</Badge>}
      </div>
      <p className="text-[13px] text-ink-2">
        {webhook.lastReceivedAt
          ? `Last notice ${timeAgo(webhook.lastReceivedAt)} (${dateTime(webhook.lastReceivedAt)}); ${webhook.receivedThisWeek} this week.`
          : 'No notice from Paystack has reached the site yet. Paystack sends one each time a payment succeeds.'}
      </p>
      {rejectedLater && (
        <Alert tone="warning">
          A notice was turned away {timeAgo(webhook.lastRejectedAt!)} because its signature did not match the secret key. Check that the webhook URL is under the {mode ?? 'same'} mode in Paystack and that the key in Vercel is the same mode.
        </Alert>
      )}
      <div className="text-[13px] text-ink-3">
        In Paystack, open Settings → API Keys &amp; Webhooks and set the {mode === 'test' ? 'Test' : 'Live'} Webhook URL to exactly this address. The address without www redirects, and Paystack does not follow redirects.
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <code className="min-w-0 break-all rounded-md bg-surface-2 px-2 py-1 font-mono text-[12.5px] text-ink">{webhook.url}</code>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            void copyText(webhook.url).then((ok) => {
              if (!ok) return;
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            });
          }}
        >
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <p className="text-xs text-ink-4">Even without notices, payments are confirmed by checking Paystack directly, so members are never left waiting on staff.</p>
    </Card>
  );
}
