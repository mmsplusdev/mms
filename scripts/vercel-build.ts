import { execSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';
import { createPostgresDb } from '../server/db/index.ts';
import { migrate } from '../server/db/migrations.ts';
import { ensureAdmins, parseAdminEmails } from '../server/services/admin-seed.ts';
import { securityHeaders } from '../server/security-headers.ts';
import { SHARE_IMAGE_ASSETS } from '../server/services/shareImage.ts';
import { seedDemoData } from '../server/seed/demo.ts';

/**
 * Builds the Vercel deployment directly in Build Output API v3 format:
 *   .vercel/output/static            the Vite front end, served from the CDN
 *   .vercel/output/functions/api.func  the Express app as one Node.js function
 * Shareable pages (/articles/*, /authors/*), the sitemap and robots.txt go to the
 * function so it can add SEO tags; every other page is the single-page app.
 */

const out = path.resolve('.vercel/output');
const fnDir = path.join(out, 'functions/api.func');
const env = process.env.VERCEL_ENV ?? 'development';
const databaseUrl = process.env.DATABASE_URL ?? process.env.POSTGRES_URL;
const region = process.env.FUNCTION_REGION ?? 'lhr1';

async function prepareDatabase() {
  if (!databaseUrl) {
    console.warn('[build] DATABASE_URL is not set: skipping migrations. Connect a Neon database to the project.');
    return;
  }
  // Preview builds share the production database unless Neon gives each preview its own branch, so a
  // branch's unmerged migration must not change the live schema. Set PREVIEW_MIGRATIONS=true once
  // previews have their own database.
  if (env === 'preview' && process.env.PREVIEW_MIGRATIONS !== 'true') {
    console.warn('[build] Preview build: skipping migrations so the shared database is left alone (set PREVIEW_MIGRATIONS=true to run them).');
    return;
  }
  const db = createPostgresDb(databaseUrl);
  try {
    const applied = await migrate(db, (m) => console.log(`[build] ${m}`));
    console.log(applied.length ? `[build] Applied ${applied.length} migration(s)` : '[build] Database schema is up to date');
    // Super admins named in ADMIN_EMAILS. Only counts are logged, never the addresses.
    const admins = parseAdminEmails(process.env.ADMIN_EMAILS);
    if (admins.length) {
      const r = await ensureAdmins(db, admins, { initialPassword: process.env.ADMIN_INITIAL_PASSWORD });
      console.log(`[build] Super admins from ADMIN_EMAILS: ${r.created} created, ${r.promoted} promoted, ${r.unchanged} already set up`);
    }
    if (process.env.SEED_DEMO_DATA === 'true') {
      if (env === 'production') {
        console.warn('[build] SEED_DEMO_DATA is ignored in production.');
      } else {
        const r = await seedDemoData(db, { password: process.env.DEMO_PASSWORD, log: (m) => console.log(`[build] ${m}`) });
        if (r.seeded && !process.env.DEMO_PASSWORD) {
          console.log(`[build] Demo password (set DEMO_PASSWORD to choose your own): ${r.password}`);
        }
      }
    }
  } finally {
    await db.close();
  }
}

async function main() {
  await prepareDatabase();

  console.log('[build] Building front end');
  execSync('npx vite build', { stdio: 'inherit' });

  await fs.rm(out, { recursive: true, force: true });
  await fs.mkdir(fnDir, { recursive: true });
  await fs.cp('dist', path.join(out, 'static'), { recursive: true });

  console.log('[build] Bundling API function');
  await build({
    entryPoints: ['server/vercel-entry.ts'],
    outfile: path.join(fnDir, 'index.mjs'),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    sourcemap: 'linked',
    minifySyntax: true,
    legalComments: 'none',
    // PGlite is only for local dev and tests; pg-native is an optional pg add-on we do not use.
    external: ['@electric-sql/pglite', 'pg-native'],
    // Lets bundled CommonJS packages (Express, pg) call require() inside an ES module.
    banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
    logLevel: 'warning',
  });
  await fs.copyFile('dist/index.html', path.join(fnDir, 'index.html'));
  // Fonts, logo and PNG encoder for the share cards of stories without a cover (server/services/shareImage.ts).
  await fs.mkdir(path.join(fnDir, 'og-assets'));
  for (const a of SHARE_IMAGE_ASSETS) await fs.copyFile(a.from, path.join(fnDir, 'og-assets', a.name));
  await fs.writeFile(
    path.join(fnDir, '.vc-config.json'),
    JSON.stringify(
      {
        runtime: 'nodejs24.x',
        handler: 'index.mjs',
        launcherType: 'Nodejs',
        shouldAddHelpers: false,
        supportsResponseStreaming: true,
        // AI reviews by thinking models can take minutes on a long story (300s is the plan limit).
        maxDuration: 300,
        regions: [region],
      },
      null,
      2
    )
  );
  await fs.writeFile(path.join(fnDir, 'package.json'), JSON.stringify({ type: 'module' }));

  const config = {
    version: 3,
    routes: [
      { src: '/(.*)', headers: securityHeaders({ https: true }), continue: true },
      { src: '/assets/(.*)', headers: { 'Cache-Control': 'public, max-age=31536000, immutable' }, continue: true },
      { handle: 'filesystem' },
      { src: '/assets/(.*)', status: 404 },
      { src: '/api/(.*)', dest: '/api' },
      { src: '/(articles|authors)/[^/]+/?', dest: '/api' },
      { src: '/(sitemap\\.xml|robots\\.txt)', dest: '/api' },
      { src: '/(.*)', dest: '/index.html' },
    ],
    // Africa/Lagos so "Thursday" means Thursday for Nigerian creators.
    schedules: {
      'thursday-payouts': {
        schedule: '0 10 * * 4',
        timezone: 'Africa/Lagos',
        path: '/api/cron/thursday-payouts',
        requestMethod: 'GET',
      },
      // Confirms payments that neither the return page nor the Paystack webhook settled.
      'payment-check': {
        schedule: '*/30 * * * *',
        timezone: 'Africa/Lagos',
        path: '/api/cron/payment-check',
        requestMethod: 'GET',
      },
      'daily-maintenance': {
        schedule: '30 3 * * *',
        timezone: 'Africa/Lagos',
        path: '/api/cron/maintenance',
        requestMethod: 'GET',
      },
    },
  };
  await fs.writeFile(path.join(out, 'config.json'), JSON.stringify(config, null, 2));
  const size = (await fs.stat(path.join(fnDir, 'index.mjs'))).size;
  console.log(`[build] Wrote .vercel/output (function bundle ${(size / 1024).toFixed(0)} KB, region ${region}, env ${env})`);
}

main().catch((err) => {
  console.error('[build] Failed:', err);
  process.exit(1);
});
