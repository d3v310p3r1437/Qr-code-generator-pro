import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { rateLimit, ipKeyGenerator, type Options } from 'express-rate-limit';
import { sendError } from './errors.js';

/*
 * In-memory stores: each Vercel or Cloudflare instance counts separately, so these are a
 * floor, not a guarantee. A shared store (e.g. Redis) would make them global.
 */

const ipKey = (req: Request) => ipKeyGenerator(req.ip || '0.0.0.0');

/**
 * Builds the limiter on its first request, not when the app is created.
 * Its memory store starts a cleanup timer, and Cloudflare Workers refuse
 * timers outside a request; on Vercel and in tests nothing changes.
 */
function lazyLimit(options: Partial<Options>): RequestHandler {
  let handler: RequestHandler | null = null;
  return (req: Request, res: Response, next: NextFunction) => {
    // creationStack: the library warns when a limiter is made inside a request, which is the point here.
    handler ??= rateLimit({ ...options, validate: { creationStack: false } });
    return handler(req, res, next);
  };
}

function jsonLimited(_req: Request, res: Response) {
  sendError(res, 'rate_limited');
}

export function createLimiters() {
  return {
    /** Every /api request: generous, per IP. */
    api: lazyLimit({
      windowMs: 60_000,
      limit: 300,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      keyGenerator: ipKey,
      handler: jsonLimited,
    }),
    /** Password attempts: 10 per 15 minutes per IP and QR. */
    unlock: lazyLimit({
      windowMs: 15 * 60_000,
      limit: 10,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      keyGenerator: (req) => `${ipKey(req)}|${String(req.params.id ?? '')}`,
      handler: jsonLimited,
    }),
    /** AI captions: 5 per minute per signed-in user (mounted after requireAuth). */
    ai: lazyLimit({
      windowMs: 60_000,
      limit: 5,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      keyGenerator: (req, res) => `u:${(res.locals.auth as { userId?: string } | undefined)?.userId ?? ipKey(req)}`,
      handler: jsonLimited,
    }),
    /** Feedback answers: 5 per 10 minutes per IP and QR. */
    feedback: lazyLimit({
      windowMs: 10 * 60_000,
      limit: 5,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      keyGenerator: (req) => `${ipKey(req)}|${String(req.params.id ?? '')}`,
      handler: jsonLimited,
    }),
    /** Scans: 30 per minute per IP and QR (shared IPs behind CGNAT stay usable across codes). */
    scan: lazyLimit({
      windowMs: 60_000,
      limit: 30,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      keyGenerator: (req) => `${ipKey(req)}|${String(req.params.id ?? '')}`,
      handler: (_req, res) => {
        res.set('Cache-Control', 'no-store');
        res.status(429).type('text/plain; charset=utf-8').send('Хэт олон хандалт хийлээ. Түр хүлээгээд дахин оролдоно уу.');
      },
    }),
  };
}

export type Limiters = ReturnType<typeof createLimiters>;
