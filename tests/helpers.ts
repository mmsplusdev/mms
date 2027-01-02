import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { createApp } from '../server/app.ts';
import { createContext } from '../server/bootstrap.ts';
import { loadConfig } from '../server/config.ts';
import type { AppContext, DrawImageRequest } from '../server/context.ts';
import { createPgliteDb, type Db } from '../server/db/index.ts';
import { migrate } from '../server/db/migrations.ts';
import { seedDemoData } from '../server/seed/demo.ts';
import type { EmailService, EmailTemplate } from '../server/services/email.ts';
import { createPaystackClient } from '../server/services/paystack.ts';

export const TEST_ORIGIN = 'http://mms.test';
export const PAYSTACK_TEST_KEY = 'sk_test_fake_key_for_unit_tests';
export const DEMO_PASSWORD = 'Demo-Password-123';

type GatewayStatus = 'success' | 'failed' | 'abandoned' | 'pending' | 'ongoing';

/** A stand-in for api.paystack.co that records calls and answers from in-memory state. */
export function createFakePaystack() {
  const initialized = new Map<string, { amount: number; email: string }>();
  /** What /transaction/verify returns per reference; set by tests. */
  const outcomes = new Map<string, { status: GatewayStatus; amount?: number; currency?: string }>();
  const calls: Array<{ method: string; path: string; body: unknown }> = [];
  let transferStatus: 'pending' | 'success' | 'otp' = 'pending';
  let failTransfers = false;

  const reply = (data: unknown, ok = true, status = 200) =>
    new Response(JSON.stringify(ok ? { status: true, message: 'ok', data } : { status: false, message: String(data) }), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });

  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path: url.pathname + url.search, body });

    if (url.pathname === '/transaction/initialize') {
      initialized.set(body.reference, { amount: body.amount, email: body.email });
      return reply({ authorization_url: `https://checkout.paystack.test/${body.reference}`, reference: body.reference, access_code: 'x' });
    }
    if (url.pathname.startsWith('/transaction/verify/')) {
      const ref = decodeURIComponent(url.pathname.split('/').pop()!);
      const init = initialized.get(ref);
      if (!init) return reply('Transaction reference not found', false, 400);
      const o = outcomes.get(ref) ?? { status: 'pending' as const };
      return reply({
        id: 1000 + calls.length,
        status: o.status,
        reference: ref,
        amount: o.amount ?? init.amount,
        currency: o.currency ?? 'NGN',
        channel: 'card',
        gateway_response: o.status === 'success' ? 'Approved' : o.status === 'failed' ? 'Declined' : null,
        paid_at: o.status === 'success' ? new Date().toISOString() : null,
      });
    }
    if (url.pathname === '/bank') {
      return reply([
        { name: 'Guaranty Trust Bank', code: '058', active: true },
        { name: 'Access Bank', code: '044', active: true },
        { name: 'Old Bank', code: '999', active: false },
      ]);
    }
    if (url.pathname === '/bank/resolve') {
      const acct = url.searchParams.get('account_number');
      if (acct === '0000000000') return reply('Could not resolve account name', false, 422);
      return reply({ account_name: 'CHIDI OKAFOR', account_number: acct });
    }
    if (url.pathname === '/transferrecipient') return reply({ recipient_code: `RCP_${body.account_number}` });
    if (url.pathname === '/transfer') {
      if (failTransfers) return reply('Insufficient balance', false, 400);
      return reply({ transfer_code: `TRF_${body.reference}`, reference: body.reference, status: transferStatus, amount: body.amount });
    }
    return reply(`Unhandled fake Paystack path ${url.pathname}`, false, 404);
  }) as typeof fetch;

  return {
    fetch: fetchImpl,
    calls,
    outcomes,
    setTransferStatus: (s: typeof transferStatus) => (transferStatus = s),
    setFailTransfers: (v: boolean) => (failTransfers = v),
    /** Signs a webhook body the way Paystack does. */
    sign: (raw: string) => crypto.createHmac('sha512', PAYSTACK_TEST_KEY).update(raw).digest('hex'),
  };
}

export type FakePaystack = ReturnType<typeof createFakePaystack>;

/**
 * Stand-ins for Meta's Muse Image model and the public Blob store: a tiny JPEG for every
 * drawing (or the error set in `failWith`), and saved files kept in memory.
 */
export function createFakeImages() {
  const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
  const fake = {
    calls: [] as DrawImageRequest[],
    saved: new Map<string, { contentType: string; size: number }>(),
    failWith: null as Error | null,
    reply: jpeg as Uint8Array,
    draw: async (r: DrawImageRequest) => {
      fake.calls.push(r);
      if (fake.failWith) throw fake.failWith;
      return { data: fake.reply, mediaType: 'image/jpeg' };
    },
    save: async (pathname: string, data: Uint8Array, contentType: string) => {
      fake.saved.set(pathname, { contentType, size: data.byteLength });
      return `https://blob.test/${pathname}`;
    },
  };
  return fake;
}

/** Replies the fake AI sends, by the schema name the server asks for. */
export const FAKE_AI_REPLIES: Record<string, unknown> = {
  editor_review: {
    score: 72,
    verdict: 'minor_changes',
    overview: 'A clear, well-sourced story that needs a tighter opening.',
    strengths: ['Strong sourcing'],
    improvements: [{ area: 'structure', issue: 'The news is in the third paragraph.', suggestion: 'Lead with the tariff change.' }],
    lineEdits: [{ original: 'Port charges rose.', suggestion: 'Port charges rose by 12 per cent.', reason: 'Be specific.' }],
    headlines: ['Lagos port charges rise ahead of the new tariff'],
    summary: 'The story explains the new port tariff and what it means for importers.',
    factChecks: ['Confirm the 12 per cent figure with the NPA.'],
  },
  editorial_assessment: {
    score: 80,
    recommendation: 'approve',
    summary: 'Publishable after a light edit.',
    strengths: ['Original reporting'],
    concerns: ['One figure is unsourced'],
    policyFlags: [],
    factChecks: ['Tariff figure'],
  },
  connection_test: { ok: true, reply: 'Hello MMS PLUS editors today' },
  editor_assist: {
    options: ['"Lagos port charges rise ahead of the new tariff"', 'Headline: Importers brace for higher Apapa charges', 'What the new port tariff means for importers', 'A fourth that is dropped'],
    note: 'Check the tariff date.',
  },
  ad_copy: {
    options: [
      { headline: 'Headline: "Clear your cargo at Apapa in 48 hours"', body: 'We handle the customs paperwork so your goods leave the port sooner.', ctaLabel: 'Get a quote.' },
      {
        headline: 'Shipping lines, importers and freight forwarders across Lagos rely on our customs team to clear containers quickly and keep demurrage down',
        body: 'Talk to our Apapa desk.',
        ctaLabel: 'Request a call back from our team today',
      },
      { headline: 'Customs clearing without the wait', body: 'One team from arrival to release.', ctaLabel: '' },
      { headline: 'A fourth that is dropped', body: 'Dropped.', ctaLabel: 'Dropped' },
    ],
    note: 'Add a price or a turnaround you can promise.',
  },
  business_blurb: {
    options: ['"We clear goods through Apapa and Tin Can ports for importers across Lagos."', 'Harbourline clears goods for importers in Lagos.', 'A third that is dropped.'],
    note: '',
  },
};

/** A stand-in for an OpenAI-compatible AI service (Meta Muse and the others). */
export function createFakeAi() {
  const calls: Array<{ url: string; auth: string | null; body: any }> = [];
  let status = 200;
  /** Replies to use, in order, for the next chat calls before the normal ones resume. */
  const scripted: Array<{ status?: number; json: unknown }> = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const headers = new Headers(init?.headers);
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url, auth: headers.get('authorization') ?? headers.get('x-api-key'), body });
    if (status !== 200) return new Response(JSON.stringify({ error: { message: 'Invalid API key' } }), { status });
    if (url.endsWith('/models')) return Response.json({ data: [{ id: 'muse-spark-1.3' }, { id: 'muse-ember-1.1' }] });
    const next = scripted.shift();
    if (next) return Response.json(next.json, { status: next.status ?? 200 });
    const name: string = body?.response_format?.json_schema?.name ?? 'connection_test';
    return Response.json({
      choices: [{ message: { content: JSON.stringify(FAKE_AI_REPLIES[name] ?? {}) }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 100, completion_tokens: 50 },
    });
  }) as typeof fetch;
  return {
    fetch: fetchImpl,
    calls,
    /** Makes every call fail with this HTTP status; 200 restores normal replies. */
    failWith: (s: number) => (status = s),
    /** Queues replies for the next chat calls, e.g. a cut-off answer or a 400. */
    script: (...replies: Array<{ status?: number; json: unknown }>) => void scripted.push(...replies),
    /** A reply that stopped at the token limit before any visible text. */
    cutOff: { json: { choices: [{ message: { content: '' }, finish_reason: 'length' }], usage: { prompt_tokens: 900, completion_tokens: 16000 } } },
  };
}

export function createFakeEmail() {
  const sent: Array<EmailTemplate & { to: string }> = [];
  const service: EmailService = {
    configured: true,
    async send(to, message) {
      sent.push({ to, ...message });
    },
  };
  const last = <T extends EmailTemplate['template']>(template: T) =>
    [...sent].reverse().find((m) => m.template === template) as (Extract<EmailTemplate, { template: T }> & { to: string }) | undefined;
  return { service, sent, last };
}

/** Minimal cookie-keeping HTTP client for one browser session. */
export class TestClient {
  cookie: string | null = null;
  constructor(private baseUrl: string) {}

  async request(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: {
        Origin: TEST_ORIGIN,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(this.cookie ? { Cookie: this.cookie } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      redirect: 'manual',
    });
    const setCookie = res.headers.getSetCookie();
    for (const c of setCookie) {
      const [pair] = c.split(';');
      const [name, value] = pair.split('=');
      if (name === 'mms_session') this.cookie = value ? `${name}=${value}` : null;
    }
    const text = await res.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: res.status, json, text, headers: res.headers };
  }

  get(path: string) {
    return this.request('GET', path);
  }
  post(path: string, body: unknown = {}) {
    return this.request('POST', path, body);
  }
  put(path: string, body: unknown = {}) {
    return this.request('PUT', path, body);
  }
  patch(path: string, body: unknown = {}) {
    return this.request('PATCH', path, body);
  }
  delete(path: string) {
    return this.request('DELETE', path);
  }

  async login(email: string, password = DEMO_PASSWORD) {
    const res = await this.post('/api/auth/login', { email, password });
    if (res.status !== 200) throw new Error(`Login failed for ${email}: ${res.status} ${res.text}`);
    return res;
  }
}

export interface TestServer {
  baseUrl: string;
  ctx: AppContext;
  db: Db;
  paystack: FakePaystack;
  ai: ReturnType<typeof createFakeAi>;
  images: ReturnType<typeof createFakeImages>;
  email: ReturnType<typeof createFakeEmail>;
  /** Waits for work the server started in the background (emails, AI assessments). */
  settle(): Promise<void>;
  /** Moves the server clock; null returns to real time. */
  setNow(date: Date | null): void;
  client(): TestClient;
  close(): Promise<void>;
}

export async function startTestServer(
  opts: { seed?: boolean; env?: Record<string, string>; paystack?: boolean } = {}
): Promise<TestServer> {
  const db = await createPgliteDb();
  await migrate(db);
  if (opts.seed !== false) await seedDemoData(db, { password: DEMO_PASSWORD });

  const config = loadConfig({ NODE_ENV: 'test', APP_URL: TEST_ORIGIN, CRON_SECRET: 'cron-test-secret', ...opts.env });
  const paystack = createFakePaystack();
  const email = createFakeEmail();
  const ai = createFakeAi();
  const images = createFakeImages();
  const pending = new Set<Promise<unknown>>();
  let fixedNow: Date | null = null;
  const ctx = createContext(config, db, {
    paystack: createPaystackClient(opts.paystack === false ? null : PAYSTACK_TEST_KEY, paystack.fetch),
    email: email.service,
    now: () => fixedNow ?? new Date(),
    aiFetch: ai.fetch,
    drawImage: images.draw,
    savePublicFile: images.save,
    background: (task) => {
      const p = task.catch((err) => console.error('[background] task failed', err)).finally(() => pending.delete(p));
      pending.add(p);
    },
  });
  const app = createApp(ctx, { loadTemplate: async () => '<html><head><title>x</title></head><body></body></html>' });
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    baseUrl,
    ctx,
    db,
    paystack,
    ai,
    images,
    email,
    async settle() {
      while (pending.size) await Promise.all([...pending]);
    },
    setNow: (d) => (fixedNow = d),
    client: () => new TestClient(baseUrl),
    async close() {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await db.close();
    },
  };
}

/** A Lagos-time Thursday / Wednesday at noon, for payout rules. */
export const THURSDAY = new Date('2027-01-07T11:00:00.000Z');
export const WEDNESDAY = new Date('2027-01-06T11:00:00.000Z');
