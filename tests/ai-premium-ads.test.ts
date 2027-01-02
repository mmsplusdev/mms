import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { alertLowBalances } from '../server/services/campaigns.ts';
import { checkAdLink, checkPhone, checkRegistration, checkWebsite } from '../src/lib/businessValidation.ts';
import { FAKE_AI_REPLIES, startTestServer, type TestClient, type TestServer } from './helpers.ts';

/** The AI Editor and its providers, Premium membership, and the advertising improvements. */

let srv: TestServer;
before(async () => {
  srv = await startTestServer();
});
after(async () => {
  await srv.close();
});

// Sign-in is rate limited per address, so each account signs in once and the session is reused.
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

const KEY = 'LLM_test-secret-key-for-meta-0042';
const draft = {
  title: 'Port charges and the new tariff',
  previewContent: 'Port charges rose. ' + 'Importers in Lagos say the new tariff has changed how they plan shipments. '.repeat(6),
  fullContent: 'The Nigerian Ports Authority set out the change in a circular. '.repeat(4),
};

describe('AI providers', () => {
  test('a saved key is never sent back: the dashboard sees only its last four characters', async () => {
    const admin = await as('admin@mmsplus.ng');
    const before = (await admin.get('/api/admin/ai')).json;
    const meta = before.providers.find((p: { id: string }) => p.id === 'aip-meta');
    assert.equal(meta.isActive, true, 'Meta Muse is the default provider');
    assert.equal(meta.model, 'muse-spark-1.3');
    assert.equal(meta.hasKey, false);

    const saved = await admin.patch('/api/admin/ai/providers/aip-meta', { apiKey: KEY });
    assert.equal(saved.status, 200, saved.text);
    assert.equal(saved.json.provider.keyHint, '••••0042');
    for (const res of [saved, await admin.get('/api/admin/ai')]) assert.ok(!res.text.includes(KEY) && !res.text.includes('secret-key'), 'the key never leaves the server');

    // Stored encrypted, and the audit log records that it changed, not what it is.
    const row = await srv.db.one<{ api_key_enc: string }>("SELECT api_key_enc FROM ai_providers WHERE id = 'aip-meta'");
    assert.ok(row && !row.api_key_enc.includes(KEY));
    const audit = await srv.db.query<{ details: unknown }>("SELECT details FROM admin_audit_log WHERE action = 'ai.provider_update'");
    assert.ok(audit.length && !JSON.stringify(audit).includes(KEY));

    const tested = await admin.post('/api/admin/ai/providers/aip-meta/test');
    assert.equal(tested.json.ok, true, tested.text);
    const call = srv.ai.calls.at(-1)!;
    assert.equal(call.url, 'https://api.meta.ai/v1/chat/completions');
    assert.equal(call.auth, `Bearer ${KEY}`);
    assert.equal(call.body.model, 'muse-spark-1.3');
    assert.ok(!('stop' in call.body));
    assert.equal(call.body.reasoning_effort, 'low', 'Muse Spark reasons at high unless asked for less');
    assert.equal(call.body.max_completion_tokens, 200 + 12_000, 'room for the hidden reasoning as well as the reply');

    assert.deepEqual((await admin.get('/api/admin/ai/providers/aip-meta/models')).json.models, ['muse-spark-1.3', 'muse-ember-1.1']);
  });

  test('admins switch providers; one without a key cannot be made active, and the active one cannot be removed', async () => {
    const admin = await as('admin@mmsplus.ng');
    const added = await admin.post('/api/admin/ai/providers', { preset: 'openai' });
    assert.equal(added.status, 201, added.text);
    const id = added.json.provider.id;
    assert.equal((await admin.post(`/api/admin/ai/providers/${id}/activate`)).status, 409);
    assert.equal((await admin.patch(`/api/admin/ai/providers/${id}`, { apiKey: 'short' })).status, 400);
    await admin.patch(`/api/admin/ai/providers/${id}`, { apiKey: 'sk-test-another-provider-key-9999' });
    assert.equal((await admin.post(`/api/admin/ai/providers/${id}/activate`)).status, 409, 'a model must be chosen first');
    await admin.patch(`/api/admin/ai/providers/${id}`, { model: 'gpt-5-mini' });
    assert.equal((await admin.post(`/api/admin/ai/providers/${id}/activate`)).status, 200);
    const list = (await admin.get('/api/admin/ai')).json.providers;
    assert.deepEqual(
      list.filter((p: { isActive: boolean }) => p.isActive).map((p: { id: string }) => p.id),
      [id]
    );
    assert.equal((await admin.delete(`/api/admin/ai/providers/${id}`)).status, 409);

    // Back to Meta Muse, then the other one can go.
    assert.equal((await admin.post('/api/admin/ai/providers/aip-meta/activate')).status, 200);
    assert.equal((await admin.delete(`/api/admin/ai/providers/${id}`)).status, 200);
  });

  test('only administrators manage AI keys', async () => {
    const editor = await as('editor@mmsplus.ng');
    assert.equal((await editor.get('/api/admin/ai')).status, 403);
    assert.equal((await editor.patch('/api/admin/ai/providers/aip-meta', { apiKey: KEY })).status, 403);
  });
});

describe('the AI Editor is for Premium writers', () => {
  test('a free writer is offered Premium; a Premium writer gets a review with line edits', async () => {
    const chidi = await as('creator@mmsplus.ng');
    const free = await chidi.post('/api/creator/ai/review', draft);
    assert.equal(free.status, 402);
    assert.equal(free.json.needsPremium, true);

    const admin = await as('admin@mmsplus.ng');
    const granted = await admin.post('/api/admin/premium/grant', { email: 'creator@mmsplus.ng', months: 3, note: 'Test membership' });
    assert.equal(granted.status, 201, granted.text);
    assert.equal(srv.email.last('premium_receipt')?.to, 'creator@mmsplus.ng');

    const me = (await chidi.get('/api/auth/me')).json.user;
    assert.equal(me.premium.active, true);
    const review = await chidi.post('/api/creator/ai/review', draft);
    assert.equal(review.status, 200, review.text);
    assert.equal(review.json.review.score, 72);
    assert.equal(review.json.review.lineEdits[0].original, 'Port charges rose.');
    assert.equal(review.json.review.provider, 'Meta Muse');
    assert.equal(review.json.review.remainingToday, 19);

    assert.equal((await chidi.post('/api/creator/ai/review', { ...draft, previewContent: 'Too short.', fullContent: '' })).status, 400);
  });

  test('writing help in the editor: free writers are asked to upgrade, Premium writers get suggestions', async () => {
    const story = { ...draft, summary: 'How the tariff affects importers.', category: 'Single story' };
    // Asked to upgrade before anything else is checked, even with nothing selected.
    const zainab = await as('zainab@mmsplus.ng');
    for (const action of ['headline', 'improve', 'continue']) {
      const r = await zainab.post('/api/creator/ai/assist', { ...story, action, passage: '' });
      assert.equal(r.status, 402, `${action}: ${r.text}`);
      assert.equal(r.json.needsPremium, true);
    }
    const amaka = await as('reader@mmsplus.ng');
    assert.equal((await amaka.post('/api/creator/ai/assist', { ...story, action: 'headline' })).status, 403, 'readers are not writers');

    const chidi = await as('creator@mmsplus.ng');
    srv.ai.calls.length = 0;
    const ideas = await chidi.post('/api/creator/ai/assist', { ...story, action: 'headline' });
    assert.equal(ideas.status, 200, ideas.text);
    assert.deepEqual(ideas.json.assist.options, [
      'Lagos port charges rise ahead of the new tariff',
      'Importers brace for higher Apapa charges',
      'What the new port tariff means for importers',
    ]);
    assert.equal(ideas.json.assist.note, 'Check the tariff date.');
    assert.equal(ideas.json.assist.remainingToday, 199, 'ten writing helps for each daily review');
    const sent = srv.ai.calls.at(-1)!.body;
    assert.equal(sent.response_format.json_schema.name, 'editor_assist');
    assert.match(sent.messages[0].content, /headline options/);
    assert.match(sent.messages[1].content, /Port charges rose/, 'ideas come from the story itself');

    const fixed = await chidi.post('/api/creator/ai/assist', { ...story, action: 'grammar', passage: 'Port charges has rose sharply.' });
    assert.equal(fixed.status, 200, fixed.text);
    assert.equal(fixed.json.assist.options.length, 1, 'a rewrite is one suggestion');
    assert.match(srv.ai.calls.at(-1)!.body.messages[1].content, /The passage:\nPort charges has rose sharply\./);

    assert.equal((await chidi.post('/api/creator/ai/assist', { ...story, action: 'improve', passage: '  ' })).status, 400, 'nothing to improve');
    assert.equal((await chidi.post('/api/creator/ai/assist', { ...story, action: 'shorten', passage: 'word '.repeat(3000) })).status, 400, 'too long for one go');
    const longStory = 'Opening words of the piece. ' + 'More of the story follows here. '.repeat(500) + 'The last sentence so far.';
    const onward = await chidi.post('/api/creator/ai/assist', { ...story, action: 'continue', passage: longStory });
    assert.equal(onward.status, 200, onward.text);
    const prompt: string = srv.ai.calls.at(-1)!.body.messages[1].content;
    assert.match(prompt, /The last sentence so far\.$/, 'continues from where the writer stopped');
    assert.doesNotMatch(prompt, /Opening words/, 'only the recent part of a long story is sent');
    assert.equal(
      (await chidi.post('/api/creator/ai/assist', { ...story, action: 'subtitle', previewContent: 'Too short.', fullContent: '' })).status,
      400,
      'ideas need some story to work from'
    );

    // Writing help has its own allowance: the day's reviews are untouched.
    const counted = await srv.db.query<{ feature: string; n: number }>(
      "SELECT feature, count(*)::int AS n FROM ai_usage WHERE user_id = (SELECT id FROM users WHERE email = 'creator@mmsplus.ng') AND ok GROUP BY feature ORDER BY feature"
    );
    assert.deepEqual(counted.map((c) => [c.feature, c.n]), [['editor_assist', 3], ['editor_review', 1]]);
    const admin = await as('admin@mmsplus.ng');
    const usage = (await admin.get('/api/admin/ai')).json;
    assert.equal(usage.usage.last30.assists, 3);
    assert.ok(usage.recent.some((r: { feature: string }) => r.feature === 'editor_assist'));
  });

  test('a Premium submission gets an AI assessment for the editors in the background', async () => {
    const chidi = await as('creator@mmsplus.ng');
    const story = {
      ...draft,
      subtitle: 'What importers pay now.',
      category: 'Single story',
      readTimeMinutes: 4,
      summary: Array.from({ length: 120 }, (_, i) => `word${i}`).join(' '),
      storyFormat: 'short',
      declarations: ['ownership', 'original', 'ai_check', 'human_review', 'approval'],
      action: 'submit',
    };
    const sent = await chidi.post('/api/creator/articles', story);
    assert.equal(sent.status, 201, sent.text);
    await srv.settle();
    const admin = await as('admin@mmsplus.ng');
    const row = (await admin.get('/api/admin/articles?status=pending_review')).json.articles.find((a: { id: string }) => a.id === sent.json.articleId);
    assert.equal(row.authorPremium, true);
    assert.equal(row.aiAssessment.status, 'ok');
    assert.equal(row.aiAssessment.recommendation, 'approve');

    // A writer without Premium: no assessment, and staff cannot run one.
    const zainab = await as('zainab@mmsplus.ng');
    const plain = await zainab.post('/api/creator/articles', { ...story, title: 'A story from a free writer' });
    await srv.settle();
    const plainRow = (await admin.get('/api/admin/articles?status=pending_review')).json.articles.find((a: { id: string }) => a.id === plain.json.articleId);
    assert.equal(plainRow.aiAssessment, null);
    assert.equal((await admin.post(`/api/admin/articles/${plain.json.articleId}/ai-assessment`)).status, 403);
  });

  test('a reply cut off by reasoning is tried once more with more room and lighter reasoning', async () => {
    const chidi = await as('creator@mmsplus.ng');
    const before = srv.ai.calls.length;
    srv.ai.script(srv.ai.cutOff);
    const res = await chidi.post('/api/creator/ai/review', draft);
    assert.equal(res.status, 200, res.text);
    assert.equal(res.json.review.score, 72);
    const [first, second] = srv.ai.calls.slice(before);
    assert.deepEqual([first.body.reasoning_effort, first.body.max_completion_tokens], ['low', 16_000]);
    assert.deepEqual([second.body.reasoning_effort, second.body.max_completion_tokens], ['minimal', 32_000]);

    // Cut off twice: a plain message, not a hint to shorten the story.
    srv.ai.script(srv.ai.cutOff, srv.ai.cutOff);
    const failed = await chidi.post('/api/creator/ai/review', draft);
    assert.equal(failed.status, 502);
    assert.match(failed.json.error, /ran out of room before it finished/);
  });

  test('a provider that rejects the reasoning setting or the token budget is asked again without it', async () => {
    const chidi = await as('creator@mmsplus.ng');
    let before = srv.ai.calls.length;
    srv.ai.script({ status: 400, json: { error: { message: 'Unrecognized request argument supplied: reasoning_effort' } } });
    assert.equal((await chidi.post('/api/creator/ai/review', draft)).status, 200);
    assert.ok(!('reasoning_effort' in srv.ai.calls.at(-1)!.body));
    assert.equal(srv.ai.calls.length - before, 2);

    before = srv.ai.calls.length;
    srv.ai.script({ status: 400, json: { error: { message: 'max_completion_tokens must be less than or equal to 8192' } } });
    assert.equal((await chidi.post('/api/creator/ai/review', draft)).status, 200);
    assert.equal(srv.ai.calls.at(-1)!.body.max_completion_tokens, 8192);
    assert.equal(srv.ai.calls.length - before, 2);
  });

  test('a refused key gives the writer a plain message, and the call is logged as failed', async () => {
    const chidi = await as('creator@mmsplus.ng');
    srv.ai.failWith(401);
    const res = await chidi.post('/api/creator/ai/review', draft);
    srv.ai.failWith(200);
    assert.equal(res.status, 502);
    assert.match(res.json.error, /refused the API key/);
    const usage = (await (await as('admin@mmsplus.ng')).get('/api/admin/ai')).json.usage;
    assert.ok(usage.last30.failed >= 1);
  });
});

describe('Premium membership', () => {
  test('₦2,000 a month, at least 3 months; dollars only once switched on', async () => {
    const amaka = await as('reader@mmsplus.ng');
    const view = (await amaka.get('/api/premium')).json;
    assert.equal(view.plan.monthlyNaira, 2000);
    assert.equal(view.plan.monthlyUsd, 2);
    assert.equal(view.plan.minMonths, 3);
    assert.equal(view.status.active, false);

    assert.equal((await amaka.post('/api/premium/checkout', { months: 2 })).status, 400);
    assert.equal((await amaka.post('/api/premium/checkout', { months: 3, currency: 'USD' })).status, 400);

    const checkout = await amaka.post('/api/premium/checkout', { months: 4 });
    assert.equal(checkout.status, 201, checkout.text);
    assert.equal(checkout.json.amount, 8000);
    const init = srv.paystack.calls.find((c) => c.path === '/transaction/initialize' && (c.body as { reference: string }).reference === checkout.json.reference)!;
    assert.equal((init.body as { amount: number }).amount, 800000, '₦8,000 in kobo');

    srv.paystack.outcomes.set(checkout.json.reference, { status: 'success' });
    const verified = await amaka.post('/api/premium/verify', { reference: checkout.json.reference });
    assert.equal(verified.status, 200, verified.text);
    const after = (await amaka.get('/api/premium')).json;
    assert.equal(after.status.active, true);
    assert.ok(after.status.daysLeft >= 119 && after.status.daysLeft <= 124);
    assert.equal(srv.email.last('premium_receipt')?.to, 'reader@mmsplus.ng');

    // Paying again adds the months to the end, and verifying twice adds nothing.
    await amaka.post('/api/premium/verify', { reference: checkout.json.reference });
    assert.equal((await amaka.get('/api/premium')).json.status.daysLeft, after.status.daysLeft);

    // The receipt is the payer's alone.
    const receipt = await amaka.get(`/api/receipts/${checkout.json.reference}`);
    assert.equal(receipt.status, 200, receipt.text);
    assert.equal(receipt.json.receipt.currency, 'NGN');
    assert.equal((await (await as('exhausted@mmsplus.ng')).get(`/api/receipts/${checkout.json.reference}`)).status, 404);

    // Once an admin switches dollars on: $2 a month.
    const admin = await as('admin@mmsplus.ng');
    const saved = await admin.put('/api/admin/ai/settings', { monthlyNaira: 2000, monthlyUsd: 2, minMonths: 3, maxMonths: 24, usdEnabled: true, aiDailyLimit: 20 });
    assert.equal(saved.status, 200, saved.text);
    const usd = await amaka.post('/api/premium/checkout', { months: 3, currency: 'USD' });
    assert.equal(usd.status, 201, usd.text);
    assert.equal(usd.json.amount, 6);
    const usdInit = srv.paystack.calls.find((c) => c.path === '/transaction/initialize' && (c.body as { reference: string }).reference === usd.json.reference)!;
    assert.deepEqual([(usdInit.body as { amount: number }).amount, (usdInit.body as { currency: string }).currency], [600, 'USD']);
  });

  test('Premium members carry a verified flag on their stories', async () => {
    const res = await srv.client().get('/api/articles?limit=50');
    const chidi = res.json.articles.find((a: { authorId?: string; authorName: string }) => a.authorName === 'Chidi Okafor');
    if (chidi) assert.equal(chidi.authorVerified, true);
    const zainab = res.json.articles.find((a: { authorName: string }) => a.authorName === 'Zainab Bello');
    if (zainab) assert.equal(zainab.authorVerified, false);
    assert.ok(chidi || zainab, 'the catalogue lists stories by the seeded writers');
  });

  test('an admin finds anyone, verifies them, adds months and ends it', async () => {
    const admin = await as('admin@mmsplus.ng');
    const found = await admin.get('/api/admin/users?q=ZAINAB');
    assert.equal(found.status, 200, found.text);
    const z = found.json.users.find((u: { email: string }) => u.email === 'zainab@mmsplus.ng');
    assert.ok(z, 'search matches names and emails, ignoring case');
    assert.equal(z.verifiedUntil, null);
    assert.deepEqual((await admin.get('/api/admin/users?q=%25_')).json.users, [], 'wildcards are taken literally');

    // Staff without the admin role can do neither.
    const editor = await as('editor@mmsplus.ng');
    assert.equal((await editor.get('/api/admin/users?q=zainab')).status, 403);
    assert.equal((await editor.post('/api/admin/premium/grant', { userId: z.userId, months: 3, note: 'Not allowed' })).status, 403);

    const first = await admin.post('/api/admin/premium/grant', { userId: z.userId, months: 3, note: 'Regular contributor' });
    assert.equal(first.status, 201, first.text);
    assert.equal(first.json.extended, false);
    const notes = (await (await as('zainab@mmsplus.ng')).get('/api/notifications')).json.items;
    assert.ok(notes.some((n: { title: string }) => n.title === 'You are now verified on MMS PLUS'));

    const more = await admin.post('/api/admin/premium/grant', { userId: z.userId, months: 6, note: 'Renewed by the desk' });
    assert.equal(more.json.extended, true);
    const days = (new Date(more.json.until).getTime() - Date.now()) / 86_400_000;
    assert.ok(days > 270 && days < 280, `nine months in all, got ${days.toFixed(0)} days`);
    const row = (await admin.get('/api/admin/overview')).json.wallets.find((u: { userId: string }) => u.userId === z.userId);
    assert.equal(row.verifiedUntil, more.json.until);
    assert.equal((await admin.post('/api/admin/premium/grant', { months: 3, note: 'Nobody chosen' })).status, 400);

    assert.equal((await admin.post('/api/admin/premium/revoke', { userId: z.userId, note: 'Test over' })).status, 200);
    assert.equal((await admin.get('/api/admin/users?q=zainab@')).json.users[0].verifiedUntil, null);
  });

  test('a payment nobody confirmed upgrades the member by itself, with no admin', async () => {
    const statusOf = async (ref: string) => (await srv.db.one<{ status: string }>('SELECT status FROM premium_payments WHERE payment_ref = $1', [ref]))!.status;

    // Paid, never came back to the return page, no webhook: pressing Review my draft lets them in.
    const zainab = await as('zainab@mmsplus.ng');
    const first = await zainab.post('/api/premium/checkout', { months: 3 });
    assert.equal(first.status, 201, first.text);
    assert.equal((await zainab.post('/api/creator/ai/review', draft)).status, 402, 'not paid yet: still asked to upgrade');
    srv.ai.calls.length = 0;
    srv.paystack.outcomes.set(first.json.reference, { status: 'abandoned' });
    await srv.db.query("UPDATE premium_payments SET checked_at = now() - interval '5 minutes' WHERE payment_ref = $1", [first.json.reference]);
    assert.equal((await zainab.post('/api/creator/ai/review', draft)).status, 402);
    assert.equal(await statusOf(first.json.reference), 'abandoned');
    // The bank transfer lands later: an abandoned checkout is still checked, two minutes on.
    srv.paystack.outcomes.set(first.json.reference, { status: 'success' });
    assert.equal((await zainab.post('/api/creator/ai/review', draft)).status, 402, 'asked again too soon');
    await srv.db.query("UPDATE premium_payments SET checked_at = now() - interval '5 minutes' WHERE payment_ref = $1", [first.json.reference]);
    const review = await zainab.post('/api/creator/ai/review', draft);
    assert.equal(review.status, 200, review.text);
    assert.equal(await statusOf(first.json.reference), 'verified');

    // The next visit to any page: the session check confirms it.
    const visitor = await as('exhausted@mmsplus.ng');
    const second = await visitor.post('/api/premium/checkout', { months: 3 });
    assert.equal(second.status, 201, second.text);
    srv.paystack.outcomes.set(second.json.reference, { status: 'success' });
    const me = (await visitor.get('/api/auth/me')).json.user;
    assert.equal(me.premium.active, true);
    assert.equal(await statusOf(second.json.reference), 'verified');

    // Nobody visits: the half-hourly check confirms it.
    const amaka = await as('reader@mmsplus.ng');
    const third = await amaka.post('/api/premium/checkout', { months: 3 });
    srv.paystack.outcomes.set(third.json.reference, { status: 'success' });
    const cron = (url: string) => fetch(`${srv.baseUrl}${url}`, { headers: { Authorization: 'Bearer cron-test-secret' } }).then((r) => r.json());
    const run = await cron('/api/cron/payment-check');
    assert.equal(run.premiumConfirmed, 1);
    assert.equal(await statusOf(third.json.reference), 'verified');
    assert.equal((await cron('/api/cron/payment-check')).premiumChecked, 0, 'each payment is asked about at most every two minutes');
    assert.equal((await fetch(`${srv.baseUrl}/api/cron/payment-check`)).status, 401);
  });

  test('fees passed on to the payer still count, and staff see what Paystack said', async () => {
    const statusOf = async (ref: string) => (await srv.db.one<{ status: string }>('SELECT status FROM premium_payments WHERE payment_ref = $1', [ref]))!.status;
    const hook = (body: object, signature?: string) => {
      const raw = JSON.stringify(body);
      return fetch(`${srv.baseUrl}/api/webhooks/paystack`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-paystack-signature': signature ?? srv.paystack.sign(raw) },
        body: raw,
      });
    };
    const admin = await as('admin@mmsplus.ng');
    const before = (await admin.get('/api/admin/premium')).json;
    assert.match(before.webhook.url, /^https?:\/\/.+\/api\/webhooks\/paystack$/);

    // Paystack charged the price plus its fee: Premium is still given.
    const zainab = await as('zainab@mmsplus.ng');
    const paid = await zainab.post('/api/premium/checkout', { months: 3 });
    srv.paystack.outcomes.set(paid.json.reference, { status: 'success', amount: 600_000 + 10_000 });
    const notice = await hook({ event: 'charge.success', data: { reference: paid.json.reference } });
    assert.equal(notice.status, 200);
    assert.equal(await statusOf(paid.json.reference), 'verified');

    // Less than the price is never accepted.
    const short = await zainab.post('/api/premium/checkout', { months: 3 });
    srv.paystack.outcomes.set(short.json.reference, { status: 'success', amount: 500_000 });
    assert.equal((await zainab.post('/api/premium/verify', { reference: short.json.reference })).json.status, 'failed');

    // A checkout the payer has not finished: staff read Paystack's answer and can ask again.
    const open = await zainab.post('/api/premium/checkout', { months: 6 });
    srv.paystack.outcomes.set(open.json.reference, { status: 'ongoing' });
    const asked = await admin.post(`/api/admin/premium/payments/${open.json.reference}/check`, {});
    assert.equal(asked.status, 200, asked.text);
    assert.equal(asked.json.paystackStatus, 'ongoing');
    const listed = (await admin.get('/api/admin/premium')).json;
    const row = listed.payments.find((p: { ref: string }) => p.ref === open.json.reference);
    assert.equal(row.paystackStatus, 'ongoing');
    assert.ok(row.checkedAt);
    assert.ok(listed.webhook.lastReceivedAt, 'the notice above was recorded');
    srv.paystack.outcomes.set(open.json.reference, { status: 'success' });
    assert.equal((await admin.post(`/api/admin/premium/payments/${open.json.reference}/check`, {})).json.status, 'verified');

    // A notice signed with another key (a Test-mode webhook against Live keys) is turned away and shown.
    assert.equal((await hook({}, 'bad-signature')).status, 401);
    assert.equal((await admin.get('/api/admin/premium')).json.webhook.lastRejectedAt, null, 'random posts are not mistaken for payment notices');
    assert.equal((await hook({ event: 'charge.success', data: { reference: 'x' } }, 'bad-signature')).status, 401);
    assert.ok((await admin.get('/api/admin/premium')).json.webhook.lastRejectedAt);
    const editor = await as('editor@mmsplus.ng');
    assert.equal((await editor.post(`/api/admin/premium/payments/${open.json.reference}/check`, {})).status, 403);
  });
});

describe('business sign-up and verification', () => {
  test('the shared rules tidy what people type and explain what is wrong', () => {
    assert.deepEqual(checkWebsite('www.example.com'), { ok: true, value: 'https://www.example.com' });
    assert.equal(checkWebsite('example').ok, false);
    assert.equal(checkWebsite('mailto:hi@example.com').ok, false);
    assert.deepEqual(checkPhone('0803 123 4567', 'NG'), { ok: true, value: '+2348031234567' });
    assert.equal(checkPhone('+233 24 123 4567', 'NG').ok, true, 'a foreign number keeps its own rules');
    assert.equal(checkPhone('0803 123', 'NG').ok, false);
    assert.deepEqual(checkRegistration('rc123456', 'NG'), { ok: true, value: 'RC 123456' });
    assert.equal(checkRegistration('123456', 'NG').ok, false);
    assert.equal(checkAdLink('http://example.com').ok, false);
  });

  const business = {
    businessName: 'Harbour Freight Ltd',
    category: 'Marine and Blue Economy',
    website: 'harbourfreight.ng',
    phone: '0803 123 4567',
    businessEmail: 'ads@harbourfreight.ng',
    contactName: 'Ife Ade',
    registrationNumber: 'rc 765432',
    address: '12 Wharf Road, Apapa',
    city: 'Lagos',
    country: 'NG',
    acceptTerms: true,
  };
  let accountId = '';

  test('a business signs up, is asked for changes with reasons, resubmits and is verified', async () => {
    const amaka = await as('reader@mmsplus.ng');
    const categories = (await amaka.get('/api/ads/categories')).json.categories.map((c: { label: string }) => c.label);
    assert.ok(categories.includes(business.category), `seeded categories include ${business.category}`);
    assert.equal(categories.length, 24, 'the agreed list of 24, with Other added by the form');
    assert.deepEqual(categories.slice(0, 3), ['Marine and Blue Economy', 'Offshore services', 'Logistics and haulage']);

    const badSite = await amaka.post('/api/ads/accounts', { ...business, website: 'harbourfreight' });
    assert.equal(badSite.status, 400);
    assert.equal(badSite.json.field, 'website');
    const badPhone = await amaka.post('/api/ads/accounts', { ...business, phone: '0803' });
    assert.equal(badPhone.json.field, 'phone');
    assert.equal((await amaka.post('/api/ads/accounts', { ...business, category: 'Made up' })).json.field, 'category');
    assert.equal((await amaka.post('/api/ads/accounts', { ...business, acceptTerms: false })).status, 400);

    const created = await amaka.post('/api/ads/accounts', business);
    assert.equal(created.status, 201, created.text);
    const acct = created.json.account;
    accountId = acct.id;
    assert.equal(acct.verificationStatus, 'pending');
    assert.equal(acct.website, 'https://harbourfreight.ng');
    assert.equal(acct.phone, '+2348031234567');
    assert.equal(acct.registrationNumber, 'RC 765432');

    // Verifying businesses is a super admin's call; editors work on stories only.
    const editor = await as('editor@mmsplus.ng');
    assert.equal((await editor.get('/api/admin/advertisers?status=pending')).status, 403);
    assert.equal((await editor.post(`/api/admin/advertisers/${accountId}/verify`)).status, 403);
    const superAdmin = await as('admin@mmsplus.ng');
    const queue = (await superAdmin.get('/api/admin/advertisers?status=pending')).json;
    assert.ok(queue.accounts.some((a: { id: string }) => a.id === accountId));
    assert.ok(queue.counts.pending >= 1);
    const detail = (await superAdmin.get(`/api/admin/advertisers/${accountId}`)).json;
    assert.ok(detail.risks.some((r: { label: string }) => r.label === 'No documents uploaded'), JSON.stringify(detail.risks));

    assert.equal((await superAdmin.post(`/api/admin/advertisers/${accountId}/reject`, {})).status, 400, 'a rejection needs a reason');
    const rejected = await superAdmin.post(`/api/admin/advertisers/${accountId}/reject`, { reasons: ['website'], note: 'The site does not load.' });
    assert.equal(rejected.json.status, 'rejected');
    const mail = srv.email.last('advertiser_verification')!;
    assert.equal(mail.to, 'reader@mmsplus.ng');
    assert.equal(mail.approved, false);
    assert.equal(mail.reasons?.length, 1);

    const mine = (await amaka.get('/api/ads/accounts')).json.accounts.find((a: { id: string }) => a.id === accountId);
    assert.equal(mine.verificationStatus, 'rejected');
    assert.deepEqual(mine.rejectionReasons, ['website']);

    const fixed = await amaka.patch(`/api/ads/accounts/${accountId}`, { ...business, website: 'https://www.harbourfreight.ng' });
    assert.equal(fixed.status, 200, fixed.text);
    assert.equal(fixed.json.account.verificationStatus, 'pending');
    assert.equal(fixed.json.account.resubmissions, 1);

    assert.equal((await superAdmin.post(`/api/admin/advertisers/${accountId}/verify`)).json.status, 'verified');
    const history = (await amaka.get(`/api/ads/accounts/${accountId}/history`)).json.events.map((e: { status: string }) => e.status);
    assert.deepEqual(history.slice(0, 4).reverse(), ['submitted', 'rejected', 'resubmitted', 'verified']);

    // Contact changes keep the badge; a new name sends it back for checks.
    const phone = await amaka.patch(`/api/ads/accounts/${accountId}`, { ...business, website: 'https://www.harbourfreight.ng', phone: '0803 765 4321' });
    assert.equal(phone.json.account.verificationStatus, 'verified');
    const renamed = await amaka.patch(`/api/ads/accounts/${accountId}`, { ...business, website: 'https://www.harbourfreight.ng', businessName: 'Harbour Freight Group' });
    assert.equal(renamed.json.account.verificationStatus, 'pending');
    await superAdmin.post(`/api/admin/advertisers/${accountId}/verify`);
  });

  test('a suspended business cannot lift its own suspension by editing', async () => {
    const superAdmin = await as('admin@mmsplus.ng');
    assert.equal((await superAdmin.post(`/api/admin/advertisers/${accountId}/suspend`, { note: 'Suspicious payments.' })).json.status, 'suspended');
    const amaka = await as('reader@mmsplus.ng');
    const edited = await amaka.patch(`/api/ads/accounts/${accountId}`, { ...business, businessName: 'Harbour Freight Group', website: 'https://www.harbourfreight.ng' });
    assert.equal(edited.json.account.verificationStatus, 'suspended');
    assert.equal((await superAdmin.post(`/api/admin/advertisers/${accountId}/reinstate`)).json.status, 'verified', 'a business verified before goes straight back');
  });

  test('super admins manage the categories; one in use can be renamed but not deleted', async () => {
    const editor = await as('editor@mmsplus.ng');
    assert.equal((await editor.post('/api/admin/ad-categories', { label: 'Port Equipment' })).status, 403, 'editors work on stories only');
    const superAdmin = await as('admin@mmsplus.ng');
    const added = await superAdmin.post('/api/admin/ad-categories', { label: 'Port Equipment' });
    assert.equal(added.status, 201, added.text);
    assert.equal((await superAdmin.post('/api/admin/ad-categories', { label: 'Port Equipment' })).status, 409);
    assert.equal((await superAdmin.post('/api/admin/ad-categories', { label: 'Other' })).status, 400);
    assert.equal((await superAdmin.delete(`/api/admin/ad-categories/${added.json.id}`)).status, 200);

    const list = (await superAdmin.get('/api/admin/ad-categories')).json.categories;
    const used = list.find((c: { label: string }) => c.label === business.category);
    assert.ok(used.accounts >= 1);
    assert.equal((await superAdmin.delete(`/api/admin/ad-categories/${used.id}`)).status, 409);
    await superAdmin.patch(`/api/admin/ad-categories/${used.id}`, { label: 'Marine, blue economy and shipping' });
    const acct = (await (await as('reader@mmsplus.ng')).get('/api/ads/accounts')).json.accounts.find((a: { id: string }) => a.id === accountId);
    assert.equal(acct.category, 'Marine, blue economy and shipping', 'businesses keep their category under its new name');
  });
});

describe('ad balance refunds', () => {
  test('an owner asks for unused balance back; finance pays it and the ledger records it', async () => {
    const tolu = await as('advertiser@mmsplus.ng');
    const biz = (await tolu.get('/api/ads/accounts')).json.accounts.find((a: { kind: string }) => a.kind === 'business');
    const admin = await as('admin@mmsplus.ng');
    await admin.post(`/api/admin/ad-accounts/${biz.id}/adjust`, { amountNaira: 3000, note: 'Credit for the refund test' });
    const balance = (await tolu.get(`/api/ads/accounts/${biz.id}/billing`)).json.account.balanceNaira;
    assert.ok(balance >= 3000, `balance is ${balance}`);

    const tooMuch = await tolu.post(`/api/ads/accounts/${biz.id}/refund-requests`, { amountNaira: balance + 1, reason: 'Campaign ended', bankDetails: 'GTBank 0123456789 Tolu Ads' });
    assert.equal(tooMuch.status, 400);
    const asked = await tolu.post(`/api/ads/accounts/${biz.id}/refund-requests`, { amountNaira: 2000, reason: 'Campaign ended', bankDetails: 'GTBank 0123456789 Tolu Ads' });
    assert.equal(asked.status, 201, asked.text);
    assert.equal(srv.email.last('ad_refund_request')?.status, 'received');
    assert.equal((await tolu.post(`/api/ads/accounts/${biz.id}/refund-requests`, { amountNaira: 100, reason: 'Again please', bankDetails: 'GTBank 0123456789 Tolu Ads' })).status, 409, 'one open request at a time');

    const finance = await as('finance@mmsplus.ng');
    const open = (await finance.get('/api/admin/ad-refund-requests')).json.requests;
    assert.ok(open.some((r: { id: string }) => r.id === asked.json.request.id));
    assert.equal((await (await as('editor@mmsplus.ng')).get('/api/admin/ad-refund-requests')).status, 403);
    const paid = await finance.post(`/api/admin/ad-refund-requests/${asked.json.request.id}/pay`, { payoutReference: 'TRF-0001' });
    assert.equal(paid.status, 200, paid.text);
    assert.equal(paid.json.balanceNaira, balance - 2000);
    const billing = (await tolu.get(`/api/ads/accounts/${biz.id}/billing`)).json;
    assert.ok(billing.ledger.some((l: { entryType: string; amountNaira: number }) => l.entryType === 'refund' && l.amountNaira === -2000));
    assert.equal((await finance.post(`/api/admin/ad-refund-requests/${asked.json.request.id}/pay`, { payoutReference: 'TRF-0002' })).status, 409, 'paid once');
  });

  test('the overview and low-balance alert', async () => {
    const tolu = await as('advertiser@mmsplus.ng');
    const biz = (await tolu.get('/api/ads/accounts')).json.accounts.find((a: { kind: string }) => a.kind === 'business');
    const overview = await tolu.get(`/api/ads/accounts/${biz.id}/overview`);
    assert.equal(overview.status, 200, overview.text);
    assert.equal(overview.json.totals.balanceNaira, overview.json.account.balanceNaira);
    assert.equal(overview.json.refundRequest.status, 'paid', 'the answer stays on the overview for a while');
    const alert = await tolu.patch(`/api/ads/accounts/${biz.id}/alerts`, { lowBalanceNaira: 500_000 });
    assert.equal(alert.status, 200, alert.text);

    // Only accounts with something running are warned, once, until the funds recover.
    await srv.db.query("UPDATE ad_accounts SET low_balance_kobo = 0 WHERE id <> $1", [biz.id]);
    await srv.db.query("UPDATE campaigns SET status = 'completed' WHERE account_id = $1", [biz.id]);
    assert.equal(await alertLowBalances(srv.ctx), 0, 'nothing running, so no alert');
    await srv.db.query("UPDATE campaigns SET status = 'active' WHERE id = 'cmp-harbourline-clearing'");
    assert.equal(await alertLowBalances(srv.ctx), 1);
    assert.equal(srv.email.last('ad_low_balance')?.to, 'advertiser@mmsplus.ng');
    assert.equal(await alertLowBalances(srv.ctx), 0, 'not twice');
    await tolu.patch(`/api/ads/accounts/${biz.id}/alerts`, { lowBalanceNaira: 100 });
    await alertLowBalances(srv.ctx);
    assert.equal((await srv.db.one<{ at: string | null }>('SELECT low_balance_alerted_at AS at FROM ad_accounts WHERE id = $1', [biz.id]))?.at, null, 'reset once above the line');
    await srv.db.query("UPDATE campaigns SET status = 'completed' WHERE id = 'cmp-harbourline-clearing'");
  });
});

describe('AI writing help for advertisers', () => {
  test('a business sees the AI tools; without Premium it is asked to upgrade, with Premium it gets drafts', async () => {
    const tolu = await as('advertiser@mmsplus.ng');
    const me = (await tolu.get('/api/auth/me')).json.user;
    assert.notEqual(me.premium?.active, true, 'the advertiser starts without Premium');
    const biz = (await tolu.get('/api/ads/accounts')).json.accounts.find((a: { kind: string }) => a.kind === 'business');
    const ask = {
      accountId: biz.id,
      objective: 'leads',
      format: 'image',
      brief: 'Customs clearing at Apapa within 48 hours',
      headline: '',
      body: '',
      ctaLabel: 'Learn more',
      destinationUrl: 'harbourline.ng/quote?utm_source=mmsplus',
      articleId: null,
    };
    srv.ai.calls.length = 0;
    // Like the writers' tools: the invitation to upgrade comes first, whatever else is missing.
    const free = await tolu.post('/api/ads/ai/copy', ask);
    assert.equal(free.status, 402, free.text);
    assert.equal(free.json.needsPremium, true);
    const freeBlurb = await tolu.post('/api/ads/ai/describe', { businessName: '', category: '' });
    assert.equal(freeBlurb.status, 402, freeBlurb.text);
    assert.equal(freeBlurb.json.needsPremium, true);
    assert.equal(srv.ai.calls.length, 0, 'nothing reaches the AI without Premium');

    const admin = await as('admin@mmsplus.ng');
    const granted = await admin.post('/api/admin/premium/grant', { userId: me.id, months: 3, note: 'Advertiser on Premium' });
    assert.equal(granted.status, 201, granted.text);
    const r = await tolu.post('/api/ads/ai/copy', ask);
    assert.equal(r.status, 200, r.text);
    const [first, second, third] = r.json.copy.options;
    assert.equal(r.json.copy.options.length, 3);
    assert.deepEqual(first, { headline: 'Clear your cargo at Apapa in 48 hours', body: 'We handle the customs paperwork so your goods leave the port sooner.', ctaLabel: 'Get a quote' });
    const long = (FAKE_AI_REPLIES.ad_copy as { options: Array<{ headline: string }> }).options[1].headline;
    assert.ok(second.headline.length <= 90 && long.startsWith(second.headline) && long[second.headline.length] === ' ', `cut at a word: ${second.headline}`);
    assert.ok(second.ctaLabel.length <= 24, 'buttons fit');
    assert.equal(third.ctaLabel, 'Learn more', 'an empty button gets the usual label');
    assert.equal(r.json.copy.note, 'Add a price or a turnaround you can promise.');
    assert.equal(r.json.copy.remainingToday, 199, 'the same allowance as writers’ writing help');
    const sent = srv.ai.calls.at(-1)!.body;
    assert.equal(sent.response_format.json_schema.name, 'ad_copy');
    assert.match(sent.messages[0].content, /ARCON/);
    assert.match(sent.messages[0].content, /Never invent prices/);
    const prompt: string = sent.messages[1].content;
    assert.match(prompt, new RegExp(`^Business: ${biz.businessName}$`, 'm'), 'it works from the business on file');
    assert.match(prompt, /Customs clearing at Apapa within 48 hours/);
    assert.match(prompt, /^Where readers go: harbourline\.ng\/quote$/m, 'the link without its tracking tags');
    assert.match(prompt, /^Goal of the ad: Leads/m);

    const improve = await tolu.post('/api/ads/ai/copy', { ...ask, brief: '', headline: 'Fast customs clearing', body: 'Call us.' });
    assert.equal(improve.status, 200, improve.text);
    assert.match(srv.ai.calls.at(-1)!.body.messages[1].content, /The advertiser's draft, to improve on:\nHeadline: Fast customs clearing\nText: Call us\./);
    assert.equal((await tolu.post('/api/ads/ai/copy', { ...ask, format: 'sponsored_story' })).status, 400, 'a sponsored story needs the story');
    assert.equal((await tolu.post('/api/ads/ai/copy', { ...ask, brief: 'x'.repeat(601) })).status, 400);

    // Only the people who write the business's ads.
    const amaka = await as('reader@mmsplus.ng');
    assert.equal((await amaka.post('/api/ads/ai/copy', ask)).status, 404, 'not her business');
    await tolu.post(`/api/ads/accounts/${biz.id}/members`, { email: 'reader@mmsplus.ng', role: 'viewer' });
    assert.equal((await amaka.post('/api/ads/ai/copy', ask)).status, 403, 'viewers only see reports');
    const amakaId = (await srv.db.one<{ id: string }>("SELECT id FROM users WHERE email = 'reader@mmsplus.ng'"))!.id;
    await tolu.delete(`/api/ads/accounts/${biz.id}/members/${amakaId}`);
    // Premium is personal: a new manager without it is asked to upgrade.
    const bola = srv.client();
    const reg = await bola.post('/api/auth/register', { name: 'Bola Manager', email: 'bola@example.com', password: 'bola-password-1', acceptTerms: true });
    assert.equal(reg.status, 201, reg.text);
    await tolu.post(`/api/ads/accounts/${biz.id}/members`, { email: 'bola@example.com', role: 'manager' });
    const manager = await bola.post('/api/ads/ai/copy', ask);
    assert.equal(manager.status, 402, 'a manager without Premium is asked to upgrade');
    assert.equal(manager.json.needsPremium, true);
    await tolu.delete(`/api/ads/accounts/${biz.id}/members/${reg.json.user.id}`);
  });

  test('the AI drafts the business description from the details on the form', async () => {
    const tolu = await as('advertiser@mmsplus.ng');
    const d = await tolu.post('/api/ads/ai/describe', { businessName: 'Harbourline Logistics', category: 'Logistics and haulage', city: 'Lagos', country: 'NG', description: 'we clear goods at the ports' });
    assert.equal(d.status, 200, d.text);
    assert.deepEqual(d.json.blurb.options, ['We clear goods through Apapa and Tin Can ports for importers across Lagos.', 'Harbourline clears goods for importers in Lagos.']);
    const prompt: string = srv.ai.calls.at(-1)!.body.messages[1].content;
    assert.equal(srv.ai.calls.at(-1)!.body.response_format.json_schema.name, 'business_blurb');
    assert.match(prompt, /^Based in: Lagos, Nigeria$/m);
    assert.match(prompt, /The owner's draft:\nwe clear goods at the ports/);
    assert.match(srv.ai.calls.at(-1)!.body.messages[0].content, /Never invent years/);
    assert.equal((await tolu.post('/api/ads/ai/describe', { businessName: 'Harbourline', category: '' })).status, 400, 'it needs the name and what the business does');
    assert.equal((await tolu.post('/api/ads/ai/describe', { businessName: 'Harbourline', category: 'Other', categoryOther: '' })).status, 400);

    // Counted on its own, with its own daily allowance.
    const toluId = (await srv.db.one<{ id: string }>("SELECT id FROM users WHERE email = 'advertiser@mmsplus.ng'"))!.id;
    const counted = await srv.db.query<{ feature: string; n: number }>("SELECT feature, count(*)::int AS n FROM ai_usage WHERE user_id = $1 AND ok GROUP BY feature", [toluId]);
    assert.deepEqual(counted.map((c) => [c.feature, c.n]), [['ad_assist', 3]]);
    const admin = await as('admin@mmsplus.ng');
    assert.ok((await admin.get('/api/admin/ai')).json.usage.last30.adAssists >= 3);
    await srv.db.query(
      "INSERT INTO ai_usage (id, user_id, feature, ok) SELECT 'aiu-cap-' || g, $1, 'ad_assist', true FROM generate_series(1, 197) g",
      [toluId]
    );
    const capped = await tolu.post('/api/ads/ai/describe', { businessName: 'Harbourline Logistics', category: 'Logistics and haulage' });
    assert.equal(capped.status, 429, capped.text);
    assert.match(capped.json.error, /today’s 200 AI writing helps/);
    await srv.db.query("DELETE FROM ai_usage WHERE id LIKE 'aiu-cap-%'");
  });
});
