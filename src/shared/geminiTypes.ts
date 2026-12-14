// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import type { AccountProfileTelemetry } from './telemetryTypes';

// A live tab URL may include an account index, query string or conversation ID.
// Identify the source by its public usage page in snapshots and reports.
export const GEMINI_USAGE_PAGE = 'https://gemini.google.com/usage';
export const GOOGLE_ONE_CREDITS_PAGE = 'https://one.google.com/ai/activity';

export type GeminiPeriodId = 'five_hour' | 'weekly' | 'other';

export type GeminiSourceStatus =
  | 'available'
  | 'waiting'
  | 'loading'
  | 'signed-out'
  | 'unrecognized';

export type GoogleOneActivityState = 'empty' | 'has-activity' | 'missing';

export type GeminiUsagePeriod = {
  periodId: GeminiPeriodId;
  windowSeconds: number | null;
  usedPercent: number;
  remainingPercent: number;
  resetTimeText?: string;
  resetAt: string | null;
};

export type GeminiUsageData = {
  sourceUrl: string;
  status: GeminiSourceStatus;
  observedAt: string;
  planBadge?: string;
  freshnessText?: string;
  periods: GeminiUsagePeriod[];
  /** Pseudonymous account hint used for cross-page matching */
  accountHash?: string;
};

export type GoogleOneActivityItem = {
  timeText?: string;
  product?: string;
  deltaText?: string;
};

export type GoogleOneAiCreditsData = {
  sourceUrl: string;
  status: GeminiSourceStatus;
  observedAt: string;
  /** Real zero (0) preserved as valid balance; undefined when missing */
  balance?: number;
  personalActivityState: GoogleOneActivityState;
  familyActivityState: GoogleOneActivityState;
  personalActivities?: GoogleOneActivityItem[];
  familyActivities?: GoogleOneActivityItem[];
  /** Pseudonymous account hint used for cross-page matching */
  accountHash?: string;
};

export type GeminiSnapshotV1 = {
  schemaVersion: 1;
  observedAt: string;
  /** Non-credential Google account display info (avatar, nickname, email) */
  accountProfile?: AccountProfileTelemetry;
  /** Latest observed Gemini plan badge (e.g. PRO) even before /usage is visited */
  planBadge?: string;
  /** True when both pages expose account hashes that differ */
  accountMismatchWarning?: boolean;
  geminiUsage?: GeminiUsageData;
  googleOneAiCredits?: GoogleOneAiCreditsData;
};

export type GeminiProfilePatchData = {
  profile: AccountProfileTelemetry;
  planBadge?: string;
  accountHash?: string;
};

export type GeminiTelemetryPatch =
  | { source: 'gemini-usage'; data: GeminiUsageData }
  | { source: 'google-one-credits'; data: GoogleOneAiCreditsData }
  | { source: 'gemini-profile'; data: GeminiProfilePatchData };

export const GEMINI_PLAN_DISPLAY_NAMES: Record<string, string> = {
  PRO: 'Google AI Pro',
  ULTRA: 'Google AI Ultra',
  ADVANCED: 'Google AI Advanced',
};

export function formatGeminiPlanName(planBadge?: string): string | null {
  if (!planBadge) return null;
  const trimmed = planBadge.trim();
  if (!trimmed) return null;
  const upper = trimmed.toUpperCase();
  return GEMINI_PLAN_DISPLAY_NAMES[upper] ?? trimmed;
}
