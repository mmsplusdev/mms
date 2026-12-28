import fs from 'node:fs/promises';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { createApp } from './app.ts';
import { createContext } from './bootstrap.ts';
import { loadConfig } from './config.ts';
import { createPgliteDb, createPostgresDb, type Db } from './db/index.ts';
import { migrate } from './db/migrations.ts';
import { loadEnvFiles } from './env.ts';
import { checkPaystackKeys } from './services/paystack.ts';
import { seedDemoData } from './seed/demo.ts';

/**
 * Local development: Express API + Vite dev server on one port.
 * Uses DATABASE_URL when set; otherwise an on-disk PGlite database in data/pglite.
 */
async function main() {
  loadEnvFiles();
  const config = loadConfig();
  const port = Number(process.env.PORT ?? 3000);

  let db: Db;
  if (config.databaseUrl) {
    db = createPostgresDb(config.databaseUrl);
    console.log('[dev] Using Postgres from DATABASE_URL');
  } else {
    await fs.mkdir('data', { recursive: true });
    db = await createPgliteDb(path.resolve('data/pglite'));
    console.log('[dev] Using local PGlite database in data/pglite (delete the folder to reset)');
  }
  const applied = await migrate(db, (m) => console.log(`[dev] ${m}`));
  if (applied.length === 0) console.log('[dev] Database schema is up to date');

  // A fresh local database gets demo data so there is something to click on.
  if (db.kind === 'pglite' && process.env.SEED_DEMO_DATA !== 'false') {
    const seeded = await seedDemoData(db, { password: process.env.DEMO_PASSWORD, log: (m) => console.log(`[dev] ${m}`) });
    if (seeded.seeded) {
      console.log(`[dev] Demo accounts (password: ${seeded.password}):`);
      for (const a of seeded.accounts ?? []) console.log(`        ${a.role.padEnd(9)} ${a.email}`);
    }
  }

  const vite = await createViteServer({ server: { middlewareMode: true }, appType: 'custom' });
  const loadTemplate = async (url: string) => {
    const html = await fs.readFile(path.resolve('index.html'), 'utf8');
    return vite.transformIndexHtml(url, html);
  };

  const ctx = createContext(config, db);
  const app = createApp(ctx, {
    dev: true,
    loadTemplate,
    mountFrontend: (a) => {
      a.use(vite.middlewares);
      // Every other page is the single-page app.
      a.get('/{*splat}', async (req, res, next) => {
        try {
          res.status(200).setHeader('Content-Type', 'text/html').send(await loadTemplate(req.originalUrl));
        } catch (err) {
          vite.ssrFixStacktrace(err as Error);
          next(err);
        }
      });
    },
  });

  const server = express().use(app).listen(port, () => {
    console.log(`[dev] MMS PLUS running on http://localhost:${port}`);
    if (!config.paystackSecretKey) console.log('[dev] PAYSTACK_SECRET_KEY not set: buying credits is disabled');
    for (const p of checkPaystackKeys(config.paystackSecretKey, config.paystackPublicKey).problems) console.warn(`[dev] Paystack: ${p}`);
    if (!config.resendApiKey) console.log('[dev] RESEND_API_KEY not set: emails are printed here instead of sent');
  });

  const shutdown = async () => {
    server.close();
    await vite.close();
    await db.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[dev] Failed to start:', err);
  process.exit(1);
});
