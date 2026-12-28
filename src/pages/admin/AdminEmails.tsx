import { useCallback, useEffect, useMemo, useState } from 'react';
import { Monitor, Send, Smartphone } from 'lucide-react';
import { Alert, Badge, Button, Card, errorMessage, Skeleton, Table } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { timeAgo } from '../../lib/format.ts';
import type { AdminEmailsData, EmailLogRow } from '../../types/mms.ts';

const STATUS_TONE: Record<EmailLogRow['status'], 'green' | 'amber' | 'red' | 'neutral'> = {
  sent: 'green',
  logged: 'amber',
  failed: 'red',
  skipped: 'neutral',
};

const STATUS_LABEL: Record<EmailLogRow['status'], string> = {
  sent: 'Sent',
  logged: 'Logged only',
  failed: 'Failed',
  skipped: 'Unsubscribed',
};

/** Every email the platform sends, rendered with sample content, plus the delivery log. */
export function EmailsTab() {
  const [data, setData] = useState<AdminEmailsData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ subject: string; html: string } | null>(null);
  const [width, setWidth] = useState<'desktop' | 'mobile'>('desktop');
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  const load = useCallback(() => {
    api.admin
      .emails()
      .then((d) => {
        setData(d);
        setSelected((s) => s ?? d.templates[0]?.id ?? null);
      })
      .catch((err) => setError(errorMessage(err)));
  }, []);
  useEffect(load, [load]);

  useEffect(() => {
    if (!selected) return;
    setPreview(null);
    setResult(null);
    api.admin
      .emailPreview(selected)
      .then((p) => setPreview(p))
      .catch((err) => setError(errorMessage(err)));
  }, [selected]);

  const groups = useMemo(() => {
    const map = new Map<string, AdminEmailsData['templates']>();
    for (const t of data?.templates ?? []) map.set(t.audience, [...(map.get(t.audience) ?? []), t]);
    return [...map.entries()];
  }, [data]);
  const current = data?.templates.find((t) => t.id === selected);

  const sendTest = async () => {
    if (!selected) return;
    setSending(true);
    setResult(null);
    try {
      const r = await api.admin.sendTestEmail(selected);
      setResult(r);
      load();
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) });
    } finally {
      setSending(false);
    }
  };

  if (error && !data) return <Alert tone="error">{error}</Alert>;
  if (!data) return <Skeleton className="h-96" />;

  return (
    <div className="space-y-6">
      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-sans text-[15px] font-semibold text-ink">Email delivery</h2>
              {data.configured ? (
                <Badge tone="green" dot>
                  Sending through Resend
                </Badge>
              ) : (
                <Badge tone="amber" dot>
                  Not set up
                </Badge>
              )}
            </div>
            <p className="mt-1 text-[13px] text-ink-3 max-w-2xl">
              {data.configured
                ? 'Emails go out from the address below. If they land in spam or Resend refuses them, check that the sending domain is verified in Resend.'
                : 'RESEND_API_KEY is not set on this server, so emails are written to the server log instead of being sent.'}
            </p>
          </div>
          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-2 text-[13px]">
            {(['sent', 'failed', 'skipped', 'logged'] as const).map((s) => (
              <div key={s}>
                <dt className="text-ink-3">{STATUS_LABEL[s]} (24h)</dt>
                <dd className="font-mono text-[15px] text-ink">{data.last24h[s] ?? 0}</dd>
              </div>
            ))}
          </dl>
        </div>
        <dl className="mt-4 grid sm:grid-cols-2 gap-3 text-[13px]">
          <div className="rounded-lg bg-surface-2/60 px-3 py-2">
            <dt className="text-ink-3">From</dt>
            <dd className="font-mono text-ink break-all">{data.from}</dd>
          </div>
          <div className="rounded-lg bg-surface-2/60 px-3 py-2">
            <dt className="text-ink-3">Replies go to</dt>
            <dd className="font-mono text-ink break-all">{data.replyTo ?? 'The From address (set EMAIL_REPLY_TO to change)'}</dd>
          </div>
        </dl>
      </Card>

      <div className="grid xl:grid-cols-[300px_minmax(0,1fr)] gap-6">
        <Card className="p-2 xl:max-h-[calc(100vh-8rem)] xl:overflow-y-auto xl:sticky xl:top-24 self-start">
          {groups.map(([audience, items]) => (
            <div key={audience} className="py-2">
              <div className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-3">{audience}</div>
              <ul>
                {items.map((t) => (
                  <li key={t.id}>
                    <button
                      type="button"
                      onClick={() => setSelected(t.id)}
                      aria-current={t.id === selected ? 'true' : undefined}
                      className={`w-full text-left rounded-md px-3 py-2 text-[13.5px] transition-colors cursor-pointer ${
                        t.id === selected ? 'bg-brass-soft text-ink font-medium' : 'text-ink-2 hover:bg-surface-2 hover:text-ink'
                      }`}
                    >
                      {t.label}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </Card>

        <div className="space-y-4 min-w-0">
          {current && (
            <Card className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-sans text-[15px] font-semibold text-ink">{current.label}</h3>
                    <Badge tone={current.optional ? 'blue' : 'gold'}>{current.optional ? `Optional · ${current.category}` : `Always sent · ${current.category}`}</Badge>
                  </div>
                  <p className="mt-1 text-[13px] text-ink-3">{current.when}</p>
                  <p className="mt-2 text-[13px] text-ink-2">
                    <span className="text-ink-3">Subject: </span>
                    {preview?.subject ?? current.subject}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <div className="inline-flex rounded-md border border-line-2 p-0.5" role="group" aria-label="Preview width">
                    <button
                      type="button"
                      onClick={() => setWidth('desktop')}
                      aria-pressed={width === 'desktop'}
                      className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-[12.5px] cursor-pointer ${width === 'desktop' ? 'bg-surface-2 text-ink' : 'text-ink-3'}`}
                    >
                      <Monitor className="w-3.5 h-3.5" aria-hidden="true" />
                      Desktop
                    </button>
                    <button
                      type="button"
                      onClick={() => setWidth('mobile')}
                      aria-pressed={width === 'mobile'}
                      className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-[12.5px] cursor-pointer ${width === 'mobile' ? 'bg-surface-2 text-ink' : 'text-ink-3'}`}
                    >
                      <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
                      Mobile
                    </button>
                  </div>
                  <Button size="sm" className="gap-1.5" loading={sending} onClick={sendTest}>
                    <Send className="w-3.5 h-3.5" aria-hidden="true" />
                    Send me a test
                  </Button>
                </div>
              </div>
              {result && (
                <Alert tone={result.ok ? 'success' : 'error'} className="mt-4">
                  {result.message}
                </Alert>
              )}
            </Card>
          )}

          <div className="rounded-xl border border-line bg-[#F4F1EA] p-3 sm:p-5 overflow-hidden">
            {preview ? (
              <iframe
                key={`${selected}-${width}`}
                title={`Preview of ${current?.label ?? 'email'}`}
                srcDoc={preview.html}
                // Scripts stay off; same-origin only lets the page measure the email to size the frame.
                sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
                className={`block mx-auto bg-white rounded-lg border-0 transition-[width] ${width === 'mobile' ? 'w-[390px] max-w-full' : 'w-full'}`}
                style={{ height: 900 }}
                onLoad={(e) => {
                  const doc = e.currentTarget.contentDocument;
                  if (doc) e.currentTarget.style.height = `${Math.max(600, doc.documentElement.scrollHeight + 8)}px`;
                }}
              />
            ) : (
              <Skeleton className="h-[700px]" />
            )}
          </div>
          <p className="text-[12.5px] text-ink-3">
            The preview uses sample names and amounts. Test sends go to your own address with “[Test]” in the subject and skip email preferences.
          </p>
        </div>
      </div>

      <Card className="p-5">
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-sans text-[15px] font-semibold text-ink">Recent emails</h2>
          <Button size="sm" variant="ghost" onClick={load}>
            Refresh
          </Button>
        </div>
        {data.log.length === 0 ? (
          <p className="text-sm text-ink-3">No emails yet.</p>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>When</th>
                <th>To</th>
                <th>Subject</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {data.log.map((l) => (
                <tr key={l.id}>
                  <td className="whitespace-nowrap text-ink-3">{timeAgo(l.createdAt)}</td>
                  <td className="font-mono text-[12.5px]">{l.to}</td>
                  <td>
                    <div className="text-ink">{l.subject}</div>
                    <div className="text-[12px] text-ink-3 font-mono">{l.template}</div>
                    {l.error && <div className="mt-1 text-[12px] text-negative">{l.error}</div>}
                  </td>
                  <td>
                    <Badge tone={STATUS_TONE[l.status]} dot>
                      {STATUS_LABEL[l.status]}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
