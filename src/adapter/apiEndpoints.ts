// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import type { QueryWindowMeta, TelemetryEndpointId } from '../shared/telemetryTypes';

export const CHATGPT_ORIGIN = 'https://chatgpt.com';

export type TelemetryHttpMethod = 'GET' | 'POST';

export type TelemetryEndpointRule = {
  endpoint: TelemetryEndpointId;
  method: TelemetryHttpMethod;
  matchesPath: (normalizedPathname: string) => boolean;
};

export const TELEMETRY_ENDPOINT_IDS: readonly TelemetryEndpointId[] = [
  'reset-history',
  'credit-offers',
  'subscription',
  'auto-top-up',
  'conversation-init',
  'wham-usage',
  'rate-limit-reset-credits',
  'credit-usage-events',
  'plan-limit-history',
  'daily-token-usage-breakdown',
  'daily-workspace-usage-counts',
  'daily-plugin-usage-metrics',
  'daily-skill-usage-metrics',
  'thread-usage-query-v2',
  'storage-usage',
] as const;

const TELEMETRY_ENDPOINT_ID_SET = new Set<string>(TELEMETRY_ENDPOINT_IDS);

export function isTelemetryEndpointId(value: unknown): value is TelemetryEndpointId {
  return typeof value === 'string' && TELEMETRY_ENDPOINT_ID_SET.has(value);
}

const TELEMETRY_ENDPOINT_RULES: readonly TelemetryEndpointRule[] = [
  {
    endpoint: 'reset-history',
    method: 'GET',
    matchesPath: path => path === '/backend-api/wham/rate-limit-reset-credits/history',
  },
  {
    endpoint: 'credit-offers',
    method: 'GET',
    matchesPath: path => path === '/backend-api/subscriptions/credits/discount-offer',
  },
  {
    endpoint: 'subscription',
    method: 'GET',
    matchesPath: (path) => path === '/backend-api/subscriptions',
  },
  {
    endpoint: 'auto-top-up',
    method: 'GET',
    matchesPath: (path) => path === '/backend-api/subscriptions/auto_top_up/settings',
  },
  {
    endpoint: 'conversation-init',
    method: 'POST',
    matchesPath: (pathname) =>
      pathname === '/backend-api/conversation/init' || /\/conversation\/init$/i.test(pathname),
  },
  {
    endpoint: 'wham-usage',
    method: 'GET',
    matchesPath: (pathname) => pathname === '/backend-api/wham/usage',
  },
  {
    endpoint: 'rate-limit-reset-credits',
    method: 'GET',
    matchesPath: (pathname) => pathname === '/backend-api/wham/rate-limit-reset-credits',
  },
  {
    endpoint: 'credit-usage-events',
    method: 'GET',
    matchesPath: (pathname) => pathname === '/backend-api/wham/usage/credit-usage-events',
  },
  {
    endpoint: 'plan-limit-history',
    method: 'GET',
    matchesPath: (pathname) => pathname === '/backend-api/wham/usage/plan_limit_history',
  },
  {
    endpoint: 'daily-token-usage-breakdown',
    method: 'GET',
    matchesPath: (pathname) => pathname === '/backend-api/wham/usage/daily-token-usage-breakdown',
  },
  {
    endpoint: 'daily-workspace-usage-counts',
    method: 'GET',
    matchesPath: (pathname) =>
      pathname === '/backend-api/wham/analytics/daily-workspace-usage-counts',
  },
  {
    endpoint: 'daily-plugin-usage-metrics',
    method: 'GET',
    matchesPath: (pathname) =>
      pathname === '/backend-api/wham/analytics/daily-plugin-usage-metrics',
  },
  {
    endpoint: 'daily-skill-usage-metrics',
    method: 'GET',
    matchesPath: (pathname) =>
      pathname === '/backend-api/wham/analytics/daily-skill-usage-metrics',
  },
  {
    endpoint: 'thread-usage-query-v2',
    method: 'POST',
    matchesPath: (pathname) => pathname === '/backend-api/wham/usage/thread_usage/query_v2',
  },
  {
    endpoint: 'storage-usage',
    method: 'GET',
    matchesPath: (pathname) => pathname === '/backend-api/files/library/storage/usage',
  },
];

const MS_PER_DAY = 86_400_000;

function parseYmdToUtcMs(raw: string | null): { date: string; utcMs: number } | null {
  if (!raw) {
    return null;
  }
  const trimmed = raw.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const utcMs = Date.UTC(year, month - 1, day);
  const probe = new Date(utcMs);
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return { date: trimmed, utcMs };
}

function parsePositiveInt(raw: string | null): number | undefined {
  if (!raw) {
    return undefined;
  }
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return undefined;
  }
  const num = Number(trimmed);
  if (!Number.isSafeInteger(num) || num <= 0) {
    return undefined;
  }
  return num;
}

/**
 * Extracts query window metadata (`start_date`, `end_date`, `group_by`, `days`)
 * and constructs a deterministic `windowKey`.
 */
export function extractQueryWindowMeta(url: URL): QueryWindowMeta {
  const startParsed = parseYmdToUtcMs(url.searchParams.get('start_date'));
  const endParsed = parseYmdToUtcMs(url.searchParams.get('end_date'));
  const daysParam = parsePositiveInt(url.searchParams.get('days'));
  const rawGroupBy = url.searchParams.get('group_by');
  const groupBy = rawGroupBy && rawGroupBy.trim() !== '' ? rawGroupBy.trim() : undefined;

  if (startParsed && endParsed) {
    const diffDays = Math.round((endParsed.utcMs - startParsed.utcMs) / MS_PER_DAY);
    const inclusiveDays = diffDays >= 0 ? diffDays + 1 : undefined;
    return {
      windowKey: `${startParsed.date}..${endParsed.date}`,
      startDate: startParsed.date,
      endDate: endParsed.date,
      ...(inclusiveDays !== undefined ? { days: inclusiveDays } : {}),
      ...(groupBy !== undefined ? { groupBy } : {}),
    };
  }

  if (daysParam !== undefined) {
    return {
      windowKey: `days:${daysParam}`,
      ...(startParsed ? { startDate: startParsed.date } : {}),
      ...(endParsed ? { endDate: endParsed.date } : {}),
      days: daysParam,
      ...(groupBy !== undefined ? { groupBy } : {}),
    };
  }

  return {
    windowKey: 'default',
    ...(startParsed ? { startDate: startParsed.date } : {}),
    ...(endParsed ? { endDate: endParsed.date } : {}),
    ...(groupBy !== undefined ? { groupBy } : {}),
  };
}

/**
 * Matches a URL (and optional HTTP method) against the 11 verified same-origin
 * `https://chatgpt.com` telemetry endpoints.
 */
export function matchTelemetryEndpoint(
  rawUrl: string,
  method?: string,
  baseOrigin: string = CHATGPT_ORIGIN,
): { endpoint: TelemetryEndpointId; window: QueryWindowMeta } | null {
  if (typeof rawUrl !== 'string' || rawUrl.trim() === '') {
    return null;
  }

  let expectedOrigin: string;
  let parsedUrl: URL;
  try {
    expectedOrigin = new URL(baseOrigin).origin;
    parsedUrl = new URL(rawUrl, expectedOrigin);
  } catch {
    return null;
  }

  // Strictly enforce same-origin on https://chatgpt.com
  if (parsedUrl.origin !== expectedOrigin || parsedUrl.origin !== CHATGPT_ORIGIN) {
    return null;
  }

  const normalizedPathname = (parsedUrl.pathname.replace(/\/+$/, '') || '/').toLowerCase();
  const normalizedMethod =
    typeof method === 'string' && method.trim() !== '' ? method.trim().toUpperCase() : undefined;

  for (const rule of TELEMETRY_ENDPOINT_RULES) {
    if (normalizedMethod !== undefined && rule.method !== normalizedMethod) {
      continue;
    }
    if (rule.matchesPath(normalizedPathname)) {
      return {
        endpoint: rule.endpoint,
        window: extractQueryWindowMeta(parsedUrl),
      };
    }
  }

  return null;
}
