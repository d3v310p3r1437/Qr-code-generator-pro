import React from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

export interface ChartPoint { label: string; full: string; count: number }

/**
 * Bar chart of scans. Loaded lazily (recharts is large). It is decorative for
 * assistive technology: the page provides a text summary and a data table.
 */
export default function ScanChart({ data }: { data: ChartPoint[] }) {
  return (
    <div aria-hidden="true" className="w-full h-[240px]">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
          <CartesianGrid vertical={false} stroke="#EAECF0" />
          <XAxis dataKey="label" tick={{ fill: '#474F5C', fontSize: 12 }} tickLine={false} axisLine={{ stroke: '#7A8494' }} interval="preserveStartEnd" minTickGap={12} />
          <YAxis allowDecimals={false} tick={{ fill: '#474F5C', fontSize: 12 }} tickLine={false} axisLine={false} width={44} />
          <Tooltip
            cursor={{ fill: '#E9ECFC' }}
            formatter={(v) => [String(v), 'Уншилт']}
            labelFormatter={(_l, payload) => (payload?.[0]?.payload as ChartPoint | undefined)?.full ?? ''}
            contentStyle={{ borderRadius: 8, border: '1px solid #DDE1E7', fontFamily: 'inherit' }}
          />
          <Bar dataKey="count" fill="#2F3BB0" radius={[3, 3, 0, 0]} maxBarSize={40} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
