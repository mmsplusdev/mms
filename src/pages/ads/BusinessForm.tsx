import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Building2, Check, FileText, Trash2 } from 'lucide-react';
import { MediaUploadButton } from '../../components/MediaUpload.tsx';
import { Alert, Button, Card, Field, Input, Select, Textarea } from '../../components/ui.tsx';
import { BusinessBlurbAssist } from './AdAi.tsx';
import { ApiError, api, type BusinessInput } from '../../lib/api.ts';
import {
  BUSINESS_COUNTRIES,
  type Check as CheckResult,
  checkBusinessName,
  checkEmail,
  checkPhone,
  checkRegistration,
  checkWebsite,
  formatPhone,
} from '../../lib/businessValidation.ts';
import { useSession } from '../../lib/session.tsx';
import { AD_DOCUMENT_KINDS, type AdAccount, type AdBusinessCategory, type AdDocument } from '../../types/mms.ts';

type FieldName = keyof Omit<BusinessInput, 'documents' | 'acceptTerms'>;
type Doc = AdDocument;

const STEPS = [
  { id: 'business', label: 'Business' },
  { id: 'contact', label: 'Contact' },
  { id: 'verify', label: 'Verification' },
] as const;

const STEP_FIELDS: Record<(typeof STEPS)[number]['id'], FieldName[]> = {
  business: ['businessName', 'category', 'categoryOther', 'website', 'description'],
  contact: ['contactName', 'phone', 'businessEmail', 'country', 'city', 'address'],
  verify: ['registrationNumber'],
};

function blank(user: { name: string } | null): BusinessInput {
  return {
    businessName: '',
    category: '',
    categoryOther: '',
    website: '',
    phone: '',
    businessEmail: '',
    contactName: user?.name ?? '',
    registrationNumber: '',
    address: '',
    city: '',
    country: 'NG',
    description: '',
    documents: [],
    acceptTerms: false,
  };
}

function fromAccount(a: AdAccount): BusinessInput {
  return {
    businessName: a.businessName,
    category: a.category,
    categoryOther: a.categoryOther,
    website: a.website,
    phone: a.phone,
    businessEmail: a.businessEmail,
    contactName: a.contactName,
    registrationNumber: a.registrationNumber,
    address: a.address,
    city: a.city,
    country: a.country || 'NG',
    description: a.description,
    documents: a.documents.map((d) => ({ assetId: d.assetId, kind: d.kind })),
    acceptTerms: true,
  };
}

/** The same rules the server applies, so people see problems as they type rather than after sending. */
function check(field: FieldName, f: BusinessInput): string | null {
  const r = (c: CheckResult) => (c.ok ? null : c.error);
  switch (field) {
    case 'businessName':
      return r(checkBusinessName(f.businessName));
    case 'category':
      return f.category ? null : 'Choose what the business does.';
    case 'categoryOther':
      return f.category === 'Other' && f.categoryOther.trim().length < 3 ? 'Say what the business does.' : null;
    case 'website':
      return r(checkWebsite(f.website));
    case 'phone':
      return r(checkPhone(f.phone, f.country));
    case 'businessEmail':
      return r(checkEmail(f.businessEmail));
    case 'contactName':
      return f.contactName.trim().length < 2 ? 'Enter the name of the person we should contact.' : null;
    case 'registrationNumber':
      return r(checkRegistration(f.registrationNumber, f.country));
    case 'address':
      return f.address.trim().length < 8 ? 'Enter the full business address: street, area and city.' : null;
    case 'city':
      return f.city.trim().length < 2 ? 'Enter the city or state.' : null;
    default:
      return null;
  }
}

/** What a correct value becomes once saved, shown under the field so people can see the fix. */
function normalised(field: FieldName, f: BusinessInput): string | null {
  if (field === 'website' && f.website.trim()) {
    const c = checkWebsite(f.website);
    return c.ok && c.value !== f.website.trim() ? `Saved as ${c.value}` : null;
  }
  if (field === 'phone' && f.phone.trim()) {
    const c = checkPhone(f.phone, f.country);
    return c.ok ? `Saved as ${formatPhone(c.value)}` : null;
  }
  if (field === 'registrationNumber' && f.registrationNumber.trim()) {
    const c = checkRegistration(f.registrationNumber, f.country);
    return c.ok && c.value !== f.registrationNumber.trim() ? `Saved as ${c.value}` : null;
  }
  return null;
}

/**
 * Opens a business ad account, or updates one. Three short steps so it fits a phone screen;
 * each step is checked before moving on, with the same rules the server uses.
 */
export function BusinessForm({ account, onSaved, onCancel }: { account?: AdAccount; onSaved: (a: AdAccount) => void; onCancel?: () => void }) {
  const { user, settings } = useSession();
  const editing = Boolean(account);
  const [form, setForm] = useState<BusinessInput>(() => (account ? fromAccount(account) : blank(user)));
  const [docs, setDocs] = useState<Doc[]>(account?.documents ?? []);
  const [categories, setCategories] = useState<AdBusinessCategory[] | null>(null);
  const [step, setStep] = useState(0);
  const [touched, setTouched] = useState<Partial<Record<FieldName, boolean>>>({});
  const [serverField, setServerField] = useState<{ field: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.ads
      .categories()
      .then((r) => setCategories(r.categories))
      .catch(() => setCategories([]));
  }, []);

  const set = <K extends keyof BusinessInput>(k: K, v: BusinessInput[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    if (serverField?.field === k) setServerField(null);
  };
  const errorFor = (k: FieldName) => (serverField?.field === k ? serverField.message : touched[k] ? check(k, form) : null);
  const blur = (k: FieldName) => () => setTouched((t) => ({ ...t, [k]: true }));

  const stepId = STEPS[step].id;
  const stepValid = (i: number) => STEP_FIELDS[STEPS[i].id].every((k) => !check(k, form));
  const next = () => {
    setTouched((t) => ({ ...t, ...Object.fromEntries(STEP_FIELDS[stepId].map((k) => [k, true])) }));
    if (stepValid(step)) setStep((s) => Math.min(STEPS.length - 1, s + 1));
  };

  const material = useMemo(() => {
    if (!account) return false;
    const c = (v: CheckResult, raw: string) => (v.ok ? v.value : raw);
    return (
      form.businessName.trim() !== account.businessName ||
      form.category !== account.category ||
      (form.category === 'Other' && form.categoryOther.trim() !== account.categoryOther) ||
      c(checkWebsite(form.website), form.website) !== account.website ||
      c(checkRegistration(form.registrationNumber, form.country), form.registrationNumber) !== account.registrationNumber ||
      form.country !== account.country
    );
  }, [account, form]);

  const submit = async () => {
    const all = Object.values(STEP_FIELDS).flat();
    setTouched(Object.fromEntries(all.map((k) => [k, true])));
    const firstBad = STEPS.findIndex((_, i) => !stepValid(i));
    if (firstBad >= 0) {
      setStep(firstBad);
      return;
    }
    setBusy(true);
    setError(null);
    setServerField(null);
    try {
      const body = { ...form, documents: docs.map((d) => ({ assetId: d.assetId, kind: d.kind })) };
      const r = account ? await api.ads.updateAccount(account.id, body) : await api.ads.createAccount(body);
      onSaved(r.account);
    } catch (err) {
      const field = err instanceof ApiError && typeof err.data.field === 'string' ? err.data.field : null;
      if (field && field !== 'documents') {
        setServerField({ field, message: err instanceof Error ? err.message : 'Check this field.' });
        const at = STEPS.findIndex((s) => STEP_FIELDS[s.id].includes(field as FieldName));
        if (at >= 0) setStep(at);
      } else setError(err instanceof Error ? err.message : 'Could not save. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const nigeria = form.country === 'NG';
  const resubmit = account?.verificationStatus === 'rejected';
  const recheck = account?.verificationStatus === 'verified' && material;
  const canUploadDocs = Boolean(settings?.uploadsEnabled && settings.privateMediaEnabled);

  return (
    <Card className="p-5 sm:p-8">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-sans text-[18px] font-semibold text-ink flex items-center gap-2">
            <Building2 className="w-5 h-5 text-brass-ink" /> {editing ? 'Business details' : 'Set up a business account'}
          </h2>
          <p className="mt-1.5 text-sm text-ink-2">
            {editing ? 'Keep these up to date. Readers see the business name on every ad.' : 'We verify every advertiser before their ads run. It takes about three minutes.'}
          </p>
        </div>
      </div>

      {!user?.emailVerified && !editing && <Alert tone="warning" className="mt-5">Confirm your email address first. Check your inbox for the link.</Alert>}

      <ol className="mt-6 grid grid-cols-3 gap-2" aria-label="Steps">
        {STEPS.map((s, i) => {
          const done = i < step && stepValid(i);
          return (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => (i <= step || STEPS.slice(0, i).every((_, j) => stepValid(j)) ? setStep(i) : next())}
                className={`w-full text-left rounded-md border px-3 py-2 transition-colors cursor-pointer ${
                  i === step ? 'border-ink bg-surface-2' : 'border-line hover:border-ink-4'
                }`}
                aria-current={i === step ? 'step' : undefined}
              >
                <span className="flex items-center gap-1.5 text-[11px] uppercase tracking-wide text-ink-3">
                  {done ? <Check className="w-3.5 h-3.5 text-positive" /> : <span className="font-mono">{i + 1}</span>}
                  <span className="sr-only">Step </span>
                </span>
                <span className="block text-[13.5px] font-medium text-ink truncate">{s.label}</span>
              </button>
            </li>
          );
        })}
      </ol>

      <div className="mt-6 space-y-4">
        {stepId === 'business' && (
          <>
            <Field label="Business name" hint="As registered, so we can match it to your papers." error={errorFor('businessName')}>
              {(id) => <Input id={id} value={form.businessName} onChange={(e) => set('businessName', e.target.value)} onBlur={blur('businessName')} autoComplete="organization" />}
            </Field>
            <Field label="What the business does" error={errorFor('category')}>
              {(id) => (
                <Select id={id} value={form.category} onChange={(e) => set('category', e.target.value)} onBlur={blur('category')} disabled={!categories}>
                  <option value="">{categories ? 'Choose a category' : 'Loading…'}</option>
                  {categories?.map((c) => (
                    <option key={c.id} value={c.label}>
                      {c.label}
                    </option>
                  ))}
                  {/* A category the business chose before it was hidden stays selectable for that business. */}
                  {form.category && form.category !== 'Other' && categories && !categories.some((c) => c.label === form.category) && <option value={form.category}>{form.category}</option>}
                  <option value="Other">Other</option>
                </Select>
              )}
            </Field>
            {form.category === 'Other' && (
              <Field label="Describe the category" error={errorFor('categoryOther')}>
                {(id) => <Input id={id} value={form.categoryOther} onChange={(e) => set('categoryOther', e.target.value)} onBlur={blur('categoryOther')} maxLength={80} placeholder="For example: marine engineering" />}
              </Field>
            )}
            <Field label="Website" hint={normalised('website', form) ?? 'Optional. You can leave out https://'} error={errorFor('website')}>
              {(id) => (
                <Input
                  id={id}
                  value={form.website}
                  onChange={(e) => set('website', e.target.value)}
                  onBlur={blur('website')}
                  inputMode="url"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="www.yourbusiness.com"
                />
              )}
            </Field>
            <Field label="About the business" hint={`Optional. ${500 - form.description.length} characters left.`}>
              {(id) => <Textarea id={id} rows={3} maxLength={500} value={form.description} onChange={(e) => set('description', e.target.value)} placeholder="What you offer and who you serve." />}
            </Field>
            <BusinessBlurbAssist
              request={{
                businessName: form.businessName,
                category: form.category,
                categoryOther: form.categoryOther,
                website: form.website,
                city: form.city,
                country: form.country,
                description: form.description,
              }}
              onUse={(text) => set('description', text.slice(0, 500))}
            />
          </>
        )}

        {stepId === 'contact' && (
          <>
            <div className="grid sm:grid-cols-2 gap-4">
              <Field label="Contact person" error={errorFor('contactName')}>
                {(id) => <Input id={id} value={form.contactName} onChange={(e) => set('contactName', e.target.value)} onBlur={blur('contactName')} autoComplete="name" />}
              </Field>
              <Field label="Country" error={errorFor('country')}>
                {(id) => (
                  <Select id={id} value={form.country} onChange={(e) => set('country', e.target.value)}>
                    {BUSINESS_COUNTRIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Phone" hint={normalised('phone', form) ?? (nigeria ? 'For example 0803 123 4567' : 'Start with the country code, for example +44')} error={errorFor('phone')}>
                {(id) => <Input id={id} type="tel" inputMode="tel" autoComplete="tel" value={form.phone} onChange={(e) => set('phone', e.target.value)} onBlur={blur('phone')} placeholder={nigeria ? '0803 123 4567' : '+…'} />}
              </Field>
              <Field label="Business email" hint="Optional. Where invoices and receipts go, if not your own." error={errorFor('businessEmail')}>
                {(id) => <Input id={id} type="email" inputMode="email" autoCapitalize="none" value={form.businessEmail} onChange={(e) => set('businessEmail', e.target.value)} onBlur={blur('businessEmail')} />}
              </Field>
            </div>
            <Field label="Street address" error={errorFor('address')}>
              {(id) => <Input id={id} value={form.address} onChange={(e) => set('address', e.target.value)} onBlur={blur('address')} autoComplete="street-address" placeholder="12 Marina Road, Apapa" />}
            </Field>
            <Field label={nigeria ? 'City or state' : 'City'} error={errorFor('city')}>
              {(id) => <Input id={id} value={form.city} onChange={(e) => set('city', e.target.value)} onBlur={blur('city')} autoComplete="address-level2" placeholder={nigeria ? 'Lagos' : ''} />}
            </Field>
          </>
        )}

        {stepId === 'verify' && (
          <>
            <Field
              label={nigeria ? 'CAC registration number' : 'Company registration number'}
              hint={normalised('registrationNumber', form) ?? (nigeria ? 'With its prefix: RC for companies, BN for business names. Speeds up verification.' : 'Optional, but it speeds up verification.')}
              error={errorFor('registrationNumber')}
            >
              {(id) => <Input id={id} value={form.registrationNumber} onChange={(e) => set('registrationNumber', e.target.value)} onBlur={blur('registrationNumber')} autoCapitalize="characters" placeholder={nigeria ? 'RC 1234567' : ''} />}
            </Field>

            <div>
              <div className="text-[13px] font-medium text-ink-2">Supporting documents</div>
              <p className="mt-1 text-xs text-ink-3 leading-relaxed">
                A CAC certificate (or your country’s equivalent) and proof of address help us verify you quickly. Only you and our verification team can open them.
              </p>
              {docs.length > 0 && (
                <ul className="mt-3 space-y-2">
                  {docs.map((d) => (
                    <li key={d.assetId} className="flex flex-wrap items-center gap-2 rounded-md border border-line px-3 py-2">
                      <FileText className="w-4 h-4 text-ink-3 shrink-0" />
                      <span className="text-[13.5px] text-ink truncate min-w-0 flex-1">
                        {account && account.documents.some((x) => x.assetId === d.assetId) ? (
                          <a href={api.ads.documentUrl(account.id, d.assetId)} target="_blank" rel="noreferrer" className="underline">
                            {d.name}
                          </a>
                        ) : (
                          d.name
                        )}
                      </span>
                      <Select
                        aria-label={`What ${d.name} is`}
                        value={d.kind}
                        onChange={(e) => setDocs((all) => all.map((x) => (x.assetId === d.assetId ? { ...x, kind: e.target.value as Doc['kind'] } : x)))}
                        className="!h-8 !w-auto text-[13px]"
                      >
                        {AD_DOCUMENT_KINDS.map((k) => (
                          <option key={k.id} value={k.id}>
                            {k.label}
                          </option>
                        ))}
                      </Select>
                      <button
                        type="button"
                        onClick={() => setDocs((all) => all.filter((x) => x.assetId !== d.assetId))}
                        aria-label={`Remove ${d.name}`}
                        className="p-1.5 text-ink-3 hover:text-negative cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-3">
                {canUploadDocs ? (
                  docs.length < 6 && (
                    <MediaUploadButton
                      kind="ad-document"
                      label="Upload a document"
                      onAsset={(asset) =>
                        setDocs((all) => [
                          ...all,
                          { assetId: asset.id, name: asset.name || 'Document', kind: all.some((x) => x.kind === 'registration') ? 'address' : 'registration', uploadedAt: new Date().toISOString() },
                        ])
                      }
                    />
                  )
                ) : (
                  <p className="text-xs text-ink-3">Document upload is not switched on yet. If we need papers, our team will ask you by email.</p>
                )}
              </div>
            </div>

            {!editing && (
              <label className="flex items-start gap-3 text-[13.5px] text-ink-2 cursor-pointer">
                <input type="checkbox" className="mt-1 w-4 h-4" checked={form.acceptTerms} onChange={(e) => set('acceptTerms', e.target.checked)} />
                <span>
                  I accept the{' '}
                  <Link to="/terms#advertising" className="underline">
                    advertising terms
                  </Link>{' '}
                  and confirm I can act for this business.
                </span>
              </label>
            )}
            {recheck && <Alert tone="info">You changed who the business is (name, category, registration or website), so we will check it again before new ads run. Running ads keep going.</Alert>}
          </>
        )}
      </div>

      {error && <Alert tone="error" className="mt-5">{error}</Alert>}

      <div className="mt-6 flex flex-wrap items-center gap-3">
        {step > 0 && (
          <Button variant="secondary" onClick={() => setStep((s) => s - 1)}>
            Back
          </Button>
        )}
        {step < STEPS.length - 1 ? (
          <Button onClick={next}>Continue</Button>
        ) : (
          <Button onClick={submit} loading={busy} disabled={(!editing && (!form.acceptTerms || !user?.emailVerified)) || busy}>
            {!editing ? 'Send for verification' : resubmit ? 'Send back for verification' : 'Save changes'}
          </Button>
        )}
        {editing && step < STEPS.length - 1 && (
          <Button variant="ghost" onClick={submit} loading={busy}>
            {resubmit ? 'Save and resubmit' : 'Save'}
          </Button>
        )}
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </Card>
  );
}
