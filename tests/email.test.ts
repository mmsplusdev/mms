import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { EMAIL_CATEGORIES, preferencesToken, readPreferencesToken } from '../server/email/categories.ts';
import { renderEmail } from '../server/email/layout.ts';
import { EMAIL_CATALOG } from '../server/email/samples.ts';
import { buildEmail } from '../server/email/templates.ts';
import { createEmailService } from '../server/services/email.ts';
import { startTestServer, TEST_ORIGIN, type TestClient, type TestServer } from './helpers.ts';

/** Email: every template renders, preferences are honoured, and unsubscribe links work without signing in. */

let srv: TestServer;
const READER_ID = 'usr-reader-active';
const READER_EMAIL = 'reader@mmsplus.ng';

before(async () => {
  srv = await startTestServer();
});
after(async () => {
  await srv.close();
});

const sessions = new Map<string, TestClient>();
async function as(email: string) {
  let c = sessions.get(email);
  if (!c) {
    c = srv.client();
    await c.login(email);
    sessions.set(email, c);
  }
  return c;
}

/** A stand-in for api.resend.com that records what we send. */
function fakeResend() {
  const calls: Array<{ path: string; body: any }> = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const body = JSON.parse(String(init?.body ?? '{}'));
    calls.push({ path: url.pathname, body });
    const data = url.pathname === '/emails/batch' ? { data: body.map((_: unknown, i: number) => ({ id: `re_${calls.length}_${i}` })) } : { id: `re_${calls.length}` };
    return new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
  return { calls, fetch: fetchImpl };
}

describe('email templates', () => {
  const env = {
    appUrl: 'https://www.mmsplus.online',
    social: { x: 'https://x.com/mmsplus', linkedin: 'https://www.linkedin.com/company/mmsplus' },
    address: 'Lagos, Nigeria',
    preferencesUrl: 'https://www.mmsplus.online/email/preferences?t=abc',
    unsubscribeUrl: 'https://www.mmsplus.online/email/preferences?t=abc&unsubscribe=1',
  };

  test('every email in the catalog renders cleanly, with the logo, footer and unsubscribe link', () => {
    assert.ok(EMAIL_CATALOG.length >= 40);
    for (const entry of EMAIL_CATALOG) {
      const spec = buildEmail(entry.sample);
      const r = renderEmail(spec, env);
      const where = `${entry.id}: `;
      assert.ok(r.subject.length > 5 && r.subject.length <= 120, `${where}subject length ${r.subject.length}`);
      assert.ok(spec.preheader.length > 5, `${where}preheader`);
      for (const bad of ['undefined', 'NaN', '[object Object]', 'null', '**']) {
        assert.ok(!r.html.includes(bad), `${where}html contains ${bad}`);
        assert.ok(!r.text.includes(bad), `${where}text contains ${bad}`);
      }
      assert.ok(r.html.includes('https://www.mmsplus.online/email/logo.png'), `${where}logo`);
      assert.ok(r.html.includes('/email/social/x.png') && r.html.includes('/email/social/linkedin.png'), `${where}social icons`);
      // Facebook is not configured, so only a share button (never a footer icon) may use its glyph.
      if (!spec.blocks.some((b) => b.type === 'share')) assert.ok(!r.html.includes('/email/social/facebook.png'), `${where}unconfigured network shown`);
      assert.ok(r.html.includes('unsubscribe=1'), `${where}unsubscribe link`);
      assert.ok(r.text.includes('unsubscribe=1'), `${where}unsubscribe link in text`);
      assert.ok(r.html.includes(EMAIL_CATEGORIES[spec.category].reason.replace(/'/g, '&#39;')) || r.html.includes(EMAIL_CATEGORIES[spec.category].reason), `${where}reason line`);
      assert.match(r.html, /^<!DOCTYPE html>/i, `${where}doctype`);
    }
  });

  test('names and story titles are escaped', () => {
    const r = renderEmail(buildEmail({ template: 'new_comment', name: '<b>Amaka</b>', title: 'Ports & <script>', commenter: 'Tunde "T"', excerpt: '<img src=x onerror=alert(1)>', link: '/articles/x' }), env);
    assert.ok(!r.html.includes('<script>'));
    assert.ok(!r.html.includes('<img src=x'));
    assert.ok(r.html.includes('&lt;img src=x'));
  });
});

describe('unsubscribe tokens', () => {
  const secret = 'a-test-secret-that-is-long-enough';
  test('a token names one user and one category, and cannot be altered', () => {
    const token = preferencesToken(secret, READER_ID, 'following');
    assert.deepEqual(readPreferencesToken(secret, token), { userId: READER_ID, category: 'following' });
    const [user, , sig] = token.split('.');
    assert.equal(readPreferencesToken(secret, `${user}.news.${sig}`), null, 'category swapped');
    assert.equal(readPreferencesToken(secret, `${Buffer.from('usr-admin-ngozi').toString('base64url')}.following.${sig}`), null, 'user swapped');
    assert.equal(readPreferencesToken('another-secret-entirely-different', token), null, 'other secret');
    assert.equal(readPreferencesToken(secret, 'garbage'), null);
  });
});

describe('sending', () => {
  test('optional emails carry one-click unsubscribe headers; security emails do not', async () => {
    const resend = fakeResend();
    const email = createEmailService(srv.db, { apiKey: 're_test', from: 'MMS PLUS <no-reply@mmsplus.online>', appUrl: TEST_ORIGIN, secret: srv.ctx.config.sessionSecret }, resend.fetch);
    await email.send(READER_EMAIL, { template: 'followed_story', name: 'Amaka', writer: 'Chidi Okafor', title: 'Lekki at two', excerpt: 'A look back.', category: 'Single story', link: '/articles/x', price: '5 credits' });
    await email.send(READER_EMAIL, { template: 'password_changed', name: 'Amaka', when: 'today', method: 'change' });
    assert.equal(resend.calls.length, 2);
    const [optional, security] = resend.calls.map((c) => c.body);
    assert.match(optional.headers['List-Unsubscribe'], new RegExp(`^<${TEST_ORIGIN}/api/email/one-click\\?t=`));
    assert.equal(optional.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
    assert.ok(optional.html.includes(`${TEST_ORIGIN}/email/preferences?t=`));
    assert.equal(security.headers, undefined);
    assert.deepEqual(optional.to, [READER_EMAIL]);
    assert.equal(optional.tags[0].value, 'followed_story');
  });

  test('a reader who switched a category off is skipped, and it shows in the log', async () => {
    const resend = fakeResend();
    const email = createEmailService(srv.db, { apiKey: 're_test', from: 'MMS PLUS <no-reply@mmsplus.online>', appUrl: TEST_ORIGIN, secret: srv.ctx.config.sessionSecret }, resend.fetch);
    const reader = await as(READER_EMAIL);
    assert.equal((await reader.patch('/api/me/notification-prefs', { emailUnlocks: false })).status, 200);
    await email.send(READER_EMAIL, { template: 'unlock_receipt', name: 'Amaka', title: 'A story', link: '/articles/x', credits: 5, balance: 40, author: 'Chidi' });
    // Receipts for money are required and still arrive.
    await email.send(READER_EMAIL, { template: 'refund_resolved', name: 'Amaka', title: 'A story', approved: true, credits: 5, note: 'Sorry about that.' });
    assert.equal(resend.calls.length, 1);
    assert.equal(resend.calls[0].body.tags[0].value, 'refund_resolved');
    const log = await srv.db.one<{ status: string }>("SELECT status FROM email_log WHERE template = 'unlock_receipt' ORDER BY created_at DESC LIMIT 1");
    assert.equal(log?.status, 'skipped');
    await reader.patch('/api/me/notification-prefs', { emailUnlocks: true });
  });

  test('batches go out in one request without tags', async () => {
    const resend = fakeResend();
    const email = createEmailService(srv.db, { apiKey: 're_test', from: 'MMS PLUS <no-reply@mmsplus.online>', appUrl: TEST_ORIGIN, secret: srv.ctx.config.sessionSecret }, resend.fetch);
    await email.sendBatch!([
      { to: READER_EMAIL, message: { template: 'bonus_credits', name: 'Amaka', credits: 10, reason: 'Thanks' } },
      { to: 'exhausted@mmsplus.ng', message: { template: 'bonus_credits', name: 'Tunde', credits: 10, reason: 'Thanks' } },
    ]);
    assert.equal(resend.calls.length, 1);
    assert.equal(resend.calls[0].path, '/emails/batch');
    assert.equal(resend.calls[0].body.length, 2);
    assert.equal(resend.calls[0].body[0].tags, undefined);
  });
});

describe('unsubscribing', () => {
  test('the one-click button in a mail app switches the category off with no session', async () => {
    const token = preferencesToken(srv.ctx.config.sessionSecret, READER_ID, 'following');
    const res = await fetch(`${srv.baseUrl}/api/email/one-click?t=${encodeURIComponent(token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'List-Unsubscribe=One-Click',
    });
    assert.equal(res.status, 200);
    const view = (await (await as(READER_EMAIL)).get('/api/me/email-preferences')).json.view;
    assert.equal(view.categories.find((c: { id: string }) => c.id === 'following').enabled, false);
    const bad = await fetch(`${srv.baseUrl}/api/email/one-click?t=nope`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' });
    assert.equal(bad.status, 400);
  });

  test('the preferences page works from the email link alone, and can undo', async () => {
    const anon = srv.client();
    const token = preferencesToken(srv.ctx.config.sessionSecret, READER_ID, 'wallet');
    const got = await anon.get(`/api/email/preferences?t=${encodeURIComponent(token)}`);
    assert.equal(got.status, 200);
    const view = got.json.view;
    assert.equal(view.category, 'wallet');
    assert.equal(view.name, 'Amaka');
    assert.ok(!view.email.includes('reader@'), 'address is partly hidden');
    assert.ok(!view.categories.some((c: { id: string }) => c.id === 'staff' || c.id === 'writer'), 'readers do not see staff or writer switches');

    const off = await anon.post('/api/email/preferences', { token, unsubscribe: true });
    assert.equal(off.status, 200);
    assert.equal(off.json.view.categories.find((c: { id: string }) => c.id === 'wallet').enabled, false);
    const on = await anon.post('/api/email/preferences', { token, set: { wallet: true, following: true } });
    assert.equal(on.json.view.categories.find((c: { id: string }) => c.id === 'wallet').enabled, true);

    // A link in a required email (a receipt) offers to pause every optional email instead.
    const receiptToken = preferencesToken(srv.ctx.config.sessionSecret, READER_ID, 'transactional');
    const paused = await anon.post('/api/email/preferences', { token: receiptToken, unsubscribe: true });
    assert.equal(paused.json.view.paused, true);
    const resumed = await anon.post('/api/email/preferences', { token: receiptToken, pauseAll: false });
    assert.equal(resumed.json.view.paused, false);

    assert.equal((await anon.get('/api/email/preferences?t=forged.token.value')).status, 400);
    assert.equal((await anon.post('/api/email/preferences', { token: 'x', set: {} })).status, 400);
  });

  test('a token only changes email settings, never signs anyone in', async () => {
    const anon = srv.client();
    const token = preferencesToken(srv.ctx.config.sessionSecret, READER_ID, 'wallet');
    await anon.get(`/api/email/preferences?t=${encodeURIComponent(token)}`);
    assert.equal((await anon.get('/api/auth/me')).json.user, null);
  });
});

describe('emails sent by the app', () => {
  test('a support ticket emails the reader a receipt and alerts the support desk', async () => {
    const reader = await as(READER_EMAIL);
    const before = srv.email.sent.length;
    const res = await reader.post('/api/support/tickets', { category: 'duplicate_deduction', subject: 'Charged twice', message: 'My card was charged twice for one package this morning.' });
    assert.equal(res.status, 201);
    const sent = srv.email.sent.slice(before);
    const receipt = sent.find((m) => m.template === 'support_received');
    assert.equal(receipt?.to, READER_EMAIL);
    const alerts = sent.filter((m) => m.template === 'staff_alert');
    assert.ok(alerts.some((a) => a.to === 'admin@mmsplus.ng'), 'super admin alerted');
    assert.ok(alerts.some((a) => a.to === 'editor@mmsplus.ng' || a.to === 'finance@mmsplus.ng'), 'support staff alerted');
    assert.ok(!alerts.some((a) => a.to === READER_EMAIL));
  });

  test('a new follower emails the writer once, however often they re-follow', async () => {
    const reader = await as(READER_EMAIL);
    await reader.delete('/api/follows/usr-creator-zainab');
    const before = srv.email.sent.length;
    await reader.put('/api/follows/usr-creator-zainab');
    await reader.delete('/api/follows/usr-creator-zainab');
    await reader.put('/api/follows/usr-creator-zainab');
    const sent = srv.email.sent.slice(before).filter((m) => m.template === 'new_follower');
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, 'zainab@mmsplus.ng');
  });

  test('the admin gallery previews every email and sends a test to the admin', async () => {
    const admin = await as('admin@mmsplus.ng');
    const list = await admin.get('/api/admin/emails');
    assert.equal(list.status, 200);
    assert.equal(list.json.templates.length, EMAIL_CATALOG.length);
    const preview = await admin.get('/api/admin/emails/purchase_receipt/preview');
    assert.equal(preview.status, 200);
    assert.match(preview.json.html, /Receipt|receipt/);
    const before = srv.email.sent.length;
    const sent = await admin.post('/api/admin/emails/welcome/test');
    assert.equal(sent.status, 200);
    assert.equal(srv.email.sent.slice(before)[0]?.to, 'admin@mmsplus.ng');
    // Readers and other staff cannot open it.
    assert.equal((await (await as(READER_EMAIL)).get('/api/admin/emails')).status, 403);
    assert.equal((await (await as('editor@mmsplus.ng')).get('/api/admin/emails')).status, 403);
  });
});
