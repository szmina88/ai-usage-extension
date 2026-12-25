// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import { parseIsoDateWithTimezone, parseTokenCount } from './format';
import type {
  UsageMetric,
  UsageMetricId,
  UsageMetricPeriod,
  UsageMetricUnit,
  UsagePreviewStateV1,
  UsageSnapshotV1,
} from './types';

const VALID_METRIC_IDS = new Set<UsageMetricId>([
  'weekly-quota',
  'deep-research',
  'image-generation',
  'token-usage',
]);

const VALID_PERIODS = new Set<UsageMetricPeriod>(['weekly', 'monthly', 'other']);

const VALID_UNITS = new Set<UsageMetricUnit>(['tokens', 'credits', 'percent', 'count']);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPositiveDecimalString(value: string): boolean {
  const trimmed = value.trim();
  if (!isDecimalString(trimmed)) {
    return false;
  }
  return /[1-9]/.test(trimmed);
}

function validateNumericField(
  raw: unknown,
  unit: UsageMetricUnit,
): { valid: true; value?: string } | { valid: false } {
  if (raw === undefined) {
    return { valid: true };
  }
  if (unit === 'tokens') {
    if (!isNonNegativeIntString(raw)) {
      return { valid: false };
    }
    return { valid: true, value: raw.trim() };
  }
  if (!isDecimalString(raw)) {
    return { valid: false };
  }
  return { valid: true, value: raw.trim() };
}

function compareStrings(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function canonicalizeMetric(metric: UsageMetric): UsageMetric {
  const canonical: UsageMetric = {
    id: metric.id,
    label: metric.label,
    period: metric.period,
    unit: metric.unit,
  };
  if (metric.periodLabel !== undefined) canonical.periodLabel = metric.periodLabel;
  if (metric.used !== undefined) canonical.used = metric.used;
  if (metric.limit !== undefined) canonical.limit = metric.limit;
  if (metric.remaining !== undefined) canonical.remaining = metric.remaining;
  if (metric.resetAt !== undefined) canonical.resetAt = metric.resetAt;
  if (metric.resetLabel !== undefined) canonical.resetLabel = metric.resetLabel;
  return canonical;
}

/**
 * Checks whether a value is a non-negative integer or decimal string (after trimming).
 */
export function isDecimalString(value: unknown): value is string {
  return typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value.trim());
}

/**
 * Checks whether a value is a non-negative integer decimal string (after trimming).
 */
export function isNonNegativeIntString(value: unknown): value is string {
  return typeof value === 'string' && /^\d+$/.test(value.trim());
}

/**
 * Strictly validates an unknown input as a `UsageMetric` and returns a normalized copy, or `null`.
 */
export function validateUsageMetric(metric: unknown): UsageMetric | null {
  if (!isPlainRecord(metric)) {
    return null;
  }

  const { id, label, period, periodLabel, unit, used, limit, remaining, resetAt, resetLabel } =
    metric;

  if (typeof id !== 'string' || !VALID_METRIC_IDS.has(id as UsageMetricId)) {
    return null;
  }
  if (typeof label !== 'string' || label.trim() === '') {
    return null;
  }
  if (typeof period !== 'string' || !VALID_PERIODS.has(period as UsageMetricPeriod)) {
    return null;
  }
  if (typeof unit !== 'string' || !VALID_UNITS.has(unit as UsageMetricUnit)) {
    return null;
  }

  if (periodLabel !== undefined && typeof periodLabel !== 'string') {
    return null;
  }
  if (resetLabel !== undefined && typeof resetLabel !== 'string') {
    return null;
  }

  const usedResult = validateNumericField(used, unit as UsageMetricUnit);
  const limitResult = validateNumericField(limit, unit as UsageMetricUnit);
  const remainingResult = validateNumericField(remaining, unit as UsageMetricUnit);
  if (!usedResult.valid || !limitResult.valid || !remainingResult.valid) {
    return null;
  }

  let normalizedResetAt: string | undefined;
  if (resetAt !== undefined) {
    if (typeof resetAt !== 'string') {
      return null;
    }
    const trimmedResetAt = resetAt.trim();
    if (trimmedResetAt !== '') {
      if (parseIsoDateWithTimezone(trimmedResetAt) === null) {
        return null;
      }
      normalizedResetAt = trimmedResetAt;
    }
  }

  const normalized: UsageMetric = {
    id: id as UsageMetricId,
    label: label.trim(),
    period: period as UsageMetricPeriod,
    unit: unit as UsageMetricUnit,
  };

  if (typeof periodLabel === 'string' && periodLabel.trim() !== '') {
    normalized.periodLabel = periodLabel.trim();
  }
  if (usedResult.value !== undefined) {
    normalized.used = usedResult.value;
  }
  if (limitResult.value !== undefined) {
    normalized.limit = limitResult.value;
  }
  if (remainingResult.value !== undefined) {
    normalized.remaining = remainingResult.value;
  }
  if (normalizedResetAt !== undefined) {
    normalized.resetAt = normalizedResetAt;
  }
  if (typeof resetLabel === 'string' && resetLabel.trim() !== '') {
    normalized.resetLabel = resetLabel.trim();
  }

  if (id === 'token-usage' && typeof metric.observedAt === 'string' && Number.isFinite(Date.parse(metric.observedAt))) {
    normalized.observedAt = new Date(metric.observedAt).toISOString();
  }
  return normalized;
}

/**
 * Strictly validates an unknown input as a `UsageSnapshotV1`, returning a normalized copy or `null`.
 */
export function validateSnapshot(snapshot: unknown): UsageSnapshotV1 | null {
  if (!isPlainRecord(snapshot)) {
    return null;
  }

  if (snapshot.schemaVersion !== 1 || snapshot.source !== 'chatgpt-usage-page') {
    return null;
  }
  if (typeof snapshot.capturedAt !== 'string') {
    return null;
  }
  const capturedAt = snapshot.capturedAt.trim();
  if (parseIsoDateWithTimezone(capturedAt) === null) {
    return null;
  }
  if (!Array.isArray(snapshot.metrics) || snapshot.metrics.length === 0) {
    return null;
  }

  const metrics: UsageMetric[] = [];
  for (const entry of snapshot.metrics) {
    const validated = validateUsageMetric(entry);
    if (validated === null) {
      return null;
    }
    metrics.push(validated);
  }

  return {
    schemaVersion: 1,
    source: 'chatgpt-usage-page',
    capturedAt,
    metrics,
  };
}

/**
 * Produces a deterministic canonical JSON fingerprint for deduplicating identical metric updates.
 */
export function computeMetricsFingerprint(metrics: UsageMetric[]): string {
  const sorted = metrics.map(canonicalizeMetric).sort((a, b) => {
    return (
      compareStrings(a.id, b.id) ||
      compareStrings(a.period, b.period) ||
      compareStrings(a.unit, b.unit) ||
      compareStrings(a.label, b.label) ||
      compareStrings(a.periodLabel ?? '', b.periodLabel ?? '') ||
      compareStrings(a.used ?? '', b.used ?? '') ||
      compareStrings(a.limit ?? '', b.limit ?? '') ||
      compareStrings(a.remaining ?? '', b.remaining ?? '') ||
      compareStrings(a.resetAt ?? '', b.resetAt ?? '') ||
      compareStrings(a.resetLabel ?? '', b.resetLabel ?? '')
    );
  });
  return JSON.stringify(sorted);
}

/**
 * Builds an isolated virtual `UsageSnapshotV1` from preview controls without modifying real storage.
 */
export function buildPreviewSnapshot(preview: UsagePreviewStateV1): UsageSnapshotV1 {
  const metrics: UsageMetric[] = [];

  const weeklyPercent = preview.weeklyPercent.trim();
  if (weeklyPercent !== '' && isDecimalString(weeklyPercent)) {
    const numericPercent = Number(weeklyPercent);
    if (numericPercent >= 0 && numericPercent <= 100) {
      metrics.push({
        id: 'weekly-quota',
        label: '周额度',
        period: 'weekly',
        unit: 'percent',
        remaining: weeklyPercent,
        resetLabel: '待配置',
      });
    }
  }

  const deepResearchRemaining = preview.deepResearchRemaining.trim();
  if (deepResearchRemaining !== '' && isDecimalString(deepResearchRemaining)) {
    const metric: UsageMetric = {
      id: 'deep-research',
      label: '深度研究',
      period: 'other',
      unit: 'count',
      remaining: deepResearchRemaining,
    };
    const deepResearchLimit = preview.deepResearchLimit.trim();
    if (deepResearchLimit !== '' && isPositiveDecimalString(deepResearchLimit)) {
      metric.limit = deepResearchLimit;
    }
    metrics.push(metric);
  }

  const imageGenRemaining = preview.imageGenRemaining.trim();
  if (imageGenRemaining !== '' && isDecimalString(imageGenRemaining)) {
    const metric: UsageMetric = {
      id: 'image-generation',
      label: '图像生成',
      period: 'other',
      unit: 'count',
      remaining: imageGenRemaining,
    };
    const imageGenLimit = preview.imageGenLimit.trim();
    if (imageGenLimit !== '' && isPositiveDecimalString(imageGenLimit)) {
      metric.limit = imageGenLimit;
    }
    metrics.push(metric);
  }

  if (parseTokenCount(preview.weeklyTokensUsed) !== null) {
    metrics.push({
      id: 'token-usage',
      label: '本周已用 Token',
      period: 'weekly',
      unit: 'tokens',
      used: preview.weeklyTokensUsed.trim(),
    });
  }

  if (parseTokenCount(preview.monthlyTokensUsed) !== null) {
    metrics.push({
      id: 'token-usage',
      label: '本月已用 Token',
      period: 'monthly',
      unit: 'tokens',
      used: preview.monthlyTokensUsed.trim(),
    });
  }

  return {
    schemaVersion: 1,
    source: 'chatgpt-usage-page',
    capturedAt: new Date().toISOString(),
    metrics,
  };
}
