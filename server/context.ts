import type { AppConfig } from './config.ts';
import type { Db } from './db/index.ts';
import type { EmailService } from './services/email.ts';
import type { PaystackClient } from './services/paystack.ts';

/** Everything a route handler needs, passed in so tests can swap any part. */
export interface AppContext {
  db: Db;
  config: AppConfig;
  paystack: PaystackClient;
  email: EmailService;
  /** Returns the current time; tests override it to check Thursday rules. */
  now: () => Date;
  /** The HTTP client used to call AI providers; tests swap in a fake. */
  aiFetch: typeof fetch;
  /**
   * Runs work after the response is sent (on Vercel, through waitUntil so the function
   * stays alive). Errors are logged, never thrown. Tests collect the promises to await them.
   */
  background: (task: Promise<unknown>) => void;
}
