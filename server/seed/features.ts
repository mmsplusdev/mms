import type { Db } from '../db/index.ts';
import { makeId, makeRef } from '../http.ts';
import { generateReferralCode } from '../routes/auth.ts';
import { getSettings } from '../services/settings.ts';
import { ensureWallet, unlockArticle } from '../services/wallet.ts';

/**
 * Sample data for the features in the implementation document: staff roles,
 * free and multimedia stories, tags, follows, ratings, a verified advertiser with
 * a running ad, a creator promotion, support and moderation queues, and audience
 * events for the studio charts. Media files live in public/media/demo.
 */

const STAFF = [
  { id: 'usr-editor-kelechi', name: 'Kelechi Umeh', email: 'editor@mmsplus.ng', role: 'editor', bio: 'Content editor. Reviews stories, reports and appeals.' },
  { id: 'usr-finance-bisi', name: 'Bisi Alade', email: 'finance@mmsplus.ng', role: 'finance', bio: 'Finance desk. Payouts, refunds and advertising billing.' },
  { id: 'usr-ads-harbourline', name: 'Tolu Martins', email: 'advertiser@mmsplus.ng', role: 'advertiser', bio: 'Marketing lead at Harbourline Logistics.' },
] as const;

const TAGS: Record<string, string[]> = {
  'art-lekki-corridor': ['lekki-port', 'transshipment', 'lagos'],
  'art-afcfta-rail-tariff': ['afcfta', 'tariffs', 'rail'],
  'art-barge-logistics-story': ['inland-waterways', 'barges', 'lagos'],
  'art-conference-port-decarbonization': ['decarbonisation', 'blue-economy'],
  'art-opinion-single-window': ['customs', 'single-window', 'policy'],
  'art-aviation-cargo-hubs': ['air-cargo', 'cold-chain'],
  'art-bi-insurance-marine': ['marine-insurance', 'gulf-of-guinea'],
  'art-special-railway-intermodal': ['rail', 'dry-ports', 'intermodal'],
};

const longform = (paras: string[]) => paras.join('\n\n');

export async function seedDocumentFeatures(db: Db, passwordHash: string): Promise<void> {
  const settings = await getSettings(db);
  const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();

  await db.tx(async (q) => {
    for (const s of STAFF) {
      await q.query(
        `INSERT INTO users (id, name, email, password_hash, role, status, bio, referral_code, email_verified_at, terms_accepted_at, created_at)
         VALUES ($1, $2, $3, $4, 'reader', 'active', $5, $6, now(), now(), now() - interval '40 days')`,
        [s.id, s.name, s.email, passwordHash, s.bio, generateReferralCode(s.name, s.id)]
      );
      await ensureWallet(q, s.id);
      await q.query('INSERT INTO user_roles (user_id, role, granted_by) VALUES ($1, $2, $3)', [s.id, s.role, 'usr-admin-ngozi']);
    }
    await q.query("UPDATE users SET terms_accepted_at = created_at WHERE terms_accepted_at IS NULL");

    for (const [id, tags] of Object.entries(TAGS)) await q.query('UPDATE articles SET tags = $1 WHERE id = $2', [tags, id]);
    // One report-style story carries a downloadable file.
    await q.query("UPDATE articles SET content_type = 'report' WHERE id = 'art-special-railway-intermodal'");

    // Media files for the multimedia stories (served from /media/demo in the preview).
    const asset = (id: string, owner: string, kind: string, url: string, type: string, size: number, name: string, duration: number | null = null) =>
      q.query(
        `INSERT INTO media_assets (id, owner_id, kind, access, url, pathname, content_type, size_bytes, original_name, duration_seconds, moderation_status)
         VALUES ($1, $2, $3, 'public', $4, $5, $6, $7, $8, $9, 'approved')`,
        [id, owner, kind, url, url.replace(/^\//, ''), type, size, name, duration]
      );
    await asset('med-demo-brief', 'usr-creator-chidi', 'document', '/media/demo/port-throughput-brief-q4-2026.pdf', 'application/pdf', 85_428, 'Port throughput brief, Q4 2026.pdf');
    await asset('med-demo-video', 'usr-publisher-lagos', 'video', '/media/demo/harbour-tour.mp4', 'video/mp4', 500_922, 'harbour-tour.mp4', 18);
    await asset('med-demo-vtt', 'usr-publisher-lagos', 'captions', '/media/demo/harbour-tour.vtt', 'text/vtt', 620, 'harbour-tour.vtt');
    await q.query("UPDATE articles SET attachment_asset_id = 'med-demo-brief', rights_declared_at = now() WHERE id = 'art-special-railway-intermodal'");

    const story = async (a: {
      id: string;
      slug: string;
      title: string;
      subtitle: string;
      category: string;
      author: [string, string];
      contentType: 'article' | 'photo' | 'video';
      accessType: 'free' | 'premium';
      tags: string[];
      preview: string;
      full: string;
      cover: string | null;
      gallery?: Array<{ url: string; caption: string; alt: string }>;
      video?: Record<string, unknown>;
      daysAgo: number;
      refs?: string;
    }) => {
      await q.query(
        `INSERT INTO articles (id, slug, title, subtitle, category, author_id, author_name, read_time_minutes, preview_content, full_content, status,
           cover_image_url, content_type, access_type, tags, gallery, video, source_references, rights_declared_at, submitted_at, reviewed_at, published_at, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'published', $11, $12, $13, $14, $15::jsonb, $16::jsonb, $17, now(), $18, $18, $18, $18, $18)`,
        [
          a.id,
          a.slug,
          a.title,
          a.subtitle,
          a.category,
          a.author[0],
          a.author[1],
          Math.max(2, Math.round(a.full.split(/\s+/).length / 220)),
          a.preview,
          a.full,
          a.cover,
          a.contentType,
          a.accessType,
          a.tags,
          JSON.stringify(a.gallery ?? []),
          a.video ? JSON.stringify(a.video) : null,
          a.refs ?? '',
          day(a.daysAgo),
        ]
      );
    };

    await story({
      id: 'art-free-port-glossary',
      slug: 'port-terms-explained-demurrage-dwell-time-teu',
      title: 'Demurrage, Dwell Time and TEU: Port Terms, Explained',
      subtitle: 'A free primer on the words that decide what your cargo costs.',
      category: 'Single story',
      author: ['usr-creator-zainab', 'Zainab Bello'],
      contentType: 'article',
      accessType: 'free',
      tags: ['explainer', 'shipping-basics'],
      preview: 'If you import or export through a Nigerian port, three words shape your bill more than any other.',
      full: longform([
        'If you import or export through a Nigerian port, three words shape your bill more than any other: demurrage, dwell time and TEU. This primer is free to read, so share it with anyone new to the trade.',
        '## TEU',
        'A twenty-foot equivalent unit is the standard container measure. A forty-foot box counts as two TEU. Ports report throughput in TEU, so a terminal that handles one million TEU moves roughly half a million forty-foot boxes.',
        '## Dwell time',
        'Dwell time is how long a container sits in the terminal between discharge and exit. Every extra day ties up yard space and, past the free period, starts the clock on storage charges.',
        '## Demurrage',
        'Demurrage is what the shipping line charges when you keep its container beyond the free days. It is separate from terminal storage, and the two can run at the same time.',
        'Knowing which clock is running, and who is charging, is the first step to cutting the cost of clearing cargo.',
      ]),
      cover: null,
      daysAgo: 6,
      refs: 'Glossary based on standard shipping practice; no external data used.',
    });

    await story({
      id: 'art-photo-lagos-quays',
      slug: 'photo-essay-a-day-on-the-lagos-quays',
      title: 'Photo Essay: A Day on the Lagos Quays',
      subtitle: 'From the first crane shift at Apapa to the last barge across the lagoon.',
      category: 'Special reports',
      author: ['usr-creator-chidi', 'Chidi Okafor'],
      contentType: 'photo',
      accessType: 'premium',
      tags: ['photo-essay', 'lagos', 'apapa'],
      preview: 'Five plates that follow a box from berth to barge, and the people who keep it moving.',
      full: longform([
        'Five plates that follow a box from berth to barge, and the people who keep it moving.',
        'The quay wakes before the city. By the time the first truck joins the call-up queue, the night shift has already cleared two vessels.',
        'What the pictures do not show is the paperwork. Each box in these frames carries a trail of documents that decides whether it leaves today or next week.',
      ]),
      cover: '/media/demo/apapa-quay.svg',
      gallery: [
        { url: '/media/demo/apapa-quay.svg', caption: 'First light at the Apapa quay. Illustration.', alt: 'Illustrated container quay at dawn with cranes against an orange sky' },
        { url: '/media/demo/tincan-stacks.svg', caption: 'Stacks at Tin Can Island set the pace for clearing times.', alt: 'Illustrated rows of stacked shipping containers' },
        { url: '/media/demo/lagoon-barges.svg', caption: 'Barges take boxes off the roads and across the lagoon.', alt: 'Illustrated barges on calm water' },
        { url: '/media/demo/onne-cranes.svg', caption: 'Ship-to-shore cranes at work.', alt: 'Illustrated gantry cranes over a berth' },
        { url: '/media/demo/kano-dry-port.svg', caption: 'Where the coast meets the north: an inland dry port.', alt: 'Illustrated inland container depot' },
      ],
      daysAgo: 3,
    });

    await story({
      id: 'art-video-harbour-tour',
      slug: 'video-a-short-tour-of-west-african-gateways',
      title: 'Video: A Short Tour of West African Gateways',
      subtitle: 'Eighteen seconds, five ports, one question: where does the next berth go?',
      category: 'Single story',
      author: ['usr-publisher-lagos', 'Lagos Maritime Press'],
      contentType: 'video',
      accessType: 'premium',
      tags: ['video', 'ports', 'west-africa'],
      preview: 'A quick visual tour of the gateways that carry most of the region’s container trade.',
      full: longform([
        'A quick visual tour of the gateways that carry most of the region’s container trade, with captions.',
        'Watch for how each port meets the land: road at Apapa, water at the lagoon, rail at the dry ports. That link decides how fast a box clears.',
      ]),
      cover: '/media/demo/harbour-tour.jpg',
      video: { source: 'upload', assetId: 'med-demo-video', captionsAssetId: 'med-demo-vtt', thumbnailUrl: '/media/demo/harbour-tour.jpg', durationSeconds: 18 },
      daysAgo: 2,
    });
  });

  // Readers who have bought the new stories, so ratings and analytics have something to show.
  for (const art of ['art-photo-lagos-quays', 'art-video-harbour-tour']) {
    for (const u of ['usr-corp-1', 'usr-r-1', 'usr-r-2', 'usr-r-3', 'usr-r-4']) await unlockArticle(db, u, art);
  }

  await db.tx(async (q) => {
    // Follows, ratings and history.
    const follows: Array<[string, string]> = [
      ['usr-reader-active', 'usr-creator-chidi'],
      ['usr-reader-active', 'usr-creator-zainab'],
      ['usr-corp-1', 'usr-creator-chidi'],
      ['usr-corp-1', 'usr-publisher-lagos'],
      ...['usr-r-1', 'usr-r-2', 'usr-r-3', 'usr-r-4', 'usr-r-5', 'usr-r-6'].map((u) => [u, 'usr-creator-chidi'] as [string, string]),
      ...['usr-r-7', 'usr-r-8', 'usr-r-9'].map((u) => [u, 'usr-creator-zainab'] as [string, string]),
    ];
    for (const [f, c] of follows) await q.query('INSERT INTO follows (follower_id, creator_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [f, c]);
    const ratings: Array<[string, string, number]> = [
      ['usr-reader-active', 'art-lekki-corridor', 5],
      ['usr-corp-1', 'art-lekki-corridor', 4],
      ['usr-r-1', 'art-lekki-corridor', 5],
      ['usr-r-2', 'art-afcfta-rail-tariff', 4],
      ['usr-r-3', 'art-photo-lagos-quays', 5],
      ['usr-r-1', 'art-photo-lagos-quays', 4],
      ['usr-corp-1', 'art-video-harbour-tour', 4],
    ];
    for (const [u, a, r] of ratings) await q.query('INSERT INTO article_ratings (user_id, article_id, rating) VALUES ($1, $2, $3)', [u, a, r]);

    // Thirty days of audience events for the studio charts.
    const arts = await q.query<{ id: string; author_id: string; content_type: string }>("SELECT id, author_id, content_type FROM articles WHERE status = 'published'");
    let n = 0;
    for (const a of arts) {
      for (let d = 0; d < 30; d++) {
        const visitors = 3 + ((a.id.length * 7 + d * 13) % 11);
        for (let v = 0; v < visitors; v++) {
          const key = `seed:${a.id}:${d}:${v}`;
          const at = `CURRENT_DATE - ${d}`;
          const ins = (kind: string, watch = 0) =>
            q.query(
              `INSERT INTO content_events (id, subject, article_id, creator_id, visitor_key, kind, watch_seconds, day, created_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, ${at}, ${at} + time '10:00') ON CONFLICT DO NOTHING`,
              [`evt-seed-${n++}`, a.id, a.id, a.author_id, key, kind, watch]
            );
          await ins('open');
          if (v % 3 !== 2) await ins('qualified_read');
          if (a.content_type === 'video') {
            await ins('video_start');
            if (v % 2 === 0) await ins('video_qualified', 12 + (v % 6));
          }
          if (v % 7 === 0) await ins('share');
          if (v % 5 === 0) {
            await q.query(
              `INSERT INTO content_events (id, subject, creator_id, visitor_key, kind, day, created_at)
               VALUES ($1, $2, $3, $4, 'profile_visit', ${at}, ${at} + time '10:05') ON CONFLICT DO NOTHING`,
              [`evt-seed-${n++}`, `profile:${a.author_id}`, a.author_id, key]
            );
          }
        }
      }
    }
    // Reading history for Amaka.
    for (const [a, d] of [['art-lekki-corridor', 1], ['art-photo-lagos-quays', 0], ['art-free-port-glossary', 2]] as const) {
      await q.query(
        `INSERT INTO content_events (id, subject, article_id, creator_id, user_id, visitor_key, kind, day, created_at)
         SELECT $1, a.id, a.id, a.author_id, 'usr-reader-active', 'u:usr-reader-active', 'open', CURRENT_DATE - ${d}, now() - interval '${d} days'
         FROM articles a WHERE a.id = $2 ON CONFLICT DO NOTHING`,
        [`evt-hist-${a}`, a]
      );
    }

    // Advertising: a verified business with a running ad, and a creator promotion.
    await q.query(
      `INSERT INTO ad_accounts (id, owner_id, kind, business_name, category, website, phone, registration_number, address, verification_status, verified_at, verified_by, terms_accepted_at, balance_kobo)
       VALUES ('adb-harbourline', 'usr-ads-harbourline', 'business', 'Harbourline Logistics', 'Logistics and haulage', 'https://example.com/harbourline', '+234 800 000 0000',
               'RC 1234567', '12 Wharf Road, Apapa, Lagos', 'verified', now() - interval '20 days', 'usr-editor-kelechi', now() - interval '21 days', 0),
              ('adb-creator-chidi', 'usr-creator-chidi', 'creator', '', '', '', '', '', '', 'verified', now() - interval '10 days', NULL, now() - interval '10 days', 0),
              ('adb-pending-coastal', 'usr-corp-1', 'business', 'Atlantic Maritime Group', 'Marine and Blue Economy', 'https://example.com/atlantic', '+234 800 000 0001',
               'RC 7654321', '3 Marina, Lagos Island', 'pending', NULL, NULL, now() - interval '1 day', 0)`
    );
    const ledger = (account: string, type: string, amount: number, balanceAfter: number, ref: string, desc: string, campaign: string | null, at: string) =>
      q.query(
        `INSERT INTO campaign_ledger (id, entry_ref, account_id, campaign_id, entry_type, amount_kobo, balance_after_kobo, reference_id, description, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [makeId('cld'), makeRef('CLG'), account, campaign, type, amount, balanceAfter, ref, desc, at]
      );
    const camp = async (c: {
      id: string;
      account: string;
      by: string;
      kind: 'ad' | 'promotion';
      name: string;
      objective: string;
      format: string;
      article: string | null;
      placements: string[];
      budget: number;
      imps: number;
      clicks: number;
      headline: string;
      body: string;
      image: string | null;
      cta: string;
      dest: string | null;
      cpm: number;
    }) => {
      const spent = Math.floor((c.imps * c.cpm) / 1000);
      await q.query(
        `INSERT INTO campaigns (id, campaign_ref, account_id, created_by, kind, name, objective, format, article_id, status, placements, budget_kobo,
           allocated_kobo, spent_kobo, valid_impressions, valid_clicks, cpm_kobo, frequency_cap, starts_at, ends_at, headline, body, image_url, cta_label,
           destination_url, utm, reviewed_by, reviewed_at, submitted_at, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'active', $10, $11, $11, $12, $13, $14, $15, $16, now() - interval '6 days', now() + interval '24 days',
           $17, $18, $19, $20, $21, '{"source":"mmsplus","medium":"display"}'::jsonb, 'usr-editor-kelechi', now() - interval '6 days', now() - interval '7 days', now() - interval '7 days')`,
        [c.id, makeRef('CMP'), c.account, c.by, c.kind, c.name, c.objective, c.format, c.article, c.placements, c.budget, spent, c.imps, c.clicks, c.cpm,
          settings.adFrequencyCap, c.headline, c.body, c.image, c.cta, c.dest]
      );
      await q.query('INSERT INTO campaign_creative_versions (id, campaign_id, version, snapshot, created_by) VALUES ($1, $2, 1, $3::jsonb, $4)', [
        makeId('ccv'),
        c.id,
        JSON.stringify({ headline: c.headline, body: c.body, imageUrl: c.image, ctaLabel: c.cta, destinationUrl: c.dest, articleId: c.article }),
        c.by,
      ]);
      // Delivery history that matches the totals above, spread over the six days it has run,
      // plus a little filtered traffic, so the campaign report has something real to show.
      const events = (type: 'impression' | 'click', count: number, valid: boolean, cost: number, tag: string) =>
        q.query(
          `INSERT INTO ad_events (id, campaign_id, event_type, token_id, viewer_key, placement, valid, invalid_reason, cost_kobo, day, created_at)
           SELECT 'ade-' || $1 || '-' || left($2, 1) || $6 || g, $1, $2, 'seed-' || $1 || '-' || $6 || g, 'seed:' || (g % 2400),
                  ($3::text[])[CASE WHEN (g * 13) % 10 < 5 THEN 1 ELSE 1 + (g % array_length($3::text[], 1)) END],
                  $4, CASE WHEN $4 THEN NULL ELSE (ARRAY['bot', 'duplicate', 'frequency_cap'])[1 + g % 3] END, $5,
                  (now() - make_interval(days => s.d))::date, now() - make_interval(days => s.d, mins => g % 600)
           FROM (SELECT g, LEAST(5, floor(power(((g * 7919) % 1000) / 1000.0, 0.8) * 6))::int AS d FROM generate_series(1, $7::int) g) s`,
          [c.id, type, c.placements, valid, cost, tag, count]
        );
      await events('impression', c.imps, true, Math.floor(c.cpm / 1000), 'i');
      await events('click', c.clicks, true, 0, 'i');
      await events('impression', Math.round(c.imps * 0.03), false, 0, 'x');
      return spent;
    };

    // Harbourline: paid ₦80,000, put ₦60,000 into the campaign, ₦20,000 left on the balance.
    await q.query(
      `INSERT INTO campaign_payments (id, payment_ref, account_id, user_id, campaign_id, amount_kobo, status, gateway_reference, gateway_channel, verified_at, created_at)
       VALUES ($1, $2, 'adb-harbourline', 'usr-ads-harbourline', NULL, 8000000, 'verified', $3, 'card', now() - interval '7 days', now() - interval '7 days')`,
      [makeId('cpy'), makeRef('MMS-ADS'), `DEMO-${makeRef('ADS')}`]
    );
    await ledger('adb-harbourline', 'deposit', 8_000_000, 8_000_000, 'demo-topup', 'Card payment', null, day(7));
    const adSpent = await camp({
      id: 'cmp-harbourline-clearing',
      account: 'adb-harbourline',
      by: 'usr-ads-harbourline',
      kind: 'ad',
      name: 'Clearing in 48 hours, December',
      objective: 'website_visits',
      format: 'image',
      article: null,
      placements: ['home_feed', 'category_feed', 'article_page'],
      budget: 6_000_000,
      imps: 9_400,
      clicks: 212,
      headline: 'Clear your containers in 48 hours',
      body: 'Licensed customs agents at Apapa, Tin Can and Lekki. Track every step online.',
      image: '/media/demo/tincan-stacks.svg',
      cta: 'Get a quote',
      dest: 'https://example.com/harbourline',
      cpm: settings.adCpmKobo,
    });
    await ledger('adb-harbourline', 'allocate', -6_000_000, 2_000_000, 'cmp-harbourline-clearing', 'Budget for Clearing in 48 hours, December', 'cmp-harbourline-clearing', day(7));
    await q.query("UPDATE ad_accounts SET balance_kobo = 2000000 WHERE id = 'adb-harbourline'");

    // Chidi: paid ₦10,000 to promote his Lekki story.
    await ledger('adb-creator-chidi', 'deposit', 1_000_000, 1_000_000, 'demo-promo', 'Card payment', null, day(7));
    const promoSpent = await camp({
      id: 'cmp-chidi-lekki',
      account: 'adb-creator-chidi',
      by: 'usr-creator-chidi',
      kind: 'promotion',
      name: 'Promote: Lekki transshipment',
      objective: 'reads',
      format: 'sponsored_story',
      article: 'art-lekki-corridor',
      placements: ['home_feed', 'article_page'],
      budget: 1_000_000,
      imps: 3_100,
      clicks: 141,
      headline: '',
      body: '',
      image: null,
      cta: 'Read the story',
      dest: null,
      cpm: settings.promotionCpmKobo,
    });
    await ledger('adb-creator-chidi', 'allocate', -1_000_000, 0, 'cmp-chidi-lekki', 'Budget for Promote: Lekki transshipment', 'cmp-chidi-lekki', day(7));
    await q.query(
      `INSERT INTO campaign_payments (id, payment_ref, account_id, user_id, campaign_id, amount_kobo, status, gateway_reference, gateway_channel, verified_at, created_at)
       VALUES ($1, $2, 'adb-creator-chidi', 'usr-creator-chidi', 'cmp-chidi-lekki', 1000000, 'verified', $3, 'card', now() - interval '7 days', now() - interval '7 days')`,
      [makeId('cpy'), makeRef('MMS-ADS'), `DEMO-${makeRef('ADS')}`]
    );
    void adSpent;
    void promoSpent;

    // A campaign waiting for review, so the queue is not empty.
    await q.query(
      `INSERT INTO campaigns (id, campaign_ref, account_id, created_by, kind, name, objective, format, status, placements, budget_kobo, allocated_kobo,
         cpm_kobo, frequency_cap, headline, body, image_url, cta_label, destination_url, submitted_at)
       VALUES ('cmp-harbourline-warehouse', $1, 'adb-harbourline', 'usr-ads-harbourline', 'ad', 'Bonded warehouse launch', 'awareness', 'image', 'under_review',
         '{video_discovery,home_feed}', 1500000, 1500000, $2, $3, 'Bonded warehousing in Ikeja', 'Secure, insured space minutes from the airport cargo terminal.',
         '/media/demo/kano-dry-port.svg', 'See space', 'https://example.com/harbourline/warehouse', now() - interval '3 hours')`,
      [makeRef('CMP'), settings.adCpmKobo, settings.adFrequencyCap]
    );
    await q.query('INSERT INTO campaign_creative_versions (id, campaign_id, version, snapshot) VALUES ($1, $2, 1, $3::jsonb)', [
      makeId('ccv'),
      'cmp-harbourline-warehouse',
      JSON.stringify({ headline: 'Bonded warehousing in Ikeja' }),
    ]);
    await ledger('adb-harbourline', 'allocate', -1_500_000, 500_000, 'cmp-harbourline-warehouse', 'Budget for Bonded warehouse launch', 'cmp-harbourline-warehouse', day(0));
    await q.query("UPDATE ad_accounts SET balance_kobo = 500000 WHERE id = 'adb-harbourline'");

    // Moderation, support and privacy queues.
    await q.query(
      `INSERT INTO content_reports (id, target_type, target_id, reason, details, evidence_url, claimant_name, claimant_email, reporter_id, created_at)
       VALUES ($1, 'article', 'art-opinion-single-window', 'copyright', 'Two paragraphs are copied from our 2025 white paper without credit.',
               'https://example.com/whitepaper-2025', 'Coastline Research Ltd', 'legal@example.com', NULL, now() - interval '5 hours'),
              ($2, 'article', 'art-aviation-cargo-hubs', 'misleading', 'The cold-chain capacity figure looks out of date.', NULL, NULL, NULL, 'usr-r-4', now() - interval '1 day')`,
      [makeId('rpt'), makeId('rpt')]
    );
    const ticket = makeId('tkt');
    await q.query(
      `INSERT INTO support_tickets (id, ticket_ref, user_id, category, subject, reference, status, created_at, updated_at)
       VALUES ($1, $2, 'usr-reader-zero', 'missing_credits', 'Card charged but no credits', NULL, 'open', now() - interval '2 hours', now() - interval '2 hours')`,
      [ticket, makeRef('SUP')]
    );
    await q.query(
      `INSERT INTO support_messages (id, ticket_id, author_id, is_staff, body, created_at)
       VALUES ($1, $2, 'usr-reader-zero', false, 'My bank says I was charged ₦2,000 this morning but my wallet still shows 0 credits.', now() - interval '2 hours')`,
      [makeId('smg'), ticket]
    );

    // A few notifications so the bell is not empty.
    const note = (user: string, kind: string, title: string, body: string, link: string | null, hoursAgo: number) =>
      q.query("INSERT INTO notifications (id, user_id, kind, title, body, link, created_at) VALUES ($1, $2, $3, $4, $5, $6, now() - ($7 || ' hours')::interval)", [
        makeId('ntf'),
        user,
        kind,
        title,
        body,
        link,
        String(hoursAgo),
      ]);
    await note('usr-reader-active', 'followed_creator_published', 'New from Chidi Okafor', 'Photo Essay: A Day on the Lagos Quays', '/articles/photo-essay-a-day-on-the-lagos-quays', 70);
    await note('usr-reader-active', 'followed_creator_published', 'New from Lagos Maritime Press', 'Video: A Short Tour of West African Gateways', '/articles/video-a-short-tour-of-west-african-gateways', 46);
    await note('usr-creator-chidi', 'campaign_status', 'Approved: Promote: Lekki transshipment', 'Your promotion is running now.', '/studio?tab=promotions', 150);
    await note('usr-ads-harbourline', 'campaign_status', 'Approved: Clearing in 48 hours, December', 'Your campaign is running now.', '/ads', 150);
  });
}
