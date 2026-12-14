// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest';
import { SnapshotManager, type SnapshotStorageAdapter } from '../src/background/snapshotManager';
import { buildGeminiExportPayload, buildUsageExportPayload } from '../src/shared/exportData';
import { createEmptyTelemetry, type UsageTelemetryV1 } from '../src/shared/telemetryTypes';
import type {
  UsageChannelSnapshotsV1,
  UsageReadMetaV1,
  UsageSnapshotV1,
} from '../src/shared/types';

function createAdapter(): SnapshotStorageAdapter & {
  telemetry: UsageTelemetryV1 | null;
} {
  let snapshot: UsageSnapshotV1 | null = null;
  let readMeta: UsageReadMetaV1 | null = null;
  let channels: UsageChannelSnapshotsV1 = {};
  const holder = { telemetry: null as UsageTelemetryV1 | null };

  return {
    get telemetry() {
      return holder.telemetry;
    },
    set telemetry(v) {
      holder.telemetry = v;
    },
    getSnapshot: async () => snapshot,
    setSnapshot: async (s) => {
      snapshot = s;
    },
    getReadMeta: async () => readMeta,
    setReadMeta: async (m) => {
      readMeta = m;
    },
    getChannels: async () => channels,
    setChannels: async (c) => {
      channels = c ?? {};
    },
    getTelemetry: async () => holder.telemetry,
    setTelemetry: async (t) => {
      holder.telemetry = t;
    },
    clearLocalQuotaData: async () => {
      snapshot = null;
      channels = {};
      holder.telemetry = null;
      readMeta = { state: 'waiting-for-usage', updatedAt: new Date().toISOString() };
    },
  };
}

describe('JSON export & account profile', () => {
  it('includes account nickname, email, planType, snapshot, and telemetry while filtering known credential keys', () => {
    const telemetry = createEmptyTelemetry();
    telemetry.accountProfile = {
      nickname: '李白',
      email: 'tester@example.com',
      capturedAt: '2026-12-07T08:30:00.000Z',
    };
    telemetry.whamUsage = {
      capturedAt: '2026-12-07T08:30:00.000Z',
      planType: 'pro',
      rateLimit: {
        allowed: true,
        limitReached: false,
        primaryWindow: {
          slot: 'primary',
          limitWindowSeconds: 604800,
          windowKind: 'weekly',
          usedPercent: 52,
          remainingPercent: 48,
          resetAt: '2026-12-10T07:26:55.000Z',
        },
        secondaryWindow: null,
      },
      codeReviewRateLimitPresent: false,
      additionalRateLimitsPresent: false,
      rateLimitReachedType: null,
      modelUsage: [],
      credits: {
        balance: '0',
        hasCredits: false,
        unlimited: false,
        overageLimitReached: false,
      },
      resetCreditsSummary: {
        availableCount: 2,
        applicableAvailableCount: 0,
      },
    };

    // Inject synthetic sensitive keys defensively to verify strip guarantees
    const pollutedTelemetry = {
      ...telemetry,
      accessToken: 'SHOULD_NEVER_EXPORT',
      authorization: 'Bearer secret',
      cookie: 'session=abc',
    } as unknown as UsageTelemetryV1;

    const exported = buildUsageExportPayload({
      snapshot: {
        schemaVersion: 1,
        source: 'chatgpt-usage-page',
        capturedAt: '2026-12-07T08:30:00.000Z',
        metrics: [
          {
            id: 'weekly-quota',
            label: '周额度',
            period: 'weekly',
            unit: 'percent',
            remaining: '48',
            used: '52',
            limit: '100',
          },
        ],
      },
      telemetry: pollutedTelemetry,
      readMeta: { state: 'ready', updatedAt: '2026-12-07T08:30:00.000Z' },
      now: new Date('2026-12-07T08:30:00.000Z'),
    });

    expect(exported.account).toEqual({
      nickname: '李白',
      email: 'tester@example.com',
      planType: 'pro',
    });
    expect(exported.exportedAtBeijing).toBe('2026-12-07 16:30:00（北京时间）');
    expect(exported.quotaSnapshot?.metrics).toHaveLength(1);
    expect(exported.telemetry?.whamUsage?.credits.balance).toBe('0');

    const json = JSON.stringify(exported);
    expect(json).not.toContain('SHOULD_NEVER_EXPORT');
    expect(json).not.toContain('Bearer secret');
    expect(json).not.toContain('session=abc');
  });

  it('drops deep branches and nested authentication fields but preserves measured token counts', () => {
    let branch: unknown = { accessToken: 'private-example' };
    for (let depth = 0; depth < 20; depth++) branch = { child: branch };
    const telemetry = {
      ...createEmptyTelemetry(),
      branch,
      samples: [{ 'Set-Cookie': 'private-example', 'api-key': 'private-example', tokens: '0' }],
    };
    const report = buildUsageExportPayload({ snapshot: null, readMeta: null, telemetry });
    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain('private-example');
    expect(serialized).toContain('"tokens":"0"');
  });

  it('keeps a zero Google One balance and account warnings while filtering nested fields', () => {
    const observedAt = '2026-12-07T08:30:00Z';
    const credits = {
      observedAt,
      sourceUrl: 'https://one.google.com/ai/activity',
      status: 'available' as const,
      balance: 0,
      personalActivityState: 'has-activity' as const,
      familyActivityState: 'empty' as const,
      personalActivities: [{ product: 'Example', refresh_token: 'private-example' }],
    };
    const report = buildGeminiExportPayload({
      geminiSnapshot: { schemaVersion: 1, observedAt, accountMismatchWarning: true, googleOneAiCredits: credits },
    });
    expect(report.accountMismatchWarning).toBe(true);
    expect(report.googleOneAiCredits?.balance).toBe(0);
    expect(report.googleOneAiCredits?.personalActivities).toEqual([{ product: 'Example' }]);
    expect(JSON.stringify(report)).not.toContain('private-example');
  });

  it('stores and merges account-profile email & nickname in SnapshotManager and clears on signed-out', async () => {
    const adapter = createAdapter();
    const manager = new SnapshotManager({ storage: adapter, runtimeId: 'ext-id' });
    const sender = {
      tab: { id: 1 } as chrome.tabs.Tab,
      url: 'https://chatgpt.com/',
      origin: 'https://chatgpt.com',
    };

    const res1 = await manager.handleMessage(
      {
        type: 'USAGE_TELEMETRY_PUSH',
        payload: {
          endpoint: 'account-profile',
          data: { nickname: '李白', capturedAt: '2026-12-07T08:30:00.000Z' },
        },
      },
      sender,
    );
    expect(res1.ok).toBe(true);

    const res2 = await manager.handleMessage(
      {
        type: 'USAGE_TELEMETRY_PUSH',
        payload: {
          endpoint: 'account-profile',
          data: { email: 'tester@example.com', capturedAt: '2026-12-07T08:30:05.000Z' },
        },
      },
      sender,
    );
    expect(res2.ok).toBe(true);
    expect(adapter.telemetry?.accountProfile?.nickname).toBe('李白');
    expect(adapter.telemetry?.accountProfile?.email).toBe('tester@example.com');

    await manager.handleMessage(
      {
        type: 'USAGE_STATE_UPDATE',
        payload: { state: 'signed-out', updatedAt: '2026-12-07T08:35:00.000Z' },
      },
      sender,
    );
    expect(adapter.telemetry).toBeNull();
  });
});
