// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import type { UsageMetric, UsageMetricId, UsageMetricPeriod } from '../shared/types';
import { parseResetTime } from './localeAliases';

export type RawLimitProgressItem = {
  feature_name?: unknown;
  featureName?: unknown;
  name?: unknown;
  remaining?: unknown;
  used?: unknown;
  limit?: unknown;
  total?: unknown;
  max?: unknown;
  quota?: unknown;
  cap?: unknown;
  reset_after?: unknown;
  resetAfter?: unknown;
  reset_at?: unknown;
  resetAt?: unknown;
  resets_at?: unknown;
};

type FeatureMapping = {
  id: UsageMetricId;
  label: string;
  period: UsageMetricPeriod;
};

const FEATURE_NAME_MAP: ReadonlyArray<{ pattern: RegExp; mapping: FeatureMapping }> = [
  {
    pattern: /^(?:deep[_-]?research|deepresearch)(?:[_-].*)?$/i,
    mapping: {
      id: 'deep-research',
      label: '深度研究',
      period: 'monthly',
    },
  },
  {
    pattern: /^(?:image[_-]?gen(?:eration)?|images?|dalle\d*|sora[_-]?image)(?:[_-].*)?$/i,
    mapping: {
      id: 'image-generation',
      label: '图像生成',
      period: 'other',
    },
  },
  {
    pattern: /^(?:weekly[_-]?(?:quota|limit|usage)?)(?:[_-].*)?$/i,
    mapping: {
      id: 'weekly-quota',
      label: '周额度',
      period: 'weekly',
    },
  },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toNonNegativeNumericString(value: unknown): string | undefined {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) {
      return undefined;
    }
    return String(value);
  }
  if (typeof value === 'string') {
    const cleaned = value.replace(/,/g, '').trim();
    if (/^\d+(?:\.\d+)?$/.test(cleaned)) {
      return cleaned;
    }
  }
  return undefined;
}

function toPositiveNumericString(value: unknown): string | undefined {
  const str = toNonNegativeNumericString(value);
  if (str === undefined) {
    return undefined;
  }
  if (/^0+(?:\.0+)?$/.test(str)) {
    return undefined;
  }
  return str;
}

function mapFeatureName(rawName: unknown): FeatureMapping | null {
  if (typeof rawName !== 'string') {
    return null;
  }
  const trimmed = rawName.trim();
  if (!trimmed) {
    return null;
  }
  for (const entry of FEATURE_NAME_MAP) {
    if (entry.pattern.test(trimmed)) {
      return entry.mapping;
    }
  }
  return null;
}

/**
 * Safely locates the `limits_progress` array inside a `conversation/init` JSON payload
 * (bounded traversal to avoid performance/cycle issues).
 */
export function extractLimitsProgressArray(payload: unknown): RawLimitProgressItem[] | null {
  if (Array.isArray(payload)) {
    return payload.filter(isRecord) as RawLimitProgressItem[];
  }
  if (!isRecord(payload)) {
    return null;
  }

  const visited = new Set<unknown>();
  const queue: Array<{ node: unknown; depth: number }> = [{ node: payload, depth: 0 }];
  const MAX_DEPTH = 6;
  const MAX_VISITED = 200;

  while (queue.length > 0 && visited.size < MAX_VISITED) {
    const current = queue.shift();
    if (!current || !isRecord(current.node) || visited.has(current.node)) {
      continue;
    }
    visited.add(current.node);

    const direct = current.node['limits_progress'];
    if (Array.isArray(direct)) {
      return direct.filter(isRecord) as RawLimitProgressItem[];
    }

    if (current.depth < MAX_DEPTH) {
      for (const value of Object.values(current.node)) {
        if (isRecord(value) && !visited.has(value)) {
          queue.push({ node: value, depth: current.depth + 1 });
        }
      }
    }
  }

  return null;
}

/**
 * Normalizes ChatGPT `conversation/init` `limits_progress` entries into `UsageMetric[]`.
 * Only reads feature name, remaining/used/limit numbers, and reset_after timestamp.
 */
export function parseLimitsProgressPayload(payload: unknown): UsageMetric[] {
  const items = extractLimitsProgressArray(payload);
  if (!items || items.length === 0) {
    return [];
  }

  const metricsById = new Map<UsageMetricId, UsageMetric>();

  for (const item of items) {
    const featureRaw = item.feature_name ?? item.featureName ?? item.name;
    const mapping = mapFeatureName(featureRaw);
    if (!mapping) {
      continue;
    }

    const remaining = toNonNegativeNumericString(item.remaining);
    const used = toNonNegativeNumericString(item.used);
    const limit =
      toPositiveNumericString(item.limit) ??
      toPositiveNumericString(item.total) ??
      toPositiveNumericString(item.max) ??
      toPositiveNumericString(item.quota) ??
      toPositiveNumericString(item.cap);

    if (remaining === undefined && used === undefined) {
      continue;
    }

    const resetRaw =
      item.reset_after ?? item.resetAfter ?? item.reset_at ?? item.resetAt ?? item.resets_at;
    let resetAt: string | undefined;
    let resetLabel: string | undefined;
    if (typeof resetRaw === 'string' && resetRaw.trim() !== '') {
      const parsedReset = parseResetTime(resetRaw.trim(), resetRaw.trim());
      resetAt = parsedReset.resetAt;
      resetLabel = parsedReset.resetLabel || undefined;
    }

    const metric: UsageMetric = {
      id: mapping.id,
      label: mapping.label,
      period: mapping.period,
      unit: 'count',
      ...(remaining !== undefined ? { remaining } : {}),
      ...(used !== undefined ? { used } : {}),
      ...(limit !== undefined ? { limit } : {}),
      ...(resetAt !== undefined ? { resetAt } : {}),
      ...(resetLabel !== undefined ? { resetLabel } : {}),
    };

    metricsById.set(mapping.id, metric);
  }

  return Array.from(metricsById.values());
}
