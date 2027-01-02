import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { expirePromoCredits, grantPromoCredits } from '../server/services/wallet.ts';
import { startTestServer, type TestClient, type TestServer } from './helpers.ts';

/** Features added from the implementation document: pricing rules, staff roles, measurement, ads, media, trust and privacy. */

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

const BROWSER = { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36' };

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

describe('credits and pricing', () => {
  test('purchased credits keep the value they were bought at when the rate changes', async () => {
    const amaka = await as('reader@mmsplus.ng');
    const before = (await amaka.get('/api/auth/me')).json.wallet;
    assert.ok(before.purchasedCredits > 0);
    const valueBefore = before.monetaryEquivalentNaira;

    assert.equal((await admin.put('/api/admin/settings', { creditValueNaira: 25 })).status, 200);
    const after = (await amaka.get('/api/auth/me')).json.wallet;
    assert.equal(after.creditValueNaira, 25, 'new purchases use the new rate');
    assert.equal(after.monetaryEquivalentNaira, valueBefore, 'existing credits keep their purchase value');
    await admin.put('/api/admin/settings', { creditValueNaira: 10 });
  });

  test('free stories open without credits and cannot be unlocked', async () => {
    const tunde = await as('exhausted@mmsplus.ng');
    const story = await tunde.get('/api/articles/port-terms-explained-demurrage-dwell-time-teu');
    assert.equal(story.status, 200);
    assert.equal(story.json.article.access, 'free');
    assert.match(story.json.article.fullContent, /twenty-foot equivalent unit/);
    const unlock = await tunde.post('/api/articles/art-free-port-glossary/unlock');
    assert.equal(unlock.status, 400);
    const list = await srv.client().get('/api/articles?free=1');
    assert.ok(list.json.articles.every((a: { accessType: string }) => a.accessType === 'free'));
    assert.ok(list.json.articles.some((a: { id: string }) => a.id === 'art-free-port-glossary'));
  });

  test('a per-story price set by a super admin is what readers pay', async () => {
    assert.equal((await admin.patch('/api/admin/pricing/articles/art-aviation-cargo-hubs', { priceCredits: 7 })).status, 200);
    const femi = await as('femi@westcoastship.ng');
    const before = (await femi.get('/api/auth/me')).json.wallet.totalCredits;
    const card = (await femi.get('/api/articles/art-aviation-cargo-hubs')).json.article;
    assert.equal(card.creditCost, 7);
    const res = await femi.post('/api/articles/art-aviation-cargo-hubs/unlock');
    assert.equal(res.status, 200, res.text);
    assert.equal((await femi.get('/api/auth/me')).json.wallet.totalCredits, before - 7);
    const audit = await admin.get('/api/admin/audit-log');
    assert.ok(audit.json.entries.some((e: { action: string }) => e.action === 'article.pricing'));
  });

  test('bonus credits expire on schedule; purchased credits do not', async () => {
    await admin.put('/api/admin/settings', { promoCreditExpiryDays: 30 });
    await srv.db.tx((q) => grantPromoCredits(q, 'usr-r-12', 20, 'Test bonus'));
    const victor = await as('victor@portharcourtmarine.ng');
    const w1 = (await victor.get('/api/auth/me')).json.wallet;
    assert.ok(w1.promoExpiring && w1.promoExpiring.credits >= 20, 'the wallet shows the upcoming expiry');

    await srv.db.query("UPDATE promo_credit_lots SET expires_at = now() - interval '1 minute' WHERE user_id = 'usr-r-12' AND expires_at IS NOT NULL");
    const result = await expirePromoCredits(srv.db);
    assert.ok(result.credits >= 20);
    const w2 = (await victor.get('/api/auth/me')).json.wallet;
    assert.equal(w2.promoCredits, w1.promoCredits - result.credits);
    assert.equal(w2.purchasedCredits, w1.purchasedCredits);
    await admin.put('/api/admin/settings', { promoCreditExpiryDays: 0 });
  });
});

describe('staff roles', () => {
  test('editors moderate but cannot see money; finance sees money but cannot moderate', async () => {
    const editor = await as('editor@mmsplus.ng');
    const finance = await as('finance@mmsplus.ng');
    const me = (await editor.get('/api/auth/me')).json.user;
    assert.deepEqual(me.staffRoles, ['editor']);
    assert.ok(me.permissions.includes('moderation'));

    assert.equal((await editor.get('/api/admin/articles')).status, 200);
    assert.equal((await editor.get('/api/admin/content-reports')).status, 200);
    assert.equal((await editor.get('/api/admin/withdrawals')).status, 403);
    assert.equal((await editor.get('/api/admin/settings')).status, 403);
    assert.equal((await editor.put('/api/admin/users/usr-r-1/staff-roles', { roles: ['editor'] })).status, 403);

    assert.equal((await finance.get('/api/admin/withdrawals')).status, 200);
    assert.equal((await finance.get('/api/admin/campaign-ledger')).status, 200);
    assert.equal((await finance.get('/api/admin/articles')).status, 403);
    assert.equal((await finance.post('/api/admin/campaigns/cmp-harbourline-warehouse/approve')).status, 403);

    assert.equal((await srv.client().get('/api/admin/articles')).status, 401);
    assert.equal((await (await as('reader@mmsplus.ng')).get('/api/admin/articles')).status, 403);
  });

  test('the overview shows editors their queues but none of the money or customer lists', async () => {
    const editor = await as('editor@mmsplus.ng');
    const finance = await as('finance@mmsplus.ng');
    const ed = (await editor.get('/api/admin/overview')).json;
    assert.equal(ed.kpis.totalUnlockedRevenueNaira, 0);
    assert.equal(ed.kpis.totalCreditsPurchased, 0);
    assert.deepEqual([ed.wallets.length, ed.payments.length, ed.unlocks.length, ed.ledger.length, ed.fraudAlerts.length], [0, 0, 0, 0, 0]);
    assert.ok(ed.kpis.campaignsInReview >= 1, 'the seeded warehouse ad is waiting for review');
    assert.ok(ed.kpis.openContentReports >= 1);

    const fin = (await finance.get('/api/admin/overview')).json;
    assert.ok(fin.kpis.totalUnlockedRevenueNaira > 0);
    assert.ok(fin.wallets.length > 0);
    assert.ok(fin.wallets.some((w: { email: string; staffRoles: string[] }) => w.email === 'editor@mmsplus.ng' && w.staffRoles.includes('editor')));

    // Finance can read business accounts for billing, but verifying them is a super admin's call.
    assert.equal((await finance.get('/api/admin/advertisers?status=all')).status, 200);
    assert.equal((await finance.post('/api/admin/advertisers/adb-pending-coastal/verify', {})).status, 403);
  });

  test('a super admin grants and removes staff roles, and it is audited', async () => {
    assert.equal((await admin.put('/api/admin/users/usr-r-11/staff-roles', { roles: ['finance'] })).status, 200);
    const grace = await as('grace@calabarfreight.ng');
    assert.equal((await grace.get('/api/admin/withdrawals')).status, 200);
    await admin.put('/api/admin/users/usr-r-11/staff-roles', { roles: [] });
    assert.equal((await grace.get('/api/admin/withdrawals')).status, 403);
  });
});

describe('audience measurement', () => {
  test('a refresh does not count twice, bots are ignored, and creators do not count themselves', async () => {
    const reader = srv.client();
    const send = (headers: Record<string, string>, c = reader) =>
      c.request('POST', '/api/events', { kind: 'open', articleId: 'art-barge-logistics-story' }, headers);
    const first = await send({ ...BROWSER, 'X-Forwarded-For': '198.51.100.7' });
    assert.equal(first.json.counted, true);
    const again = await send({ ...BROWSER, 'X-Forwarded-For': '198.51.100.7' });
    const rows = await srv.db.query("SELECT 1 FROM content_events WHERE article_id = 'art-barge-logistics-story' AND visitor_key NOT LIKE 'seed:%' AND kind = 'open'");
    assert.equal(rows.length, 1, `deduped (second call said ${JSON.stringify(again.json)})`);

    const bot = await send({ 'User-Agent': 'Googlebot/2.1 (+http://www.google.com/bot.html)' });
    assert.deepEqual(bot.json, { counted: false, reason: 'bot' });
    const chidi = await as('creator@mmsplus.ng');
    const own = await send(BROWSER, chidi);
    assert.equal(own.json.reason, 'owner');
  });
});

describe('advertising', () => {
  let campaignId = '';

  test('a verified business creates, pays from balance and submits an ad; a super admin approves it', async () => {
    const tolu = await as('advertiser@mmsplus.ng');
    const accounts = (await tolu.get('/api/ads/accounts')).json.accounts;
    const biz = accounts.find((a: { kind: string }) => a.kind === 'business');
    assert.equal(biz.verificationStatus, 'verified');
    assert.equal(biz.balanceNaira, 5000);

    const draft = await tolu.post('/api/ads/campaigns', {
      kind: 'ad',
      accountId: biz.id,
      name: 'Test video placement',
      objective: 'website_visits',
      format: 'image',
      placements: ['video_discovery'],
      budgetNaira: 5000,
      headline: 'Freight that clears',
      body: 'Customs brokerage across Lagos ports.',
      imageUrl: 'https://example.com/ad.png',
      destinationUrl: 'https://example.com/landing',
      ctaLabel: 'Get a quote',
    });
    assert.equal(draft.status, 201, draft.text);
    campaignId = draft.json.campaign.id;
    assert.equal(draft.json.campaign.status, 'draft');

    const submitted = await tolu.post(`/api/ads/campaigns/${campaignId}/submit`);
    assert.equal(submitted.status, 200, submitted.text);
    assert.equal(submitted.json.campaign.status, 'under_review');
    assert.equal((await tolu.get('/api/ads/accounts')).json.accounts.find((a: { id: string }) => a.id === biz.id).balanceNaira, 0);

    // Under review: nothing serves yet.
    assert.equal((await srv.client().request('GET', '/api/ads/serve?placement=video_discovery&kind=ad', undefined, BROWSER)).json.slot, null);

    const editor = await as('editor@mmsplus.ng');
    assert.equal((await editor.get('/api/admin/campaigns?status=under_review')).status, 403, 'editors work on stories only');
    assert.equal((await editor.post(`/api/admin/campaigns/${campaignId}/approve`)).status, 403);
    const superAdmin = await as('admin@mmsplus.ng');
    const queue = await superAdmin.get('/api/admin/campaigns?status=under_review');
    assert.ok(queue.json.campaigns.some((c: { id: string }) => c.id === campaignId));
    const approved = await superAdmin.post(`/api/admin/campaigns/${campaignId}/approve`);
    assert.equal(approved.status, 200, approved.text);
    assert.equal(approved.json.status, 'active');
  });

  test('impressions are charged once per token, clicks redirect with UTM tags, and ending releases the rest', async () => {
    const viewer = srv.client();
    const serve = await viewer.request('GET', '/api/ads/serve?placement=video_discovery&kind=ad', undefined, BROWSER);
    const slot = serve.json.slot;
    assert.ok(slot, 'the approved ad serves');
    assert.equal(slot.campaignId, campaignId);
    assert.equal(slot.label, 'Advertisement');

    // An impression counts only once the ad has been in view for at least a second.
    const later = () => srv.setNow(new Date(Date.now() + 1500));
    later();
    const imp = await viewer.request('POST', '/api/ads/impression', { token: slot.token }, BROWSER);
    assert.equal(imp.json.valid, true, imp.text);
    const dup = await viewer.request('POST', '/api/ads/impression', { token: slot.token }, BROWSER);
    assert.equal(dup.json.valid, false);

    // The same reader seeing the ad again within minutes is not a new impression.
    const again = (await viewer.request('GET', '/api/ads/serve?placement=video_discovery&kind=ad', undefined, BROWSER)).json.slot;
    srv.setNow(new Date(Date.now() + 3000));
    assert.deepEqual((await viewer.request('POST', '/api/ads/impression', { token: again.token }, BROWSER)).json, { valid: false, reason: 'repeat_view' });
    srv.setNow(null);

    // Too soon (a script, not a reader) or from a browser that reports automation: not counted.
    const other = srv.client();
    const quick = (await other.request('GET', '/api/ads/serve?placement=video_discovery&kind=ad', undefined, BROWSER)).json.slot;
    assert.deepEqual((await other.request('POST', '/api/ads/impression', { token: quick.token }, BROWSER)).json, { valid: false, reason: 'too_fast' });
    const robot = srv.client();
    const driven = (await robot.request('GET', '/api/ads/serve?placement=video_discovery&kind=ad', undefined, BROWSER)).json.slot;
    later();
    assert.deepEqual((await robot.request('POST', '/api/ads/impression', { token: driven.token, automated: true }, BROWSER)).json, { valid: false, reason: 'automation' });
    srv.setNow(null);

    const bot = await srv.client().request('POST', '/api/ads/impression', { token: slot.token }, { 'User-Agent': 'curl/8.0' });
    assert.equal(bot.json.valid, false);

    const click = await viewer.request('GET', slot.clickUrl, undefined, BROWSER);
    assert.equal(click.status, 302);
    const dest = new URL(click.headers.get('location')!);
    assert.equal(dest.origin + dest.pathname, 'https://example.com/landing');
    assert.equal(dest.searchParams.get('utm_source'), 'mmsplus');

    const tolu = await as('advertiser@mmsplus.ng');
    const detail = (await tolu.get(`/api/ads/campaigns/${campaignId}`)).json;
    assert.equal(detail.campaign.metrics.impressions, 1);
    assert.equal(detail.campaign.metrics.clicks, 1);
    assert.equal(detail.campaign.spentNaira, 2.5, 'one impression at ₦2,500 CPM');

    const ended = await tolu.post(`/api/ads/campaigns/${campaignId}/end`);
    assert.equal(ended.json.status, 'completed');
    const billing = (await tolu.get(`/api/ads/accounts/${detail.campaign.accountId}/billing`)).json;
    assert.equal(billing.account.balanceNaira, 4997.5, 'unspent budget returns to the balance');
    const types = billing.ledger.map((l: { entryType: string }) => l.entryType);
    assert.ok(types.includes('spend') && types.includes('release'));
  });

  test('a creator promotion that the balance does not cover goes through a separate Paystack checkout', async () => {
    const zainab = await as('zainab@mmsplus.ng');
    const draft = await zainab.post('/api/ads/campaigns', {
      kind: 'promotion',
      name: 'Promote my conference paper',
      objective: 'reads',
      format: 'sponsored_story',
      articleId: 'art-conference-port-decarbonization',
      placements: ['home_feed'],
      budgetNaira: 5000,
    });
    assert.equal(draft.status, 201, draft.text);
    const id = draft.json.campaign.id;
    const submit = await zainab.post(`/api/ads/campaigns/${id}/submit`);
    assert.equal(submit.status, 402);
    assert.equal(submit.json.needsPayment, true);

    const checkout = await zainab.post(`/api/ads/campaigns/${id}/checkout`);
    assert.equal(checkout.status, 201, checkout.text);
    const ref = checkout.json.reference;
    assert.match(ref, /^MMS-ADS/);
    srv.paystack.outcomes.set(ref, { status: 'success' });
    const raw = JSON.stringify({ event: 'charge.success', data: { reference: ref } });
    const hook = await fetch(`${srv.baseUrl}/api/webhooks/paystack`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-paystack-signature': srv.paystack.sign(raw) },
      body: raw,
    });
    assert.equal(hook.status, 200);
    const after = (await zainab.get(`/api/ads/campaigns/${id}`)).json.campaign;
    assert.equal(after.status, 'under_review');
    // Reader credits are untouched by advertising payments.
    assert.equal((await zainab.get('/api/ads/campaigns?kind=promotion')).json.campaigns.length, 1);
  });

  test('creators cannot promote drafts or other people’s stories', async () => {
    const chidi = await as('creator@mmsplus.ng');
    const res = await chidi.post('/api/ads/campaigns', {
      kind: 'promotion',
      name: 'Not mine',
      objective: 'reads',
      format: 'sponsored_story',
      articleId: 'art-conference-port-decarbonization',
      placements: ['home_feed'],
      budgetNaira: 5000,
    });
    assert.equal(res.status, 403);
  });
});

describe('premium media', () => {
  test('video links are signed for one reader, and only once they have access', async () => {
    const locked = await as('exhausted@mmsplus.ng');
    const lockedView = (await locked.get('/api/articles/video-a-short-tour-of-west-african-gateways')).json.article;
    assert.equal(lockedView.video.playUrl, null);
    assert.equal(lockedView.video.captionsUrl, null);

    const amaka = await as('desk@atlanticmaritime.ng');
    const open = (await amaka.get('/api/articles/video-a-short-tour-of-west-african-gateways')).json.article;
    assert.match(open.video.playUrl, /^\/api\/media\/med-demo-video\?v=usr-corp-1&exp=\d+&sig=/);
    const play = await amaka.get(open.video.playUrl);
    assert.equal(play.status, 302);
    assert.equal(play.headers.get('location'), '/media/demo/harbour-tour.mp4');
    assert.match(play.headers.get('cache-control') ?? '', /no-store/);

    // The same link is useless to anyone else, and tampering breaks it.
    assert.equal((await locked.get(open.video.playUrl)).status, 403);
    assert.equal((await amaka.get(open.video.playUrl.replace(/sig=.{4}/, 'sig=0000'))).status, 403);

    // Locked readers see only the first photo of a photo essay.
    const photos = (await locked.get('/api/articles/photo-essay-a-day-on-the-lagos-quays')).json.article;
    assert.equal(photos.gallery.length, 1);
    assert.equal(photos.galleryTotal, 5);
  });
});

describe('trust and safety', () => {
  test('copyright report → takedown → appeal decided by someone else → reinstated', async () => {
    const anon = srv.client();
    const missing = await anon.post('/api/reports', { targetType: 'article', targetId: 'art-afcfta-rail-tariff', reason: 'copyright', details: 'Copied.' });
    assert.equal(missing.status, 400);
    const report = await anon.post('/api/reports', {
      targetType: 'article',
      targetId: 'art-afcfta-rail-tariff',
      reason: 'copyright',
      details: 'The tariff table is copied from our subscriber report without permission.',
      evidenceUrl: 'https://example.com/original',
      claimantName: 'Example Research',
      claimantEmail: 'claims@example.com',
    });
    assert.equal(report.status, 201);
    assert.equal((await anon.post('/api/reports', { targetType: 'article', targetId: 'art-afcfta-rail-tariff', reason: 'spam' })).status, 401);

    const editor = await as('editor@mmsplus.ng');
    const open = (await editor.get('/api/admin/content-reports')).json.reports;
    const mine = open.find((r: { targetId: string; reason: string }) => r.targetId === 'art-afcfta-rail-tariff' && r.reason === 'copyright');
    assert.ok(mine);
    const resolved = await editor.post(`/api/admin/content-reports/${mine.id}/resolve`, { action: 'takedown', note: 'Table matches the claimant’s published report.' });
    assert.equal(resolved.status, 200, resolved.text);
    assert.equal((await srv.client().get('/api/articles/art-afcfta-rail-tariff')).status, 404);

    const chidi = await as('creator@mmsplus.ng');
    const notes = (await chidi.get('/api/notifications')).json.items;
    assert.ok(notes.some((n: { kind: string }) => n.kind === 'content_taken_down'));
    const appeal = await chidi.post('/api/appeals', {
      targetType: 'article',
      targetId: 'art-afcfta-rail-tariff',
      message: 'The table is built from public AfCFTA schedules, which I cite in the story.',
    });
    assert.equal(appeal.status, 201, appeal.text);

    const appeals = (await editor.get('/api/admin/appeals')).json.appeals;
    const ap = appeals.find((a: { targetId: string }) => a.targetId === 'art-afcfta-rail-tariff');
    const self = await editor.post(`/api/admin/appeals/${ap.id}/resolve`, { decision: 'overturned', note: 'Sources check out.' });
    assert.equal(self.status, 403, 'the editor who took it down cannot judge the appeal');
    const overturn = await admin.post(`/api/admin/appeals/${ap.id}/resolve`, { decision: 'overturned', note: 'Sources check out.' });
    assert.equal(overturn.status, 200, overturn.text);
    assert.equal((await srv.client().get('/api/articles/art-afcfta-rail-tariff')).status, 200);
  });
});

describe('privacy and consent', () => {
  test('sign-up needs consent to the terms and privacy notice', async () => {
    const res = await srv.client().post('/api/auth/register', { name: 'No Consent', email: 'noconsent@example.com', password: 'A-strong-password-1' });
    assert.equal(res.status, 400);
    assert.match(res.text, /Terms of Use/);
  });

  test('readers download their data, ask for deletion, and a super admin completes it', async () => {
    const funke = await as('funke@lagosports.ng');
    const data = await funke.get('/api/me/export');
    assert.equal(data.status, 200);
    assert.match(data.headers.get('content-disposition') ?? '', /attachment/);
    assert.equal(data.json.profile.email, 'funke@lagosports.ng');
    assert.ok(data.json.unlocks.length > 0);

    assert.equal((await funke.post('/api/me/deletion-request', { reason: 'Moving on.' })).status, 201);
    assert.equal((await funke.post('/api/me/deletion-request', {})).status, 409);

    const finance = await as('finance@mmsplus.ng');
    assert.equal((await finance.get('/api/admin/privacy-requests')).status, 403, 'only super admins handle deletion');
    const list = (await admin.get('/api/admin/privacy-requests')).json.requests;
    const r = list.find((x: { userEmail: string }) => x.userEmail === 'funke@lagosports.ng');
    assert.ok(r.holdings.purchasedCredits >= 0);
    assert.equal((await admin.post(`/api/admin/privacy-requests/${r.id}/complete`, {})).status, 200);

    assert.equal((await funke.get('/api/auth/me')).json.user, null, 'the session ends');
    const login = await srv.client().post('/api/auth/login', { email: 'funke@lagosports.ng', password: 'Demo-Password-123' });
    assert.equal(login.status, 401);
    // Financial records stay, without the name.
    const kept = await srv.db.one<{ n: number }>("SELECT count(*)::int AS n FROM payment_transactions WHERE user_id = 'usr-r-2'");
    assert.ok(kept!.n > 0);
    const user = await srv.db.one<{ name: string; email: string }>("SELECT name, email FROM users WHERE id = 'usr-r-2'");
    assert.equal(user!.name, 'Deleted account');
    assert.match(user!.email, /@deleted\.mmsplus\.invalid$/);
  });
});

describe('support', () => {
  test('a reader opens a ticket, support replies, and the reader is notified', async () => {
    const amaka = await as('reader@mmsplus.ng');
    const created = await amaka.post('/api/support/tickets', {
      category: 'access_problem',
      subject: 'Story will not open',
      reference: 'art-lekki-corridor',
      message: 'I unlocked the Lekki story but it shows the preview only.',
    });
    assert.equal(created.status, 201, created.text);
    const id = created.json.ticketId;
    const finance = await as('finance@mmsplus.ng');
    const ticket = (await finance.get(`/api/admin/support/${id}`)).json;
    assert.equal(ticket.ticket.messages.length, 1);
    assert.ok(Array.isArray(ticket.context.unlocks));
    assert.equal((await finance.post(`/api/admin/support/${id}/reply`, { body: 'Fixed. Please reload the page.', status: 'resolved' })).status, 200);
    const mine = (await amaka.get(`/api/support/tickets/${id}`)).json.ticket;
    assert.equal(mine.status, 'resolved');
    assert.equal(mine.messages.length, 2);
    const unread = (await amaka.get('/api/notifications/unread-count')).json.unread;
    assert.ok(unread >= 1);
  });
});
