import { waitUntil } from '@vercel/functions';
import { put } from '@vercel/blob';
import type { AppConfig } from './config.ts';
import type { AppContext } from './context.ts';
import { HttpError } from './http.ts';
import { drawWithMuse } from './services/coverImage.ts';
import type { Db } from './db/index.ts';
import { createEmailService } from './services/email.ts';
import { withInAppNotifications } from './services/notify.ts';
import { checkPaystackKeys, createPaystackClient } from './services/paystack.ts';

/** Keeps background work alive on Vercel; elsewhere the promise simply runs. */
function runInBackground(task: Promise<unknown>) {
  const guarded = task.catch((err) => console.error('[background] task failed', err));
  try {
    waitUntil(guarded);
  } catch {
    // Not on Vercel: nothing to keep alive.
  }
}

/** Builds the request context from config and a database connection. */
export function createContext(config: AppConfig, db: Db, overrides: Partial<AppContext> = {}): AppContext {
  const email = overrides.email ?? createEmailService(db, { apiKey: config.resendApiKey, from: config.emailFrom, replyTo: config.emailReplyTo, appUrl: config.appUrl, secret: config.sessionSecret });
  return {
    db,
    config,
    paystack: createPaystackClient(checkPaystackKeys(config.paystackSecretKey, config.paystackPublicKey).secretKey),
    now: () => new Date(),
    aiFetch: (input, init) => fetch(input, init),
    drawImage: drawWithMuse,
    savePublicFile: async (pathname, data, contentType) => {
      if (!config.blobToken) throw new HttpError(503, 'Picture storage is not set up yet. Upload your own picture instead.');
      const blob = await put(pathname, Buffer.from(data), { access: 'public', contentType, token: config.blobToken, addRandomSuffix: false });
      return blob.url;
    },
    background: runInBackground,
    ...overrides,
    // Every transactional email also lands in the recipient's notification centre.
    email: withInAppNotifications(db, email),
  };
}
