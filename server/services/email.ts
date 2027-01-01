import type { Db } from '../db/index.ts';
import { makeId } from '../http.ts';
import { allows, isOptional, preferencesToken } from '../email/categories.ts';
import { renderEmail, type RenderEnv } from '../email/layout.ts';
import { buildEmail, type EmailTemplate } from '../email/templates.ts';
import { readPrefs } from './notify.ts';
import { getSettings } from './settings.ts';

export type { EmailTemplate } from '../email/templates.ts';

/**
 * Email. Sends through Resend's REST API when RESEND_API_KEY is set; otherwise prints the
 * message to the server log (handy in local development). Every attempt is recorded in email_log.
 *
 * Optional emails (wallet reminders, followed writers, staff alerts…) respect the recipient's
 * email preferences and carry one-click unsubscribe headers; required ones always send.
 */
export interface EmailService {
  readonly configured: boolean;
  send(to: string, message: EmailTemplate, opts?: SendOptions): Promise<void>;
  /** Many recipients at once (Resend's batch endpoint). Optional so simple fakes can skip it. */
  sendBatch?(items: Array<{ to: string; message: EmailTemplate }>): Promise<void>;
}

export interface SendOptions {
  /** A test send from the admin gallery: "[Test]" in the subject, no preference check. */
  test?: boolean;
}

interface Recipient {
  id: string;
  status: string;
  notification_prefs: unknown;
}

interface Prepared {
  to: string;
  template: string;
  subject: string;
  payload: Record<string, unknown>;
}

export function createEmailService(
  db: Db,
  opts: { apiKey: string | null; from: string; replyTo?: string | null; appUrl?: string; secret?: string },
  fetchImpl: typeof fetch = fetch
): EmailService {
  const appUrl = (opts.appUrl ?? 'https://www.mmsplus.online').replace(/\/$/, '');
  const secret = opts.secret ?? 'mmsplus-dev-email-secret';

  async function log(p: { to: string; template: string; subject: string }, status: 'sent' | 'logged' | 'failed' | 'skipped', providerId: string | null, error: string | null) {
    try {
      await db.query(
        `INSERT INTO email_log (id, to_email, template, subject, status, provider_message_id, error) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [makeId('eml'), p.to, p.template, p.subject.slice(0, 300), status, providerId, error?.slice(0, 500) ?? null]
      );
    } catch (err) {
      console.error('[email] could not write email_log:', err instanceof Error ? err.message : err);
    }
  }

  /** Headlines have no length limit, so a subject that quotes one is shortened at a word for the inbox. */
  function clipSubject(subject: string): string {
    const flat = subject.replace(/\s+/g, ' ').trim();
    if (flat.length <= 150) return flat;
    const cut = flat.slice(0, 149);
    return `${cut.slice(0, cut.lastIndexOf(' ') > 100 ? cut.lastIndexOf(' ') : 149).replace(/[\s,;:.-]+$/, '')}…`;
  }

  /** Renders one message for one recipient, or returns null when their preferences say no. */
  async function prepare(to: string, message: EmailTemplate, sendOpts: SendOptions = {}): Promise<Prepared | null> {
    const spec = buildEmail(message);
    const user = await db.one<Recipient>('SELECT id, status, notification_prefs FROM users WHERE email = $1', [to.toLowerCase()]);
    if (!sendOpts.test && user) {
      const closing = message.template === 'privacy_request' || message.template === 'account_status';
      if (user.status === 'deleted' && !closing) return null;
      if (!allows(readPrefs(user.notification_prefs), spec.category)) {
        await log({ to, template: message.template, subject: spec.subject }, 'skipped', null, `Recipient switched off ${spec.category} emails`);
        return null;
      }
    }
    const settings = await getSettings(db);
    const token = user ? preferencesToken(secret, user.id, spec.category) : null;
    const env: RenderEnv = {
      appUrl,
      social: settings.socialLinks,
      address: settings.emailFooterAddress,
      preferencesUrl: token ? `${appUrl}/email/preferences?t=${encodeURIComponent(token)}` : null,
      unsubscribeUrl: token ? `${appUrl}/email/preferences?t=${encodeURIComponent(token)}&unsubscribe=1` : null,
    };
    const rendered = renderEmail(spec, env);
    const subject = clipSubject(sendOpts.test ? `[Test] ${rendered.subject}` : rendered.subject);
    const headers: Record<string, string> = {};
    if (token && isOptional(spec.category)) {
      // RFC 8058 one-click unsubscribe: Gmail and Apple Mail show their own Unsubscribe button.
      headers['List-Unsubscribe'] = `<${appUrl}/api/email/one-click?t=${encodeURIComponent(token)}>`;
      headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
    }
    return {
      to,
      template: message.template,
      subject,
      payload: {
        from: opts.from,
        to: [to],
        subject,
        html: rendered.html,
        text: rendered.text,
        ...(opts.replyTo ? { reply_to: opts.replyTo } : {}),
        ...(Object.keys(headers).length ? { headers } : {}),
        tags: [{ name: 'template', value: message.template }],
      },
    };
  }

  /** POSTs to Resend, waiting and retrying when it rate-limits us. */
  async function post(path: string, body: unknown): Promise<{ ok: boolean; json: Record<string, unknown>; status: number }> {
    for (let attempt = 0; ; attempt++) {
      const res = await fetchImpl(`https://api.resend.com${path}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${opts.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
      const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (res.status === 429 && attempt < 3) {
        const wait = Math.min(Number(res.headers.get('retry-after') ?? 1) * 1000 || 1000, 3000);
        await new Promise((r) => setTimeout(r, wait));
        continue;
      }
      return { ok: res.ok, json, status: res.status };
    }
  }

  async function deliver(p: Prepared): Promise<void> {
    if (!opts.apiKey) {
      console.log(`[email] (not sent: RESEND_API_KEY unset) to=${p.to} subject="${p.subject}"\n${String(p.payload.text)}\n`);
      await log(p, 'logged', null, null);
      return;
    }
    try {
      const r = await post('/emails', p.payload);
      if (r.ok) await log(p, 'sent', (r.json.id as string) ?? null, null);
      else {
        const error = (r.json.message as string) ?? `HTTP ${r.status}`;
        console.error(`[email] failed to send "${p.subject}" to ${p.to}: ${error}`);
        await log(p, 'failed', null, error);
      }
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      console.error(`[email] failed to send "${p.subject}" to ${p.to}: ${error}`);
      await log(p, 'failed', null, error);
    }
  }

  return {
    configured: Boolean(opts.apiKey),
    async send(to, message, sendOpts) {
      try {
        const p = await prepare(to, message, sendOpts);
        if (p) await deliver(p);
      } catch (err) {
        // An email problem must never break the action that triggered it.
        console.error(`[email] could not prepare "${message.template}" for ${to}:`, err instanceof Error ? err.message : err);
      }
    },
    async sendBatch(items) {
      const prepared: Prepared[] = [];
      for (const i of items) {
        try {
          const p = await prepare(i.to, i.message);
          if (p) prepared.push(p);
        } catch (err) {
          console.error(`[email] could not prepare "${i.message.template}" for ${i.to}:`, err instanceof Error ? err.message : err);
        }
      }
      if (!opts.apiKey) {
        for (const p of prepared) await deliver(p);
        return;
      }
      for (let n = 0; n < prepared.length; n += 100) {
        const chunk = prepared.slice(n, n + 100);
        try {
          // The batch endpoint does not take tags.
          const r = await post('/emails/batch', chunk.map(({ payload: { tags: _tags, ...rest } }) => rest));
          const ids = Array.isArray(r.json.data) ? (r.json.data as Array<{ id?: string }>) : [];
          for (const [k, p] of chunk.entries()) {
            if (r.ok) await log(p, 'sent', ids[k]?.id ?? null, null);
            else await log(p, 'failed', null, (r.json.message as string) ?? `HTTP ${r.status}`);
          }
        } catch (err) {
          for (const p of chunk) await log(p, 'failed', null, err instanceof Error ? err.message : String(err));
        }
      }
    },
  };
}

/** Renders a message the way a recipient would see it, for the admin gallery. Links point at the real site. */
export async function renderPreview(db: Db, appUrl: string, message: EmailTemplate) {
  const settings = await getSettings(db);
  const base = appUrl.replace(/\/$/, '');
  return renderEmail(buildEmail(message), {
    appUrl: base,
    social: settings.socialLinks,
    address: settings.emailFooterAddress,
    preferencesUrl: `${base}/account#email`,
    unsubscribeUrl: `${base}/account#email`,
  });
}
