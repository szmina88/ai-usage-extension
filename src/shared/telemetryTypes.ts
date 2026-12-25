// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import type { OverviewPlan } from './skydive';
export type SubscriptionInfo = {
  capturedAt: string;
  plan?: string;
  active: boolean | null;
  willRenew: boolean | null;
  renewsAt: string | null;
  expiresAt: string | null;
  cancelsAt: string | null;
  billingPeriod?: string;
};

export type TopUpInfo = { capturedAt: string; enabled: boolean };

export type ResetHistory = {
  events?: Array<{ kind: 'granted' | 'redeemed' | 'other'; time: string }>;
  capturedAt: string; from: string; asOf: string; count: number; more: boolean;
};
export type DiscountTier = { minimum: number; percentOff: number };
export type CreditOffers = { capturedAt: string; once: DiscountTier[]; automatic: DiscountTier[] };

export type TelemetryEndpointId =
  | 'reset-history'
  | 'credit-offers'
  | 'subscription'
  | 'auto-top-up'
  | 'conversation-init'
  | 'wham-usage'
  | 'rate-limit-reset-credits'
  | 'credit-usage-events'
  | 'plan-limit-history'
  | 'daily-token-usage-breakdown'
  | 'daily-workspace-usage-counts'
  | 'daily-plugin-usage-metrics'
  | 'daily-skill-usage-metrics'
  | 'thread-usage-query-v2'
  | 'storage-usage';

export type DateWindowKey = string; // e.g. "2026-11-30..2026-12-06" or "days:7"

export type QueryWindowMeta = {
  windowKey: DateWindowKey;
  startDate?: string;
  endDate?: string;
  days?: number;
  groupBy?: string;
};

export type EndpointHttpStatusInfo = {
  endpoint: TelemetryEndpointId;
  status: number;
  observedAt: string;
  kind: 'unauthorized' | 'forbidden' | 'rate-limited' | 'error';
};

/* ============================================================
   1. conversation/init (Feature Quotas & model_limits)
   ============================================================ */

export type FeatureLimitProgressEntry = {
  featureName: string;
  recognizedId?: 'deep-research' | 'image-generation' | 'weekly-quota';
  remaining: string;
  limit?: string;
  resetAfterRaw?: string;
  resetAt?: string;
};

export type ConversationInitTelemetry = {
  defaultModel?: string;
  capturedAt: string;
  limitsProgress: FeatureLimitProgressEntry[];
  modelLimitsCount: number;
  modelLimits: Array<{
    model?: string;
    remaining?: string;
    limit?: string;
    resetAfterRaw?: string;
  }>;
};

/* ============================================================
   2. wham/usage (Shared Pool Windows, Credits, Model Usage)
   ============================================================ */

export type SharedRateLimitWindow = {
  slot: 'primary' | 'secondary';
  limitWindowSeconds: number;
  windowKind: 'weekly' | 'five-hour' | 'other';
  usedPercent: number;
  remainingPercent: number;
  resetAt?: string;
  resetAtUnix?: number;
  resetAfterSeconds?: number;
};

export type ModelAvailabilityEntry = {
  model: string;
  available: boolean;
  availableAt: string | null;
  creditsWouldEnable: boolean | null;
};

export type WhamUsageTelemetry = {
  capturedAt: string;
  planType?: string;
  rateLimit: {
    allowed: boolean | null;
    limitReached: boolean | null;
    primaryWindow: SharedRateLimitWindow | null;
    secondaryWindow: SharedRateLimitWindow | null;
  };
  codeReviewRateLimitPresent: boolean;
  additionalRateLimitsPresent: boolean;
  rateLimitReachedType: string | null;
  modelUsage: ModelAvailabilityEntry[];
  credits: {
    balance?: string;
    hasCredits: boolean | null;
    unlimited: boolean | null;
    overageLimitReached: boolean | null;
    approxLocalMessages?: number[];
    approxCloudMessages?: number[];
  };
  resetCreditsSummary: {
    availableCount: number | null;
    applicableAvailableCount: number | null;
  };
};

/* ============================================================
   3. wham/rate-limit-reset-credits
   ============================================================ */

export type ResetCreditCardItem = {
  resetType: string;
  status: string;
  isSupportedByPlan: boolean | null;
  grantedAt: string | null;
  expiresAt: string | null;
  redeemStartedAt: string | null;
  redeemedAt: string | null;
};

export type ResetCreditsDetailTelemetry = {
  capturedAt: string;
  availableCount: number | null;
  totalEarnedCount: number | null;
  historyEnabled: boolean | null;
  credits: ResetCreditCardItem[];
};

/* ============================================================
   4. wham/usage/credit-usage-events
   ============================================================ */

export type CreditUsageEventItem = {
  usageId: string;
  date: string;
  productSurface: string;
  creditAmount: string;
};

export type CreditUsageEventsTelemetry = {
  capturedAt: string;
  events: CreditUsageEventItem[];
};

/* ============================================================
   5. files/library/storage/usage
   ============================================================ */

export type StorageFileTypeEntry = {
  fileType: string;
  usedBytes: string;
  count: number;
};

export type StorageSourceEntry = {
  source: string;
  usedBytes: string;
};

export type StorageUsageTelemetry = {
  capturedAt: string;
  planType?: string;
  limitTier?: string;
  usedBytes: string;
  allowedBytes: string;
  remainingBytes: string;
  isOverLimit: boolean;
  breakdownByFileType: StorageFileTypeEntry[];
  breakdownBySource: StorageSourceEntry[];
  /** Derived counts matching ChatGPT Storage page: image vs sum(other categories) */
  imagesCount: number;
  imagesBytes: string;
  filesCount: number;
  filesBytes: string;
};

/* ============================================================
   6. wham/analytics/daily-workspace-usage-counts
   ============================================================ */

export type WorkspaceUsageMetricsRow = {
  turns: number;
  users: number;
  threads: number;
  credits: string;
  uncachedTextInputTokens: string;
  cachedTextInputTokens: string;
  textOutputTokens: string;
  textTotalTokens: string;
};

export type WorkspaceClientDailyRow = WorkspaceUsageMetricsRow & {
  clientId: string;
};

export type WorkspaceModelDailyRow = {
  model: string;
  turns: number;
  users: number;
  threads: number;
  credits: string;
};

export type DailyWorkspaceUsageDay = {
  date: string;
  totals: WorkspaceUsageMetricsRow;
  clients: WorkspaceClientDailyRow[];
  models: WorkspaceModelDailyRow[];
};

export type DailyWorkspaceUsageWindow = {
  capturedAt: string;
  window: QueryWindowMeta;
  balanceUnit?: string;
  groupBy?: string;
  days: DailyWorkspaceUsageDay[];
  summary: {
    totalTurns: number;
    uncachedTextInputTokens: string;
    cachedTextInputTokens: string;
    textOutputTokens: string;
    textTotalTokens: string;
    /** Exact sum of cached + uncached + output compared against textTotalTokens */
    tokenPartsMatchTotal: boolean;
    /** cached / (cached + uncached) in [0, 1], null when denominator is 0 */
    inputCacheRatio: number | null;
    byClient: Array<{
      clientId: string;
      turns: number;
      textTotalTokens: string;
    }>;
    byModel: Array<{
      model: string;
      turns: number;
      credits: string;
    }>;
  };
};

/* ============================================================
   7. wham/usage/daily-token-usage-breakdown
   ============================================================ */

export type AttributionRecord = {
  threadSource: string;
  turnTrigger: string;
  model: string;
  surface: string;
  value: number;
};

export type AttributionShareEntry = {
  key: string;
  value: number;
  percent: number;
};

export type DailyUsageBreakdownWindow = {
  capturedAt: string;
  window: QueryWindowMeta;
  units?: string;
  daysCount: number;
  dates: string[];
  skydiveDays?: { date: string; value: number; share: number }[];
  attributionTotalValue: number;
  byModel: AttributionShareEntry[];
  byThreadSource: AttributionShareEntry[];
  byTurnTrigger: AttributionShareEntry[];
  bySurface: AttributionShareEntry[];
  productSurfaceTotals: Record<string, number>;
  modelRawTotals: Array<{
    model: string;
    speed?: string;
    value: number;
  }>;
};

/* ============================================================
   8 & 9. daily-plugin-usage-metrics & daily-skill-usage-metrics
   ============================================================ */

export type PluginUsageAggregate = {
  pluginId: string;
  pluginName: string;
  displayName: string;
  marketplace?: string;
  invocationCounts: number;
};

export type DailyPluginMetricsWindow = {
  capturedAt: string;
  window: QueryWindowMeta;
  dataFreshnessTs?: string;
  groupBy?: string;
  totalInvocations: number;
  plugins: PluginUsageAggregate[];
};

export type DailySkillMetricsWindow = {
  capturedAt: string;
  window: QueryWindowMeta;
  dataFreshnessTs?: string;
  groupBy?: string;
  isEmpty: boolean;
  itemsCount: number;
};

/* ============================================================
   10. wham/usage/thread_usage/query_v2
   ============================================================ */

export type ThreadUsageDataStatus = 'available' | 'partial' | 'unavailable' | 'other';

export type ThreadUsageGroupItem = {
  fiveHourLimitPercent: number | null;
  weeklyLimitPercent: number | null;
  balanceUsageCredits: string | null;
  productExperience?: string;
  model?: string;
  reasoningEffort?: string;
  speed?: string;
};

export type SanitizedThreadUsageItem = {
  /** Local non-PII short hash of thread_id for local pairing/dedup only */
  threadKey: string;
  title?: string;
  fiveHourLimitPercent: number | null;
  weeklyLimitPercent: number | null;
  balanceUsageCredits: string | null;
  dataStatus: ThreadUsageDataStatus;
  usageSource?: string;
  groups: ThreadUsageGroupItem[];
};

export type ThreadUsageQueryTelemetry = {
  capturedAt: string;
  comparisonPlan?: string;
  dataAsOf?: string;
  totalThreads: number;
  statusCounts: {
    available: number;
    partial: number;
    unavailable: number;
    other: number;
  };
  threadsWithWeeklyPercent: number;
  threads: SanitizedThreadUsageItem[];
};

/* ============================================================
   11. wham/usage/plan_limit_history
   ============================================================ */

export type PlanLimitBreakdownRow = {
  key: string;
  basisPoints: number;
  percent: number;
};

export type PlanLimitPeriodItem = {
  windowMinutes: number;
  planType?: string;
  startsAt?: string;
  endsAt?: string;
  accountingComplete: boolean | null;
  usedBasisPoints: number;
  /** Raw estimate = usedBasisPoints / 100 (preserves > 100%) */
  usedPercent: number;
  breakdowns: Array<{
    dimension: string;
    rows: PlanLimitBreakdownRow[];
  }>;
};

export type PlanLimitHistoryTelemetry = {
  capturedAt: string;
  window: QueryWindowMeta;
  dataAsOf?: string;
  coverageStart?: string;
  coverageComplete: boolean | null;
  approximate: boolean | null;
  boundaryToleranceSeconds?: number;
  periods: PlanLimitPeriodItem[];
};

/* ============================================================
   Unified Stored Telemetry Container (`usageTelemetryV1`)
   ============================================================ */

export type AccountProfileTelemetry = {
  capturedAt: string;
  email?: string;
  nickname?: string;
  avatarUrl?: string;
};

export type UsageTelemetryV1 = {
  schemaVersion: 1;
  updatedAt: string;
  accountProfile?: AccountProfileTelemetry;
  overviewPlan?: OverviewPlan;
  subscription?: SubscriptionInfo;
  topUp?: TopUpInfo;
  resetHistory?: ResetHistory;
  creditOffers?: CreditOffers;
  conversationInit?: ConversationInitTelemetry;
  imageReading?: { capturedAt: string; entry: FeatureLimitProgressEntry };
  imageError?: EndpointHttpStatusInfo;
  whamUsage?: WhamUsageTelemetry;
  resetCreditsDetail?: ResetCreditsDetailTelemetry;
  creditUsageEvents?: CreditUsageEventsTelemetry;
  storageUsage?: StorageUsageTelemetry;
  /** Keyed by windowKey (e.g. "2026-11-30..2026-12-06") */
  workspaceUsageWindows: Record<DateWindowKey, DailyWorkspaceUsageWindow>;
  usageBreakdownWindows: Record<DateWindowKey, DailyUsageBreakdownWindow>;
  pluginMetricsWindows: Record<DateWindowKey, DailyPluginMetricsWindow>;
  skillMetricsWindows: Record<DateWindowKey, DailySkillMetricsWindow>;
  threadUsage?: ThreadUsageQueryTelemetry;
  planLimitHistory?: PlanLimitHistoryTelemetry;
  lastHttpError?: EndpointHttpStatusInfo;
};

export function createEmptyTelemetry(): UsageTelemetryV1 {
  return {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    workspaceUsageWindows: {},
    usageBreakdownWindows: {},
    pluginMetricsWindows: {},
    skillMetricsWindows: {},
  };
}

export type TelemetryPatch =
  | { endpoint: 'reset-history'; data: ResetHistory }
  | { endpoint: 'credit-offers'; data: CreditOffers }
  | { endpoint: 'subscription'; data: SubscriptionInfo }
  | { endpoint: 'auto-top-up'; data: TopUpInfo }
  | { endpoint: 'overview-plan'; data: OverviewPlan }
  | { endpoint: 'account-profile'; data: AccountProfileTelemetry }
  | { endpoint: 'conversation-init'; data: ConversationInitTelemetry }
  | { endpoint: 'wham-usage'; data: WhamUsageTelemetry }
  | { endpoint: 'rate-limit-reset-credits'; data: ResetCreditsDetailTelemetry }
  | { endpoint: 'credit-usage-events'; data: CreditUsageEventsTelemetry }
  | { endpoint: 'storage-usage'; data: StorageUsageTelemetry }
  | { endpoint: 'daily-workspace-usage-counts'; data: DailyWorkspaceUsageWindow }
  | { endpoint: 'daily-token-usage-breakdown'; data: DailyUsageBreakdownWindow }
  | { endpoint: 'daily-plugin-usage-metrics'; data: DailyPluginMetricsWindow }
  | { endpoint: 'daily-skill-usage-metrics'; data: DailySkillMetricsWindow }
  | { endpoint: 'thread-usage-query-v2'; data: ThreadUsageQueryTelemetry }
  | { endpoint: 'plan-limit-history'; data: PlanLimitHistoryTelemetry };
