import { Router } from 'express';
import { getAdmin, getAuth } from '../lib/auth.js';
import { asyncHandler } from '../lib/errors.js';
import { DYNAMIC_TYPES } from '../../shared/qr/payloads.js';

export function meRouter(): Router {
  const router = Router();
  router.get(
    '/me',
    asyncHandler(async (_req, res) => {
      const admin = getAdmin(res);
      const { userId, email, profile } = getAuth(res);
      const { count, error } = await admin.from('qr_codes').select('id', { count: 'exact', head: true }).eq('user_id', userId).in('type', [...DYNAMIC_TYPES]);
      if (error) throw error;
      res.set('Cache-Control', 'no-store');
      // qr_count is what counts against qr_limit: dynamic codes only (static codes are free, migration 0014).
      res.json({
        id: userId,
        email: profile.email ?? email ?? '',
        role: profile.role,
        qr_limit: profile.qr_limit,
        qr_count: count ?? 0,
        allowed_qr_types: profile.allowed_qr_types && profile.allowed_qr_types.length ? profile.allowed_qr_types : null,
        expires_at: profile.expires_at,
        // Plan in force (Үнэгүй / Энгийн / Бизнес); null = no plan limits.
        plan: profile.plan,
      });
    }),
  );
  return router;
}
