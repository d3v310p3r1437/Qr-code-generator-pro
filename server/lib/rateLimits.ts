import type { Request, Response } from 'express';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { sendError } from './errors.js';

/*
 * In-memory stores: on Vercel each instance counts separately, so these are a
 * floor, not a guarantee. A shared store (e.g. Redis) would make them global.
 */

const ipKey = (req: Request) => ipKeyGenerator(req.ip || '0.0.0.0');

function jsonLimited(_req: Request, res: Response) {
  sendError(res, 'rate_limited');
}

export function createLimiters() {
  return {
    /** Every /api request: generous, per IP. */
    api: rateLimit({
      windowMs: 60_000,
      limit: 300,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      keyGenerator: ipKey,
      handler: jsonLimited,
    }),
    /** Password attempts: 10 per 15 minutes per IP and QR. */
    unlock: rateLimit({
      windowMs: 15 * 60_000,
      limit: 10,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      keyGenerator: (req) => `${ipKey(req)}|${String(req.params.id ?? '')}`,
      handler: jsonLimited,
    }),
    /** AI captions: 5 per minute per signed-in user (mounted after requireAuth). */
    ai: rateLimit({
      windowMs: 60_000,
      limit: 5,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      keyGenerator: (req, res) => `u:${(res.locals.auth as { userId?: string } | undefined)?.userId ?? ipKey(req)}`,
      handler: jsonLimited,
    }),
    /** Feedback answers: 5 per 10 minutes per IP and QR. */
    feedback: rateLimit({
      windowMs: 10 * 60_000,
      limit: 5,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      keyGenerator: (req) => `${ipKey(req)}|${String(req.params.id ?? '')}`,
      handler: jsonLimited,
    }),
    /** Scans: 30 per minute per IP and QR (shared IPs behind CGNAT stay usable across codes). */
    scan: rateLimit({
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
