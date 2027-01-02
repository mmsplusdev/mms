import { OFFICIAL_DOMAIN } from '../src/lib/walletEngine.ts';

/**
 * All environment-driven settings, read once at startup.
 * Production refuses to start without the secrets that protect money and sessions.
 */
export interface AppConfig {
  isProduction: boolean;
  /** Public URL of the site, used in emails, Paystack callbacks and SEO tags. */
  appUrl: string;
  sessionSecret: string;
  databaseUrl: string | null;
  paystackSecretKey: string | null;
  /** Paystack public key (pk_…). Safe to send to browsers; opens the checkout popup. */
  paystackPublicKey: string | null;
  resendApiKey: string | null;
  emailFrom: string;
  /** Where replies to our emails go, such as a support inbox. */
  emailReplyTo: string | null;
  blobToken: string | null;
  /** Read-write token for a private Blob store, used for premium video and documents. */
  blobPrivateToken: string | null;
  /** Private store connected the newer way: store id plus the deployment's OIDC token, no stored secret. */
  blobPrivateStoreId: string | null;
  blobPrivateWebhookKey: string | null;
  cronSecret: string | null;
  /** Meta's image model for "Create with AI" covers (AI_IMAGE_MODEL), as listed at dev.meta.ai/docs/models. */
  aiImageModel: string;
  /** Salt for hashing IP addresses before storing them. */
  ipHashSalt: string;
  /**
   * Encrypts secrets saved in the database, such as AI provider keys. SETTINGS_ENCRYPTION_KEY
   * when set, otherwise the session secret (changing it means re-entering saved keys).
   */
  settingsSecret: string;
}

function readFlag(value: string | undefined): boolean {
  return value === 'true' || value === '1';
}

function clean(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const isProduction = env.NODE_ENV === 'production' || env.VERCEL_ENV === 'production';
  const vercelUrl = clean(env.VERCEL_URL);
  const appUrl = (
    clean(env.APP_URL) ??
    (env.VERCEL_ENV === 'production' && clean(env.VERCEL_PROJECT_PRODUCTION_URL)
      ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`
      : vercelUrl
        ? `https://${vercelUrl}`
        : isProduction
          ? OFFICIAL_DOMAIN
          : `http://localhost:${env.PORT ?? 3000}`)
  ).replace(/\/+$/, '');

  const sessionSecret = clean(env.SESSION_SECRET);
  const deployed = Boolean(env.VERCEL) || isProduction;
  if (deployed && (!sessionSecret || sessionSecret.length < 32)) {
    throw new Error('SESSION_SECRET must be set to at least 32 characters in deployed environments.');
  }

  return {
    isProduction,
    appUrl,
    // Local development falls back to a fixed secret so sessions survive restarts.
    sessionSecret: sessionSecret ?? 'local-development-session-secret-not-for-production',
    databaseUrl: clean(env.DATABASE_URL) ?? clean(env.POSTGRES_URL),
    paystackSecretKey: clean(env.PAYSTACK_SECRET_KEY),
    paystackPublicKey: clean(env.PAYSTACK_PUBLIC_KEY),
    resendApiKey: clean(env.RESEND_API_KEY),
    emailFrom: clean(env.EMAIL_FROM) ?? 'MMS PLUS <no-reply@mmsplus.online>',
    emailReplyTo: clean(env.EMAIL_REPLY_TO),
    blobToken: clean(env.BLOB_READ_WRITE_TOKEN),
    blobPrivateToken: clean(env.BLOB_PRIVATE_READ_WRITE_TOKEN),
    blobPrivateStoreId: clean(env.BLOB_PRIVATE_STORE_ID),
    blobPrivateWebhookKey: clean(env.BLOB_PRIVATE_WEBHOOK_PUBLIC_KEY),
    cronSecret: clean(env.CRON_SECRET),
    aiImageModel: clean(env.AI_IMAGE_MODEL) ?? 'muse-image-2.0',
    ipHashSalt: clean(env.IP_HASH_SALT) ?? sessionSecret ?? 'local-ip-salt',
    settingsSecret: clean(env.SETTINGS_ENCRYPTION_KEY) ?? sessionSecret ?? 'local-development-session-secret-not-for-production',
  };
}
