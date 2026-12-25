// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import type { UsageTelemetryV1 } from './telemetryTypes';

const HOUR = 3600000;
export const ALERT_HOURS = [48, 24, 6, 1] as const;
export const ALERT_COLORS = ['#258966', '#ad7500', '#cd5712', '#d43348', '#a10b39'] as const;

export function resetReminder(data: Pick<UsageTelemetryV1, 'whamUsage' | 'resetCreditsDetail'> | null | undefined, now: number) {
  const detail = data?.resetCreditsDetail;
  const usage = data?.whamUsage;
  const current = usage?.resetCreditsSummary?.availableCount;
  const recent = usage && (!detail || Date.parse(usage.capturedAt) > Date.parse(detail.capturedAt));
  const reported = (recent ? current : detail?.availableCount) ?? detail?.availableCount ?? current ?? null;
  const reportedAt = Date.parse(recent && current != null ? usage.capturedAt : detail?.capturedAt ?? '');
  const expired = (detail?.credits ?? []).filter(c => c.status.toLowerCase() === 'available' &&
    c.expiresAt && Date.parse(c.expiresAt) > reportedAt &&
    Date.parse(c.expiresAt) <= now && !c.redeemedAt);
  const count = reported === null ? null : Math.max(0, reported - expired.length);
  const cards = (detail?.credits ?? []).filter(c =>
    c.status.toLowerCase() === 'available' && !c.redeemedAt && !c.redeemStartedAt &&
    c.isSupportedByPlan !== false && c.expiresAt && Date.parse(c.expiresAt) > now
  ).sort((a,b) => Date.parse(a.expiresAt!) - Date.parse(b.expiresAt!));
  // A newer inventory response may precede the full list after redemption.
  const mismatch = recent && current != null && current !== detail?.availableCount;
  const first = count === 0 || mismatch ? undefined : cards[0];
  const expiry = first ? Date.parse(first.expiresAt!) : null;
  const left = expiry === null ? null : expiry - now;
  const level = left === null ? 0 : ALERT_HOURS.filter(h => left <= h * HOUR).length;
  const next = expiry === null ? null :
    [...ALERT_HOURS, 0].map(h => expiry - h * HOUR).find(at => at > now) ?? null;
  const granted = Date.parse(first?.grantedAt ?? '');
  const span = expiry && granted < now ? expiry - granted : 48 * HOUR;
  const progress = left === null ? 0 : Math.min(100, left / span * 100);
  const applicable = count === 0 ? 0 : count !== null && current === count && usage?.resetCreditsSummary.applicableAvailableCount != null
    && usage.resetCreditsSummary.applicableAvailableCount <= count
    ? usage.resetCreditsSummary.applicableAvailableCount : null;
  return { count, applicable, cards: first ? cards : [], expiry, left, level, next, progress };
}
