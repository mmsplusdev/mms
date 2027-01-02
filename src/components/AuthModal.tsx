import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { BookOpen, Building2, Check, PenTool } from 'lucide-react';
import { BrandLogo, BrandMark } from './brand/Logo.tsx';
import { api } from '../lib/api.ts';
import { naira } from '../lib/format.ts';
import { profileReminderSnoozed, profileSetupPath } from '../lib/profile.ts';
import { isPublisherRole, useSession } from '../lib/session.tsx';
import { CREATOR_SHARE_PCT } from '../lib/walletEngine.ts';
import { Alert, Button, errorMessage, Field, Input, Modal } from './ui.tsx';

const ROLES = [
  { id: 'reader', label: 'Read', icon: BookOpen, blurb: 'Unlock stories' },
  { id: 'creator', label: 'Write & earn', icon: PenTool, blurb: 'As myself' },
  { id: 'publisher', label: 'Publish', icon: Building2, blurb: 'As an organisation' },
] as const;

export function AuthModal() {
  const { auth, closeAuth, applySession, settings, pendingInvite, openSwitch } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [mode, setMode] = useState(auth.mode);
  const [role, setRole] = useState<(typeof ROLES)[number]['id']>(auth.role);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [referralCode, setReferralCode] = useState('');
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [productNews, setProductNews] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!auth.open) return;
    setMode(auth.mode);
    setRole(auth.role);
    setError(null);
    setReferralCode(pendingInvite?.referralCode ?? window.sessionStorage.getItem('mms_ref') ?? '');
  }, [auth.open, auth.mode, auth.role, pendingInvite]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const session =
        mode === 'login' ? await api.login(email, password) : await api.register({ name, email, password, role, referralCode: referralCode || undefined, acceptTerms, productNews });
      applySession(session);
      if (mode === 'register') window.sessionStorage.removeItem('mms_ref');
      setPassword('');
      closeAuth();
      // Someone who came to create goes to the studio, or is offered the switch if their account reads only.
      // New accounts, and anyone who has not filled in their profile yet, complete it first.
      const u = session.user;
      const needsProfile = Boolean(u && !u.profileCompleted && !profileReminderSnoozed(u.id));
      const creating = mode === 'register' ? role !== 'reader' : auth.intent === 'create';
      // Editors (staff who are not super admins) start at the editorial desk.
      const editorOnly = mode === 'login' && !creating && u?.role !== 'admin' && Boolean(u?.permissions?.includes('moderation'));
      if (editorOnly && !location.pathname.startsWith('/editorial') && !location.pathname.startsWith('/articles/')) {
        navigate('/editorial');
      } else if (creating && !isPublisherRole(u?.role)) {
        openSwitch(auth.role === 'publisher' ? 'publisher' : 'creator');
      } else if (creating) {
        const studio = mode === 'register' ? '/studio?welcome=1' : '/studio';
        navigate(needsProfile ? profileSetupPath(studio) : studio);
      } else if (needsProfile) {
        navigate(profileSetupPath(`${location.pathname}${location.search}`));
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const writer = mode === 'register' && role !== 'reader';
  const minCredits = settings ? Math.min(...Object.values(settings.categoryCredits)) : null;
  const pitch =
    mode === 'login'
      ? {
          title: 'Welcome back.',
          body: 'Your library, wallet and saved stories are where you left them.',
          points: ['Stories you unlocked stay in your library', 'Top up in seconds by card, transfer or USSD', 'Pick up any discussion you joined'],
        }
      : writer
        ? {
            title: 'Your voice has value. Get paid for it.',
            body: 'Publish news, investigations, research, opinion and video, and earn from every verified read.',
            points: [
              `Keep ${CREATOR_SHARE_PCT}% of every paid read`,
              `Payouts every ${settings?.withdrawalDay ?? 'Thursday'} to a Nigerian bank`,
              'Your studio opens as soon as you sign up',
            ],
          }
        : {
            title: 'Stories worth paying for.',
            body: 'Pay only for the stories you need. No subscription.',
            points: [
              'A free preview on every story',
              minCredits && settings ? `Stories from ${naira(minCredits * settings.creditValueNaira)}` : 'Pay per story with prepaid credits',
              'Your credits never expire',
            ],
          };

  return (
    <Modal open={auth.open} onClose={closeAuth} title={mode === 'login' ? 'Sign in to MMS PLUS' : 'Create your MMS PLUS account'} width="max-w-[900px]" bare>
      <div className="grid md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        {/* Brand panel */}
        <div className="grain relative hidden md:flex flex-col justify-between overflow-hidden bg-midnight text-paper p-9">
          <div className="absolute inset-0 bg-chart-grid opacity-70 [mask-image:linear-gradient(to_top,black,transparent_85%)]" aria-hidden="true" />
          <BrandMark className="absolute -right-14 -bottom-12 w-64 h-auto opacity-[0.06]" />
          <div className="relative">
            <BrandLogo className="w-[150px] h-auto -ml-1" />
            <h2 className="mt-9 text-[34px] leading-[1.05] font-normal tracking-[-0.02em] text-balance">{pitch.title}</h2>
            <p className="mt-3 text-[15px] leading-relaxed text-mist">{pitch.body}</p>
            <ul className="mt-8 space-y-3">
              {pitch.points.map((p) => (
                <li key={p} className="flex gap-3 text-[14px] text-paper/90">
                  <span className="mt-0.5 inline-flex items-center justify-center w-5 h-5 rounded-full bg-gold/15 shrink-0">
                    <Check className="w-3 h-3 text-gold" strokeWidth={3} />
                  </span>
                  {p}
                </li>
              ))}
            </ul>
          </div>
          <p className="relative mt-12 text-[12.5px] text-mist/80">Journalism, research and expert opinion from Nigeria and Africa.</p>
        </div>

        {/* Form */}
        <div className="p-6 sm:p-9">
          <div className="md:hidden mb-6 flex w-fit rounded-xl bg-midnight px-4 py-3">
            <BrandLogo className="w-[88px] h-auto" />
          </div>
          <div className="inline-flex rounded-lg bg-surface-2 p-1 text-[13px] font-semibold" role="tablist" aria-label="Sign in or create an account">
            {(['login', 'register'] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={mode === m}
                onClick={() => {
                  setMode(m);
                  setError(null);
                }}
                className={`px-4 py-1.5 rounded-md cursor-pointer transition-colors ${mode === m ? 'bg-surface text-ink shadow-sm' : 'text-ink-3 hover:text-ink'}`}
              >
                {m === 'login' ? 'Sign in' : 'Create account'}
              </button>
            ))}
          </div>

          <h2 className="mt-6 text-[28px] leading-tight font-normal">{mode === 'login' ? 'Sign in to MMS PLUS' : 'Create your account'}</h2>
          <p className="mt-1 text-sm text-ink-3">{mode === 'login' ? 'Use the email you signed up with.' : 'It takes a minute. Choose how you’ll use MMS PLUS.'}</p>

          <form onSubmit={submit} className="mt-6 space-y-4">
            {mode === 'register' && (
              <>
                <div>
                <div className="text-[13px] font-medium text-ink-2 mb-2">I want to</div>
                <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="I want to">
                  {ROLES.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      role="radio"
                      aria-checked={role === r.id}
                      onClick={() => setRole(r.id)}
                      className={`relative rounded-lg border p-3 text-left transition-colors cursor-pointer ${
                        role === r.id ? 'border-ink bg-surface ring-1 ring-ink dark:border-brass dark:ring-brass' : 'border-line-2 hover:border-ink-4'
                      }`}
                    >
                      <r.icon className={`w-[18px] h-[18px] ${role === r.id ? 'text-brass-ink' : 'text-ink-3'}`} strokeWidth={1.75} />
                      <div className="mt-2 text-[13px] font-semibold text-ink">{r.label}</div>
                      <div className="text-[11.5px] leading-tight text-ink-3">{r.blurb}</div>
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-[12px] text-ink-3">
                  {role === 'reader' ? 'Want to write later? You can start creating from any account.' : 'Your creator studio opens as soon as you sign up.'}
                </p>
                </div>
                <Field label={role === 'publisher' ? 'Organisation name' : 'Full name'}>
                  {(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required minLength={2} />}
                </Field>
              </>
            )}
            <Field label="Email address">
              {(id) => <Input id={id} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required placeholder="you@company.com" />}
            </Field>
            <Field label="Password" hint={mode === 'register' ? 'At least 8 characters.' : undefined}>
              {(id) => (
                <Input
                  id={id}
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  required
                  minLength={mode === 'register' ? 8 : 1}
                />
              )}
            </Field>
            {mode === 'login' && (
              <div className="-mt-1 text-right">
                <Link to="/forgot-password" onClick={closeAuth} className="text-[13px] text-ink-3 hover:text-ink underline underline-offset-2">
                  Forgot your password?
                </Link>
              </div>
            )}
            {mode === 'register' && (
              <Field
                label="Referral code (optional)"
                hint={
                  pendingInvite
                    ? `Invited by ${pendingInvite.referrerName}: you get ${pendingInvite.referredWelcomeCredits} welcome credits.`
                    : 'Have a friend’s code? You both get bonus credits.'
                }
              >
                {(id) => <Input id={id} value={referralCode} onChange={(e) => setReferralCode(e.target.value.toUpperCase())} placeholder="MMS-XXXX00" className="font-mono" />}
              </Field>
            )}

            {mode === 'register' && (
              <div className="space-y-2.5">
                <label className="flex items-start gap-2.5 text-[13px] leading-snug text-ink-2 cursor-pointer">
                  <input type="checkbox" required checked={acceptTerms} onChange={(e) => setAcceptTerms(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--brass)] shrink-0" />
                  <span>
                    I agree to the{' '}
                    <a href="/terms" target="_blank" rel="noreferrer" className="underline underline-offset-2 text-ink">Terms of Use</a> and have read the{' '}
                    <a href="/privacy" target="_blank" rel="noreferrer" className="underline underline-offset-2 text-ink">Privacy Notice</a>.
                  </span>
                </label>
                <label className="flex items-start gap-2.5 text-[13px] leading-snug text-ink-3 cursor-pointer">
                  <input type="checkbox" checked={productNews} onChange={(e) => setProductNews(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--brass)] shrink-0" />
                  <span>Email me MMS PLUS news (optional, change any time).</span>
                </label>
              </div>
            )}

            {error && <Alert tone="error">{error}</Alert>}

            <Button type="submit" size="lg" className="w-full" loading={busy}>
              {mode === 'login' ? 'Sign in' : role === 'reader' ? 'Create reader account' : `Create ${role} account`}
            </Button>

            {mode === 'register' && (
              <p className="text-xs leading-relaxed text-ink-3">
                We’ll email you a link to confirm your address. You need to confirm it before buying credits, submitting stories or requesting payouts.
              </p>
            )}
          </form>
        </div>
      </div>
    </Modal>
  );
}
