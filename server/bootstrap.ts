import type { AppConfig } from './config.ts';
import type { AppContext } from './context.ts';
import type { Db } from './db/index.ts';
import { createEmailService } from './services/email.ts';
import { withInAppNotifications } from './services/notify.ts';
import { checkPaystackKeys, createPaystackClient } from './services/paystack.ts';

/** Builds the request context from config and a database connection. */
export function createContext(config: AppConfig, db: Db, overrides: Partial<AppContext> = {}): AppContext {
  const email = overrides.email ?? createEmailService(db, { apiKey: config.resendApiKey, from: config.emailFrom, replyTo: config.emailReplyTo, appUrl: config.appUrl, secret: config.sessionSecret });
  return {
    db,
    config,
    paystack: createPaystackClient(checkPaystackKeys(config.paystackSecretKey, config.paystackPublicKey).secretKey),
    now: () => new Date(),
    ...overrides,
    // Every transactional email also lands in the recipient's notification centre.
    email: withInAppNotifications(db, email),
  };
}
