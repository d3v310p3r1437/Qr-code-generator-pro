/**
 * Cloudflare Workers entry (wrangler.jsonc). Vercel keeps using api/server.ts.
 * Static files are served by Workers Static Assets; only /api/* and /r/* reach this code.
 */
import { httpServerHandler } from 'cloudflare:node';
import app from '../server/app.js';
import { cronRequest, edgeRequest, type CfProperties } from './edge.js';

const PORT = 8080;
app.listen(PORT);
const node = httpServerHandler({ port: PORT });

interface Env {
  APP_URL?: string;
  CRON_SECRET?: string;
}

interface Ctx {
  waitUntil(promise: Promise<unknown>): void;
}

export default {
  fetch(request: Request, env: Env, ctx: Ctx): Promise<Response> {
    const cf = (request as Request & { cf?: CfProperties }).cf;
    return node.fetch(edgeRequest(request, cf), env, ctx);
  },

  /** Cron Trigger (wrangler.jsonc "triggers"): the daily scan_logs cleanup, as Vercel Cron did. */
  async scheduled(_event: unknown, env: Env, ctx: Ctx): Promise<void> {
    const req = cronRequest(env.APP_URL, env.CRON_SECRET);
    if (!req) {
      console.error('[cron] CRON_SECRET is not set; daily maintenance skipped');
      return;
    }
    const res = await node.fetch(req, env, ctx);
    if (!res.ok) console.error(`[cron] maintenance answered ${res.status}`);
    else console.info(`[cron] maintenance ${await res.text()}`);
  },
};
