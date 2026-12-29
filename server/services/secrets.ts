import crypto from 'node:crypto';

/**
 * Encrypts secrets kept in the database, such as AI provider keys, with AES-256-GCM.
 * The key is derived from a server secret, so a copy of the database alone cannot read them.
 * Stored form: v1.<iv>.<tag>.<ciphertext>, each part base64url.
 */

const keyFor = (secret: string) => Buffer.from(crypto.hkdfSync('sha256', secret, 'mms-plus-settings', 'stored-secrets-v1', 32));

export function encryptSecret(secret: string, plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyFor(secret), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
}

/** The plain text, or null when the value was encrypted with another secret or is damaged. */
export function decryptSecret(secret: string, stored: string | null | undefined): string | null {
  if (!stored) return null;
  const [v, iv, tag, data] = stored.split('.');
  if (v !== 'v1' || !iv || !tag || !data) return null;
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', keyFor(secret), Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/** What the dashboard may show of a key: its last four characters. */
export function keyHint(key: string): string {
  const tail = key.trim().slice(-4);
  return `••••${tail}`;
}
