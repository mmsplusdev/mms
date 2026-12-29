import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ArrowRight, Check, Globe, Lock, MapPin, PenTool, UserRound } from 'lucide-react';
import { ImageUploadButton } from '../components/ImageUpload.tsx';
import { Alert, Avatar, Button, buttonClass, Card, errorMessage, Field, Input, Page, PageHeader, Textarea } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { COVERAGE_AREAS } from '../lib/coverage.ts';
import { profileProgress, snoozeProfileReminder } from '../lib/profile.ts';
import { useSession } from '../lib/session.tsx';
import { useDocumentTitle } from '../lib/useDocumentTitle.ts';
import type { ProfileLinks } from '../types/mms.ts';

const LINKS: Array<{ key: keyof ProfileLinks; label: string; placeholder: string }> = [
  { key: 'linkedin', label: 'LinkedIn', placeholder: 'https://linkedin.com/in/your-name' },
  { key: 'x', label: 'X (Twitter)', placeholder: 'https://x.com/yourhandle' },
  { key: 'facebook', label: 'Facebook', placeholder: 'https://facebook.com/your.page' },
  { key: 'instagram', label: 'Instagram', placeholder: 'https://instagram.com/yourhandle' },
  { key: 'youtube', label: 'YouTube', placeholder: 'https://youtube.com/@yourchannel' },
];

/** Accepts "x.com/me" or "http://…" and stores a full https:// link. */
const asHttps = (v: string) => {
  const t = v.trim();
  if (!t) return '';
  if (/^https:\/\//i.test(t)) return t;
  return `https://${t.replace(/^http:\/\//i, '')}`;
};

/** Only paths on this site, so the "next" link cannot send anyone elsewhere. */
const safeNext = (v: string | null) => (v && v.startsWith('/') && !v.startsWith('//') ? v : null);

export function ProfilePage() {
  const { user, setUser, settings, startCreating } = useSession();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const setup = params.get('setup') === '1';
  useDocumentTitle(setup ? 'Complete your profile' : 'My profile');

  const [name, setName] = useState(user?.name ?? '');
  const [penName, setPenName] = useState(user?.penName ?? '');
  const [headline, setHeadline] = useState(user?.headline ?? '');
  const [location, setLocation] = useState(user?.location ?? '');
  const [bio, setBio] = useState(user?.bio ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [expertise, setExpertise] = useState<string[]>(user?.expertise ?? []);
  const [websiteUrl, setWebsiteUrl] = useState(user?.websiteUrl ?? '');
  const [links, setLinks] = useState<ProfileLinks>(user?.socialLinks ?? {});
  const [avatarUrl, setAvatarUrl] = useState(user?.avatarUrl ?? '');
  const [showPhotoLink, setShowPhotoLink] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  if (!user) return null;
  const progress = profileProgress({ ...user, avatarUrl: avatarUrl || null, bio, headline, location, phone, expertise });
  const writer = progress.writer;
  const next = safeNext(params.get('next')) ?? (writer ? '/studio?welcome=1' : '/');

  // A new photo is saved straight away, so it is not lost if the page is left before saving.
  const savePhoto = async (url: string | null) => {
    setAvatarUrl(url ?? '');
    setMsg(null);
    try {
      const r = await api.updateProfile({ avatarUrl: url });
      setUser(r.user);
      setMsg({ tone: 'success', text: url ? 'Photo saved.' : 'Photo removed.' });
    } catch (err) {
      setMsg({ tone: 'error', text: errorMessage(err) });
    }
  };

  const save = async () => {
    setSaving(true);
    setMsg(null);
    try {
      const r = await api.updateProfile({
        name,
        penName,
        headline,
        location,
        bio,
        phone,
        expertise,
        websiteUrl: asHttps(websiteUrl),
        socialLinks: Object.fromEntries(LINKS.map((l) => [l.key, asHttps(links[l.key] ?? '')])),
        avatarUrl: avatarUrl || null,
        complete: true,
      });
      setUser(r.user);
      setWebsiteUrl(r.user.websiteUrl ?? '');
      setLinks(r.user.socialLinks);
      if (setup) {
        navigate(next);
        return;
      }
      setMsg({ tone: 'success', text: 'Profile saved.' });
    } catch (err) {
      setMsg({ tone: 'error', text: errorMessage(err) });
    } finally {
      setSaving(false);
    }
  };

  const later = () => {
    snoozeProfileReminder(user.id);
    navigate(next);
  };

  const toggleArea = (tag: string) =>
    setExpertise((cur) => (cur.includes(tag) ? cur.filter((t) => t !== tag) : cur.length >= 5 ? cur : [...cur, tag]));

  return (
    <Page className="max-w-[880px]">
      <PageHeader
        eyebrow={setup ? 'Welcome to MMS PLUS' : 'Account'}
        title={setup ? 'Complete your profile' : 'My profile'}
        actions={
          writer && !setup ? (
            <Link to={`/authors/${user.id}`} className={buttonClass('secondary')}>
              See my author page <ArrowRight className="w-4 h-4" />
            </Link>
          ) : undefined
        }
      >
        {setup
          ? writer
            ? 'Readers and editors trust writers they can put a face to. It takes two minutes, and you can change any of it later.'
            : 'Tell the MMS PLUS community who you are. It takes a minute, and you can change any of it later.'
          : writer
            ? 'Readers see your photo, name, headline, biography and links on your author page and beside every story you publish.'
            : 'Your name and photo appear next to comments you post.'}
      </PageHeader>

      {/* How complete the profile is */}
      <Card className="p-5 sm:p-6 mb-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-[15px] font-semibold text-ink">{progress.percent === 100 ? 'Your profile is complete' : `Your profile is ${progress.percent}% complete`}</div>
            <div className="text-[13px] text-ink-3">
              {progress.done} of {progress.total} done
            </div>
          </div>
          <div className="w-full sm:w-56 h-2 rounded-full bg-surface-2 overflow-hidden" aria-hidden="true">
            <div className="h-full rounded-full bg-gold transition-[width]" style={{ width: `${progress.percent}%` }} />
          </div>
        </div>
        <ul className="mt-4 grid sm:grid-cols-2 gap-x-6 gap-y-2">
          {progress.steps.map((s) => (
            <li key={s.id} className={`flex items-center gap-2.5 text-[13.5px] ${s.done ? 'text-ink-3' : 'text-ink'}`}>
              <span
                className={`inline-flex items-center justify-center w-5 h-5 rounded-full shrink-0 ${s.done ? 'bg-positive text-white' : 'border border-line-2'}`}
                aria-hidden="true"
              >
                {s.done && <Check className="w-3 h-3" strokeWidth={3} />}
              </span>
              <span className={s.done ? 'line-through decoration-line-2' : ''}>{s.label}</span>
              <span className="sr-only">{s.done ? '(done)' : '(to do)'}</span>
            </li>
          ))}
        </ul>
      </Card>

      {!writer && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface px-5 py-4">
          <div className="text-[14px] text-ink-2">
            <strong className="text-ink">Want to write?</strong> Switch to a creator account to publish stories and videos, and earn from every read.
          </div>
          <Button variant="gold" size="sm" onClick={() => startCreating()}>
            <PenTool className="w-3.5 h-3.5" /> Start creating
          </Button>
        </div>
      )}

      <div className="space-y-6">
        <ProfileCard icon={<UserRound className="w-4 h-4" />} title="Photo and name">
          <Field label="Photo" hint="A clear, square photo of your face works best. JPG, PNG or WebP, up to 5 MB. It is saved as soon as it uploads.">
            {(id) => (
              <div className="flex flex-wrap items-center gap-5">
                {avatarUrl ? <img src={avatarUrl} alt="" className="w-24 h-24 rounded-full object-cover ring-1 ring-line" /> : <Avatar name={penName || name || user.name} size={96} />}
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
          <div className="grid sm:grid-cols-2 gap-5">
            <Field label="Full name">{(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />}</Field>
            {writer && (
              <Field label="Pen name (optional)" hint="Printed on your stories instead of your full name.">
                {(id) => <Input id={id} value={penName} onChange={(e) => setPenName(e.target.value)} maxLength={80} />}
              </Field>
            )}
          </div>
          <div className="grid sm:grid-cols-2 gap-5">
            <Field label="Headline" hint={writer ? 'One line under your name.' : 'Shown with your comments.'}>
              {(id) => (
                <Input
                  id={id}
                  value={headline}
                  onChange={(e) => setHeadline(e.target.value)}
                  maxLength={120}
                  placeholder={writer ? 'For example: Energy correspondent, Abuja' : 'For example: Policy analyst'}
                />
              )}
            </Field>
            <Field label="Location">
              {(id) => (
                <div className="relative">
                  <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-4" aria-hidden="true" />
                  <Input id={id} value={location} onChange={(e) => setLocation(e.target.value)} maxLength={80} placeholder="City, country" className="pl-9" />
                </div>
              )}
            </Field>
          </div>
        </ProfileCard>

        <ProfileCard icon={<PenTool className="w-4 h-4" />} title="Biography">
          <Field label="Biography" hint={`${writer ? 'Shown on your author page. ' : ''}${600 - bio.length} characters left.`}>
            {(id) => (
              <Textarea
                id={id}
                rows={6}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                maxLength={600}
                placeholder={
                  writer
                    ? 'A few lines about you: what you cover, where you have worked, and why readers should trust your work.'
                    : 'A line or two about you and what you like to read.'
                }
              />
            )}
          </Field>
          {writer && (
            <fieldset>
              <legend className="text-[13px] font-medium text-ink-2">Areas you cover</legend>
              <p className="mt-1 mb-2.5 text-xs text-ink-3">Pick up to 5. Readers see them on your author page. {expertise.length}/5 chosen.</p>
              <div className="flex flex-wrap gap-1.5">
                {COVERAGE_AREAS.map((a) => {
                  const on = expertise.includes(a.tag);
                  return (
                    <button
                      key={a.tag}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleArea(a.tag)}
                      disabled={!on && expertise.length >= 5}
                      className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-[13px] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        on ? 'border-ink bg-ink text-canvas font-medium' : 'border-line text-ink-2 hover:border-line-2'
                      }`}
                    >
                      {on && <Check className="w-3.5 h-3.5" />}
                      {a.label}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          )}
        </ProfileCard>

        <ProfileCard icon={<Lock className="w-4 h-4" />} title="Contact details" note="Private. Only you and the MMS PLUS editors see these.">
          <div className="grid sm:grid-cols-2 gap-5">
            <Field label="Email address" hint={<>Change it by contacting support. <Link to="/account" className="underline">Password and sign-in settings</Link></>}>
              {(id) => <Input id={id} value={user.email} readOnly disabled />}
            </Field>
            <Field label={writer ? 'Phone number' : 'Phone number (optional)'} hint={writer ? 'The editors use it to reach you about a story.' : undefined}>
              {(id) => <Input id={id} type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" placeholder="+234 803 123 4567" maxLength={24} />}
            </Field>
          </div>
        </ProfileCard>

        <ProfileCard icon={<Globe className="w-4 h-4" />} title="Links" note={writer ? 'Shown on your author page.' : undefined}>
          <Field label="Website">{(id) => <Input id={id} value={websiteUrl} onChange={(e) => setWebsiteUrl(e.target.value)} placeholder="https://your-site.com" inputMode="url" />}</Field>
          <div className="grid sm:grid-cols-2 gap-5">
            {LINKS.map((l) => (
              <Field key={l.key} label={l.label}>
                {(id) => <Input id={id} value={links[l.key] ?? ''} onChange={(e) => setLinks((x) => ({ ...x, [l.key]: e.target.value }))} placeholder={l.placeholder} inputMode="url" />}
              </Field>
            ))}
          </div>
        </ProfileCard>
      </div>

      {msg && (
        <Alert tone={msg.tone} className="mt-6">
          {msg.text}
        </Alert>
      )}
      <div className="sticky bottom-0 z-10 mt-6 -mx-1 flex flex-wrap items-center justify-end gap-3 border-t border-line bg-canvas/95 px-1 py-4 backdrop-blur">
        {setup ? (
          <>
            <Button variant="ghost" onClick={later}>
              Do this later
            </Button>
            <Button onClick={save} loading={saving} disabled={name.trim().length < 2}>
              Save and continue <ArrowRight className="w-4 h-4" />
            </Button>
          </>
        ) : (
          <Button onClick={save} loading={saving} disabled={name.trim().length < 2}>
            Save profile
          </Button>
        )}
      </div>
    </Page>
  );
}

function ProfileCard({ icon, title, note, children }: { icon: React.ReactNode; title: string; note?: string; children: React.ReactNode }) {
  return (
    <Card className="p-5 sm:p-6 space-y-5">
      <div>
        <h2 className="flex items-center gap-2 font-sans text-[15px] font-semibold text-ink">
          <span className="text-brass-ink">{icon}</span>
          {title}
        </h2>
        {note && <p className="mt-1 text-[13px] text-ink-3">{note}</p>}
      </div>
      {children}
    </Card>
  );
}
