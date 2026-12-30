import React from 'react';
import { Icon } from './icons';

import { t } from '../../shared/i18n';
/**
 * Compact move-up / move-down / remove buttons for one row of a repeating
 * list (menu sections and dishes, bio links, routing rules). Icon buttons keep
 * the row light; each has a full spoken name such as "2-р хоолыг устгах".
 *
 * `name` is the row in the accusative, e.g. "2-р хоолыг".
 */
export function RowActions({
  name,
  index,
  count,
  onMove,
  onRemove,
  ids,
  hideDown,
}: {
  name: string;
  index: number;
  count: number;
  onMove?: (dir: -1 | 1) => void;
  onRemove: () => void;
  ids?: { up?: string; down?: string };
  hideDown?: boolean;
}) {
  return (
    <div className="row-actions" role="group" aria-label={t('{name} удирдах', { name })}>
      {onMove && (
        <button type="button" id={ids?.up} className="btn btn-s cq-icon-btn" onClick={() => onMove(-1)} disabled={index === 0} aria-label={t('{name} дээш зөөх', { name })} title={t('Дээш зөөх')}>
          <Icon name="up" size={16} />
        </button>
      )}
      {onMove && !hideDown && (
        <button type="button" id={ids?.down} className="btn btn-s cq-icon-btn" onClick={() => onMove(1)} disabled={index === count - 1} aria-label={t('{name} доош зөөх', { name })} title={t('Доош зөөх')}>
          <Icon name="down" size={16} />
        </button>
      )}
      <button type="button" className="btn btn-s cq-icon-btn row-del" onClick={onRemove} aria-label={t('{name} устгах', { name })} title={t('Устгах')}>
        <Icon name="trash" size={16} />
      </button>
    </div>
  );
}
