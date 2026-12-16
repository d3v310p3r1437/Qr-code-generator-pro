import { ApiError, apiFetch } from '../lib/api';
import type { QrRow } from '../lib/apiTypes';

/** Loads one QR row the signed-in person may see (owner, or any row for an admin). */
export async function loadQrRow(id: string, _isAdmin?: boolean, signal?: AbortSignal): Promise<QrRow | null> {
  try {
    return await apiFetch<QrRow>(`/api/qr-codes/${encodeURIComponent(id)}`, { signal });
  } catch (e) {
    if (e instanceof ApiError && e.code === 'not_found') return null;
    throw e;
  }
}
