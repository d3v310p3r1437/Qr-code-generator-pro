/** Form state for a code's folder and tags, and how it maps to the request. */
import { normalizeFolder, normalizeTags, organizeError } from '../../shared/qr/organize';
import type { QrRow } from '../../lib/apiTypes';

export interface OrganizeState {
  folder: string;
  /** As typed: "кафе, зун". */
  tags: string;
}

export const EMPTY_ORGANIZE: OrganizeState = { folder: '', tags: '' };

export function organizeFromRow(row: Pick<QrRow, 'folder' | 'tags'>): OrganizeState {
  return { folder: row.folder ?? '', tags: (Array.isArray(row.tags) ? row.tags : []).join(', ') };
}

export function organizeInput(o: OrganizeState): { folder: string | null; tags: string[] } {
  return { folder: normalizeFolder(o.folder), tags: normalizeTags(o.tags) };
}

export function organizeErrors(o: OrganizeState): Record<string, string> {
  const { folder, tags } = organizeInput(o);
  const problem = organizeError(folder, tags);
  return problem ? { [problem.field === 'folder' ? 'f-folder' : 'f-tags']: problem.message } : {};
}
