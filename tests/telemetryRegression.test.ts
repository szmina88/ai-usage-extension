// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it, vi } from 'vitest';
import {
  CHATGPT_ORIGIN,
  extractQueryWindowMeta,
  matchTelemetryEndpoint,
  TELEMETRY_ENDPOINT_IDS,
} from '../src/adapter/apiEndpoints';
import {
  conversationInitToQuotaMetrics,
  hashThreadIdToKey,
  parseConversationInitTelemetry,
  parseCreditUsageEventsTelemetry,
  parseDailyPluginMetricsWindow,
  parseDailySkillMetricsWindow,
  parseDailyUsageBreakdownWindow,
  parseDailyWorkspaceUsageWindow,
  parsePlanLimitHistoryTelemetry,
  parseResetCreditsDetailTelemetry,
  parseStorageUsageTelemetry,
  parseTelemetryResponse,
  parseThreadUsageQueryTelemetry,
  parseWhamUsageTelemetry,
  whamUsageToQuotaMetrics,
  workspaceWindowToTokenMetric,
} from '../src/adapter/telemetryParsers';
import {
  SnapshotManager,
  type SenderLike,
  type SnapshotStorageAdapter,
} from '../src/background/snapshotManager';
import { formatResetTime } from '../src/shared/format';
import type { UsageTelemetryV1 } from '../src/shared/telemetryTypes';
import type {
  UsageChannelSnapshotsV1,
  UsageReadMetaV1,
  UsageSnapshotV1,
} from '../src/shared/types';

const RUNTIME_ID = 'abcdefghijklmnopqrstuvwxyzabcdef';
const ACCOUNT_HASH = 'acct-hash-manual-regression';
const CAPTURED_AT_DEC4 = '2026-12-04T15:30:00.000Z';
const CAPTURED_AT_DEC7 = '2026-12-07T07:26:46.375Z';

const CHATGPT_SENDER: SenderLike = {
  id: RUNTIME_ID,
  tab: { id: 101 } as chrome.tabs.Tab,
  url: 'https://chatgpt.com/settings/usage?tab=analytics',
  origin: 'https://chatgpt.com',
};

const EXTENSION_SENDER: SenderLike = {
  id: RUNTIME_ID,
  url: `chrome-extension://${RUNTIME_ID}/popup.html`,
  origin: `chrome-extension://${RUNTIME_ID}`,
};

function createFullMemoryStorage() {
  let snapshot: UsageSnapshotV1 | null = null;
  let readMeta: UsageReadMetaV1 | null = null;
  let channels: UsageChannelSnapshotsV1 = {};
  let telemetry: UsageTelemetryV1 | null = null;

  const setSnapshot = vi.fn(async (next: UsageSnapshotV1 | null) => {
    snapshot = next;
  });
  const setReadMeta = vi.fn(async (next: UsageReadMetaV1) => {
    readMeta = next;
  });
  const setChannels = vi.fn(async (next: UsageChannelSnapshotsV1 | null) => {
    channels = next ?? {};
  });
  const setTelemetry = vi.fn(async (next: UsageTelemetryV1 | null) => {
    telemetry = next;
  });
  const clearLocalQuotaData = vi.fn(async () => {
    snapshot = null;
    channels = {};
    telemetry = null;
    readMeta = {
      state: 'waiting-for-usage',
      updatedAt: new Date().toISOString(),
    };
  });

  const adapter: SnapshotStorageAdapter = {
    getSnapshot: async () => snapshot,
    setSnapshot,
    getReadMeta: async () => readMeta,
    setReadMeta,
    clearLocalQuotaData,
    getChannels: async () => channels,
    setChannels,
    getTelemetry: async () => telemetry,
    setTelemetry,
  };

  return {
    adapter,
    getState: () => ({ snapshot, readMeta, channels, telemetry }),
    spies: { setSnapshot, setReadMeta, setChannels, setTelemetry, clearLocalQuotaData },
  };
}

describe('1. matchTelemetryEndpoint — all 11 routes, HTTP methods, origin & query window parsing', () => {
  it('matches all 11 verified same-origin endpoints from the handoff manual', () => {
    const cases: Array<{
      url: string;
      method: 'GET' | 'POST';
      expectedEndpoint: (typeof TELEMETRY_ENDPOINT_IDS)[number];
      expectedWindowKey: string;
      expectedDays?: number;
      expectedGroupBy?: string;
    }> = [
      {
        url: 'https://chatgpt.com/backend-api/wham/rate-limit-reset-credits/history',
        method: 'GET', expectedEndpoint: 'reset-history', expectedWindowKey: 'default',
      },
      {
        url: 'https://chatgpt.com/backend-api/subscriptions/credits/discount-offer',
        method: 'GET', expectedEndpoint: 'credit-offers', expectedWindowKey: 'default',
      },
      {
        url: 'https://chatgpt.com/backend-api/subscriptions?account_id=test',
        method: 'GET', expectedEndpoint: 'subscription', expectedWindowKey: 'default',
      },
      {
        url: 'https://chatgpt.com/backend-api/subscriptions/auto_top_up/settings',
        method: 'GET', expectedEndpoint: 'auto-top-up', expectedWindowKey: 'default',
      },
      {
        url: 'https://chatgpt.com/backend-api/conversation/init',
        method: 'POST',
        expectedEndpoint: 'conversation-init',
        expectedWindowKey: 'default',
      },
      {
        url: 'https://chatgpt.com/backend-api/wham/usage',
        method: 'GET',
        expectedEndpoint: 'wham-usage',
        expectedWindowKey: 'default',
      },
      {
        url: 'https://chatgpt.com/backend-api/wham/rate-limit-reset-credits',
        method: 'GET',
        expectedEndpoint: 'rate-limit-reset-credits',
        expectedWindowKey: 'default',
      },
      {
        url: 'https://chatgpt.com/backend-api/wham/usage/credit-usage-events',
        method: 'GET',
        expectedEndpoint: 'credit-usage-events',
        expectedWindowKey: 'default',
      },
      {
        url: 'https://chatgpt.com/backend-api/wham/usage/plan_limit_history?days=7',
        method: 'GET',
        expectedEndpoint: 'plan-limit-history',
        expectedWindowKey: 'days:7',
        expectedDays: 7,
      },
      {
        url: 'https://chatgpt.com/backend-api/wham/usage/daily-token-usage-breakdown?start_date=2026-11-30&end_date=2026-12-06&group_by=day',
        method: 'GET',
        expectedEndpoint: 'daily-token-usage-breakdown',
        expectedWindowKey: '2026-11-30..2026-12-06',
        expectedDays: 7,
        expectedGroupBy: 'day',
      },
      {
        url: 'https://chatgpt.com/backend-api/wham/analytics/daily-workspace-usage-counts?start_date=2026-11-08&end_date=2026-12-07&group_by=day',
        method: 'GET',
        expectedEndpoint: 'daily-workspace-usage-counts',
        expectedWindowKey: '2026-11-08..2026-12-07',
        expectedDays: 30,
        expectedGroupBy: 'day',
      },
      {
        url: 'https://chatgpt.com/backend-api/wham/analytics/daily-plugin-usage-metrics',
        method: 'GET',
        expectedEndpoint: 'daily-plugin-usage-metrics',
        expectedWindowKey: 'default',
      },
      {
        url: 'https://chatgpt.com/backend-api/wham/analytics/daily-skill-usage-metrics',
        method: 'GET',
        expectedEndpoint: 'daily-skill-usage-metrics',
        expectedWindowKey: 'default',
      },
      {
        url: 'https://chatgpt.com/backend-api/wham/usage/thread_usage/query_v2',
        method: 'POST',
        expectedEndpoint: 'thread-usage-query-v2',
        expectedWindowKey: 'default',
      },
      {
        url: 'https://chatgpt.com/backend-api/files/library/storage/usage',
        method: 'GET',
        expectedEndpoint: 'storage-usage',
        expectedWindowKey: 'default',
      },
    ];

    expect(new Set(cases.map((c) => c.expectedEndpoint))).toEqual(new Set(TELEMETRY_ENDPOINT_IDS));

    for (const c of cases) {
      const matched = matchTelemetryEndpoint(c.url, c.method);
      expect(matched).not.toBeNull();
      expect(matched?.endpoint).toBe(c.expectedEndpoint);
      expect(matched?.window.windowKey).toBe(c.expectedWindowKey);
      expect(matched?.window.days).toBe(c.expectedDays);
      expect(matched?.window.groupBy).toBe(c.expectedGroupBy);
    }
  });

  it('computes inclusive calendar day counts for 7d and 30d date ranges', () => {
    const win7 = extractQueryWindowMeta(
      new URL(
        `${CHATGPT_ORIGIN}/backend-api/wham/usage/daily-token-usage-breakdown?start_date=2026-11-30&end_date=2026-12-06&group_by=day`,
      ),
    );
    expect(win7).toEqual({
      windowKey: '2026-11-30..2026-12-06',
      startDate: '2026-11-30',
      endDate: '2026-12-06',
      days: 7,
      groupBy: 'day',
    });

    const win30 = extractQueryWindowMeta(
      new URL(
        `${CHATGPT_ORIGIN}/backend-api/wham/analytics/daily-workspace-usage-counts?start_date=2026-11-08&end_date=2026-12-07&group_by=day`,
      ),
    );
    expect(win30).toEqual({
      windowKey: '2026-11-08..2026-12-07',
      startDate: '2026-11-08',
      endDate: '2026-12-07',
      days: 30,
      groupBy: 'day',
    });
  });

  it('rejects non-chatgpt.com origins, wrong HTTP methods, and unmatched wham/usage subpaths', () => {
    // Non-chatgpt.com or non-HTTPS origins
    expect(
      matchTelemetryEndpoint('http://chatgpt.com/backend-api/wham/usage', 'GET'),
    ).toBeNull();
    expect(
      matchTelemetryEndpoint('https://evil.com/backend-api/wham/usage', 'GET'),
    ).toBeNull();
    expect(
      matchTelemetryEndpoint('https://api.chatgpt.com/backend-api/wham/usage', 'GET'),
    ).toBeNull();
    expect(
      matchTelemetryEndpoint(
        'https://evil.com/backend-api/wham/usage',
        'GET',
        'https://evil.com',
      ),
    ).toBeNull();

    // Wrong HTTP methods
    expect(
      matchTelemetryEndpoint('https://chatgpt.com/backend-api/conversation/init', 'GET'),
    ).toBeNull();
    expect(
      matchTelemetryEndpoint('https://chatgpt.com/backend-api/wham/usage', 'POST'),
    ).toBeNull();
    expect(
      matchTelemetryEndpoint('https://chatgpt.com/backend-api/wham/usage/thread_usage/query_v2', 'GET'),
    ).toBeNull();
    expect(
      matchTelemetryEndpoint('https://chatgpt.com/backend-api/files/library/storage/usage', 'POST'),
    ).toBeNull();

    // wham/usage does NOT match subpaths
    const creditEvents = matchTelemetryEndpoint(
      'https://chatgpt.com/backend-api/wham/usage/credit-usage-events',
      'GET',
    );
    expect(creditEvents?.endpoint).toBe('credit-usage-events');
    expect(creditEvents?.endpoint).not.toBe('wham-usage');

    expect(
      matchTelemetryEndpoint('https://chatgpt.com/backend-api/wham/usage/chatpass/apps', 'GET'),
    ).toBeNull();
  });
});

describe('2. Batch 1 · 功能额度 (conversation/init)', () => {
  const sampleConversationInit = {
    limits_progress: [
      {
        feature_name: 'deep_research',
        remaining: 250,
        reset_after: '2027-01-06T07:26:46.375272+00:00',
      },
      {
        feature_name: 'image_gen',
        remaining: 1000,
        reset_after: '2026-12-08T07:26:46.375295+00:00',
      },
      {
        feature_name: 'future_canvas_experimental',
        remaining: 42,
        limit: 50,
        reset_after: '2026-12-15T12:00:00+00:00',
      },
    ],
    model_limits: [],
  };

  it('parses deep_research, image_gen, empty model_limits, and preserves unknown feature enums', () => {
    const parsed = parseConversationInitTelemetry(sampleConversationInit, CAPTURED_AT_DEC7);
    expect(parsed).not.toBeNull();
    expect(parsed!.modelLimitsCount).toBe(0);
    expect(parsed!.modelLimits).toEqual([]);
    expect(parsed!.limitsProgress).toHaveLength(3);

    expect(parsed!.limitsProgress[0]).toMatchObject({
      featureName: 'deep_research',
      recognizedId: 'deep-research',
      remaining: '250',
      resetAfterRaw: '2027-01-06T07:26:46.375272+00:00',
    });
    expect(parsed!.limitsProgress[1]).toMatchObject({
      featureName: 'image_gen',
      recognizedId: 'image-generation',
      remaining: '1000',
      resetAfterRaw: '2026-12-08T07:26:46.375295+00:00',
    });
    expect(parsed!.limitsProgress[2]).toEqual({
      featureName: 'future_canvas_experimental',
      remaining: '42',
      limit: '50',
      resetAfterRaw: '2026-12-15T12:00:00+00:00',
      resetAt: '2026-12-15T12:00:00.000Z',
    });
    expect(parsed!.limitsProgress[2]?.recognizedId).toBeUndefined();
  });

  it('bridges to UsageMetric[] and renders Beijing reset timestamps accurately', () => {
    const parsed = parseConversationInitTelemetry(sampleConversationInit, CAPTURED_AT_DEC7)!;
    const metrics = conversationInitToQuotaMetrics(parsed);

    expect(metrics).toHaveLength(2);
    const deepResearch = metrics.find((m) => m.id === 'deep-research')!;
    const imageGen = metrics.find((m) => m.id === 'image-generation')!;

    expect(deepResearch).toMatchObject({
      id: 'deep-research',
      label: '深度研究',
      period: 'monthly',
      unit: 'count',
      remaining: '250',
    });
    expect(imageGen).toMatchObject({
      id: 'image-generation',
      label: '图像生成',
      period: 'other',
      unit: 'count',
      remaining: '1000',
    });

    const deepReset = formatResetTime(deepResearch);
    expect(deepReset.isBeijingTime).toBe(true);
    expect(deepReset.display).toBe('2027 年 1 月 6 日 15:26（北京时间）');

    const imgReset = formatResetTime(imageGen);
    expect(imgReset.isBeijingTime).toBe(true);
    expect(imgReset.display).toBe('2026 年 12 月 8 日 15:26（北京时间）');
  });
});

describe('3. Batch 1 · 共享周额度、积分与重置卡 (wham/usage, rate-limit-reset-credits, credit-usage-events)', () => {
  const sampleWhamUsage = {
    plan_type: 'pro',
    rate_limit: {
      allowed: true,
      limit_reached: false,
      primary_window: {
        used_percent: 52,
        limit_window_seconds: 604800,
        reset_after_seconds: 259205,
        reset_at: 1796887615,
      },
      secondary_window: null,
    },
    model_usage: {
      'gpt-6-astra': {
        available: true,
        available_at: null,
        credits_would_enable: false,
      },
    },
    credits: {
      balance: '0',
      has_credits: false,
      unlimited: false,
      overage_limit_reached: false,
      approx_local_messages: [12, 24],
      approx_cloud_messages: [4],
    },
    rate_limit_reset_credits: {
      available_count: 2,
      applicable_available_count: 0,
    },
    code_review_rate_limit: null,
    additional_rate_limits: null,
    rate_limit_reached_type: null,
  };

  it('parses wham/usage weekly quota, real-zero credits, reset credits summary & model availability', () => {
    const parsed = parseWhamUsageTelemetry(sampleWhamUsage, CAPTURED_AT_DEC7);
    expect(parsed).not.toBeNull();
    expect(parsed!.planType).toBe('pro');

    const primary = parsed!.rateLimit.primaryWindow!;
    expect(primary.slot).toBe('primary');
    expect(primary.limitWindowSeconds).toBe(604800);
    expect(primary.windowKind).toBe('weekly');
    expect(primary.usedPercent).toBe(52);
    expect(primary.remainingPercent).toBe(48);
    expect(primary.resetAtUnix).toBe(1796887615);
    expect(primary.resetAt).toBe('2026-12-10T07:26:55.000Z');
    expect(parsed!.rateLimit.secondaryWindow).toBeNull();

    expect(parsed!.credits.balance).toBe('0');
    expect(parsed!.credits.hasCredits).toBe(false);
    expect(parsed!.resetCreditsSummary).toEqual({
      availableCount: 2,
      applicableAvailableCount: 0,
    });
    expect(parsed!.codeReviewRateLimitPresent).toBe(false);
    expect(parsed!.additionalRateLimitsPresent).toBe(false);
    expect(parsed!.rateLimitReachedType).toBeNull();
    expect(parsed!.modelUsage).toEqual([
      {
        model: 'gpt-6-astra',
        available: true,
        availableAt: null,
        creditsWouldEnable: false,
      },
    ]);

    const metrics = whamUsageToQuotaMetrics(parsed!);
    expect(metrics).toEqual([
      {
        id: 'weekly-quota',
        label: '周额度',
        period: 'weekly',
        unit: 'percent',
        used: '52',
        limit: '100',
        remaining: '48',
        resetAt: '2026-12-10T07:26:55.000Z',
      },
    ]);

    const resetFormatted = formatResetTime(metrics[0]!);
    expect(resetFormatted.isBeijingTime).toBe(true);
    expect(resetFormatted.display).toBe('2026 年 12 月 10 日 15:26（北京时间）');
  });

  it('parses rate-limit-reset-credits with null dates and codex_rate_limits status', () => {
    const rawResetCredits = {
      available_count: 2,
      total_earned_count: 2,
      history_enabled: true,
      credits: [
        {
          reset_type: 'codex_rate_limits',
          status: 'available',
          is_supported_by_plan: true,
          granted_at: null,
          expires_at: null,
          redeem_started_at: null,
          redeemed_at: null,
        },
        {
          reset_type: 'codex_rate_limits',
          status: 'available',
          is_supported_by_plan: true,
          granted_at: null,
          expires_at: null,
          redeem_started_at: null,
          redeemed_at: null,
        },
      ],
    };

    const parsed = parseResetCreditsDetailTelemetry(rawResetCredits, CAPTURED_AT_DEC7);
    expect(parsed).toEqual({
      capturedAt: CAPTURED_AT_DEC7,
      availableCount: 2,
      totalEarnedCount: 2,
      historyEnabled: true,
      credits: [
        {
          resetType: 'codex_rate_limits',
          status: 'available',
          isSupportedByPlan: true,
          grantedAt: null,
          expiresAt: null,
          redeemStartedAt: null,
          redeemedAt: null,
        },
        {
          resetType: 'codex_rate_limits',
          status: 'available',
          isSupportedByPlan: true,
          grantedAt: null,
          expiresAt: null,
          redeemStartedAt: null,
          redeemedAt: null,
        },
      ],
    });
  });

  it('deduplicates credit-usage-events by usage_id', () => {
    const rawEvents = {
      data: [
        {
          usage_id: 'evt-001',
          date: '2026-12-06',
          product_surface: 'work_web',
          credit_amount: '12.5',
        },
        {
          usage_id: 'evt-001',
          date: '2026-12-06',
          product_surface: 'work_web',
          credit_amount: '99.9',
        },
        {
          usage_id: 'evt-002',
          date: '2026-12-05',
          product_surface: 'desktop_app',
          credit_amount: '0',
        },
      ],
    };

    const parsed = parseCreditUsageEventsTelemetry(rawEvents, CAPTURED_AT_DEC7);
    expect(parsed).toEqual({
      capturedAt: CAPTURED_AT_DEC7,
      events: [
        {
          usageId: 'evt-001',
          date: '2026-12-06',
          productSurface: 'work_web',
          creditAmount: '12.5',
        },
        {
          usageId: 'evt-002',
          date: '2026-12-05',
          productSurface: 'desktop_app',
          creditAmount: '0',
        },
      ],
    });
  });
});

describe('4. Batch 1 · 存储用量 (files/library/storage/usage)', () => {
  it('parses Dec 7 storage usage sample: 4474 images, 447 files, 6.67 GB / 100 GB', () => {
    const rawStorage = {
      plan_type: 'pro',
      limit_tier: '100gb',
      used_bytes: 7162850700,
      allowed_bytes: 107374182400,
      remaining_bytes: 100211331700,
      is_over_limit: false,
      breakdown_by_file_type: [
        { file_type: 'image', used_bytes: 5000000000, count: 4474 },
        { file_type: 'other', used_bytes: 1000000000, count: 163 },
        { file_type: 'pdf', used_bytes: 600000000, count: 136 },
        { file_type: 'video', used_bytes: 400000000, count: 1 },
        { file_type: 'text', used_bytes: 162850700, count: 147 },
      ],
      breakdown_by_source: [
        { source: 'generated', used_bytes: 4800000000 },
        { source: 'uploaded', used_bytes: 2362850700 },
      ],
    };

    const parsed = parseStorageUsageTelemetry(rawStorage, CAPTURED_AT_DEC7);
    expect(parsed).not.toBeNull();
    expect(parsed!.usedBytes).toBe('7162850700');
    expect(parsed!.allowedBytes).toBe('107374182400');
    expect(parsed!.remainingBytes).toBe('100211331700');
    expect(parsed!.isOverLimit).toBe(false);
    expect(parsed!.imagesCount).toBe(4474);
    expect(parsed!.filesCount).toBe(447); // 163 + 136 + 1 + 147
    expect(parsed!.imagesBytes).toBe('5000000000');
    expect(parsed!.filesBytes).toBe('2162850700');
    expect(parsed!.breakdownBySource).toEqual([
      { source: 'generated', usedBytes: '4800000000' },
      { source: 'uploaded', usedBytes: '2362850700' },
    ]);

    const usedGb = Number(parsed!.usedBytes) / 2 ** 30;
    const allowedGb = Number(parsed!.allowedBytes) / 2 ** 30;
    expect(usedGb).toBeCloseTo(6.67, 2);
    expect(allowedGb).toBe(100);
  });
});

describe('5. Batch 2 · 消息与文本 Token (daily-workspace-usage-counts)', () => {
  const window7d = {
    windowKey: '2026-11-28..2026-12-04',
    startDate: '2026-11-28',
    endDate: '2026-12-04',
    days: 7,
    groupBy: 'day',
  };

  const window30d = {
    windowKey: '2026-11-05..2026-12-04',
    startDate: '2026-11-05',
    endDate: '2026-12-04',
    days: 30,
    groupBy: 'day',
  };

  const sample7dJson = {
    balance_unit: 'credits',
    group_by: 'day',
    data: [
      {
        date: '2026-12-03',
        totals: {
          turns: 1093,
          users: 1,
          threads: 40,
          credits: '0',
          uncached_text_input_tokens: 45000000,
          cached_text_input_tokens: 950000000,
          text_output_tokens: 5000000,
          text_total_tokens: 1000000000,
        },
        clients: [
          {
            client_id: 'CODEX_DESKTOP_APP',
            turns: 1093,
            users: 1,
            threads: 40,
            credits: '0',
            uncached_text_input_tokens: 45000000,
            cached_text_input_tokens: 950000000,
            text_output_tokens: 5000000,
            text_total_tokens: 1000000000,
          },
        ],
        models: [{ model: 'gpt-6-astra', turns: 215, users: 1, threads: 12, credits: '0' }],
      },
      {
        date: '2026-12-04',
        totals: {
          turns: 1200,
          users: 1,
          threads: 44,
          credits: '0',
          uncached_text_input_tokens: 55000000,
          cached_text_input_tokens: 1050000000,
          text_output_tokens: 6000000,
          text_total_tokens: 1111000000,
        },
        clients: [
          {
            client_id: 'CODEX_WORK_WEB',
            turns: 1200,
            users: 1,
            threads: 44,
            credits: '0',
            uncached_text_input_tokens: 55000000,
            cached_text_input_tokens: 1050000000,
            text_output_tokens: 6000000,
            text_total_tokens: 1111000000,
          },
        ],
        models: [{ model: 'gpt-6-astra', turns: 100, users: 1, threads: 5, credits: '0' }],
      },
    ],
  };

  const sample30dJson = {
    balance_unit: 'credits',
    group_by: 'day',
    data: [
      {
        date: '2026-11-20',
        totals: {
          turns: 4324,
          users: 1,
          threads: 150,
          credits: '0',
          uncached_text_input_tokens: 169835004,
          cached_text_input_tokens: 5857227520,
          text_output_tokens: 17346670,
          text_total_tokens: 6044409194,
        },
        clients: [
          {
            client_id: 'CODEX_WORK_DESKTOP',
            turns: 4324,
            users: 1,
            threads: 150,
            credits: '0',
            uncached_text_input_tokens: 169835004,
            cached_text_input_tokens: 5857227520,
            text_output_tokens: 17346670,
            text_total_tokens: 6044409194,
          },
        ],
        models: [{ model: 'gpt-6-astra', turns: 400, users: 1, threads: 20, credits: '0' }],
      },
      ...sample7dJson.data,
    ],
  };

  it('verifies Dec 4 7d/30d turns, BigInt token sums, cache ratio, gpt-6-astra turns, and bridge metrics', () => {
    const parsed7d = parseDailyWorkspaceUsageWindow(sample7dJson, window7d, CAPTURED_AT_DEC4)!;
    expect(parsed7d.summary.totalTurns).toBe(2293);
    expect(parsed7d.summary.tokenPartsMatchTotal).toBe(true);

    const parsed30d = parseDailyWorkspaceUsageWindow(sample30dJson, window30d, CAPTURED_AT_DEC4)!;
    expect(parsed30d.summary.totalTurns).toBe(6617);
    expect(parsed30d.summary.cachedTextInputTokens).toBe('7857227520');
    expect(parsed30d.summary.uncachedTextInputTokens).toBe('269835004');
    expect(parsed30d.summary.textOutputTokens).toBe('28346670');
    expect(parsed30d.summary.textTotalTokens).toBe('8155409194');
    expect(parsed30d.summary.tokenPartsMatchTotal).toBe(true);
    expect(parsed30d.summary.inputCacheRatio).toBeCloseTo(0.9668, 4);

    const astraModel = parsed30d.summary.byModel.find((m) => m.model === 'gpt-6-astra');
    expect(astraModel?.turns).toBe(715);

    expect(parsed30d.summary.byClient.map((c) => c.clientId)).toEqual([
      'CODEX_WORK_DESKTOP',
      'CODEX_WORK_WEB',
      'CODEX_DESKTOP_APP',
    ]);

    const weeklyMetric = workspaceWindowToTokenMetric(parsed7d);
    expect(weeklyMetric).toEqual({
      id: 'token-usage',
      label: '近 7 天', periodLabel: 'rolling:7',
      period: 'weekly',
      unit: 'tokens',
      used: '2111000000',
    });

    const monthlyMetric = workspaceWindowToTokenMetric(parsed30d);
    expect(monthlyMetric).toEqual({
      id: 'token-usage',
      label: '近 30 天', periodLabel: 'rolling:30',
      period: 'monthly',
      unit: 'tokens',
      used: '8155409194',
    });
  });
});

describe('6. Batch 2 · 套餐用量归因 (daily-token-usage-breakdown)', () => {
  it('computes shares strictly from attribution[] numerator/denominator separate from models[] and product_surface_usage_values', () => {
    const window30d = {
      windowKey: '2026-11-05..2026-12-04',
      startDate: '2026-11-05',
      endDate: '2026-12-04',
      days: 30,
      groupBy: 'day',
    };

    const rawBreakdown = {
      units: 'percent',
      data: [
        {
          date: '2026-12-03',
          attribution: [
            {
              thread_source: 'agent_created_thread',
              turn_trigger: 'app_tool_create_thread',
              model: 'gpt-6-astra',
              surface: 'work_web',
              value: 378,
            },
            {
              thread_source: 'subagent',
              turn_trigger: 'app_tool_send_message',
              model: 'gpt-6-astra',
              surface: 'work_desktop',
              value: 121,
            },
          ],
          // Intentionally different coverage/totals than attribution[]
          product_surface_usage_values: {
            desktop_app: 25,
            work_web: 40,
            work_desktop: 15,
          },
          models: [
            { model: 'gpt-6-astra', speed: 'standard', credits: 72.5 },
          ],
        },
        {
          date: '2026-12-04',
          attribution: [
            {
              thread_source: 'user',
              turn_trigger: 'composer',
              model: 'gpt-6-astra',
              surface: 'desktop_app',
              value: 299,
            },
            {
              thread_source: 'memory_consolidation',
              turn_trigger: 'composer',
              model: 'o3-pro',
              surface: 'desktop_app',
              value: 202,
            },
          ],
          product_surface_usage_values: {
            desktop_app: 30,
            work_web: 10,
          },
          models: [
            { model: 'o3-pro', speed: 'standard', credits: 17.5 },
          ],
        },
      ],
    };

    const parsed = parseDailyUsageBreakdownWindow(rawBreakdown, window30d, CAPTURED_AT_DEC4)!;
    expect(parsed.units).toBe('percent');
    expect(parsed.daysCount).toBe(2);
    expect(parsed.attributionTotalValue).toBe(1000);

    const astraShare = parsed.byModel.find((m) => m.key === 'gpt-6-astra')!;
    expect(astraShare.value).toBe(798);
    expect(astraShare.percent).toBeCloseTo(79.8, 5);

    const agentCreatedShare = parsed.byThreadSource.find(
      (s) => s.key === 'agent_created_thread',
    )!;
    expect(agentCreatedShare.value).toBe(378);
    expect(agentCreatedShare.percent).toBeCloseTo(37.8, 5);

    const subagentShare = parsed.byThreadSource.find((s) => s.key === 'subagent')!;
    expect(subagentShare.value).toBe(121);
    expect(subagentShare.percent).toBeCloseTo(12.1, 5);

    // productSurfaceTotals & modelRawTotals remain separate from attributionTotalValue (1000)
    expect(parsed.productSurfaceTotals).toEqual({
      desktop_app: 55,
      work_web: 50,
      work_desktop: 15,
    });
    expect(parsed.modelRawTotals).toEqual([
      { model: 'gpt-6-astra', speed: 'standard', value: 72.5 },
      { model: 'o3-pro', speed: 'standard', value: 17.5 },
    ]);
  });
});

describe('7. Batch 2 · 插件与技能活动 (daily-plugin-usage-metrics & daily-skill-usage-metrics)', () => {
  const window30d = {
    windowKey: '2026-11-05..2026-12-04',
    startDate: '2026-11-05',
    endDate: '2026-12-04',
    days: 30,
    groupBy: 'day',
  };

  it('aggregates plugin invocations across days by plugin_id totaling 11,474', () => {
    const rawPlugins = {
      data_freshness_ts: '2026-12-04T15:00:00Z',
      group_by: 'day',
      data: [
        {
          date: '2026-12-02',
          plugin_usage_overviews: [
            {
              plugin_id: 'plugin_filesystem',
              plugin_name: 'filesystem',
              display_name: 'Filesystem',
              marketplace: 'official',
              invocation_counts: 4500,
            },
            {
              plugin_id: 'plugin_browser',
              plugin_name: 'browser',
              display_name: 'Browser',
              invocation_counts: 1200,
            },
          ],
        },
        {
          date: '2026-12-04',
          plugin_usage_overviews: [
            {
              plugin_id: 'plugin_filesystem',
              plugin_name: 'filesystem',
              display_name: 'Filesystem',
              invocation_counts: 3500,
            },
            {
              plugin_id: 'plugin_browser',
              plugin_name: 'browser',
              display_name: 'Browser',
              marketplace: 'official',
              invocation_counts: 2274,
            },
          ],
        },
      ],
    };

    const parsed = parseDailyPluginMetricsWindow(rawPlugins, window30d, CAPTURED_AT_DEC4)!;
    expect(parsed.totalInvocations).toBe(11474);
    expect(parsed.plugins).toEqual([
      {
        pluginId: 'plugin_filesystem',
        pluginName: 'filesystem',
        displayName: 'Filesystem',
        marketplace: 'official',
        invocationCounts: 8000,
      },
      {
        pluginId: 'plugin_browser',
        pluginName: 'browser',
        displayName: 'Browser',
        marketplace: 'official',
        invocationCounts: 3474,
      },
    ]);
  });

  it('treats empty skills data[] as isEmpty: true and itemsCount: 0', () => {
    const rawSkills = {
      data_freshness_ts: '2026-12-04T15:00:00Z',
      group_by: 'day',
      data: [],
    };

    const parsed = parseDailySkillMetricsWindow(rawSkills, window30d, CAPTURED_AT_DEC4)!;
    expect(parsed).toEqual({
      capturedAt: CAPTURED_AT_DEC4,
      window: window30d,
      dataFreshnessTs: '2026-12-04T15:00:00Z',
      groupBy: 'day',
      isEmpty: true,
      itemsCount: 0,
    });
  });
});

describe('8. Batch 2 · 单会话用量 (thread_usage/query_v2) & 历史额度周期 (plan_limit_history?days=7)', () => {
  it('parses 35 threads (23 unavailable, 1 partial, 11 available, 12 weekly_limit_percent), hashes thread_id, and distinguishes "0" vs null credits', () => {
    const rawThreads = [
      // 11 available threads (all with weekly_limit_percent)
      ...Array.from({ length: 11 }, (_, idx) => ({
        thread_id: `raw-pii-thread-avail-${idx}`,
        five_hour_limit_percent: null,
        weekly_limit_percent: 2.5 + idx * 0.5,
        balance_usage_credits: idx === 0 ? '0' : idx === 1 ? '4.25' : null,
        data_status: 'available',
        usage_source: 'wham',
        groups: [
          {
            five_hour_limit_percent: null,
            weekly_limit_percent: 2.5 + idx * 0.5,
            balance_usage_credits: idx === 0 ? '0' : null,
            product_experience: 'codex',
            model: 'gpt-6-astra',
            reasoning_effort: 'high',
            speed: 'standard',
          },
        ],
      })),
      // 1 partial thread (with weekly_limit_percent -> total 12 with weekly_limit_percent)
      {
        thread_id: 'raw-pii-thread-partial-0',
        five_hour_limit_percent: null,
        weekly_limit_percent: 1.2,
        balance_usage_credits: '0',
        data_status: 'partial',
        usage_source: 'wham',
        groups: [],
      },
      // 23 unavailable threads (weekly_limit_percent: null)
      ...Array.from({ length: 23 }, (_, idx) => ({
        thread_id: `raw-pii-thread-unavail-${idx}`,
        five_hour_limit_percent: null,
        weekly_limit_percent: null,
        balance_usage_credits: null,
        data_status: 'unavailable',
        groups: [],
      })),
    ];

    const parsed = parseThreadUsageQueryTelemetry(
      {
        comparison_plan: 'pro',
        data_as_of: '2026-12-04T15:00:00Z',
        threads: rawThreads,
      },
      CAPTURED_AT_DEC4,
    )!;

    expect(parsed.totalThreads).toBe(35);
    expect(parsed.statusCounts).toEqual({
      available: 11,
      partial: 1,
      unavailable: 23,
      other: 0,
    });
    expect(parsed.threadsWithWeeklyPercent).toBe(12);

    // Ensure raw thread_id is never persisted
    const serialized = JSON.stringify(parsed);
    expect(serialized).not.toContain('raw-pii-thread-');
    expect(parsed.threads[0]!.threadKey).toBe(hashThreadIdToKey('raw-pii-thread-avail-0'));
    expect(parsed.threads[0]!.threadKey).toMatch(/^[0-9a-f]{16}$/);

    // Real zero vs null credits preserved
    expect(parsed.threads[0]!.balanceUsageCredits).toBe('0');
    expect(parsed.threads[0]!.groups[0]!.balanceUsageCredits).toBe('0');
    expect(parsed.threads[1]!.balanceUsageCredits).toBe('4.25');
    expect(parsed.threads[1]!.groups[0]!.balanceUsageCredits).toBeNull();
    expect(parsed.threads[2]!.balanceUsageCredits).toBeNull();
  });

  it('preserves incomplete coverage and raw >100% used_basis_points (10350 -> 103.5%) without clamping', () => {
    const windowDays7 = { windowKey: 'days:7', days: 7 };
    const rawHistory = {
      data_as_of: '2026-12-04T15:00:00Z',
      coverage_start: '2026-11-27T00:00:00Z',
      coverage_complete: false,
      approximate: true,
      boundary_tolerance_seconds: 300,
      periods: [
        {
          window_minutes: 10080,
          plan_type: 'pro',
          starts_at: '2026-11-27T07:26:55Z',
          ends_at: '2026-12-04T07:26:55Z',
          accounting_complete: false,
          used_basis_points: 10350,
          breakdowns: [
            {
              dimension: 'thread_source',
              rows: [
                { key: 'user', basis_points: 5200 },
                { key: 'agent_created_thread', basis_points: 3900 },
                { key: 'subagent', basis_points: 1250 },
              ],
            },
            {
              dimension: 'model',
              rows: [{ key: 'gpt-6-astra', basis_points: 8260 }],
            },
          ],
        },
      ],
    };

    const parsed = parsePlanLimitHistoryTelemetry(rawHistory, windowDays7, CAPTURED_AT_DEC4)!;
    expect(parsed.coverageComplete).toBe(false);
    expect(parsed.approximate).toBe(true);
    expect(parsed.boundaryToleranceSeconds).toBe(300);
    expect(parsed.periods).toHaveLength(1);
    expect(parsed.periods[0]!.accountingComplete).toBe(false);
    expect(parsed.periods[0]!.usedBasisPoints).toBe(10350);
    expect(parsed.periods[0]!.usedPercent).toBe(103.5);
    expect(parsed.periods[0]!.breakdowns[1]!.rows[0]).toEqual({
      key: 'gpt-6-astra',
      basisPoints: 8260,
      percent: 82.6,
    });
  });
});

describe('9. SnapshotManager full telemetry integration', () => {
  it('persists all 11 telemetry patches, merges 4 snapshot channels, deduplicates credit events, preserves cache on 403/429, and wipes on signed-out / USAGE_CLEAR_DATA', async () => {
    const { adapter, getState } = createFullMemoryStorage();
    const manager = new SnapshotManager({ storage: adapter, runtimeId: RUNTIME_ID });

    // Build patches via parseTelemetryResponse across all 11 endpoints
    const initPatch = parseTelemetryResponse(
      'conversation-init',
      {
        limits_progress: [
          {
            feature_name: 'deep_research',
            remaining: 250,
            reset_after: '2027-01-06T07:26:46.375272+00:00',
          },
          {
            feature_name: 'image_gen',
            remaining: 1000,
            reset_after: '2026-12-08T07:26:46.375295+00:00',
          },
        ],
        model_limits: [],
      },
      { windowKey: 'default' },
      CAPTURED_AT_DEC7,
    )!;

    const whamPatch = parseTelemetryResponse(
      'wham-usage',
      {
        plan_type: 'pro',
        rate_limit: {
          allowed: true,
          limit_reached: false,
          primary_window: {
            used_percent: 52,
            limit_window_seconds: 604800,
            reset_after_seconds: 259205,
            reset_at: 1796887615,
          },
          secondary_window: null,
        },
        model_usage: {
          'gpt-6-astra': { available: true, available_at: null, credits_would_enable: false },
        },
        credits: {
          balance: '0',
          has_credits: false,
          unlimited: false,
          overage_limit_reached: false,
        },
        rate_limit_reset_credits: { available_count: 2, applicable_available_count: 0 },
        code_review_rate_limit: null,
        additional_rate_limits: null,
      },
      { windowKey: 'default' },
      CAPTURED_AT_DEC7,
    )!;

    const resetCreditsPatch = parseTelemetryResponse(
      'rate-limit-reset-credits',
      {
        available_count: 2,
        total_earned_count: 2,
        history_enabled: true,
        credits: [
          {
            reset_type: 'codex_rate_limits',
            status: 'available',
            is_supported_by_plan: true,
            granted_at: null,
            expires_at: null,
            redeem_started_at: null,
            redeemed_at: null,
          },
        ],
      },
      { windowKey: 'default' },
      CAPTURED_AT_DEC7,
    )!;

    const creditEventsPatch1 = parseTelemetryResponse(
      'credit-usage-events',
      {
        data: [
          {
            usage_id: 'usage-1',
            date: '2026-12-06',
            product_surface: 'work_web',
            credit_amount: '5.5',
          },
          {
            usage_id: 'usage-2',
            date: '2026-12-05',
            product_surface: 'desktop_app',
            credit_amount: '0',
          },
        ],
      },
      { windowKey: 'default' },
      '2026-12-07T07:26:00.000Z',
    )!;

    const creditEventsPatch2 = parseTelemetryResponse(
      'credit-usage-events',
      {
        data: [
          {
            usage_id: 'usage-2',
            date: '2026-12-05',
            product_surface: 'desktop_app',
            credit_amount: '0',
          },
          {
            usage_id: 'usage-3',
            date: '2026-12-07',
            product_surface: 'work_desktop',
            credit_amount: '12',
          },
        ],
      },
      { windowKey: 'default' },
      CAPTURED_AT_DEC7,
    )!;

    const storagePatch = parseTelemetryResponse(
      'storage-usage',
      {
        plan_type: 'pro',
        used_bytes: 7162850700,
        allowed_bytes: 107374182400,
        remaining_bytes: 100211331700,
        is_over_limit: false,
        breakdown_by_file_type: [
          { file_type: 'image', used_bytes: 5000000000, count: 4474 },
          { file_type: 'pdf', used_bytes: 2162850700, count: 447 },
        ],
        breakdown_by_source: [{ source: 'generated', used_bytes: 7162850700 }],
      },
      { windowKey: 'default' },
      CAPTURED_AT_DEC7,
    )!;

    const workspace7dPatch = parseTelemetryResponse(
      'daily-workspace-usage-counts',
      {
        group_by: 'day',
        data: [
          {
            date: '2026-12-04',
            totals: {
              turns: 2293,
              users: 1,
              threads: 50,
              credits: '0',
              uncached_text_input_tokens: 100000000,
              cached_text_input_tokens: 2000000000,
              text_output_tokens: 11000000,
              text_total_tokens: 2111000000,
            },
          },
        ],
      },
      { windowKey: '2026-11-28..2026-12-04', days: 7, groupBy: 'day' },
      CAPTURED_AT_DEC4,
    )!;

    const workspace30dPatch = parseTelemetryResponse(
      'daily-workspace-usage-counts',
      {
        group_by: 'day',
        data: [
          {
            date: '2026-12-04',
            totals: {
              turns: 6617,
              users: 1,
              threads: 150,
              credits: '0',
              uncached_text_input_tokens: 269835004,
              cached_text_input_tokens: 7857227520,
              text_output_tokens: 28346670,
              text_total_tokens: 8155409194,
            },
          },
        ],
      },
      { windowKey: '2026-11-05..2026-12-04', days: 30, groupBy: 'day' },
      CAPTURED_AT_DEC4,
    )!;

    const breakdownPatch = parseTelemetryResponse(
      'daily-token-usage-breakdown',
      {
        units: 'percent',
        data: [
          {
            date: '2026-12-04',
            attribution: [
              {
                thread_source: 'agent_created_thread',
                turn_trigger: 'app_tool_create_thread',
                model: 'gpt-6-astra',
                surface: 'work_web',
                value: 378,
              },
              {
                thread_source: 'user',
                turn_trigger: 'composer',
                model: 'gpt-6-astra',
                surface: 'desktop_app',
                value: 420,
              },
              {
                thread_source: 'subagent',
                turn_trigger: 'app_tool_send_message',
                model: 'o3-pro',
                surface: 'work_desktop',
                value: 202,
              },
            ],
          },
        ],
      },
      { windowKey: '2026-11-05..2026-12-04', days: 30, groupBy: 'day' },
      CAPTURED_AT_DEC4,
    )!;

    const pluginPatch = parseTelemetryResponse(
      'daily-plugin-usage-metrics',
      {
        group_by: 'day',
        data: [
          {
            date: '2026-12-04',
            plugin_usage_overviews: [
              {
                plugin_id: 'plugin_all',
                plugin_name: 'all',
                display_name: 'All Plugins',
                invocation_counts: 11474,
              },
            ],
          },
        ],
      },
      { windowKey: '2026-11-05..2026-12-04', days: 30, groupBy: 'day' },
      CAPTURED_AT_DEC4,
    )!;

    const skillPatch = parseTelemetryResponse(
      'daily-skill-usage-metrics',
      { group_by: 'day', data: [] },
      { windowKey: '2026-11-05..2026-12-04', days: 30, groupBy: 'day' },
      CAPTURED_AT_DEC4,
    )!;

    const threadPatch = parseTelemetryResponse(
      'thread-usage-query-v2',
      {
        comparison_plan: 'pro',
        threads: [
          {
            thread_id: 't-secret-1',
            weekly_limit_percent: 12.5,
            balance_usage_credits: '0',
            data_status: 'available',
          },
        ],
      },
      { windowKey: 'default' },
      CAPTURED_AT_DEC4,
    )!;

    const historyPatch = parseTelemetryResponse(
      'plan-limit-history',
      {
        coverage_complete: false,
        approximate: true,
        periods: [
          {
            window_minutes: 10080,
            accounting_complete: false,
            used_basis_points: 10350,
            breakdowns: [],
          },
        ],
      },
      { windowKey: 'days:7', days: 7 },
      CAPTURED_AT_DEC4,
    )!;

    for (const patch of [
      initPatch,
      whamPatch,
      resetCreditsPatch,
      creditEventsPatch1,
      creditEventsPatch2,
      storagePatch,
      workspace7dPatch,
      workspace30dPatch,
      breakdownPatch,
      pluginPatch,
      skillPatch,
      threadPatch,
      historyPatch,
    ]) {
      const res = await manager.handleMessage(
        { type: 'USAGE_TELEMETRY_PUSH', accountHash: ACCOUNT_HASH, payload: patch },
        CHATGPT_SENDER,
      );
      expect(res).toEqual({ ok: true });
    }

    // Push snapshot channels simultaneously (wham-usage + conversation-init + 7d & 30d workspace-tokens)
    expect(
      await manager.handleMessage(
        {
          type: 'USAGE_SNAPSHOT_PUSH',
          channel: 'wham-usage',
          accountHash: ACCOUNT_HASH,
          payload: {
            schemaVersion: 1,
            source: 'chatgpt-usage-page',
            capturedAt: CAPTURED_AT_DEC7,
            metrics: whamUsageToQuotaMetrics(
              (whamPatch as Extract<typeof whamPatch, { endpoint: 'wham-usage' }>).data,
            ),
          },
        },
        CHATGPT_SENDER,
      ),
    ).toEqual({ ok: true });

    expect(
      await manager.handleMessage(
        {
          type: 'USAGE_SNAPSHOT_PUSH',
          channel: 'conversation-init',
          accountHash: ACCOUNT_HASH,
          payload: {
            schemaVersion: 1,
            source: 'chatgpt-usage-page',
            capturedAt: CAPTURED_AT_DEC7,
            metrics: conversationInitToQuotaMetrics(
              (initPatch as Extract<typeof initPatch, { endpoint: 'conversation-init' }>).data,
            ),
          },
        },
        CHATGPT_SENDER,
      ),
    ).toEqual({ ok: true });

    expect(
      await manager.handleMessage(
        {
          type: 'USAGE_SNAPSHOT_PUSH',
          channel: 'workspace-tokens',
          accountHash: ACCOUNT_HASH,
          payload: {
            schemaVersion: 1,
            source: 'chatgpt-usage-page',
            capturedAt: CAPTURED_AT_DEC4,
            metrics: [
              workspaceWindowToTokenMetric(
                (
                  workspace7dPatch as Extract<
                    typeof workspace7dPatch,
                    { endpoint: 'daily-workspace-usage-counts' }
                  >
                ).data,
              )!,
            ],
          },
        },
        CHATGPT_SENDER,
      ),
    ).toEqual({ ok: true });

    expect(
      await manager.handleMessage(
        {
          type: 'USAGE_SNAPSHOT_PUSH',
          channel: 'workspace-tokens',
          accountHash: ACCOUNT_HASH,
          payload: {
            schemaVersion: 1,
            source: 'chatgpt-usage-page',
            capturedAt: CAPTURED_AT_DEC4,
            metrics: [
              workspaceWindowToTokenMetric(
                (
                  workspace30dPatch as Extract<
                    typeof workspace30dPatch,
                    { endpoint: 'daily-workspace-usage-counts' }
                  >
                ).data,
              )!,
            ],
          },
        },
        CHATGPT_SENDER,
      ),
    ).toEqual({ ok: true });

    // Verify all 11 telemetry sections + merged snapshot channels coexist
    const state1 = getState();
    expect(state1.telemetry).not.toBeNull();
    expect(state1.telemetry!.conversationInit?.limitsProgress).toHaveLength(2);
    expect(state1.telemetry!.whamUsage?.planType).toBe('pro');
    expect(state1.telemetry!.resetCreditsDetail?.availableCount).toBe(2);
    expect(state1.telemetry!.creditUsageEvents?.events.map((e) => e.usageId)).toEqual([
      'usage-3',
      'usage-1',
      'usage-2',
    ]);
    expect(state1.telemetry!.storageUsage?.imagesCount).toBe(4474);
    expect(Object.keys(state1.telemetry!.workspaceUsageWindows)).toEqual([
      '2026-11-28..2026-12-04',
      '2026-11-05..2026-12-04',
    ]);
    expect(state1.telemetry!.usageBreakdownWindows['2026-11-05..2026-12-04']).toBeDefined();
    expect(
      state1.telemetry!.pluginMetricsWindows['2026-11-05..2026-12-04']?.totalInvocations,
    ).toBe(11474);
    expect(state1.telemetry!.skillMetricsWindows['2026-11-05..2026-12-04']?.isEmpty).toBe(true);
    expect(state1.telemetry!.threadUsage?.totalThreads).toBe(1);
    expect(state1.telemetry!.planLimitHistory?.periods[0]?.usedPercent).toBe(103.5);

    expect(state1.snapshot?.metrics).toHaveLength(5);
    expect(state1.snapshot?.metrics.map((m) => `${m.id}:${m.period}`).sort()).toEqual([
      'deep-research:monthly',
      'image-generation:other',
      'token-usage:monthly',
      'token-usage:weekly',
      'weekly-quota:weekly',
    ]);

    // 403 & 429 preserve cached snapshot, channels, and telemetry
    expect(
      await manager.handleMessage(
        {
          type: 'USAGE_HTTP_STATUS',
          payload: {
            endpoint: 'wham-usage',
            status: 403,
            observedAt: '2026-12-07T07:30:00.000Z',
            kind: 'forbidden',
          },
        },
        CHATGPT_SENDER,
      ),
    ).toEqual({ ok: true });

    expect(getState().snapshot?.metrics).toHaveLength(5);
    expect(getState().telemetry?.whamUsage?.planType).toBe('pro');
    expect(getState().telemetry?.lastHttpError).toEqual({
      endpoint: 'wham-usage',
      status: 403,
      observedAt: '2026-12-07T07:30:00.000Z',
      kind: 'forbidden',
    });
    expect(getState().readMeta).toMatchObject({ state: 'ready', note: 'HTTP 403' });

    expect(
      await manager.handleMessage(
        {
          type: 'USAGE_HTTP_STATUS',
          payload: {
            endpoint: 'daily-workspace-usage-counts',
            status: 429,
            observedAt: '2026-12-07T07:31:00.000Z',
            kind: 'rate-limited',
          },
        },
        CHATGPT_SENDER,
      ),
    ).toEqual({ ok: true });

    expect(getState().snapshot?.metrics).toHaveLength(5);
    expect(getState().telemetry?.lastHttpError?.status).toBe(429);
    expect(getState().readMeta).toMatchObject({ state: 'ready', note: 'HTTP 429' });

    // signed-out wipes snapshot, all channels, and all telemetry
    expect(
      await manager.handleMessage(
        {
          type: 'USAGE_STATE_UPDATE',
          payload: {
            state: 'signed-out',
            updatedAt: '2026-12-07T07:35:00.000Z',
            note: 'Session signed out',
          },
        },
        CHATGPT_SENDER,
      ),
    ).toEqual({ ok: true });

    expect(getState().snapshot).toBeNull();
    expect(getState().channels).toEqual({});
    expect(getState().telemetry).toBeNull();
    expect(getState().readMeta).toEqual({
      state: 'signed-out',
      updatedAt: '2026-12-07T07:35:00.000Z',
      note: 'Session signed out',
    });

    // Re-populate and verify USAGE_CLEAR_DATA wipes everything too
    await manager.handleMessage(
      { type: 'USAGE_TELEMETRY_PUSH', accountHash: ACCOUNT_HASH, payload: whamPatch },
      CHATGPT_SENDER,
    );
    await manager.handleMessage(
      {
        type: 'USAGE_SNAPSHOT_PUSH',
        channel: 'wham-usage',
        accountHash: ACCOUNT_HASH,
        payload: {
          schemaVersion: 1,
          source: 'chatgpt-usage-page',
          capturedAt: CAPTURED_AT_DEC7,
          metrics: whamUsageToQuotaMetrics(
            (whamPatch as Extract<typeof whamPatch, { endpoint: 'wham-usage' }>).data,
          ),
        },
      },
      CHATGPT_SENDER,
    );
    expect(getState().snapshot).not.toBeNull();
    expect(getState().telemetry).not.toBeNull();

    expect(
      await manager.handleMessage({ type: 'USAGE_CLEAR_DATA' }, EXTENSION_SENDER),
    ).toEqual({ ok: true });

    expect(getState().snapshot).toBeNull();
    expect(getState().channels).toEqual({});
    expect(getState().telemetry).toBeNull();
  });

  it('maps ChatGPT Free plan 30-day monthly wham/usage primary_window to quota metrics with 100% remaining', () => {
    const freeWhamPatch = parseTelemetryResponse(
      'wham-usage',
      {
        plan_type: 'free',
        rate_limit: {
          allowed: true,
          limit_reached: false,
          primary_window: {
            used_percent: 0,
            limit_window_seconds: 2592000,
            reset_after_seconds: 2592000,
            reset_at: 1799395200,
          },
          secondary_window: null,
        },
        credits: {
          balance: '24.8746485000',
          has_credits: true,
          unlimited: false,
          overage_limit_reached: false,
        },
        rate_limit_reset_credits: { available_count: 0, applicable_available_count: 0 },
      },
      { windowKey: 'default' },
      CAPTURED_AT_DEC7,
    )!;

    const metrics = whamUsageToQuotaMetrics(
      (freeWhamPatch as Extract<typeof freeWhamPatch, { endpoint: 'wham-usage' }>).data,
    );
    expect(metrics).toHaveLength(1);
    expect(metrics[0]).toMatchObject({
      id: 'weekly-quota',
      label: '月额度',
      period: 'monthly',
      unit: 'percent',
      used: '0',
      limit: '100',
      remaining: '100',
      resetAt: new Date(1799395200 * 1000).toISOString(),
    });
  });
});
