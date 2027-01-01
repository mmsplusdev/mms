import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { HttpError } from '../server/http.ts';
import { uploadKind } from '../server/routes/uploads.ts';
import { startTestServer, type TestClient, type TestServer } from './helpers.ts';

let srv: TestServer;
before(async () => {
  // A stand-in Blob token: client upload tokens are signed locally, so no network is needed.
  srv = await startTestServer({ env: { BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_teststore_0123456789abcdef0123456789' } });
});
after(async () => {
  await srv.close();
});

const as = async (email: string) => {
  const c = srv.client();
  await c.login(email);
  return c;
};
const cron = (path: string) => fetch(`${srv.baseUrl}${path}`, { headers: { Authorization: 'Bearer cron-test-secret' } }).then((r) => r.json());
const paymentStatus = async (ref: string) => (await srv.db.one<{ status: string }>('SELECT status FROM payment_transactions WHERE transaction_ref = $1', [ref]))!.status;
/** A checkout the buyer left: Paystack said "abandoned" when the site asked, some minutes ago. */
async function leftCheckout(c: TestClient, packageId = 'pkg-starter') {
  const ref = (await c.post('/api/payments/initiate', { packageId })).json.payment.transactionRef as string;
  srv.paystack.outcomes.set(ref, { status: 'abandoned' });
  assert.equal((await c.post('/api/payments/verify', { reference: ref })).status, 402);
  assert.equal(await paymentStatus(ref), 'abandoned');
  await srv.db.query("UPDATE payment_transactions SET created_at = now() - interval '10 minutes', checked_at = NULL WHERE transaction_ref = $1", [ref]);
  return ref;
}
const verifyCalls = (ref: string) => srv.paystack.calls.filter((x) => x.path === `/transaction/verify/${encodeURIComponent(ref)}`).length;

describe('credits the buyer paid for always arrive', () => {
  test('a checkout marked abandoned is credited on the buyer’s next visit once Paystack has the money', async () => {
    const funke = await as('funke@lagosports.ng');
    const before = (await funke.get('/api/auth/me')).json.wallet.totalCredits;
    const ref = await leftCheckout(funke);

    // The bank transfer lands after the popup was closed; the webhook never comes.
    srv.paystack.outcomes.set(ref, { status: 'success' });
    const me = await funke.get('/api/auth/me');
    assert.equal(me.json.wallet.totalCredits, before + 50);
    assert.equal(await paymentStatus(ref), 'verified');
    await srv.settle();
    assert.equal(srv.email.last('purchase_receipt')?.to, 'funke@lagosports.ng');

    // Visiting again asks nothing more and adds nothing more.
    const asked = verifyCalls(ref);
    assert.equal((await funke.get('/api/auth/me')).json.wallet.totalCredits, before + 50);
    assert.equal(verifyCalls(ref), asked);
  });

  test('the wallet page also asks Paystack before showing the balance', async () => {
    const tunde = await as('exhausted@mmsplus.ng');
    const before = (await tunde.get('/api/auth/me')).json.wallet.totalCredits;
    const ref = await leftCheckout(tunde);
    srv.paystack.outcomes.set(ref, { status: 'success' });
    const dash = await tunde.get('/api/reader/dashboard');
    assert.equal(dash.status, 200);
    assert.equal(dash.json.wallet.totalCredits, before + 50);
    assert.ok(dash.json.paymentHistory.some((p: { transactionRef: string; status: string }) => p.transactionRef === ref && p.status === 'verified'));
  });

  test('the half-hourly check credits buyers who never come back, and spaces out its questions', async () => {
    const amaka = await as('reader@mmsplus.ng');
    const before = (await amaka.get('/api/auth/me')).json.wallet.totalCredits;
    const ref = await leftCheckout(amaka);
    srv.paystack.outcomes.set(ref, { status: 'success' });

    const run = await cron('/api/cron/payment-check');
    assert.equal(run.creditsConfirmed, 1);
    assert.equal(await paymentStatus(ref), 'verified');
    assert.equal((await amaka.get('/api/auth/me')).json.wallet.totalCredits, before + 50);

    // A checkout still open: asked once, then not again on the very next run.
    const open = await leftCheckout(amaka);
    await cron('/api/cron/payment-check');
    const asked = verifyCalls(open);
    assert.equal(asked, 2, 'once when the buyer left, once by the job');
    await cron('/api/cron/payment-check');
    assert.equal(verifyCalls(open), asked);

    // Older than three days: left to staff.
    await srv.db.query("UPDATE payment_transactions SET created_at = now() - interval '4 days', checked_at = NULL WHERE transaction_ref = $1", [open]);
    await cron('/api/cron/payment-check');
    assert.equal(verifyCalls(open), asked);
  });

  test('asking again about a failed payment raises no new fraud alert', async () => {
    const zainab = await as('reader@mmsplus.ng');
    const ref = (await zainab.post('/api/payments/initiate', { packageId: 'pkg-starter' })).json.payment.transactionRef;
    srv.paystack.outcomes.set(ref, { status: 'failed' });
    assert.equal((await zainab.post('/api/payments/verify', { reference: ref })).status, 402);
    const alerts = async () => (await srv.db.one<{ n: number }>('SELECT count(*)::int AS n FROM fraud_alerts WHERE reference_id = $1', [ref]))?.n ?? 0;
    const first = await alerts();
    await srv.db.query("UPDATE payment_transactions SET created_at = now() - interval '10 minutes', checked_at = NULL WHERE transaction_ref = $1", [ref]);
    await cron('/api/cron/payment-check');
    assert.equal(await paymentStatus(ref), 'failed');
    assert.equal(await alerts(), first);
  });

  test('finance staff can ask Paystack about any payment, and pressing twice credits once', async () => {
    const tunde = await as('exhausted@mmsplus.ng');
    const before = (await tunde.get('/api/auth/me')).json.wallet.totalCredits;
    const ref = await leftCheckout(tunde);
    // Older than the automatic window: only a person can settle it now.
    await srv.db.query("UPDATE payment_transactions SET created_at = now() - interval '5 days' WHERE transaction_ref = $1", [ref]);
    srv.paystack.outcomes.set(ref, { status: 'success' });

    for (const email of ['editor@mmsplus.ng', 'reader@mmsplus.ng']) {
      const c = await as(email);
      assert.equal((await c.post(`/api/admin/payments/${ref}/check`)).status, 403, email);
    }
    const finance = await as('finance@mmsplus.ng');
    const first = await finance.post(`/api/admin/payments/${ref}/check`);
    assert.equal(first.status, 200, first.text);
    assert.equal(first.json.status, 'verified');
    assert.equal(first.json.credited, true);
    const second = await finance.post(`/api/admin/payments/${ref}/check`);
    assert.equal(second.json.credited, false);
    assert.equal((await tunde.get('/api/auth/me')).json.wallet.totalCredits, before + 50);
    assert.equal((await finance.post('/api/admin/payments/NO-SUCH-REF/check')).status, 404);
  });
});

describe('sending credits to a friend', () => {
  const walletRow = async (userId: string) =>
    (await srv.db.one<{ purchased_credits: number; promo_credits: number; purchased_value_kobo: string }>(
      'SELECT purchased_credits, promo_credits, purchased_value_kobo FROM reader_wallets WHERE user_id = $1',
      [userId]
    ))!;

  test('paid credits move with their value, both sides see it, and a retry never sends twice', async () => {
    const amaka = await as('reader@mmsplus.ng');
    const from = await walletRow('usr-reader-active');
    const to = await walletRow('usr-reader-zero');
    assert.ok(from.purchased_credits >= 30, 'Amaka has paid credits to send');

    const check = await amaka.post('/api/wallet/transfers/check', { email: 'Exhausted@MMSPlus.ng', credits: 30 });
    assert.equal(check.status, 200, check.text);
    assert.equal(check.json.recipient.name, 'Tunde B.', 'a short name to check, not the full name');
    assert.equal(check.json.sendable, from.purchased_credits);

    const body = { email: 'exhausted@mmsplus.ng', credits: 30, note: 'Read the Lekki story', idempotencyKey: 'key-amaka-0001' };
    const sent = await amaka.post('/api/wallet/transfers', body);
    assert.equal(sent.status, 201, sent.text);
    assert.equal(sent.json.transfer.recipientName, 'Tunde B.');
    assert.equal(sent.json.wallet.purchasedCredits, from.purchased_credits - 30);

    const fromAfter = await walletRow('usr-reader-active');
    const toAfter = await walletRow('usr-reader-zero');
    assert.equal(toAfter.purchased_credits, to.purchased_credits + 30);
    assert.equal(fromAfter.promo_credits, from.promo_credits, 'bonus credits stay');
    // The naira value goes with the credits, so the writer of the next unlock is paid in full.
    const moved = Number(from.purchased_value_kobo) - Number(fromAfter.purchased_value_kobo);
    assert.ok(moved > 0);
    assert.equal(Number(toAfter.purchased_value_kobo) - Number(to.purchased_value_kobo), moved);

    const ledger = await srv.db.query<{ user_id: string; entry_type: string; delta_purchased: number; description: string }>(
      "SELECT user_id, entry_type, delta_purchased, description FROM credit_ledger WHERE entry_type IN ('transfer_out', 'transfer_in') ORDER BY entry_type"
    );
    assert.deepEqual(
      ledger.map((l) => [l.user_id, l.entry_type, l.delta_purchased, l.description]),
      [
        ['usr-reader-zero', 'transfer_in', 30, 'From Amaka N.'],
        ['usr-reader-active', 'transfer_out', -30, 'Sent to Tunde B.'],
      ]
    );
    await srv.settle();
    const mail = srv.email.last('credits_received');
    assert.equal(mail?.to, 'exhausted@mmsplus.ng');
    const tunde = await as('exhausted@mmsplus.ng');
    const notes = (await tunde.get("/api/notifications")).json.items as Array<{ title: string }>;
    assert.ok(notes.some((n) => n.title === 'Amaka Nwosu sent you 30 credits'));

    // The same request again (a double press, a dropped connection): nothing moves twice.
    const again = await amaka.post('/api/wallet/transfers', body);
    assert.equal(again.status, 200);
    assert.equal(again.json.transfer.repeated, true);
    assert.equal((await walletRow('usr-reader-zero')).purchased_credits, toAfter.purchased_credits);
  });

  test('wrong friend, own address, bonus credits and unconfirmed senders are refused', async () => {
    const amaka = await as('reader@mmsplus.ng');
    const send = (c: TestClient, body: Record<string, unknown>) => c.post('/api/wallet/transfers', { idempotencyKey: `k-${Math.random()}`, ...body });
    assert.equal((await send(amaka, { email: 'nobody@example.com', credits: 1 })).status, 404);
    assert.equal((await send(amaka, { email: 'reader@mmsplus.ng', credits: 1 })).status, 400);
    assert.equal((await send(amaka, { email: 'exhausted@mmsplus.ng', credits: 0 })).status, 400);
    assert.equal((await send(amaka, { email: 'exhausted@mmsplus.ng', credits: 2.5 })).status, 400);

    // Only paid credits can be sent: Amaka cannot send her bonus credits on.
    const w = await walletRow('usr-reader-active');
    await srv.db.query('UPDATE reader_wallets SET promo_credits = promo_credits + 500 WHERE user_id = $1', ['usr-reader-active']);
    const tooMany = await send(amaka, { email: 'exhausted@mmsplus.ng', credits: w.purchased_credits + 1 });
    assert.equal(tooMany.status, 400);
    assert.match(tooMany.json.error, /Bonus credits cannot be sent/);
    assert.equal((await amaka.post('/api/wallet/transfers/check', { email: 'exhausted@mmsplus.ng', credits: w.purchased_credits + 1 })).status, 400);

    const ada = srv.client();
    assert.equal((await ada.post('/api/auth/register', { name: 'Ada Obi', email: 'ada@example.com', password: 'ada-password-1', acceptTerms: true })).status, 201);
    const unconfirmed = await send(ada, { email: 'reader@mmsplus.ng', credits: 1 });
    assert.equal(unconfirmed.status, 403);
    assert.equal(unconfirmed.json.emailUnverified, true);
  });

  test('two sends at once can never spend more than the balance', async () => {
    const tunde = await as('exhausted@mmsplus.ng');
    const w = await walletRow('usr-reader-zero');
    const half = Math.floor(w.purchased_credits / 2) + 1;
    const results = await Promise.all(
      ['race-0001', 'race-0002'].map((k) => tunde.post('/api/wallet/transfers', { email: 'funke@lagosports.ng', credits: half, idempotencyKey: k }))
    );
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 400]);
    const after = await walletRow('usr-reader-zero');
    assert.equal(after.purchased_credits, w.purchased_credits - half);
    assert.ok(Number(after.purchased_value_kobo) >= 0);
  });
});

describe('story drafts and headlines', () => {
  const complete = {
    subtitle: '',
    category: 'Single story',
    previewContent: 'Free part.',
    fullContent: 'The whole story.',
    summary: Array.from({ length: 120 }, (_, i) => `word${i}`).join(' '),
    storyFormat: 'short',
    declarations: ['ownership', 'original', 'ai_check', 'human_review', 'approval'],
  };

  test('a draft saves with anything in it, even nothing', async () => {
    const chidi = await as('creator@mmsplus.ng');
    const empty = await chidi.post('/api/creator/articles', { category: 'Single story', title: '', action: 'draft' });
    assert.equal(empty.status, 201, empty.text);
    assert.equal(empty.json.status, 'draft');
    // Short headline, no subtitle, a cleared read-time box and a photo still without alt text.
    const id = empty.json.articleId;
    const saved = await chidi.put(`/api/creator/articles/${id}`, {
      category: 'Single story',
      title: 'Ports',
      readTimeMinutes: '',
      contentType: 'photo',
      gallery: [{ url: 'https://example.com/p.jpg', caption: '', alt: '' }],
      action: 'draft',
    });
    assert.equal(saved.status, 200, saved.text);
    const back = (await chidi.get(`/api/creator/articles/${id}`)).json.article;
    assert.equal(back.title, 'Ports');
    assert.ok(back.readTimeMinutes >= 1);
  });

  test('headlines have no length limit, one word or three hundred', async () => {
    const chidi = await as('creator@mmsplus.ng');
    const short = await chidi.post('/api/creator/articles', { ...complete, title: 'Ports', action: 'submit' });
    assert.equal(short.status, 201, short.text);
    assert.equal(short.json.status, 'pending_review');

    const long = Array.from({ length: 300 }, (_, i) => `word${i}`).join(' ');
    const submitted = await chidi.post('/api/creator/articles', { ...complete, title: long, subtitle: long, action: 'submit' });
    assert.equal(submitted.status, 201, submitted.text);
    const back = (await chidi.get(`/api/creator/articles/${submitted.json.articleId}`)).json.article;
    assert.equal(back.title, long);
    await srv.settle();
    const receipt = srv.email.sent.filter((m) => m.template === 'story_submitted').at(-1);
    assert.ok(receipt, 'the writer got a receipt');
  });

  test('submitting still needs a headline, the preview and the story', async () => {
    const chidi = await as('creator@mmsplus.ng');
    const no = (over: Record<string, unknown>) => chidi.post('/api/creator/articles', { ...complete, title: 'Ports', ...over, action: 'submit' });
    assert.match((await no({ title: '   ' })).json.error, /Add a headline/);
    assert.match((await no({ previewContent: '' })).json.error, /free preview/);
    assert.match((await no({ fullContent: '' })).json.error, /full story/);
    const photo = await no({ contentType: 'photo', gallery: [{ url: 'https://example.com/p.jpg', alt: '' }], rightsDeclared: true });
    assert.match(photo.json.error, /alt text/);
  });

  test('the AI tools accept a headline of any length', async () => {
    const admin = await as('admin@mmsplus.ng');
    assert.equal((await admin.patch('/api/admin/ai/providers/aip-meta', { apiKey: 'LLM_test-key-for-headline-test' })).status, 200);
    assert.equal((await admin.post('/api/admin/premium/grant', { userId: 'usr-creator-chidi', months: 3, note: 'Test grant for AI' })).status, 201);
    const chidi = await as('creator@mmsplus.ng');
    const res = await chidi.post('/api/creator/ai/assist', { action: 'headline', title: 'word '.repeat(2000), fullContent: 'The ports story. '.repeat(30) });
    assert.equal(res.status, 200, res.text);
  });
});

describe('uploading story images', () => {
  test('the upload type is read from any client, old or new', () => {
    assert.equal(uploadKind(null), 'article-image');
    assert.equal(uploadKind('article'), 'article-image', 'the story editor’s Image button');
    assert.equal(uploadKind('avatar'), 'avatar');
    assert.equal(uploadKind('{"kind":"article-image"}'), 'article-image');
    assert.equal(uploadKind('{"kind":"gallery-image"}'), 'gallery-image');
    assert.equal(uploadKind('{}'), 'article-image');
    assert.throws(() => uploadKind('{not json'), HttpError);
    assert.throws(() => uploadKind('{"kind":5}'), HttpError);
  });

  const tokenRequest = (pathname: string, clientPayload: string | null) => ({
    type: 'blob.generate-client-token',
    payload: { pathname, callbackUrl: 'http://mms.test/api/uploads/image', clientPayload, multipart: false },
  });

  test('a writer gets an upload token for a story image, as the editor asks for it', async () => {
    const chidi = await as('creator@mmsplus.ng');
    for (const payload of ['article', '{"kind":"article-image"}']) {
      const res = await chidi.post('/api/uploads/image', tokenRequest('articles/usr-creator-chidi/photo.jpg', payload));
      assert.equal(res.status, 200, `${payload}: ${res.text}`);
      assert.match(res.json.clientToken, /^vercel_blob_client_/);
    }
    // Someone else's folder is still refused.
    assert.equal((await chidi.post('/api/uploads/image', tokenRequest('articles/usr-other/photo.jpg', 'article'))).status, 400);
    // Readers can still upload a profile photo, but not story images.
    const amaka = await as('reader@mmsplus.ng');
    assert.equal((await amaka.post('/api/uploads/image', tokenRequest('avatars/usr-reader-active/me.jpg', 'avatar'))).status, 200);
    assert.equal((await amaka.post('/api/uploads/image', tokenRequest('articles/usr-reader-active/x.jpg', 'article'))).status, 403);
  });
});
