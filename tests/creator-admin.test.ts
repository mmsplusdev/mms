import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { startTestServer, THURSDAY, WEDNESDAY, type TestClient, type TestServer } from './helpers.ts';

let srv: TestServer;
let admin: TestClient;
before(async () => {
  srv = await startTestServer();
  admin = srv.client();
  await admin.login('admin@mmsplus.ng');
});
after(async () => {
  await srv.close();
});

const story = {
  title: 'Apapa Gridlock: What the New Call-Up System Changed',
  subtitle: 'Truck queues, e-call-up slots and the economics of port access roads.',
  category: 'Single story',
  readTimeMinutes: 5,
  previewContent: 'For years, the drive into Apapa was measured in days rather than hours. ' + 'x'.repeat(20),
  fullContent: '## The queue\n\nThe electronic call-up system promised order. **Did it deliver?**\n\n' + 'Detailed reporting. '.repeat(10),
  // The submission form: a 100 to 200 word summary, the story format and every declaration ticked.
  summary: Array.from({ length: 120 }, (_, i) => `word${i}`).join(' '),
  storyFormat: 'short',
  declarations: ['ownership', 'original', 'ai_check', 'human_review', 'approval'],
};

describe('creator studio and moderation', () => {
  test('draft → submit → admin sends back → resubmit → approve publishes it', async () => {
    const chidi = srv.client();
    await chidi.login('creator@mmsplus.ng');

    const draft = await chidi.post('/api/creator/articles', { ...story, action: 'draft' });
    assert.equal(draft.status, 201);
    assert.equal(draft.json.status, 'draft');
    const id = draft.json.articleId;
    // Drafts are not public.
    assert.equal((await srv.client().get(`/api/articles/${id}`)).status, 404);

    const submitted = await chidi.put(`/api/creator/articles/${id}`, { ...story, action: 'submit' });
    assert.equal(submitted.json.status, 'pending_review');

    const queue = await admin.get('/api/admin/articles?status=pending_review');
    assert.ok(queue.json.articles.some((a: { id: string }) => a.id === id));

    const rejected = await admin.post(`/api/admin/articles/${id}/reject`, { note: 'Please cite the NPA figures.' });
    assert.equal(rejected.status, 200);
    assert.equal(srv.email.last('article_rejected')?.to, 'creator@mmsplus.ng');
    const mine = await chidi.get(`/api/creator/articles/${id}`);
    assert.equal(mine.json.article.status, 'rejected');
    assert.equal(mine.json.article.reviewNote, 'Please cite the NPA figures.');

    await chidi.put(`/api/creator/articles/${id}`, { ...story, fullContent: story.fullContent + ' NPA data added.', action: 'submit' });
    const approved = await admin.post(`/api/admin/articles/${id}/approve`);
    assert.equal(approved.status, 200);
    assert.equal(srv.email.last('article_approved')?.to, 'creator@mmsplus.ng');
    assert.equal((await srv.client().get(`/api/articles/${id}`)).status, 200);
  });

  test('the submission form needs a 100–200 word summary, a story format, a chapter number and every declaration', async () => {
    const chidi = srv.client();
    await chidi.login('creator@mmsplus.ng');
    const send = (patch: Record<string, unknown>) => chidi.post('/api/creator/articles', { ...story, ...patch, action: 'submit' });

    const short = await send({ summary: 'Too short to help an editor.' });
    assert.equal(short.status, 400);
    assert.match(short.json.error, /summary is 6 words/);
    assert.equal((await send({ summary: Array.from({ length: 201 }, () => 'w').join(' ') })).status, 400);
    assert.match((await send({ storyFormat: null })).json.error, /story format/);
    assert.match((await send({ storyFormat: 'chapter' })).json.error, /chapter number/);
    assert.match((await send({ declarations: ['ownership', 'original'] })).json.error, /author declaration/);
    // Drafts can be saved with the form half filled in.
    assert.equal((await chidi.post('/api/creator/articles', { ...story, summary: '', storyFormat: null, declarations: [], action: 'draft' })).status, 201);

    const ok = await send({ storyFormat: 'chapter', chapterNumber: 3, isContinuation: true });
    assert.equal(ok.status, 201);
    assert.equal(ok.json.status, 'pending_review');
    const mine = (await chidi.get(`/api/creator/articles/${ok.json.articleId}`)).json.article;
    assert.equal(mine.storyFormat, 'chapter');
    assert.equal(mine.chapterNumber, 3);
    assert.equal(mine.declarations.length, 5);
    assert.equal(mine.rightsDeclared, true);

    // The editors see the form, the writer's contact details and the automated quality check.
    const row = (await admin.get('/api/admin/articles')).json.articles.find((a: { id: string }) => a.id === ok.json.articleId);
    assert.ok(row, 'the new submission is in the default queue');
    assert.equal(row.authorEmail, 'creator@mmsplus.ng');
    assert.equal(row.declarationsAccepted, true);
    assert.equal(row.qualityCheck.summaryWords, 120);
    assert.ok(row.qualityCheck.checks.some((c: { id: string; result: string }) => c.id === 'summary' && c.result === 'pass'));
    assert.ok(row.qualityCheck.checks.some((c: { id: string }) => c.id === 'originality'));
  });

  test('copied text is flagged by the quality check', async () => {
    const chidi = srv.client();
    await chidi.login('creator@mmsplus.ng');
    const original = (await srv.client().get('/api/articles/art-lekki-corridor')).json.article;
    const copied = await chidi.post('/api/creator/articles', { ...story, title: 'A familiar story', previewContent: original.previewContent, action: 'submit' });
    assert.equal(copied.status, 201);
    const row = (await admin.get('/api/admin/articles')).json.articles.find((a: { id: string }) => a.id === copied.json.articleId);
    const originality = row.qualityCheck.checks.find((c: { id: string }) => c.id === 'originality');
    assert.notEqual(originality.result, 'pass');
    assert.equal(row.qualityCheck.closestMatch.articleId, 'art-lekki-corridor');
  });

  test('review statuses: submitted → under review → approved → published, and a final rejection', async () => {
    const chidi = srv.client();
    await chidi.login('creator@mmsplus.ng');
    const status = async (id: string) => (await chidi.get(`/api/creator/articles/${id}`)).json.article.status;

    const a = (await chidi.post('/api/creator/articles', { ...story, title: 'Status walk-through story', action: 'submit' })).json.articleId;
    assert.equal((await admin.post(`/api/admin/articles/${a}/start-review`)).json.status, 'in_review');
    assert.equal(await status(a), 'in_review');
    assert.equal((await admin.post(`/api/admin/articles/${a}/approve`, { publish: false })).json.status, 'approved');
    assert.equal(await status(a), 'approved');
    assert.equal((await srv.client().get(`/api/articles/${a}`)).status, 404, 'approved is not live yet');
    assert.equal((await admin.post(`/api/admin/articles/${a}/approve`)).json.status, 'published');
    assert.equal((await srv.client().get(`/api/articles/${a}`)).status, 200);

    const b = (await chidi.post('/api/creator/articles', { ...story, title: 'A story the editors turn down', action: 'submit' })).json.articleId;
    const declined = await admin.post(`/api/admin/articles/${b}/decline`, { note: 'We covered this last week.' });
    assert.equal(declined.json.status, 'declined');
    assert.equal(srv.email.last('article_declined')?.to, 'creator@mmsplus.ng');
    assert.equal((await chidi.put(`/api/creator/articles/${b}`, { ...story, action: 'submit' })).status, 409);
    // A final rejection can be appealed.
    const appeal = await chidi.post('/api/appeals', { targetType: 'article', targetId: b, message: 'This story has new interviews the earlier one did not.' });
    assert.equal(appeal.status, 201);
  });

  test('creators cannot edit someone else’s article', async () => {
    const zainab = srv.client();
    await zainab.login('zainab@mmsplus.ng');
    const res = await zainab.put('/api/creator/articles/art-lekki-corridor', { ...story, action: 'draft' });
    assert.equal(res.status, 403);
  });

  test('articles readers paid for can be archived but not deleted', async () => {
    const chidi = srv.client();
    await chidi.login('creator@mmsplus.ng');
    assert.equal((await chidi.delete('/api/creator/articles/art-lekki-corridor')).status, 409);

    // A reader who paid keeps access to an archived story; new readers cannot find it.
    assert.equal((await chidi.post('/api/creator/articles/art-opinion-single-window/archive')).status, 200);
    const amaka = srv.client();
    await amaka.login('reader@mmsplus.ng');
    const kept = await amaka.get('/api/articles/art-opinion-single-window');
    assert.equal(kept.status, 200);
    assert.equal(kept.json.article.access, 'unlocked');
    assert.equal((await srv.client().get('/api/articles/art-opinion-single-window')).status, 404);
    assert.equal((await chidi.post('/api/creator/articles/art-opinion-single-window/restore')).json.status, 'published');

    // An unpaid draft can be deleted.
    const d = await chidi.post('/api/creator/articles', { ...story, title: 'Throwaway draft headline', action: 'draft' });
    assert.equal((await chidi.delete(`/api/creator/articles/${d.json.articleId}`)).status, 200);
  });

  test('readers cannot reach creator or admin endpoints', async () => {
    const reader = srv.client();
    await reader.login('reader@mmsplus.ng');
    assert.equal((await reader.get('/api/creator/dashboard')).status, 403);
    assert.equal((await reader.get('/api/admin/overview')).status, 403);
    assert.equal((await reader.post('/api/creator/articles', { ...story })).status, 403);
  });
});

describe('creator payouts', () => {
  test('bank list and account-name check come from Paystack', async () => {
    const chidi = srv.client();
    await chidi.login('creator@mmsplus.ng');
    const banks = await chidi.get('/api/creator/banks');
    assert.deepEqual(banks.json.banks.map((b: { code: string }) => b.code), ['044', '058']);
    const ok = await chidi.post('/api/creator/resolve-account', { accountNumber: '0123456789', bankCode: '058' });
    assert.equal(ok.json.accountName, 'CHIDI OKAFOR');
    const bad = await chidi.post('/api/creator/resolve-account', { accountNumber: '0000000000', bankCode: '058' });
    assert.equal(bad.status, 400);
  });

  test('minimum amount and balance are enforced', async () => {
    srv.setNow(THURSDAY);
    const chidi = srv.client();
    await chidi.login('creator@mmsplus.ng');
    const dash = await chidi.get('/api/creator/dashboard');
    assert.ok(dash.json.metrics.withdrawableBalanceNaira >= 10_000, `withdrawable ${dash.json.metrics.withdrawableBalanceNaira}`);
    const low = await chidi.post('/api/creator/withdrawals', {
      amountNaira: 5_000, bankCode: '058', bankName: 'Guaranty Trust Bank', accountNumber: '0123456789', accountName: 'Chidi Okafor',
    });
    assert.equal(low.status, 400);
    const tooMuch = await chidi.post('/api/creator/withdrawals', {
      amountNaira: 10_000_000, bankCode: '058', bankName: 'Guaranty Trust Bank', accountNumber: '0123456789', accountName: 'Chidi Okafor',
    });
    assert.equal(tooMuch.status, 400);
    srv.setNow(null);
  });

  test('requests made before Thursday are scheduled for Thursday', async () => {
    srv.setNow(WEDNESDAY);
    const zainabWithdrawable = await srv.db.one<{ n: number }>("SELECT count(*)::int AS n FROM creator_earnings WHERE creator_id = 'usr-creator-zainab'");
    assert.ok(zainabWithdrawable);
    // Give Zainab enough cleared earnings for a minimum withdrawal.
    await srv.db.query(
      `INSERT INTO creator_earnings (id, earning_ref, reading_tx_id, creator_id, article_id, gross_kobo, creator_share_kobo, platform_share_kobo, created_at)
       VALUES ('ern-test-z', 'ERN-TEST-Z', 'READ-TX-TEST-Z', 'usr-creator-zainab', 'art-aviation-cargo-hubs', 1500000, 1200000, 300000, now() - interval '10 days')`
    );
    const zainab = srv.client();
    await zainab.login('zainab@mmsplus.ng');
    const res = await zainab.post('/api/creator/withdrawals', {
      amountNaira: 10_000, bankCode: '044', bankName: 'Access Bank', accountNumber: '0987654321', accountName: 'Zainab Bello',
    });
    assert.equal(res.status, 201);
    assert.equal(res.json.status, 'scheduled_thursday');
    srv.setNow(null);
  });

  test('Thursday request → admin pays via Paystack → webhook marks it paid', async () => {
    srv.setNow(THURSDAY);
    const chidi = srv.client();
    await chidi.login('creator@mmsplus.ng');
    const req = await chidi.post('/api/creator/withdrawals', {
      amountNaira: 10_000, bankCode: '058', bankName: 'Guaranty Trust Bank', accountNumber: '0123456789', accountName: 'whatever I type',
    });
    assert.equal(req.status, 201);
    assert.equal(req.json.status, 'pending');
    assert.equal(req.json.accountName, 'CHIDI OKAFOR', 'name comes from the bank, not the form');

    // The money is now reserved, so a second request for the rest fails.
    const again = await chidi.post('/api/creator/withdrawals', {
      amountNaira: 10_000, bankCode: '058', bankName: 'Guaranty Trust Bank', accountNumber: '0123456789', accountName: 'x',
    });
    assert.equal(again.status, 400);

    const queue = await admin.get('/api/admin/withdrawals');
    const w = queue.json.withdrawals.find((x: { creatorId: string; status: string }) => x.creatorId === 'usr-creator-chidi' && x.status === 'pending');
    const paid = await admin.post(`/api/admin/withdrawals/${w.id}/pay`);
    assert.equal(paid.status, 200);
    assert.equal(paid.json.withdrawal.status, 'processing');
    const transfer = srv.paystack.calls.find((c) => c.path === '/transfer')!.body as { amount: number; reference: string };
    assert.equal(transfer.amount, 1_000_000);
    assert.match(transfer.reference, /^[a-z0-9_]{16,50}$/);

    // Double click: second pay attempt is refused.
    assert.equal((await admin.post(`/api/admin/withdrawals/${w.id}/pay`)).status, 409);

    const raw = JSON.stringify({ event: 'transfer.success', data: { reference: transfer.reference } });
    const hook = await fetch(`${srv.baseUrl}/api/webhooks/paystack`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-paystack-signature': srv.paystack.sign(raw) },
      body: raw,
    });
    assert.equal(hook.status, 200);
    const row = await srv.db.one<{ status: string }>('SELECT status FROM creator_withdrawals WHERE id = $1', [w.id]);
    assert.equal(row?.status, 'paid');
    assert.equal(srv.email.last('withdrawal_paid')?.to, 'creator@mmsplus.ng');
    srv.setNow(null);
  });

  test('a failed transfer keeps the money reserved until an admin acts', async () => {
    const before = await srv.db.one<{ id: string }>("SELECT id FROM creator_withdrawals WHERE creator_id = 'usr-creator-zainab'");
    // Thursday job releases the scheduled request into the queue.
    srv.setNow(THURSDAY);
    const cron = await fetch(`${srv.baseUrl}/api/cron/thursday-payouts`, { headers: { Authorization: 'Bearer cron-test-secret' } });
    assert.equal(cron.status, 200);
    assert.equal((await cron.json()).released, 1);
    await admin.post(`/api/admin/withdrawals/${before!.id}/pay`);
    const ref = (await srv.db.one<{ provider_reference: string }>('SELECT provider_reference FROM creator_withdrawals WHERE id = $1', [before!.id]))!.provider_reference;
    const raw = JSON.stringify({ event: 'transfer.failed', data: { reference: ref, reason: 'Account closed' } });
    await fetch(`${srv.baseUrl}/api/webhooks/paystack`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-paystack-signature': srv.paystack.sign(raw) },
      body: raw,
    });
    const zainab = srv.client();
    await zainab.login('zainab@mmsplus.ng');
    const dash = await zainab.get('/api/creator/dashboard');
    assert.equal(dash.json.withdrawals[0].status, 'failed');
    assert.ok(dash.json.metrics.withdrawableBalanceNaira < 10_000);

    // Admin rejects it: the balance is released.
    assert.equal((await admin.post(`/api/admin/withdrawals/${before!.id}/reject`, { reason: 'Bank account closed; update your details.' })).status, 200);
    const after = await zainab.get('/api/creator/dashboard');
    assert.ok(after.json.metrics.withdrawableBalanceNaira >= 10_000);
    srv.setNow(null);
  });

  test('cron endpoints need the secret', async () => {
    const res = await fetch(`${srv.baseUrl}/api/cron/maintenance`);
    assert.equal(res.status, 401);
    const ok = await fetch(`${srv.baseUrl}/api/cron/maintenance`, { headers: { Authorization: 'Bearer cron-test-secret' } });
    assert.equal(ok.status, 200);
  });
});

describe('admin tools', () => {
  test('settings changes are validated and written to the audit log', async () => {
    const bad = await admin.put('/api/admin/settings', { creditValueNaira: 0 });
    assert.equal(bad.status, 400);
    const ok = await admin.put('/api/admin/settings', { creditValueNaira: 12, requireArticleReview: false });
    assert.equal(ok.status, 200);
    assert.equal(ok.json.settings.creditValueNaira, 12);
    const log = await admin.get('/api/admin/audit-log');
    assert.equal(log.json.entries[0].action, 'settings.update');
    assert.equal(log.json.entries[0].details.after.creditValueNaira, 12);
    await admin.put('/api/admin/settings', { creditValueNaira: 10, requireArticleReview: true });
  });

  test('bonus credits are granted as promo credits', async () => {
    const res = await admin.post('/api/admin/bonus-credits', { userId: 'usr-reader-zero', credits: 25, reason: 'Apology for checkout outage' });
    assert.equal(res.status, 200);
    const row = await srv.db.one<{ promo_credits: number }>("SELECT promo_credits FROM reader_wallets WHERE user_id = 'usr-reader-zero'");
    assert.ok((row?.promo_credits ?? 0) >= 25);
  });

  test('overview, reports and CSV exports', async () => {
    const overview = await admin.get('/api/admin/overview');
    assert.equal(overview.status, 200);
    assert.equal(overview.json.integrations.paystack, true);
    assert.ok(overview.json.kpis.totalCreditsPurchased > 0);

    const report = await admin.get('/api/admin/reports');
    assert.equal(report.status, 200);
    assert.equal(report.json.daily.length, 30);
    assert.ok(report.json.totals.unlocksCount > 0);
    assert.ok(report.json.topArticles.length > 0);

    const csv = await admin.get('/api/admin/exports/unlocks');
    assert.equal(csv.status, 200);
    assert.match(csv.headers.get('content-type') ?? '', /text\/csv/);
    assert.match(csv.text.split('\r\n')[0], /^reading_tx_id,unlocked_at,reader_email/);
    assert.ok(csv.text.split('\r\n').length > 10);
  });

  test('admins cannot suspend themselves', async () => {
    assert.equal((await admin.patch('/api/admin/users/usr-admin-ngozi/status', { status: 'suspended' })).status, 400);
  });
});
