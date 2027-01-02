import express, { type Express } from 'express';
import { attachUser, csrfGuard } from './auth.ts';
import type { AppContext } from './context.ts';
import { errorHandler, HttpError } from './http.ts';
import { createAdminRouter } from './routes/admin.ts';
import { createAdminOpsRouter } from './routes/admin-ops.ts';
import { createAiRouter } from './routes/ai.ts';
import { createPremiumRouter } from './routes/premium.ts';
import { createCampaignsRouter } from './routes/campaigns.ts';
import { createEngagementRouter } from './routes/engagement.ts';
import { createMediaRouter } from './routes/media.ts';
import { createArticlesRouter } from './routes/articles.ts';
import { createAuthRouter } from './routes/auth.ts';
import { createCreatorRouter } from './routes/creator.ts';
import { createCronRouter } from './routes/cron.ts';
import { createEmailRouter, oneClickUnsubscribe } from './routes/email.ts';
import { createPaymentsRouter, paystackWebhookHandler } from './routes/payments.ts';
import { createPublicRouter } from './routes/public.ts';
import { createEditorsRouter } from './routes/editors.ts';
import { createSeoRouter, createShareImageRouter, type TemplateLoader } from './routes/seo.ts';
import { createUploadsRouter } from './routes/uploads.ts';
import { securityHeaders } from './security-headers.ts';

export interface AppOptions {
  /** Returns the HTML shell for a URL, used to add SEO tags to shareable pages. */
  loadTemplate?: TemplateLoader;
  /** Serves the front end (Vite in development, static files when self-hosting). */
  mountFrontend?: (app: Express) => void;
  dev?: boolean;
}

export function createApp(ctx: AppContext, opts: AppOptions = {}): Express {
  const app = express();
  app.disable('x-powered-by');
  // Vercel (and most hosts) sit behind a proxy that sets X-Forwarded-For.
  app.set('trust proxy', true);

  const headers = securityHeaders({ https: ctx.config.appUrl.startsWith('https://'), dev: opts.dev });
  app.use((_req, res, next) => {
    for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
    next();
  });
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // The webhook needs the raw bytes to check Paystack's signature, so it is mounted before the JSON parser.
  app.post('/api/webhooks/paystack', express.raw({ type: '*/*', limit: '1mb' }), paystackWebhookHandler(ctx));

  // One-click unsubscribe from mail apps: a form POST with no session or Origin (RFC 8058).
  app.post('/api/email/one-click', ...oneClickUnsubscribe(ctx));

  app.use(express.json({ limit: '1mb' }));
  app.use('/api', attachUser(ctx));
  // Scheduled jobs carry a Bearer secret instead of a browser Origin.
  const guard = csrfGuard(ctx);
  app.use('/api', (req, res, next) => (req.path.startsWith('/cron/') ? next() : guard(req, res, next)));

  app.use('/api/auth', createAuthRouter(ctx));
  app.use('/api', createPublicRouter(ctx));
  app.use('/api', createArticlesRouter(ctx));
  app.use('/api', createPaymentsRouter(ctx));
  app.use('/api', createCreatorRouter(ctx));
  app.use('/api', createEngagementRouter(ctx));
  app.use('/api', createCampaignsRouter(ctx));
  app.use('/api', createMediaRouter(ctx));
  app.use('/api', createAdminRouter(ctx));
  app.use('/api', createAdminOpsRouter(ctx));
  app.use('/api', createAiRouter(ctx));
  app.use('/api', createPremiumRouter(ctx));
  app.use('/api', createUploadsRouter(ctx));
  app.use('/api', createEmailRouter(ctx));
  app.use('/api', createCronRouter(ctx));
  app.use('/api', createEditorsRouter(ctx));
  app.use('/api', createShareImageRouter(ctx));
  app.use('/api', () => {
    throw new HttpError(404, 'API route not found.');
  });

  if (opts.loadTemplate) app.use(createSeoRouter(ctx, opts.loadTemplate));
  opts.mountFrontend?.(app);

  app.use(errorHandler);
  return app;
}
