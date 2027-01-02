import { useCallback, useEffect, useState } from 'react';
import { Mail, Newspaper, UserPlus, UserX } from 'lucide-react';
import { ImageUploadButton } from '../../components/ImageUpload.tsx';
import { Alert, Avatar, Badge, Button, Card, EmptyState, errorMessage, Field, Input, Modal, Skeleton, Textarea } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { date, timeAgo } from '../../lib/format.ts';
import type { EditorMember } from '../../types/mms.ts';
import { useAdminAction } from './shared.tsx';

const EMPTY = { email: '', name: '', headline: '', bio: '', phone: '', location: '', avatarUrl: '' };

/**
 * Human editors: add one with an email address and their profile. Editors work the editorial desk
 * (read submissions in full, edit, approve, send back, reject) and content moderation, nothing else.
 */
export function EditorsTab() {
  const [editors, setEditors] = useState<EditorMember[] | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [adding, setAdding] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<EditorMember | null>(null);

  const load = useCallback(async () => setEditors((await api.admin.editors()).editors), []);
  const { run, busyId, feedback, setNotice, setError } = useAdminAction(load);
  useEffect(() => {
    load().catch((err) => setError(errorMessage(err)));
  }, [load, setError]);

  const set = (k: keyof typeof EMPTY, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setAdding(true);
    try {
      const r = await api.admin.addEditor(form);
      setForm(EMPTY);
      setNotice(r.message);
      await load();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setAdding(false);
    }
  };

  return (
    <div className="space-y-6">
      <Alert tone="info">
        Editors read every submitted story in full, edit it, and approve, send back or reject it. They also handle content reports, appeals and comments.
        They cannot see money, advertising, users or settings, and they never review their own stories.
      </Alert>

      {feedback}

      <Card className="p-5 sm:p-6">
        <form onSubmit={add} className="space-y-4">
          <div className="flex items-center gap-2 text-[15px] font-semibold text-ink">
            <UserPlus className="w-4 h-4 text-brass" /> Add an editor
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Email address" hint="If they already have an account, they keep it and their password.">
              {(id) => <Input id={id} type="email" required value={form.email} onChange={(e) => set('email', e.target.value)} placeholder="editor@example.com" />}
            </Field>
            <Field label="Full name" hint="Needed for a new account.">
              {(id) => <Input id={id} value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="Ngozi Eze" maxLength={80} />}
            </Field>
            <Field label="Job title" hint="Optional. For example: Senior Editor, Maritime.">
              {(id) => <Input id={id} value={form.headline} onChange={(e) => set('headline', e.target.value)} maxLength={120} />}
            </Field>
            <Field label="Phone" hint="Optional. Only the admin team sees it.">
              {(id) => <Input id={id} type="tel" value={form.phone} onChange={(e) => set('phone', e.target.value)} maxLength={30} />}
            </Field>
            <Field label="Location" hint="Optional.">
              {(id) => <Input id={id} value={form.location} onChange={(e) => set('location', e.target.value)} placeholder="Lagos" maxLength={80} />}
            </Field>
            <Field label="Photo" hint="Optional. Upload one or paste a link.">
              {(id) => (
                <div className="flex items-center gap-2">
                  <Input id={id} value={form.avatarUrl} onChange={(e) => set('avatarUrl', e.target.value)} placeholder="https://…" />
                  <ImageUploadButton kind="avatar" label="Upload" onUploaded={(url) => set('avatarUrl', url)} />
                </div>
              )}
            </Field>
          </div>
          <Field label="Short biography" hint="Optional. Up to 600 characters.">
            {(id) => <Textarea id={id} rows={3} value={form.bio} onChange={(e) => set('bio', e.target.value)} maxLength={600} />}
          </Field>
          {formError && <Alert tone="error">{formError}</Alert>}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" loading={adding}>
              <UserPlus className="w-4 h-4" /> Add editor
            </Button>
            <span className="text-xs text-ink-3">We email them: a new account gets a link to choose a password (valid for 7 days).</span>
          </div>
        </form>
      </Card>

      <section aria-labelledby="editors-list">
        <h3 id="editors-list" className="text-[15px] font-semibold text-ink mb-3">
          The editorial team{editors ? ` (${editors.length})` : ''}
        </h3>
        {!editors ? (
          <Skeleton className="h-24" />
        ) : !editors.length ? (
          <EmptyState title="No editors yet" art={<Newspaper className="w-8 h-8 text-ink-4" />}>
            Add your first editor above. Until then, super admins review every submission.
          </EmptyState>
        ) : (
          <div className="grid md:grid-cols-2 gap-3">
            {editors.map((e) => (
              <Card key={e.id} className="p-4 flex gap-3.5">
                {e.avatarUrl ? (
                  <img src={e.avatarUrl} alt="" className="w-11 h-11 rounded-full object-cover shrink-0" />
                ) : (
                  <Avatar name={e.name} size={44} className="shrink-0" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-ink truncate">{e.name}</span>
                    {e.suspended ? (
                      <Badge tone="red">Suspended</Badge>
                    ) : e.lastSignInAt ? (
                      <Badge tone="green">Active</Badge>
                    ) : (
                      <Badge tone="amber">Invited</Badge>
                    )}
                  </div>
                  {e.headline && <div className="text-[13px] text-ink-2 truncate">{e.headline}</div>}
                  <div className="text-[13px] text-ink-3 truncate">{e.email}</div>
                  <div className="mt-1.5 text-xs text-ink-3">
                    Added {date(e.addedAt)}
                    {e.addedBy ? ` by ${e.addedBy}` : ''} · {e.storiesDecided} {e.storiesDecided === 1 ? 'story' : 'stories'} decided
                    {e.lastSignInAt ? ` · last signed in ${timeAgo(e.lastSignInAt)}` : ' · has not signed in yet'}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button size="sm" variant="secondary" loading={busyId === `resend:${e.id}`} onClick={() => run(`resend:${e.id}`, () => api.admin.resendEditorInvite(e.id), `Sent the welcome email to ${e.email} again.`)}>
                      <Mail className="w-3.5 h-3.5" /> {e.lastSignInAt ? 'Email them again' : 'Resend invite'}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setRemoving(e)}>
                      <UserX className="w-3.5 h-3.5" /> Remove
                    </Button>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      <Modal
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        title="Remove this editor?"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRemoving(null)}>
              Keep
            </Button>
            <Button
              variant="danger"
              loading={busyId === `remove:${removing?.id}`}
              onClick={() => {
                const r = removing!;
                setRemoving(null);
                void run(`remove:${r.id}`, () => api.admin.removeEditor(r.id), `${r.name} is no longer an editor.`);
              }}
            >
              Remove editor access
            </Button>
          </div>
        }
      >
        <p className="text-[14.5px] text-ink-2">
          {removing?.name} will lose access to the editorial desk straight away. Their own account, stories and wallet stay as they are, and we let them know by email.
        </p>
      </Modal>
    </div>
  );
}
