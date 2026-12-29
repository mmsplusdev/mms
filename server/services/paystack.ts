import crypto from 'node:crypto';
import { HttpError } from '../http.ts';

/**
 * Thin client for the Paystack REST API (https://paystack.com/docs/api).
 * All amounts are in kobo. Every call goes through `fetchImpl` so tests can fake Paystack.
 */

export type PaystackChannel = 'card' | 'bank' | 'ussd' | 'bank_transfer' | 'mobile_money' | 'qr';

export interface InitializeInput {
  email: string;
  /** In the smallest unit of the currency: kobo for NGN, cents for USD. */
  amountKobo: number;
  /** NGN unless set. USD works only when the Paystack account has USD switched on. */
  currency?: 'NGN' | 'USD';
  reference: string;
  callbackUrl: string;
  channels?: PaystackChannel[];
  metadata?: Record<string, unknown>;
}

export interface PaystackTransaction {
  status: 'success' | 'failed' | 'abandoned' | 'ongoing' | 'pending' | 'processing' | 'queued' | 'reversed';
  reference: string;
  amount: number;
  /** What we asked for; amount can be higher when the account passes Paystack's fees on to customers. */
  requested_amount?: number;
  currency: string;
  channel: string | null;
  gateway_response: string | null;
  id: number;
  paid_at: string | null;
}

/**
 * Whether a successful charge paid for what was ordered. At least the price, in the right
 * currency: when fees are passed on to customers Paystack reports the larger amount charged.
 */
export function coversPrice(t: Pick<PaystackTransaction, 'amount' | 'currency'>, priceMinor: number, currency: string): boolean {
  return t.currency === currency && Number(t.amount) >= priceMinor;
}

export interface PaystackTransfer {
  transfer_code: string;
  reference: string;
  status: 'pending' | 'success' | 'failed' | 'reversed' | 'otp' | 'received' | 'processing' | 'abandoned' | 'blocked' | 'rejected';
  amount: number;
}

export interface PaystackClient {
  readonly configured: boolean;
  initializeTransaction(input: InitializeInput): Promise<{ authorizationUrl: string; accessCode: string; reference: string }>;
  verifyTransaction(reference: string): Promise<PaystackTransaction>;
  listBanks(): Promise<Array<{ name: string; code: string }>>;
  resolveAccount(accountNumber: string, bankCode: string): Promise<{ accountName: string; accountNumber: string }>;
  createTransferRecipient(input: { name: string; accountNumber: string; bankCode: string }): Promise<string>;
  initiateTransfer(input: { amountKobo: number; recipientCode: string; reference: string; reason: string }): Promise<PaystackTransfer>;
  /** True when the x-paystack-signature header matches the raw request body. */
  verifyWebhookSignature(rawBody: Buffer, signature: string | undefined): boolean;
}

const BASE_URL = 'https://api.paystack.co';

export interface PaystackKeyCheck {
  /** Test or live, from the secret key. */
  mode: 'test' | 'live' | null;
  /** The secret key, unless the variable holds something that can never work (a public key). */
  secretKey: string | null;
  /** The public key, only when it is a pk_ key in the same mode as the secret key: safe to hand to browsers. */
  publicKey: string | null;
  /** Set-up mistakes for the admin overview and the server log. */
  problems: string[];
}

const modeOf = (key: string, prefix: 'sk' | 'pk') => (key.startsWith(`${prefix}_live_`) ? 'live' : key.startsWith(`${prefix}_test_`) ? 'test' : null);

/**
 * Checks the two Paystack keys belong together. The secret key (sk_…) stays on the server and does
 * all the work; the public key (pk_…) only opens Paystack's checkout popup in the browser.
 */
export function checkPaystackKeys(secret: string | null, publicKey: string | null): PaystackKeyCheck {
  const problems: string[] = [];
  let secretKey = secret;
  let pub = publicKey;
  if (secret && secret.startsWith('pk_')) {
    problems.push('PAYSTACK_SECRET_KEY holds a public key (pk_…). Put the secret key (sk_…) there.');
    secretKey = null;
  } else if (secret && !modeOf(secret, 'sk')) {
    problems.push('PAYSTACK_SECRET_KEY does not look like a Paystack secret key (sk_test_… or sk_live_…).');
  }
  if (publicKey && publicKey.startsWith('sk_')) {
    // Never send this to a browser.
    problems.push('PAYSTACK_PUBLIC_KEY holds a secret key. Replace it with the public key (pk_…) and roll the secret key in Paystack.');
    pub = null;
  } else if (publicKey && !modeOf(publicKey, 'pk')) {
    problems.push('PAYSTACK_PUBLIC_KEY does not look like a Paystack public key (pk_test_… or pk_live_…).');
    pub = null;
  }
  const mode = secretKey ? modeOf(secretKey, 'sk') : null;
  if (mode && pub && modeOf(pub, 'pk') !== mode) {
    problems.push(`The secret key is a ${mode} key but the public key is a ${modeOf(pub, 'pk')} key. Use both keys from the same Paystack mode.`);
    pub = null;
  }
  if (!secretKey) pub = null;
  return { mode, secretKey, publicKey: pub, problems };
}

export function createPaystackClient(secretKey: string | null, fetchImpl: typeof fetch = fetch): PaystackClient {
  let bankCache: { at: number; banks: Array<{ name: string; code: string }> } | null = null;

  const call = async <T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> => {
    if (!secretKey) {
      throw new HttpError(503, 'Payments are not configured yet. Add PAYSTACK_SECRET_KEY to the server environment.');
    }
    let res: Response;
    try {
      res = await fetchImpl(`${BASE_URL}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${secretKey}`,
          'Content-Type': 'application/json',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(20_000),
      });
    } catch (err) {
      console.error('[paystack] network error', err);
      throw new HttpError(502, 'Could not reach Paystack. Please try again in a moment.');
    }
    const json = (await res.json().catch(() => ({}))) as { status?: boolean; message?: string; data?: T };
    if (!res.ok || json.status === false) {
      throw new HttpError(res.status >= 500 ? 502 : 400, json.message || `Paystack request failed (${res.status}).`, {
        provider: 'paystack',
      });
    }
    return json.data as T;
  };

  return {
    configured: Boolean(secretKey),

    async initializeTransaction(input) {
      const data = await call<{ authorization_url: string; access_code: string; reference: string }>('POST', '/transaction/initialize', {
        email: input.email,
        amount: input.amountKobo,
        currency: input.currency ?? 'NGN',
        reference: input.reference,
        callback_url: input.callbackUrl,
        channels: input.channels,
        metadata: input.metadata,
      });
      return { authorizationUrl: data.authorization_url, accessCode: data.access_code, reference: data.reference };
    },

    async verifyTransaction(reference) {
      return call<PaystackTransaction>('GET', `/transaction/verify/${encodeURIComponent(reference)}`);
    },

    async listBanks() {
      if (bankCache && Date.now() - bankCache.at < 6 * 60 * 60 * 1000) return bankCache.banks;
      const data = await call<Array<{ name: string; code: string; active: boolean; is_deleted?: boolean }>>(
        'GET',
        '/bank?country=nigeria&currency=NGN&perPage=200'
      );
      const banks = data
        .filter((b) => b.active && !b.is_deleted)
        .map((b) => ({ name: b.name, code: b.code }))
        .sort((a, b) => a.name.localeCompare(b.name));
      bankCache = { at: Date.now(), banks };
      return banks;
    },

    async resolveAccount(accountNumber, bankCode) {
      const data = await call<{ account_name: string; account_number: string }>(
        'GET',
        `/bank/resolve?account_number=${encodeURIComponent(accountNumber)}&bank_code=${encodeURIComponent(bankCode)}`
      );
      return { accountName: data.account_name, accountNumber: data.account_number };
    },

    async createTransferRecipient(input) {
      const data = await call<{ recipient_code: string }>('POST', '/transferrecipient', {
        type: 'nuban',
        name: input.name,
        account_number: input.accountNumber,
        bank_code: input.bankCode,
        currency: 'NGN',
      });
      return data.recipient_code;
    },

    async initiateTransfer(input) {
      return call<PaystackTransfer>('POST', '/transfer', {
        source: 'balance',
        amount: input.amountKobo,
        recipient: input.recipientCode,
        reference: input.reference,
        reason: input.reason,
      });
    },

    verifyWebhookSignature(rawBody, signature) {
      if (!secretKey || !signature) return false;
      const expected = crypto.createHmac('sha512', secretKey).update(rawBody).digest('hex');
      const a = Buffer.from(signature);
      const b = Buffer.from(expected);
      return a.length === b.length && crypto.timingSafeEqual(a, b);
    },
  };
}
