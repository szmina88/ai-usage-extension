// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import type { UsageTelemetryV1 } from './telemetryTypes';
import { accountKey } from './accountKey';

export const OVERVIEW_URL = 'https://chatgpt.com/settings/usage?tab=overview';
export const TIER_LABELS = {
  plus: 'Plus',
  pro100: 'Pro 100',
  pro200: 'Pro 200',
  pro500: 'Pro 500',
  'business-premium': 'Business Premium',
} as const;
export type AutoTier = keyof typeof TIER_LABELS;
export type OverviewPlan = {
  tier: AutoTier | null;
  accountHash: string;
  capturedAt: string;
};

export function parseTier(text?: string): AutoTier | null {
  if (typeof text !== 'string') return null;
  const name = text.normalize('NFKC').trim().toLowerCase().replace(/[\s_-]/g, '').replace(/^chatgpt/, '');
  switch (name) {
    case 'plus':
    case 'plusplan': return 'plus';
    case 'prolite': return 'pro100';
    // A generic Pro badge does not identify a price tier.
    case 'promax': return 'pro500';
    case 'pro100':
    case 'pro200':
    case 'pro500':
      return name;
    case 'businesspremium':
      return 'business-premium';
    default:
      return null;
  }
}

// A recent overview wins over an API label. Older readings are fallback only.
const FRESH_MS = 15 * 60 * 1000;
const CACHE_MS = 24 * 60 * 60 * 1000;

export function resolveAutoTier(data?: UsageTelemetryV1 | null, now = Date.now()) {
  const entry = data?.overviewPlan;
  const rawEmail = data?.accountProfile?.email;
  const email = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : undefined;
  const verified = entry && email && accountKey(email) === entry.accountHash;
  const age = verified ? now - Date.parse(entry.capturedAt) : Infinity;
  const cached = age >= 0 && age < CACHE_MS ? parseTier(entry?.tier ?? undefined) : null;
  const sub = data?.subscription;
  const timely = (stamp?: string) => {
    const ageMs = now - Date.parse(stamp ?? '');
    return ageMs >= -60_000 && ageMs < CACHE_MS;
  };
  const currentSub = sub && timely(sub.capturedAt) ? sub : null;
  const ended = currentSub && (currentSub.active === false ||
    (currentSub.expiresAt && Date.parse(currentSub.expiresAt) <= now));
  const usage = timely(data?.whamUsage?.capturedAt) ? data?.whamUsage : undefined;
  const storage = timely(data?.storageUsage?.capturedAt) ? data?.storageUsage : undefined;
  const overviewAt = verified && age >= 0 && age < CACHE_MS ? Date.parse(entry.capturedAt) : -Infinity;
  const subAt = currentSub ? Date.parse(currentSub.capturedAt) : -Infinity;
  const usageAt = usage?.planType ? Date.parse(usage.capturedAt) : -Infinity;
  const unsupported = /^(free|go|edu|enterprise|business)$/i.test(usage?.planType ?? '');
  if (ended && subAt >= Math.max(overviewAt,usageAt)) return null;
  if (unsupported && usageAt > Math.max(overviewAt, subAt)) return null;
  if (verified && entry.tier === null && overviewAt >= Math.max(subAt,usageAt)) return null;
  if (cached && age < FRESH_MS) return { tier: cached, source: 'overview' } as const;
  const explicit = (!ended ? parseTier(currentSub?.plan) : null) ?? parseTier(usage?.planType);
  if (explicit) return { tier: explicit, source: 'api' } as const;
  if (unsupported || ended || (verified && entry.tier === null && Number.isFinite(overviewAt))) return null;
  // This exact subscription SKU is distinct from the generic plan_type "pro".
  if (currentSub?.plan?.toLowerCase() === 'chatgptpro' && !cached)
    return { tier: 'pro200', source: 'inferred' } as const;
  const fallback = !usage?.planType && !currentSub?.plan ? parseTier(storage?.planType) : null;
  if (fallback) return { tier: fallback, source: 'api' } as const;
  return cached ? { tier: cached, source: 'cache' } as const : null;
}
