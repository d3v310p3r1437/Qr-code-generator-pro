import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { requireAdminRole, requireAuth, withAdmin } from './lib/auth.js';
import { appOrigin } from './lib/env.js';
import { errorHandler, sendError } from './lib/errors.js';
import { createLimiters } from './lib/rateLimits.js';
import { defaultAdminFactory, type AdminFactory } from './lib/supabase.js';
import { adminRouter } from './routes/admin.js';
import { aiRouter, type CaptionGenerator } from './routes/ai.js';
import { adminBillingRouter, billingRouter, signupStatusRouter } from './routes/billing.js';
import { cronRouter } from './routes/cron.js';
import { meRouter } from './routes/me.js';
import { publicRouter } from './routes/publicQr.js';
import { qrRouter } from './routes/qrCodes.js';
import { redirectRouter } from './routes/redirect.js';

export interface AppOptions {
  /** Service-role Supabase client factory; tests inject an in-memory fake. */
  adminFactory?: AdminFactory;
  /** Caption generator; defaults to Gemini on the server. */
  captionGenerator?: CaptionGenerator;
}

const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

let warm = false;

/**
 * Adds a Server-Timing header (visible in the browser's DevTools → Network → Timing):
 * total time spent in the function, its Vercel region, and whether this
 * request started a new (cold) instance.
 */
function serverTiming(_req: Request, res: Response, next: NextFunction): void {
  const start = process.hrtime.bigint();
  const cold = !warm;
  warm = true;
  const writeHead = res.writeHead;
  res.writeHead = function patched(this: Response, ...args: Parameters<Response['writeHead']>) {
    if (!res.headersSent) {
      const ms = Number(process.hrtime.bigint() - start) / 1e6;
      const parts = [`app;dur=${ms.toFixed(1)}`];
      const region = process.env.VERCEL_REGION;
      if (region && /^[a-z0-9]{2,8}$/.test(region)) parts.push(`region;desc=${region}`);
      if (cold) parts.push('cold');
      res.setHeader('Server-Timing', parts.join(', '));
    }
    return writeHead.apply(this, args);
  } as Response['writeHead'];
  next();
}

/** Same-origin only: a cross-site Origin on a state-changing request is refused. No CORS headers are ever sent. */
function sameOrigin(req: Request, res: Response, next: NextFunction): void {
  const origin = req.get('origin');
  if (!origin || !UNSAFE.has(req.method)) return next();
  const allowed = appOrigin(req);
  if (allowed && origin !== allowed) return sendError(res, 'forbidden');
  next();
}

export function createApp(opts: AppOptions = {}): express.Express {
  const factory = opts.adminFactory ?? defaultAdminFactory;
  const limiters = createLimiters();
  const app = express();

  // Vercel puts exactly one proxy in front of the function.
  app.set('trust proxy', 1);
  app.set('query parser', 'simple');
  app.disable('x-powered-by');
  app.use(serverTiming);

  const apiHelmet = helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'none'"],
      },
    },
    crossOriginResourcePolicy: { policy: 'same-origin' },
    referrerPolicy: { policy: 'no-referrer' },
  });

  // ------------------------------------------------------------------ /api
  const api = express.Router();
  api.use(apiHelmet);
  api.use(limiters.api);
  api.use(sameOrigin);
  api.use(express.json({ limit: '1mb' }));
  api.use(cookieParser());

  api.get('/ping', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const region = process.env.VERCEL_REGION;
    const body: Record<string, unknown> = { ok: true };
    if (region && /^[a-z0-9]{2,8}$/.test(region)) body.region = region;
    // /api/ping?db=1 times one tiny query: the round trip between this
    // function's region and the database, the cost every API call pays.
    if (req.query.db === '1') {
      const client = (() => {
        try {
          return factory();
        } catch {
          return null;
        }
      })();
      if (client) {
        const t = process.hrtime.bigint();
        const { error } = await client.from('profiles').select('id').limit(1);
        body.db_ms = error ? null : Math.round(Number(process.hrtime.bigint() - t) / 1e6);
      }
    }
    res.json(body);
  });

  api.use(withAdmin(factory));
  api.use(publicRouter(limiters));
  api.use(signupStatusRouter());
  api.use(cronRouter());

  api.use(requireAuth);
  api.use(meRouter());
  api.use(billingRouter());
  api.use(qrRouter());
  api.use(aiRouter(limiters, opts.captionGenerator));
  api.use('/admin', requireAdminRole);
  api.use(adminRouter());
  api.use(adminBillingRouter());

  api.use((_req, res) => sendError(res, 'not_found'));
  app.use('/api', api);

  // ------------------------------------------------------------------ /r/:id
  const scans = express.Router();
  scans.use(apiHelmet);
  scans.use(cookieParser());
  scans.use(
    withAdmin(factory, (res) => {
      res.set('Cache-Control', 'no-store');
      res.redirect(302, '/qr-error?reason=error');
    }),
  );
  scans.use(redirectRouter(limiters));
  scans.use((_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.redirect(302, '/qr-error?reason=not_found');
  });
  app.use('/r', scans);

  app.use(errorHandler);
  return app;
}

const app = createApp();
export default app;
