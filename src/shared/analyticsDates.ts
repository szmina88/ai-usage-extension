// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import type { UsageMetric } from './types';
// Match the Beijing calendar used by quota reset and subscription timestamps.
export function analyticsDates(now = Date.now()) {
  const date = (daysAgo: number) =>
    new Date(now + 8 * 3600000 - daysAgo * 86400000).toISOString().slice(0, 10);
  return { end: date(0), start7: date(6), start30: date(29) };
}

export function isCurrentToken(metric: UsageMetric, now: number) {
  if (metric.id !== 'token-usage' || !metric.periodLabel?.startsWith('rolling:')) return true;
  const observed = Date.parse(metric.observedAt ?? '');
  return Number.isFinite(observed) && analyticsDates(observed).end === analyticsDates(now).end;
}
