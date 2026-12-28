import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { BellOff, CheckCircle2, Loader2, MailWarning, Undo2 } from 'lucide-react';
import { CenteredShell } from '../components/CenteredShell.tsx';
import { EmailCategoryList } from '../components/EmailPreferences.tsx';
import { Alert, Button, buttonClass, Card, errorMessage } from '../components/ui.tsx';
import { api, type EmailPreferencesChange } from '../lib/api.ts';
import { useDocumentTitle } from '../lib/useDocumentTitle.ts';
import type { EmailPreferencesView } from '../types/mms.ts';

/**
 * Reached from the Unsubscribe and Email preferences links in our emails. The signed link stands
 * in for a session, so nobody has to sign in to stop an email. Opening the page changes nothing:
 * link scanners open links too, so unsubscribing takes a click on the button.
 */
export function EmailPreferencesPage() {
  useDocumentTitle('Email preferences');
  const [params] = useSearchParams();
  const token = params.get('t') ?? '';
  const asked = params.get('unsubscribe') === '1';
  const [view, setView] = useState<EmailPreferencesView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<'unsubscribed' | 'paused' | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!token) {
      setError('This link is missing its code. Open the latest email from us, or sign in to change your email settings.');
      return;
    }
    api
      .emailPreferences(token)
      .then((r) => setView(r.view))
      .catch((err) => setError(errorMessage(err)));
  }, [token]);

  const save = async (change: EmailPreferencesChange) => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.saveEmailPreferences(token, change);
      setView(r.view);
      setSaved(true);
      return true;
    } catch (err) {
      setError(errorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const unsubscribe = async () => {
    if (!view) return;
    if (await save(view.category ? { unsubscribe: true } : { pauseAll: true })) setDone(view.category ? 'unsubscribed' : 'paused');
  };
  const undo = async () => {
    if (!view) return;
    if (await save(view.category ? { set: { [view.category]: true } } : { pauseAll: false })) {
      setDone(null);
    }
  };

  if (!view) {
    return (
      <CenteredShell>
        <div className="text-center" role="status">
          {error ? (
            <>
              <span className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-caution-soft text-caution">
                <MailWarning className="w-7 h-7" aria-hidden="true" />
              </span>
              <h1 className="mt-5 text-[26px] font-medium text-ink">We couldn't open your email settings</h1>
              <Alert tone="error" className="mt-5 text-left">
                {error}
              </Alert>
              <Link to="/account#email" className={buttonClass('secondary', 'md', 'mt-6')}>
                Sign in to manage email
              </Link>
            </>
          ) : (
            <>
              <Loader2 className="w-8 h-8 mx-auto text-ink-3 animate-spin" aria-hidden="true" />
              <p className="mt-4 text-sm text-ink-3">Opening your email settings…</p>
            </>
          )}
        </div>
      </CenteredShell>
    );
  }

  const label = view.category ? view.categoryLabel : 'optional emails';
  const offered = asked && !done && (view.category ? view.categories.find((c) => c.id === view.category)?.enabled && !view.paused : !view.paused);

  return (
    <CenteredShell width="max-w-[560px]" plain>
      <div className="space-y-5 animate-fade-up">
        {offered && (
          <Card className="p-7 sm:p-8 text-center shadow-[0_30px_70px_-40px_rgb(11_25_51/0.45)]">
            <span className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-brass-soft text-brass-ink">
              <BellOff className="w-7 h-7" aria-hidden="true" />
            </span>
            <h1 className="mt-5 text-[26px] leading-tight font-medium text-ink">Unsubscribe from {label}?</h1>
            <p className="mt-2 text-[15px] leading-relaxed text-ink-2">
              {view.category
                ? `We'll stop sending ${label?.toLowerCase()} to ${view.email}. Receipts and security emails still arrive.`
                : `We'll pause every optional email to ${view.email}. Receipts, security and account emails still arrive.`}
            </p>
            <div className="mt-6 flex flex-col sm:flex-row gap-2 justify-center">
              <Button variant="primary" size="lg" loading={busy} onClick={unsubscribe}>
                Unsubscribe
              </Button>
              <a href="#choices" className={buttonClass('secondary', 'lg')}>
                Choose what to keep
              </a>
            </div>
          </Card>
        )}

        {done && (
          <Card className="p-7 sm:p-8 text-center shadow-[0_30px_70px_-40px_rgb(11_25_51/0.45)]">
            <span className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-positive-soft text-positive">
              <CheckCircle2 className="w-7 h-7" aria-hidden="true" />
            </span>
            <h1 className="mt-5 text-[26px] leading-tight font-medium text-ink">{done === 'unsubscribed' ? "You're unsubscribed" : 'Optional emails paused'}</h1>
            <p className="mt-2 text-[15px] leading-relaxed text-ink-2">
              {done === 'unsubscribed' ? `No more ${label?.toLowerCase()} to ${view.email}.` : `Only receipts, security and account emails will reach ${view.email}.`} Changed your mind?
            </p>
            <Button variant="secondary" className="mt-5 gap-2" loading={busy} onClick={undo}>
              <Undo2 className="w-4 h-4" aria-hidden="true" />
              Undo
            </Button>
          </Card>
        )}

        <Card id="choices" className="scroll-mt-24 p-6 sm:p-8 shadow-[0_30px_70px_-40px_rgb(11_25_51/0.35)]">
          <div className="mb-6">
            <h2 className="text-[22px] font-medium text-ink">{offered || done ? 'Your email choices' : `Email preferences for ${view.name}`}</h2>
            <p className="mt-1 text-[14px] text-ink-3">
              Sent to <span className="font-medium text-ink-2">{view.email}</span>. Changes save straight away.
            </p>
          </div>
          <EmailCategoryList
            view={view}
            busy={busy}
            onToggle={(id, on) => save({ set: { [id]: on } })}
            onPauseAll={(paused) => save({ pauseAll: paused })}
          />
          {saved && !done && (
            <p className="mt-5 text-[13px] text-positive flex items-center gap-1.5" role="status">
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              Saved.
            </p>
          )}
          {error && (
            <Alert tone="error" className="mt-5">
              {error}
            </Alert>
          )}
        </Card>

        <p className="text-center text-[13px] text-ink-3">
          <Link to="/" className="font-medium text-ink-2 hover:text-ink">
            Back to MMS PLUS
          </Link>
          <span className="mx-2" aria-hidden="true">
            ·
          </span>
          <Link to="/privacy" className="hover:text-ink">
            Privacy notice
          </Link>
        </p>
      </div>
    </CenteredShell>
  );
}
