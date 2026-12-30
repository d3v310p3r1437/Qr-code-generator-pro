import React from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../ui/icons';
import { FEATURE_NAMES, lockedMessage, planAllowsFeature, planForFeature, type Feature, type PlanCode } from '../../shared/billing/tiers';

import { t } from '../../shared/i18n';
/** "🔒 … Энгийн багцаас эхэлнэ. Багц ахиулах" */
export function LockNote({ text }: { text: string }) {
  return (
    <p className="hint" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
      <Icon name="lock" size={14} />
      <span>{text}</span>
      <Link to="/billing" className="font-semibold">{t('Багц ахиулах')}</Link>
    </p>
  );
}

/**
 * Shows a setting the plan does not include as locked: the fields stay visible but cannot be
 * changed, with a link to upgrade. Values saved under an earlier plan stay as they are.
 */
export function PlanGate({ plan, feature, children }: { plan: PlanCode | null; feature: Feature; children: React.ReactNode }) {
  if (planAllowsFeature(plan, feature)) return <>{children}</>;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <LockNote text={lockedMessage(FEATURE_NAMES[feature], planForFeature(feature))} />
      <fieldset disabled className="cq-fieldset" style={{ opacity: 0.55 }}>
        {children}
      </fieldset>
    </div>
  );
}
