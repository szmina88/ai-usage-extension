// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import { windowPeriod } from '../shared/quotaWindow';
import { cleanThreadTitle } from '../shared/threadTitle';
import type {
  AttributionShareEntry,
  ConversationInitTelemetry,
  CreditUsageEventItem,
  CreditUsageEventsTelemetry,
  DailyPluginMetricsWindow,
  DailySkillMetricsWindow,
  DailyUsageBreakdownWindow,
  DailyWorkspaceUsageDay,
  DailyWorkspaceUsageWindow,
  FeatureLimitProgressEntry,
  ModelAvailabilityEntry,
  PlanLimitBreakdownRow,
  PlanLimitHistoryTelemetry,
  PlanLimitPeriodItem,
  PluginUsageAggregate,
  QueryWindowMeta,
  ResetCreditCardItem,
  ResetCreditsDetailTelemetry,
  SanitizedThreadUsageItem,
  SharedRateLimitWindow,
  StorageFileTypeEntry,
  StorageSourceEntry,
  StorageUsageTelemetry,
  TelemetryEndpointId,
  TelemetryPatch,
  ThreadUsageDataStatus,
  ThreadUsageGroupItem,
  ThreadUsageQueryTelemetry,
  WhamUsageTelemetry,
  WorkspaceClientDailyRow,
  WorkspaceModelDailyRow,
  WorkspaceUsageMetricsRow,
} from '../shared/telemetryTypes';
import type { UsageMetric } from '../shared/types';
import { parseResetTime } from './localeAliases';

const FNV_OFFSET_BASIS_64 = 0xcbf29ce484222325n;
const FNV_PRIME_64 = 0x100000001b3n;
const MASK_64 = 0xffffffffffffffffn;

const PREHASHED_THREAD_KEY_REGEX = /^[0-9a-f]{16}$/;

const WEEKLY_WINDOW_SECONDS = 604800;
const FIVE_HOUR_WINDOW_SECONDS = 18000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed !== '' ? trimmed : undefined;
}

function toNullableString(value: unknown): string | null {
  return toNonEmptyString(value) ?? null;
}

function toBooleanOrNull(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null;
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string') {
    const cleaned = value.replace(/,/g, '').trim();
    if (cleaned === '' || !/^-?\d+(?:\.\d+)?$/.test(cleaned)) {
      return null;
    }
    const num = Number(cleaned);
    return Number.isFinite(num) ? num : null;
  }
  return null;
}

function toNonNegativeBigInt(value: unknown): bigint | null {
  if (typeof value === 'bigint') {
    return value >= 0n ? value : null;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || !Number.isInteger(value) || value < 0) {
      return null;
    }
    return BigInt(value);
  }
  if (typeof value === 'string') {
    const cleaned = value.replace(/,/g, '').trim();
    if (/^\d+$/.test(cleaned)) {
      try {
        return BigInt(cleaned);
      } catch {
        return null;
      }
    }
  }
  return null;
}

function toNonNegativeDecimalString(value: unknown): string | undefined {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) {
      return undefined;
    }
    return Object.is(value, -0) ? '0' : String(value);
  }
  if (typeof value === 'string') {
    const cleaned = value.replace(/,/g, '').trim();
    if (/^\d+(?:\.\d+)?$/.test(cleaned)) {
      return cleaned;
    }
  }
  return undefined;
}

function toSignedDecimalString(value: unknown): string | undefined {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return undefined;
    }
    return Object.is(value, -0) ? '0' : String(value);
  }
  if (typeof value === 'string') {
    const cleaned = value.replace(/,/g, '').trim();
    if (/^-?\d+(?:\.\d+)?$/.test(cleaned)) {
      return cleaned;
    }
  }
  return undefined;
}

function isPositiveDecimalString(value: string): boolean {
  return /^\d+(?:\.\d+)?$/.test(value) && /[1-9]/.test(value);
}

function toNullableTimestampString(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!/^\d{10,13}$/.test(trimmed)) return trimmed !== '' ? trimmed : null;
    value = Number(trimmed);
  }
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    const d = new Date(value >= 1e12 ? value : value * 1000);
    if (!Number.isNaN(d.getTime())) {
      return d.toISOString();
    }
  }
  return null;
}

function parseScaledDecimal(raw: string): { negative: boolean; intPart: string; fracPart: string } {
  const trimmed = raw.trim();
  const negative = trimmed.startsWith('-');
  const unsigned = negative ? trimmed.slice(1) : trimmed;
  const dotIdx = unsigned.indexOf('.');
  if (dotIdx === -1) {
    return { negative, intPart: unsigned || '0', fracPart: '' };
  }
  return {
    negative,
    intPart: unsigned.slice(0, dotIdx) || '0',
    fracPart: unsigned.slice(dotIdx + 1),
  };
}

function addDecimalStrings(a: string, b: string): string {
  const pa = parseScaledDecimal(a);
  const pb = parseScaledDecimal(b);
  const scale = Math.max(pa.fracPart.length, pb.fracPart.length);
  const bigA =
    BigInt(pa.intPart + pa.fracPart.padEnd(scale, '0')) * (pa.negative ? -1n : 1n);
  const bigB =
    BigInt(pb.intPart + pb.fracPart.padEnd(scale, '0')) * (pb.negative ? -1n : 1n);
  const sum = bigA + bigB;
  if (sum === 0n) {
    return '0';
  }
  const neg = sum < 0n;
  const absStr = (neg ? -sum : sum).toString();
  if (scale === 0) {
    return `${neg ? '-' : ''}${absStr}`;
  }
  const padded = absStr.padStart(scale + 1, '0');
  const intPart = padded.slice(0, -scale);
  const fracPart = padded.slice(-scale).replace(/0+$/, '');
  return fracPart.length > 0 ? `${neg ? '-' : ''}${intPart}.${fracPart}` : `${neg ? '-' : ''}${intPart}`;
}

/**
 * Computes a deterministic, non-PII 64-bit FNV-1a hex hash for local thread pairing/dedup.
 */
export function hashThreadIdToKey(threadId: string): string {
  let hash = FNV_OFFSET_BASIS_64;
  if (typeof TextEncoder !== 'undefined') {
    const bytes = new TextEncoder().encode(threadId);
    for (let i = 0; i < bytes.length; i++) {
      const byte = bytes[i];
      if (byte === undefined) continue;
      hash ^= BigInt(byte);
      hash = (hash * FNV_PRIME_64) & MASK_64;
    }
  } else {
    for (let i = 0; i < threadId.length; i++) {
      hash ^= BigInt(threadId.charCodeAt(i) & 0xff);
      hash = (hash * FNV_PRIME_64) & MASK_64;
    }
  }
  return hash.toString(16).padStart(16, '0');
}

/* ============================================================
   1. conversation/init
   ============================================================ */

function recognizeFeatureId(
  featureName: string,
): FeatureLimitProgressEntry['recognizedId'] | undefined {
  if (/^(?:deep[_-]?research|deepresearch)(?:[_-].*)?$/i.test(featureName)) {
    return 'deep-research';
  }
  if (/^(?:image[_-]?gen(?:eration)?|images?|dalle\d*|sora[_-]?image)(?:[_-].*)?$/i.test(featureName)) {
    return 'image-generation';
  }
  if (/^(?:weekly[_-]?(?:quota|limit|usage)?)(?:[_-].*)?$/i.test(featureName)) {
    return 'weekly-quota';
  }
  return undefined;
}

function locateConversationInitArrays(rawJson: Record<string, unknown>): {
  limitsProgress: unknown[] | null;
  modelLimits: unknown[] | null;
} {
  let limitsProgress: unknown[] | null = Array.isArray(rawJson['limits_progress'])
    ? (rawJson['limits_progress'] as unknown[])
    : null;
  let modelLimits: unknown[] | null = Array.isArray(rawJson['model_limits'])
    ? (rawJson['model_limits'] as unknown[])
    : null;

  if (limitsProgress !== null && modelLimits !== null) {
    return { limitsProgress, modelLimits };
  }

  const visited = new Set<unknown>();
  const queue: Array<{ node: Record<string, unknown>; depth: number }> = [
    { node: rawJson, depth: 0 },
  ];

  while (queue.length > 0 && visited.size < 200) {
    const current = queue.shift();
    if (!current || visited.has(current.node)) {
      continue;
    }
    visited.add(current.node);

    if (limitsProgress === null && Array.isArray(current.node['limits_progress'])) {
      limitsProgress = current.node['limits_progress'] as unknown[];
    }
    if (modelLimits === null && Array.isArray(current.node['model_limits'])) {
      modelLimits = current.node['model_limits'] as unknown[];
    }
    if (limitsProgress !== null && modelLimits !== null) {
      break;
    }

    if (current.depth < 6) {
      for (const value of Object.values(current.node)) {
        if (isRecord(value) && !visited.has(value)) {
          queue.push({ node: value, depth: current.depth + 1 });
        }
      }
    }
  }

  return { limitsProgress, modelLimits };
}

export function parseConversationInitTelemetry(
  rawJson: unknown,
  capturedAt: string,
): ConversationInitTelemetry | null {
  if (!isRecord(rawJson)) {
    return null;
  }

  const { limitsProgress: rawLimits, modelLimits: rawModelLimits } =
    locateConversationInitArrays(rawJson);

  if (rawLimits === null && rawModelLimits === null &&
      !(typeof rawJson.default_model_slug === 'string' && /^[a-z0-9._-]{1,96}$/i.test(rawJson.default_model_slug))) {
    return null;
  }

  const limitsProgress: FeatureLimitProgressEntry[] = [];
  if (rawLimits !== null) {
    for (const item of rawLimits) {
      if (!isRecord(item)) {
        continue;
      }
      const featureName =
        toNonEmptyString(item['feature_name']) ??
        toNonEmptyString(item['featureName']) ??
        toNonEmptyString(item['name']);
      if (!featureName) {
        continue;
      }

      const remaining = toNonNegativeDecimalString(item['remaining']);
      if (remaining === undefined) {
        continue;
      }

      const limit =
        toNonNegativeDecimalString(item['limit']) ??
        toNonNegativeDecimalString(item['total']) ??
        toNonNegativeDecimalString(item['max']) ??
        toNonNegativeDecimalString(item['quota']) ??
        toNonNegativeDecimalString(item['cap']);

      const resetAfterRaw =
        toNonEmptyString(item['reset_after']) ??
        toNonEmptyString(item['resetAfter']) ??
        toNonEmptyString(item['reset_at']) ??
        toNonEmptyString(item['resetAt']) ??
        toNonEmptyString(item['resets_at']);

      let resetAt: string | undefined;
      if (resetAfterRaw !== undefined) {
        const parsedReset = parseResetTime(resetAfterRaw, resetAfterRaw);
        resetAt = parsedReset.resetAt;
      }

      const recognizedId = recognizeFeatureId(featureName);
      limitsProgress.push({
        featureName,
        ...(recognizedId !== undefined ? { recognizedId } : {}),
        remaining,
        ...(limit !== undefined ? { limit } : {}),
        ...(resetAfterRaw !== undefined ? { resetAfterRaw } : {}),
        ...(resetAt !== undefined ? { resetAt } : {}),
      });
    }
  }

  const modelLimits: ConversationInitTelemetry['modelLimits'] = [];
  if (rawModelLimits !== null) {
    for (const entry of rawModelLimits) {
      if (!isRecord(entry)) {
        continue;
      }
      const model =
        toNonEmptyString(entry['model']) ??
        toNonEmptyString(entry['model_slug']) ??
        toNonEmptyString(entry['name']);
      const remaining = toNonNegativeDecimalString(entry['remaining']);
      const limit =
        toNonNegativeDecimalString(entry['limit']) ??
        toNonNegativeDecimalString(entry['total']) ??
        toNonNegativeDecimalString(entry['max']);
      const resetAfterRaw =
        toNonEmptyString(entry['reset_after']) ?? toNonEmptyString(entry['reset_at']);

      modelLimits.push({
        ...(model !== undefined ? { model } : {}),
        ...(remaining !== undefined ? { remaining } : {}),
        ...(limit !== undefined ? { limit } : {}),
        ...(resetAfterRaw !== undefined ? { resetAfterRaw } : {}),
      });
    }
  }

  return {
    capturedAt,
    limitsProgress,
    ...(typeof rawJson.default_model_slug === 'string' && /^[a-z0-9._-]{1,96}$/i.test(rawJson.default_model_slug)
      ? { defaultModel: rawJson.default_model_slug } : {}),
    modelLimitsCount: modelLimits.length,
    modelLimits,
  };
}

/* ============================================================
   2. wham/usage
   ============================================================ */

function parseSharedRateLimitWindow(
  rawWindow: unknown,
  slot: 'primary' | 'secondary',
): SharedRateLimitWindow | null {
  if (!isRecord(rawWindow)) {
    return null;
  }

  const limitWindowSeconds = toFiniteNumber(rawWindow['limit_window_seconds']);
  const usedPercent = toFiniteNumber(rawWindow['used_percent']);
  if (limitWindowSeconds === null || limitWindowSeconds <= 0 || usedPercent === null) {
    return null;
  }

  const windowKind: SharedRateLimitWindow['windowKind'] =
    limitWindowSeconds === WEEKLY_WINDOW_SECONDS
      ? 'weekly'
      : limitWindowSeconds === FIVE_HOUR_WINDOW_SECONDS
        ? 'five-hour'
        : 'other';

  const remainingPercent = Math.min(100, Math.max(0, Number((100 - usedPercent).toFixed(4))));

  const resetAtUnixRaw = toFiniteNumber(rawWindow['reset_at']);
  let resetAt: string | undefined;
  let resetAtUnix: number | undefined;
  if (resetAtUnixRaw !== null && resetAtUnixRaw > 0) {
    resetAtUnix = resetAtUnixRaw >= 1e12 ? resetAtUnixRaw / 1000 : resetAtUnixRaw;
    const resetDate = new Date(resetAtUnix * 1000);
    if (!Number.isNaN(resetDate.getTime())) {
      resetAt = resetDate.toISOString();
    }
  }

  const resetAfterSecondsRaw = toFiniteNumber(rawWindow['reset_after_seconds']);
  const resetAfterSeconds =
    resetAfterSecondsRaw !== null && resetAfterSecondsRaw >= 0 ? resetAfterSecondsRaw : undefined;

  return {
    slot,
    limitWindowSeconds,
    windowKind,
    usedPercent,
    remainingPercent,
    ...(resetAt !== undefined ? { resetAt } : {}),
    ...(resetAtUnix !== undefined ? { resetAtUnix } : {}),
    ...(resetAfterSeconds !== undefined ? { resetAfterSeconds } : {}),
  };
}

function toFiniteNumberArray(raw: unknown): number[] | undefined {
  if (!Array.isArray(raw)) {
    return undefined;
  }
  const numbers: number[] = [];
  for (const item of raw) {
    const n = toFiniteNumber(item);
    if (n !== null) {
      numbers.push(n);
    }
  }
  return numbers;
}

export function parseWhamUsageTelemetry(
  rawJson: unknown,
  capturedAt: string,
): WhamUsageTelemetry | null {
  if (!isRecord(rawJson)) {
    return null;
  }

  const hasKnownKey =
    'rate_limit' in rawJson ||
    'credits' in rawJson ||
    'plan_type' in rawJson ||
    'model_usage' in rawJson ||
    'rate_limit_reset_credits' in rawJson;
  if (!hasKnownKey) {
    return null;
  }

  const planType = toNonEmptyString(rawJson['plan_type']);

  const rawRateLimit = isRecord(rawJson['rate_limit']) ? rawJson['rate_limit'] : null;
  const primaryWindow = rawRateLimit
    ? parseSharedRateLimitWindow(rawRateLimit['primary_window'], 'primary')
    : null;
  const secondaryWindow = rawRateLimit
    ? parseSharedRateLimitWindow(rawRateLimit['secondary_window'], 'secondary')
    : null;

  const modelUsage: ModelAvailabilityEntry[] = [];
  if (isRecord(rawJson['model_usage'])) {
    for (const [model, entry] of Object.entries(rawJson['model_usage'])) {
      if (!isRecord(entry) || typeof entry['available'] !== 'boolean') {
        continue;
      }
      modelUsage.push({
        model,
        available: entry['available'],
        availableAt: toNullableTimestampString(entry['available_at']),
        creditsWouldEnable: toBooleanOrNull(entry['credits_would_enable']),
      });
    }
  }

  const rawCredits = isRecord(rawJson['credits']) ? rawJson['credits'] : null;
  const balance = rawCredits ? toSignedDecimalString(rawCredits['balance']) : undefined;
  const approxLocalMessages = rawCredits
    ? toFiniteNumberArray(rawCredits['approx_local_messages'])
    : undefined;
  const approxCloudMessages = rawCredits
    ? toFiniteNumberArray(rawCredits['approx_cloud_messages'])
    : undefined;

  const rawResetCredits = isRecord(rawJson['rate_limit_reset_credits'])
    ? rawJson['rate_limit_reset_credits']
    : null;

  return {
    capturedAt,
    ...(planType !== undefined ? { planType } : {}),
    rateLimit: {
      allowed: rawRateLimit ? toBooleanOrNull(rawRateLimit['allowed']) : null,
      limitReached: rawRateLimit ? toBooleanOrNull(rawRateLimit['limit_reached']) : null,
      primaryWindow,
      secondaryWindow,
    },
    codeReviewRateLimitPresent:
      rawJson['code_review_rate_limit'] !== null &&
      rawJson['code_review_rate_limit'] !== undefined,
    additionalRateLimitsPresent:
      rawJson['additional_rate_limits'] !== null &&
      rawJson['additional_rate_limits'] !== undefined,
    rateLimitReachedType: toNullableString(rawJson['rate_limit_reached_type']),
    modelUsage,
    credits: {
      ...(balance !== undefined ? { balance } : {}),
      hasCredits: rawCredits ? toBooleanOrNull(rawCredits['has_credits']) : null,
      unlimited: rawCredits ? toBooleanOrNull(rawCredits['unlimited']) : null,
      overageLimitReached: rawCredits
        ? toBooleanOrNull(rawCredits['overage_limit_reached'])
        : null,
      ...(approxLocalMessages !== undefined ? { approxLocalMessages } : {}),
      ...(approxCloudMessages !== undefined ? { approxCloudMessages } : {}),
    },
    resetCreditsSummary: {
      availableCount: rawResetCredits ? toFiniteNumber(rawResetCredits['available_count']) : null,
      applicableAvailableCount: rawResetCredits
        ? toFiniteNumber(rawResetCredits['applicable_available_count'])
        : null,
    },
  };
}

/* ============================================================
   3. wham/rate-limit-reset-credits
   ============================================================ */

export function parseResetCreditsDetailTelemetry(
  rawJson: unknown,
  capturedAt: string,
): ResetCreditsDetailTelemetry | null {
  if (!isRecord(rawJson)) {
    return null;
  }

  const hasKnownKey =
    Array.isArray(rawJson['credits']) ||
    'available_count' in rawJson ||
    'total_earned_count' in rawJson ||
    'history_enabled' in rawJson;
  if (!hasKnownKey) {
    return null;
  }

  const credits: ResetCreditCardItem[] = [];
  if (Array.isArray(rawJson['credits'])) {
    for (const item of rawJson['credits']) {
      if (!isRecord(item)) {
        continue;
      }
      credits.push({
        resetType: toNonEmptyString(item['reset_type']) ?? 'unknown',
        status: toNonEmptyString(item['status']) ?? 'unknown',
        isSupportedByPlan: toBooleanOrNull(item['is_supported_by_plan']),
        grantedAt: toNullableTimestampString(item['granted_at']),
        expiresAt: toNullableTimestampString(item['expires_at']),
        redeemStartedAt: toNullableTimestampString(item['redeem_started_at']),
        redeemedAt: toNullableTimestampString(item['redeemed_at']),
      });
    }
  }

  return {
    capturedAt,
    availableCount: toFiniteNumber(rawJson['available_count']),
    totalEarnedCount: toFiniteNumber(rawJson['total_earned_count']),
    historyEnabled: toBooleanOrNull(rawJson['history_enabled']),
    credits,
  };
}

/* ============================================================
   4. wham/usage/credit-usage-events
   ============================================================ */

export function parseCreditUsageEventsTelemetry(
  rawJson: unknown,
  capturedAt: string,
): CreditUsageEventsTelemetry | null {
  if (!isRecord(rawJson) || !Array.isArray(rawJson['data'])) {
    return null;
  }

  const byUsageId = new Map<string, CreditUsageEventItem>();
  for (const item of rawJson['data']) {
    if (!isRecord(item)) {
      continue;
    }
    const usageId = toNonEmptyString(item['usage_id']);
    const date = toNonEmptyString(item['date']);
    const creditAmount = toSignedDecimalString(item['credit_amount']);
    if (!usageId || !date || creditAmount === undefined) {
      continue;
    }
    if (byUsageId.has(usageId)) {
      continue;
    }
    byUsageId.set(usageId, {
      usageId,
      date,
      productSurface: toNonEmptyString(item['product_surface']) ?? 'unknown',
      creditAmount,
    });
  }

  return {
    capturedAt,
    events: Array.from(byUsageId.values()),
  };
}

/* ============================================================
   5. files/library/storage/usage
   ============================================================ */

export function parseStorageUsageTelemetry(
  rawJson: unknown,
  capturedAt: string,
): StorageUsageTelemetry | null {
  if (!isRecord(rawJson)) {
    return null;
  }

  const usedBytesBig = toNonNegativeBigInt(rawJson['used_bytes']);
  const allowedBytesBig = toNonNegativeBigInt(rawJson['allowed_bytes']);
  if (usedBytesBig === null || allowedBytesBig === null) {
    return null;
  }

  const remainingBytesRaw = toNonNegativeBigInt(rawJson['remaining_bytes']);
  const remainingBytesBig =
    remainingBytesRaw !== null
      ? remainingBytesRaw
      : allowedBytesBig > usedBytesBig
        ? allowedBytesBig - usedBytesBig
        : 0n;

  const isOverLimit =
    typeof rawJson['is_over_limit'] === 'boolean'
      ? rawJson['is_over_limit']
      : usedBytesBig > allowedBytesBig;

  const planType = toNonEmptyString(rawJson['plan_type']);
  const limitTier = toNonEmptyString(rawJson['limit_tier']);

  const breakdownByFileType: StorageFileTypeEntry[] = [];
  let imagesCount = 0;
  let imagesBytesBig = 0n;
  let filesCount = 0;
  let filesBytesBig = 0n;

  if (Array.isArray(rawJson['breakdown_by_file_type'])) {
    for (const entry of rawJson['breakdown_by_file_type']) {
      if (!isRecord(entry)) {
        continue;
      }
      const fileType = toNonEmptyString(entry['file_type']);
      const entryBytesBig = toNonNegativeBigInt(entry['used_bytes']);
      const count = toFiniteNumber(entry['count']);
      if (!fileType || entryBytesBig === null || count === null || count < 0) {
        continue;
      }

      breakdownByFileType.push({
        fileType,
        usedBytes: entryBytesBig.toString(),
        count,
      });

      if (fileType.toLowerCase() === 'image') {
        imagesCount += count;
        imagesBytesBig += entryBytesBig;
      } else {
        filesCount += count;
        filesBytesBig += entryBytesBig;
      }
    }
  }

  const breakdownBySource: StorageSourceEntry[] = [];
  if (Array.isArray(rawJson['breakdown_by_source'])) {
    for (const entry of rawJson['breakdown_by_source']) {
      if (!isRecord(entry)) {
        continue;
      }
      const source = toNonEmptyString(entry['source']);
      const entryBytesBig = toNonNegativeBigInt(entry['used_bytes']);
      if (!source || entryBytesBig === null) {
        continue;
      }
      breakdownBySource.push({
        source,
        usedBytes: entryBytesBig.toString(),
      });
    }
  }

  return {
    capturedAt,
    ...(planType !== undefined ? { planType } : {}),
    ...(limitTier !== undefined ? { limitTier } : {}),
    usedBytes: usedBytesBig.toString(),
    allowedBytes: allowedBytesBig.toString(),
    remainingBytes: remainingBytesBig.toString(),
    isOverLimit,
    breakdownByFileType,
    breakdownBySource,
    imagesCount,
    imagesBytes: imagesBytesBig.toString(),
    filesCount,
    filesBytes: filesBytesBig.toString(),
  };
}

/* ============================================================
   6. wham/analytics/daily-workspace-usage-counts
   ============================================================ */

function parseWorkspaceMetricsRow(raw: unknown): WorkspaceUsageMetricsRow | null {
  if (!isRecord(raw)) {
    return null;
  }
  const turns = toFiniteNumber(raw['turns']) ?? 0;
  const users = toFiniteNumber(raw['users']) ?? 0;
  const threads = toFiniteNumber(raw['threads']) ?? 0;
  const credits = toSignedDecimalString(raw['credits']) ?? '0';
  const uncachedBig = toNonNegativeBigInt(raw['uncached_text_input_tokens']) ?? 0n;
  const cachedBig = toNonNegativeBigInt(raw['cached_text_input_tokens']) ?? 0n;
  const outputBig = toNonNegativeBigInt(raw['text_output_tokens']) ?? 0n;
  const totalBig = toNonNegativeBigInt(raw['text_total_tokens']);
  if (totalBig === null) return null;

  return {
    turns,
    users,
    threads,
    credits,
    uncachedTextInputTokens: uncachedBig.toString(),
    cachedTextInputTokens: cachedBig.toString(),
    textOutputTokens: outputBig.toString(),
    textTotalTokens: totalBig.toString(),
  };
}

export function parseDailyWorkspaceUsageWindow(
  rawJson: unknown,
  window: QueryWindowMeta,
  capturedAt: string,
): DailyWorkspaceUsageWindow | null {
  if (!isRecord(rawJson) || !Array.isArray(rawJson['data'])) {
    return null;
  }

  const balanceUnit = toNonEmptyString(rawJson['balance_unit']);
  const groupBy = toNonEmptyString(rawJson['group_by']);

  const days: DailyWorkspaceUsageDay[] = [];
  let totalTurns = 0;
  let sumUncached = 0n;
  let sumCached = 0n;
  let sumOutput = 0n;
  let sumTotal = 0n;

  const clientAgg = new Map<string, { turns: number; textTotalTokens: bigint }>();
  const modelAgg = new Map<string, { turns: number; credits: string }>();

  for (const dayRaw of rawJson['data']) {
    if (!isRecord(dayRaw)) {
      continue;
    }
    const date = toNonEmptyString(dayRaw['date']);
    const totals = parseWorkspaceMetricsRow(dayRaw['totals']);
    if (!date || !totals) {
      continue;
    }

    totalTurns += totals.turns;
    sumUncached += BigInt(totals.uncachedTextInputTokens);
    sumCached += BigInt(totals.cachedTextInputTokens);
    sumOutput += BigInt(totals.textOutputTokens);
    sumTotal += BigInt(totals.textTotalTokens);

    const clients: WorkspaceClientDailyRow[] = [];
    if (Array.isArray(dayRaw['clients'])) {
      for (const clientRaw of dayRaw['clients']) {
        if (!isRecord(clientRaw)) {
          continue;
        }
        const clientId = toNonEmptyString(clientRaw['client_id']);
        const metrics = parseWorkspaceMetricsRow(clientRaw);
        if (!clientId || !metrics) {
          continue;
        }
        clients.push({
          clientId,
          ...metrics,
        });

        const existing = clientAgg.get(clientId);
        const rowTotalBig = BigInt(metrics.textTotalTokens);
        if (existing) {
          existing.turns += metrics.turns;
          existing.textTotalTokens += rowTotalBig;
        } else {
          clientAgg.set(clientId, {
            turns: metrics.turns,
            textTotalTokens: rowTotalBig,
          });
        }
      }
    }

    const models: WorkspaceModelDailyRow[] = [];
    if (Array.isArray(dayRaw['models'])) {
      for (const modelRaw of dayRaw['models']) {
        if (!isRecord(modelRaw)) {
          continue;
        }
        const model = toNonEmptyString(modelRaw['model']);
        if (!model) {
          continue;
        }
        const turns = toFiniteNumber(modelRaw['turns']) ?? 0;
        const users = toFiniteNumber(modelRaw['users']) ?? 0;
        const threads = toFiniteNumber(modelRaw['threads']) ?? 0;
        const credits = toSignedDecimalString(modelRaw['credits']) ?? '0';
        models.push({ model, turns, users, threads, credits });

        const existing = modelAgg.get(model);
        if (existing) {
          existing.turns += turns;
          existing.credits = addDecimalStrings(existing.credits, credits);
        } else {
          modelAgg.set(model, { turns, credits });
        }
      }
    }

    days.push({
      date,
      totals,
      clients,
      models,
    });
  }

  const inputDenominator = sumCached + sumUncached;
  const inputCacheRatio =
    inputDenominator > 0n
      ? Number((sumCached * 1_000_000n) / inputDenominator) / 1_000_000
      : null;

  const byClient = Array.from(clientAgg.entries())
    .map(([clientId, agg]) => ({
      clientId,
      turns: agg.turns,
      textTotalTokens: agg.textTotalTokens.toString(),
    }))
    .sort((a, b) => {
      if (b.turns !== a.turns) return b.turns - a.turns;
      const diff = BigInt(b.textTotalTokens) - BigInt(a.textTotalTokens);
      if (diff !== 0n) return diff > 0n ? 1 : -1;
      return a.clientId.localeCompare(b.clientId);
    });

  const byModel = Array.from(modelAgg.entries())
    .map(([model, agg]) => ({
      model,
      turns: agg.turns,
      credits: agg.credits,
    }))
    .sort((a, b) => {
      if (b.turns !== a.turns) return b.turns - a.turns;
      return a.model.localeCompare(b.model);
    });

  return {
    capturedAt,
    window,
    ...(balanceUnit !== undefined ? { balanceUnit } : {}),
    ...(groupBy !== undefined ? { groupBy } : {}),
    days,
    summary: {
      totalTurns,
      uncachedTextInputTokens: sumUncached.toString(),
      cachedTextInputTokens: sumCached.toString(),
      textOutputTokens: sumOutput.toString(),
      textTotalTokens: sumTotal.toString(),
      tokenPartsMatchTotal: sumCached + sumUncached + sumOutput === sumTotal,
      inputCacheRatio,
      byClient,
      byModel,
    },
  };
}

/* ============================================================
   7. wham/usage/daily-token-usage-breakdown
   ============================================================ */

function buildShareEntries(
  totalsByKey: Map<string, number>,
  attributionTotalValue: number,
): AttributionShareEntry[] {
  return Array.from(totalsByKey.entries())
    .map(([key, value]) => ({
      key,
      value,
      percent: attributionTotalValue > 0 ? (value / attributionTotalValue) * 100 : 0,
    }))
    .sort((a, b) => {
      if (b.value !== a.value) return b.value - a.value;
      return a.key.localeCompare(b.key);
    });
}

export function parseDailyUsageBreakdownWindow(
  rawJson: unknown,
  window: QueryWindowMeta,
  capturedAt: string,
): DailyUsageBreakdownWindow | null {
  if (!isRecord(rawJson) || !Array.isArray(rawJson['data'])) {
    return null;
  }

  const units = toNonEmptyString(rawJson['units']);
  const dates: string[] = [];

  const skydiveDays: { date: string; value: number; share: number }[] = [];
  let attributionTotalValue = 0;
  const byModelMap = new Map<string, number>();
  const byThreadSourceMap = new Map<string, number>();
  const byTurnTriggerMap = new Map<string, number>();
  const bySurfaceMap = new Map<string, number>();

  const productSurfaceTotals: Record<string, number> = {};
  const modelRawMap = new Map<string, { model: string; speed?: string; value: number }>();

  for (const dayRaw of rawJson['data']) {
    if (!isRecord(dayRaw)) {
      continue;
    }

    const date = toNonEmptyString(dayRaw['date']);
    if (date) {
      dates.push(date);
    }

    if (Array.isArray(dayRaw['attribution'])) {
      let sky: number | null = null;
      let total = 0;
      for (const rec of dayRaw['attribution']) {
        if (!isRecord(rec)) {
          continue;
        }
        const value = toFiniteNumber(rec['value']);
        if (value === null || value < 0) {
          continue;
        }
        attributionTotalValue += value;

        const model = toNonEmptyString(rec['model']) ?? 'unknown';
        const threadSource = toNonEmptyString(rec['thread_source']) ?? 'unknown';
        const turnTrigger = toNonEmptyString(rec['turn_trigger']) ?? 'unknown';
        const surface = toNonEmptyString(rec['surface']) ?? 'unknown';

        total += value;
        if (model === 'skydive') sky = (sky ?? 0) + value;
        byModelMap.set(model, (byModelMap.get(model) ?? 0) + value);
        byThreadSourceMap.set(threadSource, (byThreadSourceMap.get(threadSource) ?? 0) + value);
        byTurnTriggerMap.set(turnTrigger, (byTurnTriggerMap.get(turnTrigger) ?? 0) + value);
        bySurfaceMap.set(surface, (bySurfaceMap.get(surface) ?? 0) + value);
      }
      if (date && sky !== null && total > 0) skydiveDays.push({ date, value: sky, share: sky / total * 100 });
    }

    if (isRecord(dayRaw['product_surface_usage_values'])) {
      for (const [surfaceKey, surfaceVal] of Object.entries(
        dayRaw['product_surface_usage_values'],
      )) {
        const num = toFiniteNumber(surfaceVal);
        if (num !== null) {
          productSurfaceTotals[surfaceKey] = (productSurfaceTotals[surfaceKey] ?? 0) + num;
        }
      }
    }

    if (Array.isArray(dayRaw['models'])) {
      for (const modelRaw of dayRaw['models']) {
        if (!isRecord(modelRaw)) {
          continue;
        }
        const model = toNonEmptyString(modelRaw['model']);
        const rawVal = toFiniteNumber(modelRaw['credits'] ?? modelRaw['value']);
        if (!model || rawVal === null) {
          continue;
        }
        const speed = toNonEmptyString(modelRaw['speed']);
        const aggKey = `${model}\0${speed ?? ''}`;
        const existing = modelRawMap.get(aggKey);
        if (existing) {
          existing.value += rawVal;
        } else {
          modelRawMap.set(aggKey, {
            model,
            ...(speed !== undefined ? { speed } : {}),
            value: rawVal,
          });
        }
      }
    }
  }

  const modelRawTotals = Array.from(modelRawMap.values()).sort((a, b) => {
    if (b.value !== a.value) return b.value - a.value;
    return a.model.localeCompare(b.model);
  });

  return {
    capturedAt,
    window,
    ...(units !== undefined ? { units } : {}),
    daysCount: dates.length,
    dates,
    attributionTotalValue,
    ...(skydiveDays.length ? { skydiveDays } : {}),
    byModel: buildShareEntries(byModelMap, attributionTotalValue),
    byThreadSource: buildShareEntries(byThreadSourceMap, attributionTotalValue),
    byTurnTrigger: buildShareEntries(byTurnTriggerMap, attributionTotalValue),
    bySurface: buildShareEntries(bySurfaceMap, attributionTotalValue),
    productSurfaceTotals,
    modelRawTotals,
  };
}

/* ============================================================
   8. wham/analytics/daily-plugin-usage-metrics
   ============================================================ */

export function parseDailyPluginMetricsWindow(
  rawJson: unknown,
  window: QueryWindowMeta,
  capturedAt: string,
): DailyPluginMetricsWindow | null {
  if (!isRecord(rawJson) || !Array.isArray(rawJson['data'])) {
    return null;
  }

  const dataFreshnessTs = toNonEmptyString(rawJson['data_freshness_ts']);
  const groupBy = toNonEmptyString(rawJson['group_by']);

  let totalInvocations = 0;
  const pluginMap = new Map<string, PluginUsageAggregate>();

  for (const dayRaw of rawJson['data']) {
    if (!isRecord(dayRaw) || !Array.isArray(dayRaw['plugin_usage_overviews'])) {
      continue;
    }
    for (const item of dayRaw['plugin_usage_overviews']) {
      if (!isRecord(item)) {
        continue;
      }
      const pluginId =
        toNonEmptyString(item['plugin_id']) ?? toNonEmptyString(item['plugin_name']);
      if (!pluginId) {
        continue;
      }
      const pluginName = toNonEmptyString(item['plugin_name']) ?? pluginId;
      const displayName = toNonEmptyString(item['display_name']) ?? pluginName;
      const marketplace = toNonEmptyString(item['marketplace']);
      const count = toFiniteNumber(item['invocation_counts']);
      if (count === null || count < 0) continue;

      totalInvocations += count;
      const existing = pluginMap.get(pluginId);
      if (existing) {
        existing.invocationCounts += count;
        if (!existing.marketplace && marketplace) {
          existing.marketplace = marketplace;
        }
      } else {
        pluginMap.set(pluginId, {
          pluginId,
          pluginName,
          displayName,
          ...(marketplace !== undefined ? { marketplace } : {}),
          invocationCounts: count,
        });
      }
    }
  }

  const plugins = Array.from(pluginMap.values()).sort((a, b) => {
    if (b.invocationCounts !== a.invocationCounts) {
      return b.invocationCounts - a.invocationCounts;
    }
    return a.displayName.localeCompare(b.displayName);
  });

  return {
    capturedAt,
    window,
    ...(dataFreshnessTs !== undefined ? { dataFreshnessTs } : {}),
    ...(groupBy !== undefined ? { groupBy } : {}),
    totalInvocations,
    plugins,
  };
}

/* ============================================================
   9. wham/analytics/daily-skill-usage-metrics
   ============================================================ */

export function parseDailySkillMetricsWindow(
  rawJson: unknown,
  window: QueryWindowMeta,
  capturedAt: string,
): DailySkillMetricsWindow | null {
  if (!isRecord(rawJson) || !Array.isArray(rawJson['data'])) {
    return null;
  }

  const dataFreshnessTs = toNonEmptyString(rawJson['data_freshness_ts']);
  const groupBy = toNonEmptyString(rawJson['group_by']);

  let itemsCount = 0;
  for (const dayRaw of rawJson['data']) {
    if (isRecord(dayRaw) && Array.isArray(dayRaw['skill_usage_overviews'])) {
      itemsCount += dayRaw['skill_usage_overviews'].length;
    } else if (dayRaw !== null && dayRaw !== undefined) {
      itemsCount += 1;
    }
  }

  return {
    capturedAt,
    window,
    ...(dataFreshnessTs !== undefined ? { dataFreshnessTs } : {}),
    ...(groupBy !== undefined ? { groupBy } : {}),
    isEmpty: itemsCount === 0,
    itemsCount,
  };
}

/* ============================================================
   10. wham/usage/thread_usage/query_v2
   ============================================================ */

function normalizeThreadDataStatus(raw: unknown): ThreadUsageDataStatus {
  const str = toNonEmptyString(raw)?.toLowerCase();
  if (str === 'available' || str === 'partial' || str === 'unavailable') {
    return str;
  }
  return 'other';
}

function parseNullableCreditsField(raw: unknown): string | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  return toSignedDecimalString(raw) ?? null;
}

export function parseThreadUsageQueryTelemetry(
  rawJson: unknown,
  capturedAt: string,
): ThreadUsageQueryTelemetry | null {
  if (!isRecord(rawJson) || !Array.isArray(rawJson['threads'])) {
    return null;
  }

  const comparisonPlan = toNonEmptyString(rawJson['comparison_plan']);
  const dataAsOf = toNonEmptyString(rawJson['data_as_of']);

  const statusCounts = {
    available: 0,
    partial: 0,
    unavailable: 0,
    other: 0,
  };
  let threadsWithWeeklyPercent = 0;
  const threads: SanitizedThreadUsageItem[] = [];

  for (let i = 0; i < rawJson['threads'].length; i++) {
    const item = rawJson['threads'][i];
    if (!isRecord(item)) {
      continue;
    }

    const rawThreadId = toNonEmptyString(item['thread_id']);
    const preHashedKey = toNonEmptyString(item['thread_key']);
    const threadKey =
      rawThreadId !== undefined
        ? hashThreadIdToKey(rawThreadId)
        : preHashedKey !== undefined && PREHASHED_THREAD_KEY_REGEX.test(preHashedKey)
          ? preHashedKey
          : hashThreadIdToKey(`idx:${i}`);

    const fiveHourLimitPercent = toFiniteNumber(item['five_hour_limit_percent']);
    const weeklyLimitPercent = toFiniteNumber(item['weekly_limit_percent']);
    const balanceUsageCredits = parseNullableCreditsField(item['balance_usage_credits']);
    const dataStatus = normalizeThreadDataStatus(item['data_status']);
    const usageSource = toNonEmptyString(item['usage_source']);

    statusCounts[dataStatus] += 1;
    if (weeklyLimitPercent !== null) {
      threadsWithWeeklyPercent += 1;
    }

    const groups: ThreadUsageGroupItem[] = [];
    if (Array.isArray(item['groups'])) {
      for (const groupRaw of item['groups']) {
        if (!isRecord(groupRaw)) {
          continue;
        }
        const productExperience = toNonEmptyString(groupRaw['product_experience']);
        const model = toNonEmptyString(groupRaw['model']);
        const reasoningEffort = toNonEmptyString(groupRaw['reasoning_effort']);
        const speed = toNonEmptyString(groupRaw['speed']);

        groups.push({
          fiveHourLimitPercent: toFiniteNumber(groupRaw['five_hour_limit_percent']),
          weeklyLimitPercent: toFiniteNumber(groupRaw['weekly_limit_percent']),
          balanceUsageCredits: parseNullableCreditsField(groupRaw['balance_usage_credits']),
          ...(productExperience !== undefined ? { productExperience } : {}),
          ...(model !== undefined ? { model } : {}),
          ...(reasoningEffort !== undefined ? { reasoningEffort } : {}),
          ...(speed !== undefined ? { speed } : {}),
        });
      }
    }

    const title = cleanThreadTitle(item.title);
    threads.push({
      threadKey,
      ...(title ? { title } : {}),
      fiveHourLimitPercent,
      weeklyLimitPercent,
      balanceUsageCredits,
      dataStatus,
      ...(usageSource !== undefined ? { usageSource } : {}),
      groups,
    });
  }

  return {
    capturedAt,
    ...(comparisonPlan !== undefined ? { comparisonPlan } : {}),
    ...(dataAsOf !== undefined ? { dataAsOf } : {}),
    totalThreads: threads.length,
    statusCounts,
    threadsWithWeeklyPercent,
    threads,
  };
}

/* ============================================================
   11. wham/usage/plan_limit_history
   ============================================================ */

export function parsePlanLimitHistoryTelemetry(
  rawJson: unknown,
  window: QueryWindowMeta,
  capturedAt: string,
): PlanLimitHistoryTelemetry | null {
  if (!isRecord(rawJson) || !Array.isArray(rawJson['periods'])) {
    return null;
  }

  const dataAsOf = toNonEmptyString(rawJson['data_as_of']);
  const coverageStart = toNonEmptyString(rawJson['coverage_start']);
  const coverageComplete = toBooleanOrNull(rawJson['coverage_complete']);
  const approximate = toBooleanOrNull(rawJson['approximate']);
  const boundaryToleranceRaw = toFiniteNumber(rawJson['boundary_tolerance_seconds']);
  const boundaryToleranceSeconds =
    boundaryToleranceRaw !== null && boundaryToleranceRaw >= 0 ? boundaryToleranceRaw : undefined;

  const periods: PlanLimitPeriodItem[] = [];
  for (const periodRaw of rawJson['periods']) {
    if (!isRecord(periodRaw)) {
      continue;
    }
    const windowMinutes = toFiniteNumber(periodRaw['window_minutes']);
    const usedBasisPoints = toFiniteNumber(periodRaw['used_basis_points']);
    if (windowMinutes === null || usedBasisPoints === null) {
      continue;
    }

    const planType = toNonEmptyString(periodRaw['plan_type']);
    const startsAt = toNonEmptyString(periodRaw['starts_at']);
    const endsAt = toNonEmptyString(periodRaw['ends_at']);
    const accountingComplete = toBooleanOrNull(periodRaw['accounting_complete']);

    const breakdowns: PlanLimitPeriodItem['breakdowns'] = [];
    if (Array.isArray(periodRaw['breakdowns'])) {
      for (const bdRaw of periodRaw['breakdowns']) {
        if (!isRecord(bdRaw)) {
          continue;
        }
        const dimension = toNonEmptyString(bdRaw['dimension']);
        if (!dimension) {
          continue;
        }
        const rows: PlanLimitBreakdownRow[] = [];
        if (Array.isArray(bdRaw['rows'])) {
          for (const rowRaw of bdRaw['rows']) {
            if (!isRecord(rowRaw)) {
              continue;
            }
            const key = toNonEmptyString(rowRaw['key']);
            const basisPoints = toFiniteNumber(rowRaw['basis_points']);
            if (!key || basisPoints === null) {
              continue;
            }
            rows.push({
              key,
              basisPoints,
              percent: basisPoints / 100,
            });
          }
        }
        breakdowns.push({ dimension, rows });
      }
    }

    periods.push({
      windowMinutes,
      ...(planType !== undefined ? { planType } : {}),
      ...(startsAt !== undefined ? { startsAt } : {}),
      ...(endsAt !== undefined ? { endsAt } : {}),
      accountingComplete,
      usedBasisPoints,
      // Preserve raw >100% estimates without clamping
      usedPercent: usedBasisPoints / 100,
      breakdowns,
    });
  }

  return {
    capturedAt,
    window,
    ...(dataAsOf !== undefined ? { dataAsOf } : {}),
    ...(coverageStart !== undefined ? { coverageStart } : {}),
    coverageComplete,
    approximate,
    ...(boundaryToleranceSeconds !== undefined ? { boundaryToleranceSeconds } : {}),
    periods,
  };
}

/* ============================================================
   Unified Dispatcher
   ============================================================ */

export function parseTelemetryResponse(
  endpoint: TelemetryEndpointId,
  rawJson: unknown,
  window: QueryWindowMeta,
  capturedAt: string,
): TelemetryPatch | null {
  switch (endpoint) {
    case 'reset-history': {
      if (!isRecord(rawJson)) return null;
      const from = toNullableTimestampString(rawJson.window_start);
      const asOf = toNullableTimestampString(rawJson.as_of);
      const rows = Array.isArray(rawJson.events) ? rawJson.events : null;
      const count = toFiniteNumber(rawJson.count) ?? rows?.length ?? null;
      if (!from || !asOf || !(Date.parse(from) <= Date.parse(asOf)) ||
          count === null || count < 0 || !Number.isInteger(count)) return null;
      const events = (rows ?? []).slice(0, 100).filter(isRecord).flatMap(row => {
        const date = toNullableTimestampString(row.occurred_at);
        if (!date || !Number.isFinite(Date.parse(date))) return [];
        const kind: 'granted' | 'redeemed' | 'other' =
          row.kind === 'granted' || row.kind === 'redeemed' ? row.kind : 'other';
        return [{ kind, time: new Date(date).toISOString() }];
      }).sort((a, b) => b.time.localeCompare(a.time));
      return { endpoint, data: { capturedAt, from, asOf, count, ...(events.length ? { events } : {}), more: rawJson.more === true || !!rawJson.next_cursor } };
    }
    case 'credit-offers': {
      if (!isRecord(rawJson)) return null;
      const tiers = (list: unknown) => {
        const rows = isRecord(list) ? list.tiers : list;
        if (!Array.isArray(rows)) return [];
        return rows.filter(isRecord).flatMap(row => {
          const minimum = toFiniteNumber(row.minimum_quantity);
          const percentOff = toFiniteNumber(row.percent_off);
          return minimum !== null && minimum > 0 && percentOff !== null && percentOff > 0 && percentOff <= 100
            ? [{ minimum, percentOff }] : [];
        });
      };
      const offer = isRecord(rawJson.offer) ? rawJson.offer : rawJson;
      return { endpoint, data: { capturedAt, once: tiers(offer.one_time ?? offer.once),
        automatic: tiers(offer.auto_reload ?? offer.automatic) } };
    }
    case 'subscription': {
      if (!isRecord(rawJson)) return null;
      const ent = isRecord(rawJson.entitlement) ? rawJson.entitlement : {};
      const plan = toNonEmptyString(ent.subscription_plan ?? rawJson.plan_type);
      const active = toBooleanOrNull(ent.has_active_subscription ?? rawJson.is_active);
      const willRenew = toBooleanOrNull(rawJson.will_renew);
      const date = (input: unknown) => {
        const text = toNullableTimestampString(input);
        return text && Number.isFinite(Date.parse(text)) ? new Date(text).toISOString() : null;
      };
      const renewsAt = date(ent.renews_at);
      const expiresAt = date(ent.expires_at);
      const cancelsAt = date(ent.cancels_at);
      const billingPeriod = toNonEmptyString(ent.billing_period ?? rawJson.billing_period);
      if (!plan && active === null && willRenew === null && !renewsAt && !expiresAt && !cancelsAt) return null;
      return { endpoint, data: { capturedAt, active, willRenew, renewsAt, expiresAt, cancelsAt,
        ...(plan ? { plan } : {}), ...(billingPeriod ? { billingPeriod } : {}) } };
    }
    case 'auto-top-up':
      return isRecord(rawJson) && typeof rawJson.is_enabled === 'boolean'
        ? { endpoint, data: { capturedAt, enabled: rawJson.is_enabled } } : null;
    case 'conversation-init': {
      const data = parseConversationInitTelemetry(rawJson, capturedAt);
      return data ? { endpoint, data } : null;
    }
    case 'wham-usage': {
      const data = parseWhamUsageTelemetry(rawJson, capturedAt);
      return data ? { endpoint, data } : null;
    }
    case 'rate-limit-reset-credits': {
      const data = parseResetCreditsDetailTelemetry(rawJson, capturedAt);
      return data ? { endpoint, data } : null;
    }
    case 'credit-usage-events': {
      const data = parseCreditUsageEventsTelemetry(rawJson, capturedAt);
      return data ? { endpoint, data } : null;
    }
    case 'storage-usage': {
      const data = parseStorageUsageTelemetry(rawJson, capturedAt);
      return data ? { endpoint, data } : null;
    }
    case 'daily-workspace-usage-counts': {
      const data = parseDailyWorkspaceUsageWindow(rawJson, window, capturedAt);
      return data ? { endpoint, data } : null;
    }
    case 'daily-token-usage-breakdown': {
      const data = parseDailyUsageBreakdownWindow(rawJson, window, capturedAt);
      return data ? { endpoint, data } : null;
    }
    case 'daily-plugin-usage-metrics': {
      const data = parseDailyPluginMetricsWindow(rawJson, window, capturedAt);
      return data ? { endpoint, data } : null;
    }
    case 'daily-skill-usage-metrics': {
      const data = parseDailySkillMetricsWindow(rawJson, window, capturedAt);
      return data ? { endpoint, data } : null;
    }
    case 'thread-usage-query-v2': {
      const data = parseThreadUsageQueryTelemetry(rawJson, capturedAt);
      return data ? { endpoint, data } : null;
    }
    case 'plan-limit-history': {
      const data = parsePlanLimitHistoryTelemetry(rawJson, window, capturedAt);
      return data ? { endpoint, data } : null;
    }
  }
}

/* ============================================================
   Bridge Helpers -> Existing `UsageMetric[]` Quota Snapshot Layer
   ============================================================ */

export function whamUsageToQuotaMetrics(data: WhamUsageTelemetry): UsageMetric[] {
  const candidates = [data.rateLimit.primaryWindow, data.rateLimit.secondaryWindow];
  const targetWindow = candidates.find(win => win && windowPeriod(win.limitWindowSeconds) === 'weekly')
    ?? candidates.find(win => win && windowPeriod(win.limitWindowSeconds) === 'monthly')
    ?? candidates.find(win => win !== null);
  if (!targetWindow) return [];
  const period = windowPeriod(targetWindow.limitWindowSeconds);

  let resetAt = targetWindow.resetAt;
  if (!resetAt && targetWindow.resetAfterSeconds !== undefined) {
    const baseMs = Date.parse(data.capturedAt);
    if (Number.isFinite(baseMs)) {
      resetAt = new Date(baseMs + targetWindow.resetAfterSeconds * 1000).toISOString();
    }
  }

  const safeUsedPercent = Math.max(0, targetWindow.usedPercent);

  return [
    {
      id: 'weekly-quota',
      label: period === 'monthly' ? '月额度' : period === 'weekly' ? '周额度' : '时段额度',
      ...(period === 'other' ? { periodLabel: String(targetWindow.limitWindowSeconds) } : {}),
      period,
      unit: 'percent',
      used: String(safeUsedPercent),
      limit: '100',
      remaining: String(targetWindow.remainingPercent),
      ...(resetAt !== undefined ? { resetAt } : {}),
    },
  ];
}

export function conversationInitToQuotaMetrics(data: ConversationInitTelemetry): UsageMetric[] {
  const metricsById = new Map<'deep-research' | 'image-generation', UsageMetric>();

  for (const entry of data.limitsProgress) {
    if (entry.recognizedId !== 'deep-research' && entry.recognizedId !== 'image-generation') {
      continue;
    }

    const isDeepResearch = entry.recognizedId === 'deep-research';
    const limit =
      entry.limit !== undefined && isPositiveDecimalString(entry.limit) ? entry.limit : undefined;

    metricsById.set(entry.recognizedId, {
      id: entry.recognizedId,
      label: isDeepResearch ? '深度研究' : '图像生成',
      period: isDeepResearch ? 'monthly' : 'other',
      unit: 'count',
      remaining: entry.remaining,
      ...(limit !== undefined ? { limit } : {}),
      ...(entry.resetAt !== undefined ? { resetAt: entry.resetAt } : {}),
      ...(entry.resetAfterRaw !== undefined ? { resetLabel: entry.resetAfterRaw } : {}),
    });
  }

  return Array.from(metricsById.values());
}

export function workspaceWindowToTokenMetric(
  data: DailyWorkspaceUsageWindow,
): UsageMetric | null {
  const days = data.window.days;
  if (days === undefined) {
    return null;
  }

  if (!data.days.length) return null;
  if (days === 7) {
    return {
      id: 'token-usage',
      label: '近 7 天', periodLabel: 'rolling:7',
      period: 'weekly',
      unit: 'tokens',
      used: data.summary.textTotalTokens,
    };
  }

  if (days === 30) {
    return {
      id: 'token-usage',
      label: '近 30 天', periodLabel: 'rolling:30',
      period: 'monthly',
      unit: 'tokens',
      used: data.summary.textTotalTokens,
    };
  }

  return null;
}
