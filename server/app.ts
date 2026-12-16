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

  api.get('/ping', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ ok: true });
  });

  api.use(withAdmin(factory));
  api.use(publicRouter(limiters));
  api.use(cronRouter());

  api.use(requireAuth);
  api.use(meRouter());
  api.use(qrRouter());
  api.use(aiRouter(limiters, opts.captionGenerator));
  api.use('/admin', requireAdminRole);
  api.use(adminRouter());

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
