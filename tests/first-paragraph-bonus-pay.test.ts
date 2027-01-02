import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { freeOpening, wholeStory } from '../src/lib/text.ts';
import { grantPromoCredits } from '../server/services/wallet.ts';
import { drawWithMuse, ImageServiceError } from '../server/services/coverImage.ts';
import { injectMeta } from '../server/routes/seo.ts';
import { readFileSync } from 'node:fs';
import { startTestServer, type TestServer } from './helpers.ts';

let srv: TestServer;
before(async () => {
  srv = await startTestServer();
});
after(async () => {
  await srv.close();
});

const as = async (email: string) => {
  const c = srv.client();
  await c.login(email);
  return c;
};

// A paragraph of about 40 words, numbered so each can be found.
const para = (n: number) =>
  `Paragraph ${n} of the story carries real reporting: who said what at the terminal, what the new rules mean for importers and truckers, and why the change matters for prices in the market this year and next year.`;

describe('the free part of a story is its first three paragraphs', () => {
  test('readers get three real paragraphs; the fourth and the rest are for readers who unlock', () => {
    const story = [1, 2, 3, 4, 5, 6, 7, 8].map(para).join('\n\n');
    assert.equal(freeOpening(story), [1, 2, 3].map(para).join('\n\n'));
    assert.equal(freeOpening(''), '');
  });

  test('a title line and an italic tagline at the top are not “paragraphs”: the free part starts at the story itself', () => {
    // The shape of a live story that showed readers only these two lines.
    const story = [
      'The discipline of wealth: focus, consistency and character',
      '*A story of focus, consistency and the courage to keep going*',
      ...[1, 2, 3, 4, 5, 6, 7, 8].map(para),
    ].join('\n\n');
    assert.equal(freeOpening(story), [1, 2, 3].map(para).join('\n\n'));
    // Headings and pictures at the top are skipped too.
    assert.equal(freeOpening(['# Headline', '![Port](x.jpg)', 'LAGOS —', ...[1, 2, 3, 4, 5, 6].map(para)].join('\n\n')), [1, 2, 3].map(para).join('\n\n'));
  });

  test('a subheading between free paragraphs comes along; one after the last free paragraph does not', () => {
    const story = [para(1), '## What changes', para(2), '![Chart](c.png)', para(3), '## The cost', para(4), para(5), para(6), para(7)].join('\n\n');
    assert.equal(freeOpening(story), [para(1), '## What changes', para(2), para(3)].join('\n\n'), 'pictures stay in the paid story');
  });

  test('half of a short story always stays locked, but the first paragraph is always free', () => {
    assert.equal(freeOpening([1, 2, 3, 4].map(para).join('\n\n')), [1, 2].map(para).join('\n\n'));
    assert.equal(freeOpening('LAGOS —\n\nThe port reopened on Monday.\n\nThe third paragraph stays locked.'), 'The port reopened on Monday.');
    assert.equal(freeOpening(para(1)), para(1));
    // A piece made only of short lines still shows its first few.
    assert.equal(freeOpening('Salt wind\n\nOld cranes\n\nNight shift\n\nMorning tide'), 'Salt wind\n\nOld cranes\n\nNight shift');
  });

  test('an older story kept its opening apart from the body: readers who pay get both, once', () => {
    const opening = 'The opening paragraph the writer put in the old free-preview box, long enough to be recognised again.';
    assert.equal(wholeStory(opening, 'The body.'), `${opening}\n\nThe body.`);
    assert.equal(wholeStory(opening, `${opening}\n\nThe body.`), `${opening}\n\nThe body.`);
    assert.equal(wholeStory('', 'The body.'), 'The body.');
  });

  test('a locked story shows its free opening only; the unlocked story shows every paragraph', async () => {
    const guest = await srv.client().get('/api/articles/art-aviation-cargo-hubs');
    assert.equal(guest.json.article.access, 'locked');
    assert.equal(guest.json.article.fullContent, null);
    assert.ok(guest.json.article.previewContent.startsWith('Agricultural exporters'));
    assert.ok(!guest.json.article.previewContent.includes('pre-cooled ULD dollies'), 'this three-paragraph story keeps its end locked');

    const amaka = await as('reader@mmsplus.ng');
    assert.equal((await amaka.post('/api/articles/art-aviation-cargo-hubs/unlock')).status, 200);
    const open = (await amaka.get('/api/articles/art-aviation-cargo-hubs')).json.article;
    assert.ok(open.fullContent.startsWith('Agricultural exporters'));
    assert.match(open.fullContent, /pre-cooled ULD dollies/);
  });

  test('the writer writes one story; its opening becomes the free part', async () => {
    const chidi = await as('creator@mmsplus.ng');
    const text = 'Shipping lines added a fourth weekly call at Lekki this month, the first new service since the port opened, and importers say dwell times fell by a day.\n\nThe second paragraph, only for readers who unlock.\n\nThe third.';
    const saved = await chidi.post('/api/creator/articles', { category: 'Single story', title: 'A fourth weekly call', fullContent: text, action: 'draft' });
    assert.equal(saved.status, 201, saved.text);
    const article = (await chidi.get(`/api/creator/articles/${saved.json.articleId}`)).json.article;
    assert.equal(article.previewContent, text.split('\n\n')[0]);
    assert.equal(article.fullContent, text);

    // An older editor still sending a separate preview: it goes in front of the story, not lost.
    const old = await chidi.post('/api/creator/articles', {
      category: 'Single story',
      title: 'Sent the old way',
      previewContent: 'An opening sent in the separate box by an editor that is still open in an old tab somewhere.',
      fullContent: 'The rest of it.',
      action: 'draft',
    });
    const kept = (await chidi.get(`/api/creator/articles/${old.json.articleId}`)).json.article;
    assert.equal(kept.fullContent, 'An opening sent in the separate box by an editor that is still open in an old tab somewhere.\n\nThe rest of it.');
  });
});

describe('reads paid with bonus credits pay the writer too', () => {
  test('the writer earns 70% at today’s credit value the moment the reader unlocks, MMS PLUS covering it', async () => {
    const admin = await as('admin@mmsplus.ng');
    const kpisBefore = (await admin.get('/api/admin/overview')).json.kpis;

    // Tunde has no bought credits, only a bonus.
    await srv.db.tx((q) => grantPromoCredits(q, 'usr-reader-zero', 40, 'Test bonus'));
    const tunde = await as('exhausted@mmsplus.ng');
    const wallet = (await tunde.get('/api/auth/me')).json.wallet;
    assert.equal(wallet.purchasedCredits, 0);
    const story = (await tunde.get('/api/articles/art-aviation-cargo-hubs')).json.article;
    const unlocked = await tunde.post('/api/articles/art-aviation-cargo-hubs/unlock');
    assert.equal(unlocked.status, 200);
    assert.equal(unlocked.json.wallet.totalCredits, wallet.totalCredits - story.creditCost, 'the credits leave the reader at once');

    const earning = await srv.db.one<{ gross_kobo: number; creator_share_kobo: number; platform_share_kobo: number; promo_funded_kobo: number; status: string; creator_id: string }>(
      `SELECT e.* FROM creator_earnings e JOIN article_unlocks u ON u.reading_tx_id = e.reading_tx_id
       WHERE u.user_id = 'usr-reader-zero' AND u.article_id = 'art-aviation-cargo-hubs'`
    );
    assert.ok(earning, 'the writer’s share is recorded at the same moment');
    const gross = Math.round(story.nairaEquivalent * 100);
    assert.equal(earning.creator_id, 'usr-creator-zainab');
    assert.equal(earning.gross_kobo, gross);
    assert.equal(earning.promo_funded_kobo, gross);
    assert.equal(earning.creator_share_kobo, Math.round(gross * 0.7));
    assert.equal(earning.status, 'available');

    // The writer sees it at once, on hold for the usual days before it can be withdrawn.
    const zainab = await as('zainab@mmsplus.ng');
    const onHold = async () => (await zainab.get('/api/creator/dashboard')).json.metrics.pendingEarningsNaira as number;
    assert.ok((await onHold()) * 100 >= earning.creator_share_kobo);

    // Revenue counts money readers paid; the bonus read shows as a cost MMS PLUS carried.
    const kpis = (await admin.get('/api/admin/overview')).json.kpis;
    assert.equal(kpis.totalUnlockedRevenueNaira, kpisBefore.totalUnlockedRevenueNaira);
    assert.equal(kpis.creatorEarningsNaira, kpisBefore.creatorEarningsNaira + earning.creator_share_kobo / 100);
    assert.equal(kpis.bonusReadsCostNaira, kpisBefore.bonusReadsCostNaira + gross / 100);
    assert.equal(
      Math.round((kpis.creatorEarningsNaira + kpis.platformCommissionNaira) * 100),
      Math.round(kpis.totalUnlockedRevenueNaira * 100)
    );
  });

  test('a refunded bonus read takes the writer’s share back', async () => {
    const earning = await srv.db.one<{ reading_tx_id: string }>(
      `SELECT e.reading_tx_id FROM creator_earnings e JOIN article_unlocks u ON u.reading_tx_id = e.reading_tx_id
       WHERE u.user_id = 'usr-reader-zero' AND u.article_id = 'art-aviation-cargo-hubs'`
    );
    const { refundUnlock } = await import('../server/services/wallet.ts');
    await srv.db.tx((q) => refundUnlock(q, earning!.reading_tx_id, 'Test refund'));
    const after = await srv.db.one<{ status: string }>('SELECT status FROM creator_earnings WHERE reading_tx_id = $1', [earning!.reading_tx_id]);
    assert.equal(after?.status, 'reversed');
  });
});

describe('how the site shows in search results', () => {
  const home = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

  test('the home page gives a snippet-length description from the welcome copy, and names the site MMS PLUS', () => {
    const description = /<meta name="description" content="([^"]+)"/.exec(home)?.[1] ?? '';
    assert.match(description, /^Your voice has value\. Get paid for it\. MMS Plus is an AI-powered publishing and media platform/);
    assert.ok(description.length <= 160, `search engines cut descriptions at about 160 characters (${description.length})`);
    assert.match(home, /<title>MMS PLUS — News\. Intelligence\. Research\.<\/title>/);
    assert.doesNotMatch(home, /pay-and-read|per-click|Maritime &(amp;)? trade intelligence/i);

    const ld = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(home)![1]);
    const site = ld['@graph'].find((n: { '@type': string }) => n['@type'] === 'WebSite');
    assert.equal(site.name, 'MMS PLUS');
    assert.equal(site.url, 'https://www.mmsplus.online/');
    const org = ld['@graph'].find((n: { '@type': string }) => n['@type'] === 'Organization');
    assert.equal(org.logo, 'https://www.mmsplus.online/logo-512.png');
  });

  test('a story page replaces the home page’s description and structured data with its own', () => {
    const page = injectMeta(home, {
      title: 'A story — MMS PLUS',
      description: 'The story’s own summary.',
      url: 'https://www.mmsplus.online/articles/a-story',
      jsonLd: { '@context': 'https://schema.org', '@type': 'NewsArticle', headline: 'A story' },
    });
    assert.equal(page.match(/application\/ld\+json/g)?.length, 1);
    assert.match(page, /"@type":"NewsArticle"/);
    assert.doesNotMatch(page, /"@type": ?"WebSite"/);
    assert.equal(page.match(/<meta name="description"/g)?.length, 1);
    assert.match(page, /<meta name="description" content="The story’s own summary\." \/>/);
    assert.equal(page.match(/<title>/g)?.length, 1);
  });
});

describe('the picture shown when a story is shared', () => {
  test('a story without a cover shares a card made from its headline, served from the cache', async () => {
    const page = await (await fetch(`${srv.baseUrl}/articles/perishable-air-cargo-cold-chain-lagos-abuja`)).text();
    const image = /<meta property="og:image" content="([^"]+)"/.exec(page)?.[1];
    assert.ok(image, 'the page names a share picture');
    const path = new URL(image.replace(/&amp;/g, '&')).pathname + new URL(image.replace(/&amp;/g, '&')).search;
    assert.match(path, /^\/api\/og\/articles\/perishable-air-cargo-cold-chain-lagos-abuja\.png\?v=[0-9a-z]+$/);
    assert.match(page, /<meta property="og:image:width" content="1200" \/>/);
    assert.match(page, /<meta name="twitter:card" content="summary_large_image" \/>/);

    const card = await fetch(`${srv.baseUrl}${path}`);
    assert.equal(card.status, 200);
    assert.equal(card.headers.get('content-type'), 'image/png');
    assert.match(card.headers.get('cache-control') ?? '', /s-maxage=31536000/);
    const png = Buffer.from(await card.arrayBuffer());
    assert.equal(png.subarray(1, 4).toString(), 'PNG');
    assert.equal(png.readUInt32BE(16), 1200);
    assert.equal(png.readUInt32BE(20), 630);

    // A made-up version is sent to the current card instead of drawing a new one.
    const other = await fetch(`${srv.baseUrl}/api/og/articles/perishable-air-cargo-cold-chain-lagos-abuja.png?v=zzz`, { redirect: 'manual' });
    assert.equal(other.status, 302);
    assert.equal(other.headers.get('location'), path);
    assert.equal((await fetch(`${srv.baseUrl}/api/og/articles/no-such-story.png?v=1`)).status, 404);
  });

  test('a story with a cover shares its cover', async () => {
    await srv.db.query("UPDATE articles SET cover_image_url = 'https://example.com/cover.jpg' WHERE id = 'art-lekki-corridor'");
    const slug = (await srv.db.one<{ slug: string }>("SELECT slug FROM articles WHERE id = 'art-lekki-corridor'"))!.slug;
    const page = await (await fetch(`${srv.baseUrl}/articles/${slug}`)).text();
    assert.match(page, /<meta property="og:image" content="https:\/\/example.com\/cover.jpg" \/>/);
  });
});

describe('“Create with AI” covers', () => {
  const story = { title: 'NPERA plans four-year maritime reform from 2027', subtitle: 'New port charges and a single window.', category: 'Single story', brief: '' };

  test('writers without Premium are asked to upgrade, and nothing is drawn', async () => {
    const zainab = await as('zainab@mmsplus.ng');
    const r = await zainab.post('/api/creator/ai/cover-image', story);
    assert.equal(r.status, 402);
    assert.equal(r.json.needsPremium, true);
    assert.equal(srv.images.calls.length, 0);
    // Readers cannot use it at all.
    assert.equal((await (await as('reader@mmsplus.ng')).post('/api/creator/ai/cover-image', story)).status, 403);
  });

  test('a Premium writer gets a wide illustration from Muse Image, saved as a public picture that says it was made with AI', async () => {
    const admin = await as('admin@mmsplus.ng');
    assert.equal((await admin.post('/api/admin/premium/grant', { email: 'creator@mmsplus.ng', months: 3, note: 'Test membership' })).status, 201);
    const chidi = await as('creator@mmsplus.ng');

    // Until the Meta Muse key is saved under Admin → AI, writers are told it is not set up.
    const early = await chidi.post('/api/creator/ai/cover-image', story);
    assert.equal(early.status, 503);
    assert.match(early.json.error, /not set up yet/);
    assert.equal(srv.images.calls.length, 0);
    const museKey = 'LLM_test-muse-key-for-pictures-0042';
    assert.equal((await admin.patch('/api/admin/ai/providers/aip-meta', { apiKey: museKey })).status, 200);

    const r = await chidi.post('/api/creator/ai/cover-image', { ...story, brief: 'container ships waiting outside Lagos port at dawn' });
    assert.equal(r.status, 201, r.text);
    assert.match(r.json.image.url, /^https:\/\/blob\.test\/articles\/usr-creator-chidi\/ai-cover_img-[0-9a-f]+\.jpg$/);
    assert.match(r.json.image.alt, /made with AI/);
    assert.equal(r.json.image.remainingToday, 4);

    assert.ok(!r.text.includes(museKey), 'the key never reaches the browser');
    const call = srv.images.calls.at(-1)!;
    assert.equal(call.model, 'muse-image-2.0');
    assert.equal(call.baseUrl, 'https://api.meta.ai/v1');
    assert.equal(call.apiKey, museKey, 'the same Muse key as the AI Editor');
    assert.equal(call.size, '1536x864');
    assert.equal(call.outputFormat, 'jpeg');
    assert.match(call.safetyIdentifier, /^[0-9a-f]{64}$/, 'an anonymous id, never the writer’s name or email');
    assert.ok(!call.safetyIdentifier.includes('chidi'));
    assert.match(call.prompt, /container ships waiting outside Lagos port/);
    assert.match(call.prompt, /NPERA plans four-year maritime reform/);
    assert.match(call.prompt, /not a photograph/);
    assert.match(call.prompt, /No words, letters/);
    assert.equal(srv.images.saved.get(new URL(r.json.image.url).pathname.slice(1))?.contentType, 'image/jpeg');
  });

  test('the daily allowance is kept, and failures are explained without using it up', async () => {
    const chidi = await as('creator@mmsplus.ng');
    await srv.db.query("DELETE FROM rate_limits WHERE key LIKE 'ai-cover:%'").catch(() => undefined);

    srv.images.failWith = new ImageServiceError('You have run out of credit.', 402, 'insufficient_quota');
    const broke = await chidi.post('/api/creator/ai/cover-image', story);
    assert.equal(broke.status, 503);
    assert.match(broke.json.error, /paused/);
    srv.images.failWith = null;

    srv.images.reply = new TextEncoder().encode('<html>not a picture</html>');
    assert.equal((await chidi.post('/api/creator/ai/cover-image', story)).status, 502);
    srv.images.reply = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0xff, 0xd9]);

    // Four more good pictures use up the five; the failures above were not counted.
    await srv.db.query("UPDATE ai_usage SET created_at = now() WHERE feature = 'cover_image'");
    for (let i = 0; i < 4; i++) {
      await srv.db.query("DELETE FROM rate_limits WHERE key LIKE 'ai-cover:%'").catch(() => undefined);
      assert.equal((await chidi.post('/api/creator/ai/cover-image', story)).status, 201);
    }
    const sixth = await chidi.post('/api/creator/ai/cover-image', story);
    assert.equal(sixth.status, 429);
    assert.match(sixth.json.error, /today’s 5 AI pictures/);

    const log = await srv.db.one<{ ok: number; failed: number }>(
      "SELECT count(*) FILTER (WHERE ok)::int AS ok, count(*) FILTER (WHERE NOT ok)::int AS failed FROM ai_usage WHERE feature = 'cover_image'"
    );
    assert.deepEqual(log, { ok: 5, failed: 2 });
  });

  test('the Muse request follows Meta’s Images API, and its refusals are read correctly', async () => {
    const realFetch = globalThis.fetch;
    const seen: Array<{ url: string; headers: Record<string, string>; body: Record<string, unknown> }> = [];
    let answer: Response = new Response('{}');
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      seen.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
      return answer;
    }) as typeof fetch;
    const req = {
      baseUrl: 'https://api.meta.ai/v1',
      apiKey: 'LLM_key',
      model: 'muse-image-2.0',
      prompt: 'A port at dawn',
      size: '1536x864' as const,
      outputFormat: 'jpeg' as const,
      safetyIdentifier: 'a'.repeat(64),
    };
    try {
      const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0xff, 0xd9]);
      answer = new Response(JSON.stringify({ created: 1, data: [{ b64_json: jpeg.toString('base64') }], output_format: 'jpeg', size: '1536x864' }), { status: 200 });
      const drawn = await drawWithMuse(req);
      assert.deepEqual(Buffer.from(drawn.data), jpeg);
      assert.equal(drawn.mediaType, 'image/jpeg');
      assert.equal(seen[0].url, 'https://api.meta.ai/v1/images/generations');
      assert.equal(seen[0].headers.Authorization, 'Bearer LLM_key');
      assert.deepEqual(seen[0].body, {
        model: 'muse-image-2.0',
        prompt: 'A port at dawn',
        size: '1536x864',
        n: 1,
        output_format: 'jpeg',
        response_format: 'b64_json',
        safety_identifier: 'a'.repeat(64),
      });

      answer = new Response(JSON.stringify({ error: { message: 'The request was rejected.', type: 'invalid_request_error', code: 'content_policy_violation' } }), { status: 400 });
      await assert.rejects(drawWithMuse(req), (err: ImageServiceError) => err.status === 400 && err.code === 'content_policy_violation');
    } finally {
      globalThis.fetch = realFetch;
    }

    // Through the route, Meta's refusal becomes a kind “try describing it differently”, and is not counted.
    const chidi = await as('creator@mmsplus.ng');
    await srv.db.query("UPDATE ai_usage SET created_at = now() - interval '2 days' WHERE feature = 'cover_image'");
    await srv.db.query("DELETE FROM rate_limits WHERE key LIKE 'ai-cover:%'").catch(() => undefined);
    srv.images.failWith = new ImageServiceError('The request was rejected.', 400, 'content_policy_violation');
    const refused = await chidi.post('/api/creator/ai/cover-image', story);
    srv.images.failWith = null;
    assert.equal(refused.status, 422);
    assert.match(refused.json.error, /describing it differently/);
  });

  test('a story page labels an AI cover and says so in the share picture’s description', async () => {
    const url = 'https://blob.test/articles/usr-creator-chidi/ai-cover_img-0123456789abcdef.jpg';
    await srv.db.query("UPDATE articles SET cover_image_url = $1 WHERE id = 'art-afcfta-rail-tariff'", [url]);
    const slug = (await srv.db.one<{ slug: string }>("SELECT slug FROM articles WHERE id = 'art-afcfta-rail-tariff'"))!.slug;
    const page = await (await fetch(`${srv.baseUrl}/articles/${slug}`)).text();
    assert.match(page, /<meta property="og:image:alt" content="[^"]*\(illustration made with AI\)" \/>/);
  });
});
