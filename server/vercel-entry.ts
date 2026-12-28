import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { attachDatabasePool } from '@vercel/functions';
import { createApp } from './app.ts';
import { createContext } from './bootstrap.ts';
import { loadConfig } from './config.ts';
import { createPostgresDb } from './db/index.ts';
import { checkPaystackKeys } from './services/paystack.ts';

/**
 * Vercel Function entry: the whole Express app as one Node.js function.
 * Bundled by scripts/vercel-build.ts; the built index.html sits beside it for SEO tags.
 */
const config = loadConfig();
if (!config.databaseUrl) {
  throw new Error('DATABASE_URL is not set. Connect a Neon database to this Vercel project.');
}
const db = createPostgresDb(config.databaseUrl);
for (const p of checkPaystackKeys(config.paystackSecretKey, config.paystackPublicKey).problems) console.warn(`[paystack] ${p}`);
// Lets Fluid Compute close idle connections before an instance is suspended.
attachDatabasePool(db.pool);

const here = path.dirname(fileURLToPath(import.meta.url));
let template: string | null = null;
const loadTemplate = async () => (template ??= await fs.readFile(path.join(here, 'index.html'), 'utf8'));

const app = createApp(createContext(config, db), { loadTemplate });

export default function handler(req: IncomingMessage, res: ServerResponse) {
  return app(req as never, res as never);
}
