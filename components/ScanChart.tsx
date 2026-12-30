import React from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useTheme, type Theme } from '../lib/theme';

import { t } from '../shared/i18n';
export interface ChartPoint { label: string; full: string; count: number }

/** Chart colours per theme (the same values as the tokens in index.css). */
const CHART: Record<Theme, { grid: string; tick: string; axis: string; cursor: string; bar: string; bg: string; line: string; ink: string }> = {
  light: { grid: '#EAECF0', tick: '#474F5C', axis: '#7A8494', cursor: '#E9ECFC', bar: '#2F3BB0', bg: '#FFFFFF', line: '#DDE1E7', ink: '#15171C' },
  dark: { grid: '#252935', tick: '#BCC2CD', axis: '#737B8C', cursor: '#272D5E', bar: '#9EA7FF', bg: '#181B24', line: '#2C313D', ink: '#E9EBF1' },
};

/**
 * Bar chart of scans. Loaded lazily (recharts is large). It is decorative for
 * assistive technology: the page provides a text summary and a data table.
 */
export default function ScanChart({ data }: { data: ChartPoint[] }) {
  const c = CHART[useTheme().theme];
  return (
    <div aria-hidden="true" className="w-full h-[240px]">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
          <CartesianGrid vertical={false} stroke={c.grid} />
          <XAxis dataKey="label" tick={{ fill: c.tick, fontSize: 12 }} tickLine={false} axisLine={{ stroke: c.axis }} interval="preserveStartEnd" minTickGap={12} />
          <YAxis allowDecimals={false} tick={{ fill: c.tick, fontSize: 12 }} tickLine={false} axisLine={false} width={44} />
          <Tooltip
            cursor={{ fill: c.cursor }}
            formatter={(v) => [String(v), t('Уншилт')]}
            labelFormatter={(_l, payload) => (payload?.[0]?.payload as ChartPoint | undefined)?.full ?? ''}
            contentStyle={{ borderRadius: 8, border: `1px solid ${c.line}`, background: c.bg, color: c.ink, fontFamily: 'inherit' }}
          />
          <Bar dataKey="count" fill={c.bar} radius={[3, 3, 0, 0]} maxBarSize={40} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
