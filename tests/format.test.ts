// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest';
import {
  calculateRemainingPercent,
  compactTokenCount,
  formatBigIntWithCommas,
  formatCapturedAt,
  formatDecimalString,
  formatResetTime,
  getQuotaStatus,
  parseIsoDateWithTimezone,
  parseTokenCount,
} from '../src/shared/format';
import type { UsageMetric, UsagePreviewStateV1 } from '../src/shared/types';
import {
  buildPreviewSnapshot,
  computeMetricsFingerprint,
  validateSnapshot,
} from '../src/shared/validation';

describe('parseTokenCount, formatBigIntWithCommas & compactTokenCount', () => {
  it('distinguishes real zero from empty or invalid token inputs', () => {
    expect(parseTokenCount('0')).toBe(0n);
    expect(parseTokenCount('  0  ')).toBe(0n);
    expect(parseTokenCount(0)).toBe(0n);
    expect(parseTokenCount(0n)).toBe(0n);

    expect(parseTokenCount('')).toBeNull();
    expect(parseTokenCount('   ')).toBeNull();
    expect(parseTokenCount(undefined)).toBeNull();
    expect(parseTokenCount(null)).toBeNull();
    expect(parseTokenCount('-1')).toBeNull();
    expect(parseTokenCount('12.5')).toBeNull();
    expect(parseTokenCount(Number.MAX_SAFE_INTEGER + 1)).toBeNull();

    expect(formatBigIntWithCommas(0n)).toBe('0');
    expect(compactTokenCount(0n)).toBe('0');
  });

  it('formats counts below 10,000 with commas and exact raw value', () => {
    const parsed = parseTokenCount('9999');
    expect(parsed).toBe(9999n);
    expect(formatBigIntWithCommas(parsed!)).toBe('9,999');
    expect(compactTokenCount(parsed!)).toBe('9,999');
  });

  it('formats exact boundary 10,000 and intermediate 万 values with trailing zero trimming', () => {
    expect(compactTokenCount(parseTokenCount('10000')!)).toBe('1 万');
    expect(compactTokenCount(parseTokenCount('12500')!)).toBe('1.25 万');
    expect(compactTokenCount(parseTokenCount('1250000')!)).toBe('125 万');
    expect(compactTokenCount(parseTokenCount('10500')!)).toBe('1.05 万');
    expect(compactTokenCount(parseTokenCount('11000')!)).toBe('1.1 万');
  });

  it('promotes 99,999,999 rounding boundary cleanly to 1 亿 without emitting 10,000 万', () => {
    expect(compactTokenCount(parseTokenCount('99999999')!)).toBe('1 亿');
    expect(compactTokenCount(parseTokenCount('99999999')!)).not.toContain('万');
    expect(compactTokenCount(parseTokenCount('100000000')!)).toBe('1 亿');
    expect(compactTokenCount(parseTokenCount('125000000')!)).toBe('1.25 亿');
  });

  it('preserves full BigInt precision beyond Number.MAX_SAFE_INTEGER', () => {
    const huge = '900719925474099312345';
    const parsed = parseTokenCount(huge);
    expect(parsed).toBe(900719925474099312345n);
    expect(formatBigIntWithCommas(parsed!)).toBe('900,719,925,474,099,312,345');
    expect(compactTokenCount(parsed!)).toBe('9,007,199,254,740.99 亿');
    expect(formatDecimalString(huge)).toBe('900,719,925,474,099,312,345');
  });
});

describe('calculateRemainingPercent & getQuotaStatus', () => {
  it('computes percentage for percent and ratio-based metrics', () => {
    expect(
      calculateRemainingPercent({
        id: 'weekly-quota',
        label: '周额度',
        period: 'weekly',
        unit: 'percent',
        remaining: '72',
      }),
    ).toBe(72);

    expect(
      calculateRemainingPercent({
        id: 'weekly-quota',
        label: '周额度',
        period: 'weekly',
        unit: 'percent',
        used: '40',
        limit: '100',
      }),
    ).toBe(60);

    expect(
      calculateRemainingPercent({
        id: 'deep-research',
        label: '深度研究',
        period: 'other',
        unit: 'count',
        remaining: '180',
        limit: '250',
      }),
    ).toBe(72);

    expect(
      calculateRemainingPercent({
        id: 'image-generation',
        label: '图像生成',
        period: 'other',
        unit: 'count',
        remaining: '0',
        limit: '1000',
      }),
    ).toBe(0);
  });

  it('maps exact percentage thresholds to status keys and Chinese labels', () => {
    expect(getQuotaStatus(60, true, false)).toEqual({ key: 'healthy', label: '充足' });
    expect(getQuotaStatus(59.9, true, false)).toEqual({ key: 'low', label: '额度下降' });
    expect(getQuotaStatus(25, true, false)).toEqual({ key: 'low', label: '额度下降' });
    expect(getQuotaStatus(24.9, true, false)).toEqual({ key: 'critical', label: '即将用尽' });
    expect(getQuotaStatus(0.1, true, false)).toEqual({ key: 'critical', label: '即将用尽' });
    expect(getQuotaStatus(0, true, true)).toEqual({ key: 'empty', label: '已用尽' });
    expect(getQuotaStatus(0, true, false)).toEqual({ key: 'empty', label: '已用尽' });
  });

  it('returns null percent and neutral missing status when only remaining count is known without limit', () => {
    const countOnlyMetric: UsageMetric = {
      id: 'deep-research',
      label: '深度研究',
      period: 'other',
      unit: 'count',
      remaining: '42',
    };

    const pct = calculateRemainingPercent(countOnlyMetric);
    expect(pct).toBeNull();
    expect(getQuotaStatus(pct, true, false)).toEqual({ key: 'missing', label: '已读取' });
  });

  it('returns missing status 暂无数据 when metric data is absent', () => {
    expect(getQuotaStatus(null, false, false)).toEqual({ key: 'missing', label: '暂无数据' });
  });
});

describe('formatResetTime & ISO timezone parsing', () => {
  it('converts explicit timezone ISO timestamp to Beijing time with label', () => {
    const formatted = formatResetTime({
      id: 'deep-research',
      label: '深度研究',
      period: 'other',
      unit: 'count',
      remaining: '180',
      limit: '250',
      resetAt: '2027-01-03T01:56:00Z',
    });

    expect(formatted).toEqual({
      display: '2027 年 1 月 3 日 09:56（北京时间）',
      datetime: '2027-01-03T01:56:00Z',
      isBeijingTime: true,
    });
  });

  it('preserves relative resetLabel verbatim and handles configurable/absent fallbacks', () => {
    expect(
      formatResetTime({
        id: 'weekly-quota',
        label: '周额度',
        period: 'weekly',
        unit: 'percent',
        remaining: '72',
        resetLabel: '3 天后重置',
      }),
    ).toEqual({
      display: '3 天后重置',
      isBeijingTime: false,
    });

    expect(
      formatResetTime({
        id: 'weekly-quota',
        label: '周额度',
        period: 'weekly',
        unit: 'percent',
        remaining: '72',
        resetLabel: '待配置',
      }),
    ).toEqual({
      display: '待配置',
      isBeijingTime: false,
    });

    expect(
      formatResetTime({
        id: 'weekly-quota',
        label: '周额度',
        period: 'weekly',
        unit: 'percent',
        remaining: '72',
      }),
    ).toEqual({
      display: '未提供',
      isBeijingTime: false,
    });
  });

  it('rejects naive ISO timestamps without timezone and formats valid capturedAt', () => {
    expect(parseIsoDateWithTimezone('2027-01-03T01:56:00')).toBeNull();
    expect(parseIsoDateWithTimezone('2027-02-30T01:56:00Z')).toBeNull();
    expect(formatCapturedAt('2027-01-03T01:56:00Z')).toBe('2027-01-03 09:56:00（北京时间）');
  });
});

describe('buildPreviewSnapshot & validation', () => {
  it('omits empty token metrics, preserves real zero and huge BigInt strings, and does not mutate input', () => {
    const emptyTokensPreview: UsagePreviewStateV1 = {
      enabled: true,
      weeklyPercent: '72',
      deepResearchRemaining: '180',
      deepResearchLimit: '250',
      imageGenRemaining: '640',
      imageGenLimit: '1000',
      weeklyTokensUsed: '',
      monthlyTokensUsed: '   ',
    };
    const frozenInput = Object.freeze({ ...emptyTokensPreview });

    const snapNoTokens = buildPreviewSnapshot(frozenInput);
    expect(validateSnapshot(snapNoTokens)).not.toBeNull();
    expect(snapNoTokens.metrics.filter((m) => m.id === 'token-usage')).toHaveLength(0);
    expect(snapNoTokens.metrics.map((m) => m.id)).toEqual([
      'weekly-quota',
      'deep-research',
      'image-generation',
    ]);

    const zeroAndHugePreview: UsagePreviewStateV1 = {
      enabled: true,
      weeklyPercent: '0',
      deepResearchRemaining: '0',
      deepResearchLimit: '250',
      imageGenRemaining: '',
      imageGenLimit: '1000',
      weeklyTokensUsed: '0',
      monthlyTokensUsed: '900719925474099312345',
    };

    const snapZeroHuge = buildPreviewSnapshot(zeroAndHugePreview);
    expect(validateSnapshot(snapZeroHuge)).not.toBeNull();

    const weeklyTokens = snapZeroHuge.metrics.find(
      (m) => m.id === 'token-usage' && m.period === 'weekly',
    );
    const monthlyTokens = snapZeroHuge.metrics.find(
      (m) => m.id === 'token-usage' && m.period === 'monthly',
    );
    const weeklyQuota = snapZeroHuge.metrics.find((m) => m.id === 'weekly-quota');

    expect(weeklyQuota?.remaining).toBe('0');
    expect(weeklyTokens?.used).toBe('0');
    expect(monthlyTokens?.used).toBe('900719925474099312345');
  });

  it('computes order-independent deterministic fingerprints for metrics', () => {
    const m1: UsageMetric = {
      id: 'weekly-quota',
      label: '周额度',
      period: 'weekly',
      unit: 'percent',
      remaining: '72',
    };
    const m2: UsageMetric = {
      id: 'token-usage',
      label: '本周已用 Token',
      period: 'weekly',
      unit: 'tokens',
      used: '1250000',
    };

    expect(computeMetricsFingerprint([m1, m2])).toBe(computeMetricsFingerprint([m2, m1]));
  });
});
