// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest';
import { parseLimitsProgressPayload } from '../src/adapter/initLimitsParser';
import { SnapshotManager, type SnapshotStorageAdapter } from '../src/background/snapshotManager';
import { formatResetTime } from '../src/shared/format';
import type {
  UsageChannelSnapshotsV1,
  UsageReadMetaV1,
  UsageSnapshotV1,
} from '../src/shared/types';

function createInMemoryAdapter(): SnapshotStorageAdapter & {
  state: {
    snapshot: UsageSnapshotV1 | null;
    readMeta: UsageReadMetaV1 | null;
    channels: UsageChannelSnapshotsV1;
  };
} {
  const state = {
    snapshot: null as UsageSnapshotV1 | null,
    readMeta: null as UsageReadMetaV1 | null,
    channels: {} as UsageChannelSnapshotsV1,
  };

  return {
    state,
    getSnapshot: async () => state.snapshot,
    setSnapshot: async (snapshot) => {
      state.snapshot = snapshot;
    },
    getReadMeta: async () => state.readMeta,
    setReadMeta: async (meta) => {
      state.readMeta = meta;
    },
    getChannels: async () => state.channels,
    setChannels: async (channels) => {
      state.channels = channels ?? {};
    },
    clearLocalQuotaData: async () => {
      state.snapshot = null;
      state.channels = {};
      state.readMeta = {
        state: 'waiting-for-usage',
        updatedAt: new Date().toISOString(),
      };
    },
  };
}

const CHATGPT_SENDER = {
  tab: { id: 1 } as chrome.tabs.Tab,
  url: 'https://chatgpt.com/',
  origin: 'https://chatgpt.com',
};

describe('parseLimitsProgressPayload (conversation/init)', () => {
  it('parses image_gen and deep_research from conversation/init limits_progress payload', () => {
    const payload = {
      banner_info: { text: 'ignored' },
      limits_progress: [
        {
          feature_name: 'image_gen',
          remaining: 120,
          reset_after: '2026-12-05T04:00:00+00:00',
        },
        {
          feature_name: 'deep_research',
          remaining: 25,
          reset_after: '2027-01-03T04:00:00+00:00',
        },
      ],
    };

    const metrics = parseLimitsProgressPayload(payload);
    expect(metrics).toHaveLength(2);

    const img = metrics.find((m) => m.id === 'image-generation');
    expect(img).toBeDefined();
    expect(img?.remaining).toBe('120');
    expect(img?.unit).toBe('count');
    expect(img?.limit).toBeUndefined();
    expect(img?.resetAt).toBe('2026-12-05T04:00:00.000Z');
    expect(formatResetTime(img!).display).toBe('2026 年 12 月 5 日 12:00（北京时间）');

    const dr = metrics.find((m) => m.id === 'deep-research');
    expect(dr).toBeDefined();
    expect(dr?.remaining).toBe('25');
    expect(dr?.unit).toBe('count');
    expect(dr?.resetAt).toBe('2027-01-03T04:00:00.000Z');
    expect(formatResetTime(dr!).display).toBe('2027 年 1 月 3 日 12:00（北京时间）');
  });

  it('supports nested limits_progress, real zero remaining, optional limit, and ignores unknown features', () => {
    const nestedPayload = {
      data: {
        rate_limits: {
          limits_progress: [
            { feature_name: 'deep_research', remaining: 0, limit: 250 },
            { feature_name: 'image_gen', remaining: 40, total: 1000 },
            { feature_name: 'unknown_beta_feature', remaining: 99 },
          ],
        },
      },
    };

    const metrics = parseLimitsProgressPayload(nestedPayload);
    expect(metrics).toHaveLength(2);

    const dr = metrics.find((m) => m.id === 'deep-research');
    expect(dr?.remaining).toBe('0');
    expect(dr?.limit).toBe('250');

    const img = metrics.find((m) => m.id === 'image-generation');
    expect(img?.remaining).toBe('40');
    expect(img?.limit).toBe('1000');
  });
});

describe('SnapshotManager multi-channel coexistence (usage-page + conversation-init)', () => {
  it('merges weekly-quota from usage-page with deep-research & image-generation from conversation-init', async () => {
    const adapter = createInMemoryAdapter();
    const manager = new SnapshotManager({ storage: adapter, runtimeId: 'ext-id' });

    // 1. User opens ChatGPT -> conversation/init delivers deep-research & image-generation
    const res1 = await manager.handleMessage(
      {
        type: 'USAGE_SNAPSHOT_PUSH',
        channel: 'conversation-init',
        payload: {
          schemaVersion: 1,
          source: 'chatgpt-usage-page',
          capturedAt: '2026-12-07T07:19:00.000Z',
          metrics: [
            {
              id: 'image-generation',
              label: '图像生成',
              period: 'other',
              unit: 'count',
              remaining: '120',
              resetAt: '2026-12-05T04:00:00.000Z',
            },
            {
              id: 'deep-research',
              label: '深度研究',
              period: 'monthly',
              unit: 'count',
              remaining: '25',
              resetAt: '2027-01-03T04:00:00.000Z',
            },
          ],
        },
      },
      CHATGPT_SENDER,
    );
    expect(res1.ok).toBe(true);
    expect(adapter.state.snapshot?.metrics).toHaveLength(2);

    // 2. User opens Settings -> Usage -> usage-page DOM delivers weekly-quota (48%)
    const res2 = await manager.handleMessage(
      {
        type: 'USAGE_SNAPSHOT_PUSH',
        channel: 'usage-page',
        payload: {
          schemaVersion: 1,
          source: 'chatgpt-usage-page',
          capturedAt: '2026-12-07T07:19:05.000Z',
          metrics: [
            {
              id: 'weekly-quota',
              label: '周额度',
              period: 'weekly',
              unit: 'percent',
              remaining: '48',
              resetLabel: 'Resets in 3d 0h',
            },
          ],
        },
      },
      CHATGPT_SENDER,
    );
    expect(res2.ok).toBe(true);

    // Merged snapshot has all 3 cards populated!
    expect(adapter.state.snapshot?.metrics).toHaveLength(3);
    expect(adapter.state.snapshot?.metrics.map((m) => m.id).sort()).toEqual([
      'deep-research',
      'image-generation',
      'weekly-quota',
    ]);

    // 3. Simulate Service Worker restart & new conversation/init update (deep-research decreases to 24)
    const manager2 = new SnapshotManager({ storage: adapter, runtimeId: 'ext-id' });
    const res3 = await manager2.handleMessage(
      {
        type: 'USAGE_SNAPSHOT_PUSH',
        channel: 'conversation-init',
        payload: {
          schemaVersion: 1,
          source: 'chatgpt-usage-page',
          capturedAt: '2026-12-07T07:25:00.000Z',
          metrics: [
            {
              id: 'image-generation',
              label: '图像生成',
              period: 'other',
              unit: 'count',
              remaining: '119',
              resetAt: '2026-12-05T04:00:00.000Z',
            },
            {
              id: 'deep-research',
              label: '深度研究',
              period: 'monthly',
              unit: 'count',
              remaining: '24',
              resetAt: '2027-01-03T04:00:00.000Z',
            },
          ],
        },
      },
      CHATGPT_SENDER,
    );
    expect(res3.ok).toBe(true);
    expect(adapter.state.snapshot?.metrics).toHaveLength(3);
    expect(adapter.state.snapshot?.metrics.find((m) => m.id === 'weekly-quota')?.remaining).toBe(
      '48',
    );
    expect(adapter.state.snapshot?.metrics.find((m) => m.id === 'deep-research')?.remaining).toBe(
      '24',
    );

    // 4. Explicit signed-out wipes BOTH channels cleanly
    await manager2.handleMessage(
      {
        type: 'USAGE_STATE_UPDATE',
        payload: {
          state: 'signed-out',
          updatedAt: '2026-12-07T07:30:00.000Z',
        },
      },
      CHATGPT_SENDER,
    );
    expect(adapter.state.snapshot).toBeNull();
    expect(Object.keys(adapter.state.channels)).toHaveLength(0);
  });
});
