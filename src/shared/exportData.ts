// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

/**
 * An export is a private account report. It can include personal identifiers and
 * activity even after known authentication fields have been removed. Keep both
 * export paths behind the same final filter and test nested records as well.
 */
import { GEMINI_USAGE_PAGE, GOOGLE_ONE_CREDITS_PAGE } from './geminiTypes';
import { formatCapturedAt } from './format';
import type {
  GeminiSnapshotV1,
  GeminiUsageData,
  GoogleOneAiCreditsData,
} from './geminiTypes';
import type { UsageTelemetryV1 } from './telemetryTypes';
import type { UsageReadMetaV1, UsageSnapshotV1 } from './types';

const SENSITIVE_KEY_PATTERN =
  /^(?:access[-_]?token|refresh[-_]?token|id[-_]?token|auth(?:orization)?|(?:set[-_]?)?cookies?|session[-_]?token|csrf[-_]?token|password|secret|bearer|api[-_]?key)$/i;

function sanitizeForExport(value: unknown, depth = 0): unknown {
  // Discard unexpectedly deep branches instead of returning an unchecked object.
  if (depth > 16) return undefined;
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'bigint') {
    return value.toString();
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeForExport(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        continue;
      }
      if (val !== undefined) {
        out[key] = sanitizeForExport(val, depth + 1);
      }
    }
    return out;
  }
  return value;
}

export interface ExportDataInput {
  snapshot: UsageSnapshotV1 | null;
  telemetry: UsageTelemetryV1 | null;
  readMeta: UsageReadMetaV1 | null;
  now?: Date;
}

export interface UsageExportPayloadV1 {
  schemaVersion: 1;
  exportedAt: string;
  exportedAtBeijing: string;
  account: {
    nickname: string | null;
    email: string | null;
    planType: string | null;
  };
  readState: UsageReadMetaV1 | null;
  quotaSnapshot: UsageSnapshotV1 | null;
  telemetry: UsageTelemetryV1 | null;
}

export interface GeminiExportInput {
  geminiSnapshot: GeminiSnapshotV1 | null;
  now?: Date;
}

export interface GeminiExportPayloadV1 {
  schemaVersion: 1;
  platform: 'gemini';
  exportedAt: string;
  exportedAtBeijing: string;
  account: {
    nickname: string | null;
    email: string | null;
    planBadge: string | null;
  };
  accountMismatchWarning: boolean;
  geminiUsage: GeminiUsageData | null;
  googleOneAiCredits: GoogleOneAiCreditsData | null;
}

/**
 * Includes available account fields, the quota snapshot and any saved usage details.
 */
export function buildUsageExportPayload(input: ExportDataInput): UsageExportPayloadV1 {
  const nowDate = input.now ?? new Date();
  const exportedAt = nowDate.toISOString();

  const rawPayload: UsageExportPayloadV1 = {
    schemaVersion: 1,
    exportedAt,
    exportedAtBeijing: formatCapturedAt(exportedAt),
    account: {
      nickname: input.telemetry?.accountProfile?.nickname?.trim() || null,
      email: input.telemetry?.accountProfile?.email?.trim() || null,
      planType: input.telemetry?.whamUsage?.planType ?? input.telemetry?.storageUsage?.planType ?? null,
    },
    readState: input.readMeta,
    quotaSnapshot: input.snapshot,
    // Titles are for local display only. Exclude them from exported usage records.
    telemetry: input.telemetry?.threadUsage ? {
      ...input.telemetry,
      threadUsage: {
        ...input.telemetry.threadUsage,
        threads: input.telemetry.threadUsage.threads.map(({ title: _title, ...row }) => row),
      },
    } : input.telemetry,
  };

  return sanitizeForExport(rawPayload) as UsageExportPayloadV1;
}

/**
 * Includes Gemini periods and Google One activity along with any account mismatch warning.
 */
export function buildGeminiExportPayload(input: GeminiExportInput): GeminiExportPayloadV1 {
  const nowDate = input.now ?? new Date();
  const exportedAt = nowDate.toISOString();

  const rawPayload: GeminiExportPayloadV1 = {
    schemaVersion: 1,
    platform: 'gemini',
    exportedAt,
    exportedAtBeijing: formatCapturedAt(exportedAt),
    account: {
      nickname: input.geminiSnapshot?.accountProfile?.nickname?.trim() || null,
      email: input.geminiSnapshot?.accountProfile?.email?.trim() || null,
      planBadge:
        input.geminiSnapshot?.geminiUsage?.planBadge ??
        input.geminiSnapshot?.planBadge ??
        null,
    },
    accountMismatchWarning: Boolean(input.geminiSnapshot?.accountMismatchWarning),
    // Older snapshots can still contain the original tab address.
    geminiUsage: input.geminiSnapshot?.geminiUsage
      ? { ...input.geminiSnapshot.geminiUsage, sourceUrl: GEMINI_USAGE_PAGE }
      : null,
    googleOneAiCredits: input.geminiSnapshot?.googleOneAiCredits
      ? { ...input.geminiSnapshot.googleOneAiCredits, sourceUrl: GOOGLE_ONE_CREDITS_PAGE }
      : null,
  };

  return sanitizeForExport(rawPayload) as GeminiExportPayloadV1;
}

function buildBeijingFilenameStamp(date: Date): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(date);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
    return `${get('year')}${get('month')}${get('day')}-${get('hour')}${get('minute')}${get('second')}`;
  } catch {
    return date.toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
  }
}

function triggerJsonDownload(payload: unknown, filename: string): string {
  const jsonText = JSON.stringify(payload, null, 2);
  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1500);

  return filename;
}

/**
 * Serializes all local ChatGPT quota & telemetry data (including account nickname/email,
 * filtering known credential keys) and triggers an automatic browser JSON file download.
 */
export function downloadUsageJsonExport(input: ExportDataInput): string {
  const nowDate = input.now ?? new Date();
  const payload = buildUsageExportPayload({ ...input, now: nowDate });
  const filename = `chatgpt-usage-${buildBeijingFilenameStamp(nowDate)}.json`;
  return triggerJsonDownload(payload, filename);
}

/**
 * Serializes local Gemini usage & Google One AI credits data
 * and triggers an automatic browser JSON file download.
 */
export function downloadGeminiJsonExport(input: GeminiExportInput): string {
  const nowDate = input.now ?? new Date();
  const payload = buildGeminiExportPayload({ ...input, now: nowDate });
  const filename = `gemini-usage-${buildBeijingFilenameStamp(nowDate)}.json`;
  return triggerJsonDownload(payload, filename);
}
