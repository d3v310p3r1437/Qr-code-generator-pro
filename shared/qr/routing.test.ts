import { describe, expect, it } from 'vitest';
import { cleanRoutingRule, pickRoute, pickRoutedUrl, primaryLanguage, ruleHasCondition, type RoutingRule } from './payloads';

// 2026-12-15 10:00 in Ulaanbaatar (UTC+8).
const NOON_ISH = new Date('2026-12-15T02:00:00Z');

describe('pickRoute', () => {
  it('keeps time-only rules from before smart routing working', () => {
    const rules: RoutingRule[] = [{ startTime: '09:00', endTime: '12:00', url: 'example.mn/ugluu' }];
    expect(pickRoute(rules, { now: NOON_ISH })).toBe('https://example.mn/ugluu');
    expect(pickRoutedUrl(rules, NOON_ISH)).toBe('https://example.mn/ugluu');
  });

  it('routes by device, language and country', () => {
    const rules: RoutingRule[] = [
      { devices: ['ios'], url: 'https://apple.mn' },
      { langs: ['en', 'zh'], url: 'https://en.mn' },
      { countries: ['KR'], url: 'https://kr.mn' },
    ];
    expect(pickRoute(rules, { now: NOON_ISH, device: 'ios', lang: 'en' })).toBe('https://apple.mn/');
    expect(pickRoute(rules, { now: NOON_ISH, device: 'android', lang: 'zh' })).toBe('https://en.mn/');
    expect(pickRoute(rules, { now: NOON_ISH, device: 'other', lang: 'mn', country: 'kr' })).toBe('https://kr.mn/');
    expect(pickRoute(rules, { now: NOON_ISH, device: 'other', lang: 'mn', country: 'MN' })).toBeNull();
  });

  it('needs every condition of a rule to match', () => {
    const rules: RoutingRule[] = [{ devices: ['android'], startTime: '18:00', endTime: '22:00', url: 'https://evening.mn' }];
    expect(pickRoute(rules, { now: NOON_ISH, device: 'android' })).toBeNull();
    expect(pickRoute(rules, { now: new Date('2026-12-15T11:00:00Z'), device: 'android' })).toBe('https://evening.mn/');
  });

  it('does not match a condition whose scan value is unknown', () => {
    expect(pickRoute([{ countries: ['MN'], url: 'https://mn.mn' }], { now: NOON_ISH, country: null })).toBeNull();
    expect(pickRoute([{ langs: ['mn'], url: 'https://mn.mn' }], { now: NOON_ISH })).toBeNull();
    expect(pickRoute([{ maxScans: 5, url: 'https://first.mn' }], { now: NOON_ISH, scanCount: null })).toBeNull();
  });

  it('sends the first N scans elsewhere', () => {
    const rules: RoutingRule[] = [{ maxScans: 100, url: 'https://prize.mn' }];
    expect(pickRoute(rules, { now: NOON_ISH, scanCount: 100 })).toBe('https://prize.mn/');
    expect(pickRoute(rules, { now: NOON_ISH, scanCount: 101 })).toBeNull();
  });

  it('splits scans for an A/B test and draws only after the other conditions', () => {
    const rules: RoutingRule[] = [{ percent: 30, url: 'https://b.mn' }];
    expect(pickRoute(rules, { now: NOON_ISH, random: () => 0.29 })).toBe('https://b.mn/');
    expect(pickRoute(rules, { now: NOON_ISH, random: () => 0.3 })).toBeNull();
    let draws = 0;
    const random = () => {
      draws++;
      return 0;
    };
    expect(pickRoute([{ devices: ['ios'], percent: 50, url: 'https://b.mn' }], { now: NOON_ISH, device: 'android', random })).toBeNull();
    expect(draws).toBe(0);
  });

  it('skips rules without a condition or with a bad url', () => {
    expect(pickRoute([{ url: 'https://always.mn' }], { now: NOON_ISH })).toBeNull();
    expect(pickRoute([{ devices: ['ios'], url: 'javascript:alert(1)' }], { now: NOON_ISH, device: 'ios' })).toBeNull();
  });
});

describe('cleanRoutingRule', () => {
  it('keeps the valid parts and drops the rest', () => {
    expect(
      cleanRoutingRule({ url: 'https://a.mn', devices: ['ios', 'tv', 'ios'], langs: ['EN', 'en'], countries: ['MN', 'mongolia'], maxScans: 0, percent: 50, extra: 1 }),
    ).toEqual({ url: 'https://a.mn', devices: ['ios'], langs: ['en'], countries: ['MN'], percent: 50 });
  });
  it('returns null when nothing would ever match', () => {
    expect(cleanRoutingRule({ url: 'https://a.mn', startTime: '09:00', endTime: '09:00' })).toBeNull();
    expect(cleanRoutingRule({ url: 'ftp://a.mn', devices: ['ios'] })).toBeNull();
    expect(cleanRoutingRule('x')).toBeNull();
  });
  it('reads old time rules', () => {
    expect(cleanRoutingRule({ startTime: '22:00', endTime: '06:00', url: 'https://n.mn' })).toEqual({ startTime: '22:00', endTime: '06:00', url: 'https://n.mn' });
  });
});

describe('ruleHasCondition', () => {
  it('needs both ends of a time window', () => {
    expect(ruleHasCondition({ url: 'x', startTime: '09:00' })).toBe(false);
    expect(ruleHasCondition({ url: 'x', startTime: '09:00', endTime: '10:00' })).toBe(true);
  });
});

describe('primaryLanguage', () => {
  it('takes the most preferred language', () => {
    expect(primaryLanguage('en-US,en;q=0.9,mn;q=0.8')).toBe('en');
    expect(primaryLanguage('mn;q=0.5, zh-CN;q=0.9')).toBe('zh');
    expect(primaryLanguage('*;q=1, ru')).toBe('ru');
    expect(primaryLanguage('')).toBeNull();
    expect(primaryLanguage(undefined)).toBeNull();
    expect(primaryLanguage('en;q=0')).toBeNull();
  });
});
