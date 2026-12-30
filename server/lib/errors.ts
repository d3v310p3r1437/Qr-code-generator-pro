import crypto from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { ZodError } from 'zod';
import { PayloadError } from '../../shared/qr/payloads.js';
import { ConfigError } from './env.js';

export type ErrorCode =
  | 'unauthorized' | 'forbidden' | 'no_profile' | 'account_expired' | 'not_found' | 'validation'
  | 'payload_too_large' | 'quota_exceeded' | 'type_not_allowed' | 'conflict' | 'rate_limited'
  | 'password_required' | 'wrong_password' | 'expired' | 'limit_reached' | 'ai_unavailable'
  | 'claim_open' | 'claim_not_open' | 'account_blocked' | 'not_upgradable' | 'billing_unavailable'
  | 'plan_locked' | 'server_error';

const STATUS: Record<ErrorCode, number> = {
  unauthorized: 401,
  forbidden: 403,
  no_profile: 403,
  account_expired: 403,
  not_found: 404,
  validation: 400,
  payload_too_large: 413,
  quota_exceeded: 403,
  type_not_allowed: 403,
  conflict: 409,
  rate_limited: 429,
  password_required: 401,
  wrong_password: 401,
  expired: 410,
  limit_reached: 410,
  ai_unavailable: 503,
  claim_open: 409,
  claim_not_open: 409,
  account_blocked: 403,
  not_upgradable: 409,
  billing_unavailable: 503,
  plan_locked: 403,
  server_error: 500,
};

export class HttpError extends Error {
  status: number;
  constructor(
    public code: ErrorCode,
    message?: string,
    public fields?: Record<string, string>,
    status?: number,
  ) {
    super(message ?? code);
    this.name = 'HttpError';
    this.status = status ?? STATUS[code];
    this.safeMessage = message;
  }
  safeMessage?: string;
}

export function sendError(res: Response, code: ErrorCode, message?: string, fields?: Record<string, string>): void {
  if (code === 'server_error') {
    sendServerError(res.req, res, code);
    return;
  }
  const body: { error: ErrorCode; message?: string; fields?: Record<string, string> } = { error: code };
  if (message) body.message = message;
  if (fields && Object.keys(fields).length) body.fields = fields;
  res.status(STATUS[code]).json(body);
}

/** Converts a zod error into `fields`, keyed by dotted path. Messages stay generic. */
export function zodFields(err: ZodError, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of err.issues) {
    const key = [prefix, ...issue.path.map(String)].filter(Boolean).join('.') || '_';
    if (!out[key]) out[key] = issue.code === 'unrecognized_keys' ? 'Зөвшөөрөгдөөгүй талбар' : 'Буруу утга';
  }
  return out;
}

/** Wraps an async handler so rejected promises reach the error handler (Express 4). */
export function asyncHandler<Req extends Request = Request>(
  fn: (req: Req, res: Response, next: NextFunction) => Promise<unknown>,
): RequestHandler {
  return (req, res, next) => {
    fn(req as Req, res, next).catch(next);
  };
}

/** Logs a database or upstream error without leaking it to the client. */
export function logError(where: string, err: unknown): void {
  const e = err as { code?: string; message?: string; name?: string } | null;
  console.error(`[${where}]`, e?.code ?? e?.name ?? 'error', e?.message ?? String(err));
}

/** Final error handler: every unexpected error becomes a bare server_error. */
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (res.headersSent) {
    res.end();
    return;
  }
  const e = err as { type?: string; status?: number } | null;
  if (err instanceof HttpError) {
    if (err.code === 'server_error') {
      sendServerError(req, res, err.code);
      return;
    }
    res.status(err.status).json({ error: err.code, ...(err.safeMessage ? { message: err.safeMessage } : {}), ...(err.fields ? { fields: err.fields } : {}) });
    return;
  }
  if (err instanceof ZodError) {
    sendError(res, 'validation', undefined, zodFields(err));
    return;
  }
  if (err instanceof PayloadError) {
    sendError(res, 'validation', err.message, { [`content.${err.field}`]: err.message });
    return;
  }
  // body-parser errors
  if (e?.type === 'entity.too.large') {
    sendError(res, 'payload_too_large');
    return;
  }
  if (e?.type === 'entity.parse.failed' || e?.type === 'charset.unsupported' || e?.type === 'encoding.unsupported' || e?.type === 'request.aborted' || e?.type === 'request.size.invalid') {
    sendError(res, 'validation');
    return;
  }
  if (err instanceof ConfigError) {
    console.error('[config]', err.message);
  } else {
    logError(`${req.method} ${req.path}`, err);
  }
  sendServerError(req, res, 'server_error');
}

/**
 * A 5xx answer with a short reference. The same reference is written to the
 * server log next to the error, so the person can quote it and the cause can
 * be found in the hosting logs. The reference carries no detail of the error.
 */
function sendServerError(req: Request | undefined, res: Response, code: ErrorCode): void {
  const ref = crypto.randomBytes(4).toString('hex');
  console.error(`[error ref=${ref}]`, req?.method ?? '', req?.path ?? '', code);
  res.status(STATUS[code]).json({ error: code, ref });
}
