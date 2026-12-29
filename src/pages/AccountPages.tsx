import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ArrowRight, Bell, CheckCircle2, Download, KeyRound, Loader2, LogOut, Mail, MailCheck, MailWarning, PenTool, ShieldCheck, UserRound } from 'lucide-react';
import { EmailCategoryList, Switch } from '../components/EmailPreferences.tsx';
import { ImageUploadButton } from '../components/ImageUpload.tsx';
import { CenteredShell as AuthShell } from '../components/CenteredShell.tsx';
import { Alert, Avatar, Badge, Button, buttonClass, Card, errorMessage, Field, Input, Page, Textarea } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { date, dateTime } from '../lib/format.ts';
import type { EmailPreferencesView, NotificationPrefs, PrivacyStatus } from '../types/mms.ts';
import { isPublisherRole, useSession } from '../lib/session.tsx';
import { useDocumentTitle } from '../lib/useDocumentTitle.ts';

const ROLE_LABEL: Record<string, string> = { reader: 'Reader', creator: 'Creator', publisher: 'Publisher', admin: 'Administrator' };

/** A settings block: what it is on the left, the form on the right. */
function SettingsSection({ id, icon, title, description, children }: { id: string; icon: React.ReactNode; title: string; description: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24 grid md:grid-cols-[240px_minmax(0,1fr)] gap-4 md:gap-10 py-10 border-t border-line first:border-t-0 first:pt-0">
      <div>
        <div className="flex items-center gap-2 text-ink">
          <span className="text-brass-ink">{icon}</span>
          <h2 className="font-sans text-[15px] font-semibold">{title}</h2>
        </div>
        <p className="mt-2 text-[13.5px] leading-relaxed text-ink-3">{description}</p>
      </div>
      <Card className="p-5 sm:p-6 space-y-5">{children}</Card>
    </section>
  );
}

export function AccountPage() {
  useDocumentTitle('Account');
  const { user, setUser, applySession, signOut, settings, startCreating } = useSession();
  const navigate = useNavigate();
  const [showPhotoLink, setShowPhotoLink] = useState(false);
  const [name, setName] = useState(user?.name ?? '');
  const [bio, setBio] = useState(user?.bio ?? '');
  const [avatarUrl, setAvatarUrl] = useState(user?.avatarUrl ?? '');
  const [profileMsg, setProfileMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwMsg, setPwMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [savingPw, setSavingPw] = useState(false);

  if (!user) return null;
  const writer = isPublisherRole(user.role);

  const saveProfile = async () => {
    setSavingProfile(true);
    setProfileMsg(null);
    try {
      const r = await api.updateProfile({ name, bio, avatarUrl: avatarUrl || null });
      setUser(r.user);
      setProfileMsg({ tone: 'success', text: 'Profile saved.' });
    } catch (err) {
      setProfileMsg({ tone: 'error', text: errorMessage(err) });
    } finally {
      setSavingProfile(false);
    }
  };

  // A new photo is saved straight away, so it is not lost if the page is left before "Save profile".
  const savePhoto = async (url: string | null) => {
    setAvatarUrl(url ?? '');
    setProfileMsg(null);
    try {
      const r = await api.updateProfile({ avatarUrl: url });
      setUser(r.user);
      setProfileMsg({ tone: 'success', text: url ? 'Photo saved.' : 'Photo removed.' });
    } catch (err) {
      setProfileMsg({ tone: 'error', text: errorMessage(err) });
    }
  };

  const changePassword = async () => {
    setSavingPw(true);
    setPwMsg(null);
    try {
      applySession(await api.changePassword(currentPassword, newPassword));
      setCurrentPassword('');
      setNewPassword('');
      setPwMsg({ tone: 'success', text: 'Password changed. Other devices have been signed out.' });
    } catch (err) {
      setPwMsg({ tone: 'error', text: errorMessage(err) });
    } finally {
      setSavingPw(false);
    }
  };

  const logoutEverywhere = async () => {
    await api.logoutAll().catch(() => undefined);
    await signOut();
    navigate('/');
  };

  const sections = [
    { id: 'profile', label: 'Profile' },
    { id: 'password', label: 'Password' },
    { id: 'notifications', label: 'Notifications' },
    { id: 'email', label: 'Email' },
    { id: 'sessions', label: 'Sessions' },
    { id: 'privacy', label: 'Your data' },
  ];

  return (
    <Page>
      <header className="flex flex-col sm:flex-row sm:items-center gap-5 pb-8 mb-10 border-b border-line">
        {avatarUrl ? <img src={avatarUrl} alt="" className="w-16 h-16 rounded-full object-cover ring-1 ring-line" /> : <Avatar name={user.name} size={64} />}
        <div className="min-w-0 flex-1">
          <div className="eyebrow text-brass-ink">Account settings</div>
          <h1 className="mt-1.5 text-[32px] sm:text-[38px] leading-tight font-medium text-ink truncate">{user.name}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-[13.5px] text-ink-3">
            <span>{user.email}</span>
            {user.emailVerified ? (
              <Badge tone="green" dot>
                Email confirmed
              </Badge>
            ) : (
              <Badge tone="amber" dot>
                Email not confirmed
              </Badge>
            )}
            <span aria-hidden="true">·</span>
            <span>{ROLE_LABEL[user.role] ?? user.role} since {date(user.createdAt)}</span>
          </div>
        </div>
        <div className="rounded-lg border border-dashed border-line-2 px-4 py-3">
          <div className="text-[11.5px] text-ink-3">Your referral code</div>
          <Link to="/referrals" className="font-mono text-[15px] font-semibold tracking-wider text-ink hover:text-brass-ink">
            {user.referralCode}
          </Link>
        </div>
      </header>

      <div className="grid lg:grid-cols-[180px_minmax(0,1fr)] gap-10">
        <nav aria-label="Settings sections" className="hidden lg:block">
          <ul className="sticky top-24 space-y-1 text-sm">
            {sections.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className="block rounded-md px-3 py-2 text-ink-2 hover:text-ink hover:bg-surface-2">
                  {s.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div>
          <SettingsSection
            id="profile"
            icon={<UserRound className="w-4 h-4" />}
            title="Profile"
            description={
              writer
                ? 'Readers see your name, photo and biography on your author page and beside every story you publish.'
                : 'Your name and photo appear next to any comments you post.'
            }
          >
            {!writer && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-canvas/60 px-4 py-3">
                <div className="text-[14px] text-ink-2">
                  <strong className="text-ink">Want to write?</strong> Switch to a creator account to publish stories and videos, and earn from every read.
                </div>
                <Button variant="gold" size="sm" onClick={() => startCreating()}>
                  <PenTool className="w-3.5 h-3.5" /> Start creating
                </Button>
              </div>
            )}
            <Field label="Photo" hint="A clear, square photo works best. JPG, PNG or WebP, up to 5 MB. It is saved as soon as it uploads.">
              {(id) => (
                <div className="flex flex-wrap items-center gap-4">
                  {avatarUrl ? <img src={avatarUrl} alt="" className="w-16 h-16 rounded-full object-cover ring-1 ring-line" /> : <Avatar name={name || user.name} size={64} />}
                  <div className="flex flex-col items-start gap-2 min-w-0 flex-1">
                    <div className="flex flex-wrap gap-2">
                      <ImageUploadButton kind="avatar" label={avatarUrl ? 'Change photo' : 'Upload photo'} onUploaded={(url) => savePhoto(url)} />
                      {avatarUrl && (
                        <Button variant="ghost" size="sm" onClick={() => savePhoto(null)}>
                          Remove
                        </Button>
                      )}
                    </div>
                    {showPhotoLink || !settings?.uploadsEnabled ? (
                      <Input id={id} value={avatarUrl} onChange={(e) => setAvatarUrl(e.target.value)} placeholder="Paste a link to a photo: https://…" className="w-full max-w-md" />
                    ) : (
                      <button type="button" onClick={() => setShowPhotoLink(true)} className="text-[12.5px] text-ink-3 underline underline-offset-2 hover:text-ink cursor-pointer">
                        Use a link instead
                      </button>
                    )}
                  </div>
                </div>
              )}
            </Field>
            <Field label={writer ? 'Display name' : 'Name'}>{(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />}</Field>
            <Field label="Biography" hint={`${writer ? 'Shown on your author page. ' : ''}${600 - bio.length} characters left.`}>
              {(id) => (
                <Textarea
                  id={id}
                  rows={5}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  maxLength={600}
                  placeholder="A few lines about you: what you cover, where you have worked, and why readers should trust your work."
                />
              )}
            </Field>
            {profileMsg && <Alert tone={profileMsg.tone}>{profileMsg.text}</Alert>}
            <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
              {writer && (
                <Link to={`/authors/${user.id}`} className="inline-flex items-center gap-1.5 text-[13.5px] font-medium text-ink-2 hover:text-ink">
                  See your author page <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              )}
              <Button onClick={saveProfile} loading={savingProfile}>
                Save profile
              </Button>
            </div>
          </SettingsSection>

          <SettingsSection id="password" icon={<KeyRound className="w-4 h-4" />} title="Password" description="Changing your password signs you out on every other device.">
            <Field label="Current password">
              {(id) => <Input id={id} type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />}
            </Field>
            <Field label="New password" hint="At least 8 characters.">
              {(id) => <Input id={id} type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />}
            </Field>
            {pwMsg && <Alert tone={pwMsg.tone}>{pwMsg.text}</Alert>}
            <div className="flex justify-end pt-1">
              <Button onClick={changePassword} loading={savingPw} disabled={!currentPassword || newPassword.length < 8}>
                Change password
              </Button>
            </div>
          </SettingsSection>

          <NotificationSettings />
          <EmailSettings />

          <SettingsSection id="sessions" icon={<LogOut className="w-4 h-4" />} title="Sessions" description="Lost a phone or used a shared computer? Sign out of MMS PLUS everywhere at once.">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <p className="text-sm text-ink-2 max-w-sm">You'll need to sign in again on this device too. Your wallet and library are not affected.</p>
              <Button variant="secondary" onClick={logoutEverywhere}>
                Sign out everywhere
              </Button>
            </div>
          </SettingsSection>

          <PrivacySettings />
        </div>
      </div>
    </Page>
  );
}

const PREF_LABELS: Array<{ key: keyof NotificationPrefs; label: string; hint: string }> = [
  { key: 'lowBalance', label: 'Low balance', hint: 'When your credits drop below the top-up reminder level or run out.' },
  { key: 'unlockReceipts', label: 'Unlock receipts', hint: 'A note in your inbox each time you unlock a story.' },
  { key: 'followedCreators', label: 'Writers you follow', hint: 'When someone you follow publishes a new story.' },
  { key: 'campaignUpdates', label: 'Promotions and ads', hint: 'Approval, budget and end-of-campaign updates.' },
];

/** Which emails arrive. The same switches as the page the Unsubscribe link in every email opens. */
function EmailSettings() {
  const { user, refresh } = useSession();
  const [view, setView] = useState<EmailPreferencesView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api
      .myEmailPreferences()
      .then((r) => setView(r.view))
      .catch((err) => setError(errorMessage(err)));
  }, []);
  const save = async (change: Parameters<typeof api.saveMyEmailPreferences>[0]) => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.saveMyEmailPreferences(change);
      setView(r.view);
      // Keep the session's copy of the preferences in step.
      await refresh().catch(() => undefined);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  if (!user) return null;
  return (
    <SettingsSection
      id="email"
      icon={<Mail className="w-4 h-4" />}
      title="Email"
      description={`What we send to ${user.email}. Every optional email also has an Unsubscribe link at the bottom.`}
    >
      {view ? (
        <EmailCategoryList view={view} busy={busy} onToggle={(id, on) => save({ set: { [id]: on } })} onPauseAll={(paused) => save({ pauseAll: paused })} />
      ) : error ? null : (
        <div className="flex items-center gap-2 text-sm text-ink-3">
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          Loading your email settings…
        </div>
      )}
      {error && <Alert tone="error">{error}</Alert>}
    </SettingsSection>
  );
}

function NotificationSettings() {
  const { user, setUser } = useSession();
  const [error, setError] = useState<string | null>(null);
  if (!user) return null;
  const prefs = user.notificationPrefs;
  const toggle = async (key: keyof NotificationPrefs) => {
    setError(null);
    const next = { ...prefs, [key]: !prefs[key] };
    setUser({ ...user, notificationPrefs: next });
    try {
      const r = await api.updatePrefs({ [key]: next[key] });
      setUser({ ...user, notificationPrefs: r.prefs });
    } catch (err) {
      setUser({ ...user, notificationPrefs: prefs });
      setError(errorMessage(err));
    }
  };
  return (
    <SettingsSection
      id="notifications"
      icon={<Bell className="w-4 h-4" />}
      title="Notifications"
      description="What appears under the bell in MMS PLUS. Payment receipts, refunds, payouts and moderation decisions always show."
    >
      <ul className="divide-y divide-line -my-2">
        {PREF_LABELS.map((p) => (
          <li key={p.key} className="flex items-start justify-between gap-4 py-3">
            <div>
              <div className="text-[14.5px] font-medium text-ink">{p.label}</div>
              <div className="text-[13px] text-ink-3">{p.hint}</div>
            </div>
            <Switch on={prefs[p.key]} label={p.label} onChange={() => toggle(p.key)} />
          </li>
        ))}
      </ul>
      {error && <Alert tone="error">{error}</Alert>}
    </SettingsSection>
  );
}

function PrivacySettings() {
  const { user, wallet } = useSession();
  const [status, setStatus] = useState<PrivacyStatus | null>(null);
  const [reason, setReason] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  useEffect(() => {
    api.privacy().then(setStatus).catch(() => setStatus({ deletionRequest: null }));
  }, []);
  if (!user) return null;
  const open = status?.deletionRequest?.status === 'open' ? status.deletionRequest : null;

  const request = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.requestDeletion(reason);
      setMsg({ tone: 'success', text: r.message });
      setStatus(await api.privacy());
      setConfirm(false);
    } catch (err) {
      setMsg({ tone: 'error', text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };
  const cancel = async () => {
    await api.cancelDeletion();
    setStatus(await api.privacy());
    setMsg({ tone: 'success', text: 'Request cancelled. Your account stays open.' });
  };

  return (
    <SettingsSection
      id="privacy"
      icon={<ShieldCheck className="w-4 h-4" />}
      title="Your data"
      description="Download everything we hold about you, or ask us to delete your account. See the Privacy Notice for how long we keep records."
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-ink-2 max-w-sm">A file with your profile, wallet, payments, unlocks, comments, history and more.</p>
        <a href={api.exportUrl} className={buttonClass('secondary')} download>
          <Download className="w-4 h-4" /> Download my data
        </a>
      </div>
      <div className="border-t border-line pt-5">
        <h3 className="font-sans text-[14.5px] font-semibold text-ink">Delete my account</h3>
        {open ? (
          <div className="mt-2 space-y-3">
            <Alert tone="info">
              You asked for deletion on {dateTime(open.createdAt)}. We will confirm by email within 30 days.
            </Alert>
            <Button variant="secondary" size="sm" onClick={cancel}>
              Cancel the request
            </Button>
          </div>
        ) : user.role === 'admin' ? (
          <p className="mt-2 text-sm text-ink-3">Super admin accounts are closed by another super admin.</p>
        ) : (
          <div className="mt-2 space-y-3">
            <p className="text-sm text-ink-2">
              We remove your name, email, history and saved stories. Payment and earnings records are kept without your name for the period the law requires.
              {wallet && wallet.purchasedCredits > 0 && (
                <strong className="text-ink"> You still have {wallet.purchasedCredits} purchased credits; they are lost when the account is deleted.</strong>
              )}
              {isPublisherRole(user.role) && ' Withdraw any available earnings first.'}
            </p>
            {status?.deletionRequest?.status === 'rejected' && status.deletionRequest.note && <Alert tone="warning">Your last request was declined: {status.deletionRequest.note}</Alert>}
            {confirm ? (
              <>
                <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Anything you want to tell us (optional)" maxLength={1000} />
                <div className="flex flex-wrap gap-2">
                  <Button variant="danger" onClick={request} loading={busy}>
                    Ask to delete my account
                  </Button>
                  <Button variant="ghost" onClick={() => setConfirm(false)}>
                    Keep my account
                  </Button>
                </div>
              </>
            ) : (
              <Button variant="secondary" onClick={() => setConfirm(true)}>
                Delete my account…
              </Button>
            )}
          </div>
        )}
        {msg && <Alert tone={msg.tone} className="mt-3">{msg.text}</Alert>}
      </div>
    </SettingsSection>
  );
}

export function VerifyEmailPage() {
  useDocumentTitle('Confirm email');
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const { refresh } = useSession();
  const [state, setState] = useState<'working' | 'done' | 'error'>('working');
  const [error, setError] = useState('');
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    if (!token) {
      setState('error');
      setError('This link is missing its token.');
      return;
    }
    api
      .verifyEmail(token)
      .then(async () => {
        setState('done');
        await refresh();
      })
      .catch((err) => {
        setState('error');
        setError(errorMessage(err));
      });
  }, [token, refresh]);

  return (
    <AuthShell>
      <div className="text-center" role="status">
        {state === 'working' && (
          <>
            <Loader2 className="w-8 h-8 mx-auto text-ink-3 animate-spin" aria-hidden="true" />
            <h1 className="mt-5 text-[26px] font-medium text-ink">Confirming your email…</h1>
            <p className="mt-2 text-sm text-ink-3">This only takes a moment.</p>
          </>
        )}
        {state === 'done' && (
          <>
            <span className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-positive-soft text-positive">
              <MailCheck className="w-7 h-7" aria-hidden="true" />
            </span>
            <h1 className="mt-5 text-[28px] font-medium text-ink">Email confirmed</h1>
            <p className="mt-2 text-[15px] leading-relaxed text-ink-2">Thanks. Your account is fully set up, so you can top up, submit stories and request payouts.</p>
            <Link to="/" className={buttonClass('primary', 'lg', 'mt-7 w-full')}>
              Start reading
            </Link>
          </>
        )}
        {state === 'error' && (
          <>
            <span className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-caution-soft text-caution">
              <MailWarning className="w-7 h-7" aria-hidden="true" />
            </span>
            <h1 className="mt-5 text-[28px] font-medium text-ink">We couldn't confirm that link</h1>
            <Alert tone="error" className="mt-5 text-left">
              {error}
            </Alert>
            <p className="mt-4 text-sm leading-relaxed text-ink-3">Links expire after a while. Sign in and use “Resend email” on the yellow banner to get a fresh one.</p>
            <Link to="/" className={buttonClass('secondary', 'md', 'mt-6')}>
              Back to stories
            </Link>
          </>
        )}
      </div>
    </AuthShell>
  );
}

export function ForgotPasswordPage() {
  useDocumentTitle('Forgot password');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api.forgotPassword(email);
      setMsg({ tone: 'success', text: r.message });
    } catch (err) {
      setMsg({ tone: 'error', text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };
  const sent = msg?.tone === 'success';
  return (
    <AuthShell>
      {sent ? (
        <div className="text-center">
          <span className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-positive-soft text-positive">
            <MailCheck className="w-7 h-7" aria-hidden="true" />
          </span>
          <h1 className="mt-5 text-[28px] font-medium text-ink">Check your inbox</h1>
          <p className="mt-2 text-[15px] leading-relaxed text-ink-2">{msg.text}</p>
          <p className="mt-4 text-[13px] text-ink-3">Nothing after a few minutes? Look in spam, or try again with the address you signed up with.</p>
          <Button variant="secondary" className="mt-6" onClick={() => setMsg(null)}>
            Use a different email
          </Button>
        </div>
      ) : (
        <>
          <div className="eyebrow text-brass-ink">Account recovery</div>
          <h1 className="mt-2 text-[30px] leading-tight font-medium text-ink">Reset your password</h1>
          <p className="mt-2 text-[15px] leading-relaxed text-ink-2">Enter the email you signed up with and we'll send you a link to choose a new password.</p>
          <form onSubmit={submit} className="mt-7 space-y-5">
            <Field label="Email address">
              {(id) => <Input id={id} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="you@company.com" />}
            </Field>
            {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
            <Button type="submit" size="lg" loading={busy} className="w-full">
              Send reset link
            </Button>
          </form>
          <p className="mt-6 text-center text-[13px] text-ink-3">
            Remembered it?{' '}
            <Link to="/" className="font-medium text-ink underline underline-offset-2 decoration-brass">
              Back to MMS PLUS
            </Link>
          </p>
        </>
      )}
    </AuthShell>
  );
}

export function ResetPasswordPage() {
  useDocumentTitle('Choose a new password');
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const { openAuth, applySession } = useSession();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api.resetPassword(token, password);
      applySession({ user: null, wallet: null });
      setMsg({ tone: 'success', text: r.message });
    } catch (err) {
      setMsg({ tone: 'error', text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthShell>
      {msg?.tone === 'success' ? (
        <div className="text-center">
          <span className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-positive-soft text-positive">
            <CheckCircle2 className="w-7 h-7" aria-hidden="true" />
          </span>
          <h1 className="mt-5 text-[28px] font-medium text-ink">Password updated</h1>
          <p className="mt-2 text-[15px] leading-relaxed text-ink-2">{msg.text}</p>
          <Button size="lg" className="mt-7 w-full" onClick={() => openAuth('login')}>
            Sign in
          </Button>
        </div>
      ) : (
        <>
          <div className="eyebrow text-brass-ink">Account recovery</div>
          <h1 className="mt-2 text-[30px] leading-tight font-medium text-ink">Choose a new password</h1>
          <p className="mt-2 text-[15px] leading-relaxed text-ink-2">Pick something you haven't used here before. You'll be signed out of other devices.</p>
          <form onSubmit={submit} className="mt-7 space-y-5">
            <Field label="New password" hint="At least 8 characters.">
              {(id) => <Input id={id} type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />}
            </Field>
            {msg && <Alert tone="error">{msg.text}</Alert>}
            {!token && (
              <Alert tone="warning">
                This link is missing its token. <Link to="/forgot-password" className="font-semibold underline">Request a new one</Link>.
              </Alert>
            )}
            <Button type="submit" size="lg" loading={busy} className="w-full" disabled={!token}>
              Save new password
            </Button>
          </form>
        </>
      )}
    </AuthShell>
  );
}
