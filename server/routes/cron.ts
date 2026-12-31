import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { getAdmin } from '../lib/auth.js';
import { logError, sendError } from '../lib/errors.js';
import { appOrigin, cronSecret, scanLogRetentionDays } from '../lib/env.js';
import { emailConfigured } from '../lib/email.js';
import { sendDueReminders } from '../lib/reminders.js';

function sameSecret(given: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

/**
 * Daily maintenance, called by Vercel Cron with `Authorization: Bearer $CRON_SECRET`.
 * Deletes raw scan logs past the retention period; statistics stay in scan_daily.
 * Also moves accounts whose trial or paid period ended to their next plan, and emails the
 * reminders due 7 days and 1 day before a period ends (when email is set up).
 */
export function cronRouter(): Router {
  const router = Router();

  router.get('/cron/maintenance', async (req: Request, res: Response) => {
    res.set('Cache-Control', 'no-store');
    const secret = cronSecret();
    if (!secret) return sendError(res, 'not_found');
    const auth = req.get('authorization') || '';
    const given = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    if (!given || !sameSecret(given, secret)) return sendError(res, 'unauthorized');
    try {
      const admin = getAdmin(res);
      let deleted = 0;
      // Up to 5 batches of 50,000 per run keeps one call well inside the function time limit.
      for (let i = 0; i < 5; i++) {
        const { data, error } = await admin.rpc('purge_scan_logs', { p_keep_days: scanLogRetentionDays() });
        if (error) throw error;
        const n = Number(data) || 0;
        deleted += n;
        if (n < 50_000) break;
      }
      // Trial and paid periods that ended since the last run (migration 0016; skipped without it).
      let plansRefreshed = 0;
      const due = await admin.rpc('billing_refresh_due');
      if (due.error && due.error.code !== 'PGRST202') logError('cron.billing_refresh_due', due.error);
      else plansRefreshed = Number(due.data) || 0;
      // At most 30 mails a run: with the database calls above it stays under the 50 outside
      // requests a free Cloudflare Worker may make per run, and well under Resend's 100 a day.
      const remindersSent = emailConfigured() ? await sendDueReminders(admin, appOrigin(), 30) : 0;
      res.json({ ok: true, deleted, plans_refreshed: plansRefreshed, reminders_sent: remindersSent });
    } catch (e) {
      logError('cron.maintenance', e);
      sendError(res, 'server_error');
    }
  });

  return router;
}
