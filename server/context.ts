import type { AppConfig } from './config.ts';
import type { Db } from './db/index.ts';
import type { EmailService } from './services/email.ts';
import type { PaystackClient } from './services/paystack.ts';

export interface DrawImageRequest {
  /** The Model API base URL, e.g. https://api.meta.ai/v1. */
  baseUrl: string;
  /** The Meta Muse key saved under Admin → AI. */
  apiKey: string;
  model: string;
  prompt: string;
  /** Width x height in pixels, e.g. 1536x864. */
  size: `${number}x${number}`;
  outputFormat: 'jpeg' | 'png' | 'webp';
  /** A stable, anonymous id for the person the picture is for (Meta's safety_identifier). */
  safetyIdentifier: string;
  signal?: AbortSignal;
}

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
  /** Draws a picture with Meta's Muse Image model; tests swap in a fake. */
  drawImage: (r: DrawImageRequest) => Promise<{ data: Uint8Array; mediaType: string }>;
  /** Saves a file to the public Blob store and returns its address; tests swap in a fake. */
  savePublicFile: (pathname: string, data: Uint8Array, contentType: string) => Promise<string>;
  /**
   * Runs work after the response is sent (on Vercel, through waitUntil so the function
   * stays alive). Errors are logged, never thrown. Tests collect the promises to await them.
   */
  background: (task: Promise<unknown>) => void;
}
