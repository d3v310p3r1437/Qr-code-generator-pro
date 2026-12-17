import { describe, expect, it } from 'vitest';
import { buildRoutingRules, describeRule, emptyRule, ruleStateFrom } from './routingState';

describe('buildRoutingRules', () => {
  it('builds a rule from every kind of condition', () => {
    const r = buildRoutingRules([
      { ...emptyRule('x'), url: 'example.mn', devices: ['android', 'ios'], langs: 'EN, zh ,en', countries: 'kr cn', maxScans: '100', percent: '30' },
    ]);
    expect(r.errors).toEqual({});
    expect(r.rules).toEqual([{ url: 'https://example.mn/', devices: ['ios', 'android'], langs: ['en', 'zh'], countries: ['KR', 'CN'], maxScans: 100, percent: 30 }]);
  });

  it('asks for at least one condition', () => {
    const r = buildRoutingRules([{ ...emptyRule('x'), url: 'example.mn' }]);
    expect(r.errors).toEqual({ 'r-x-a': '1-р дүрэмд дор хаяж нэг нөхцөл сонгоно уу.' });
    expect(r.rules).toEqual([]);
  });

  it('points each bad value at its own field', () => {
    const r = buildRoutingRules([
      { ...emptyRule('x'), url: '', startTime: '09:00', devices: ['ios', 'android', 'other'], langs: 'english', countries: 'Mongolia', maxScans: '0', percent: '100' },
    ]);
    expect(Object.keys(r.errors).sort()).toEqual(['r-x-b', 'r-x-c', 'r-x-d', 'r-x-l', 'r-x-m', 'r-x-n', 'r-x-p']);
    expect(r.rules).toEqual([]);
  });

  it('round-trips a saved rule', () => {
    const saved = { url: 'https://a.mn/', startTime: '22:00', endTime: '06:00', devices: ['ios' as const], langs: ['en'], countries: ['KR'], maxScans: 5, percent: 50 };
    expect(buildRoutingRules([ruleStateFrom(saved, 'r0')]).rules).toEqual([saved]);
  });
});

describe('describeRule', () => {
  it('says when the rule applies', () => {
    expect(describeRule({ url: 'x', startTime: '09:00', endTime: '12:00', devices: ['ios', 'other'], langs: ['en'], countries: ['KR'], maxScans: 1000, percent: 30 })).toBe(
      '09:00–12:00 · iPhone, iPad, Компьютер, бусад · хэл: en · улс: KR · эхний 1,000 уншилт · уншилтын 30%',
    );
  });
});
