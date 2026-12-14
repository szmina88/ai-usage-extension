// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it, vi } from 'vitest';
import {
  isAuthorizedContentSender,
  isAuthorizedExtensionSender,
  SnapshotManager,
  type SenderLike,
  type SnapshotStorageAdapter,
} from '../src/background/snapshotManager';
import {
  DEFAULT_PREVIEW_STATE,
  DEFAULT_SETTINGS,
  type UsagePreviewStateV1,
  type UsageReadMetaV1,
  type UsageSettingsV1,
  type UsageSnapshotV1,
} from '../src/shared/types';

const RUNTIME_ID = 'abcdefghijklmnopqrstuvwxyzabcdef';

const CHATGPT_SENDER: SenderLike = {
  id: RUNTIME_ID,
  tab: { id: 101 } as chrome.tabs.Tab,
  url: 'https://chatgpt.com/settings',
  origin: 'https://chatgpt.com',
};

const CHATGPT_TAB2_SENDER: SenderLike = {
  id: RUNTIME_ID,
  tab: { id: 202 } as chrome.tabs.Tab,
  url: 'https://chatgpt.com/',
  origin: 'https://chatgpt.com',
};

const EXTENSION_POPUP_SENDER: SenderLike = {
  id: RUNTIME_ID,
  url: `chrome-extension://${RUNTIME_ID}/popup.html`,
  origin: `chrome-extension://${RUNTIME_ID}`,
};

function makeSnapshot(
  capturedAt: string,
  metrics: UsageSnapshotV1['metrics'] = [
    {
      id: 'weekly-quota',
      label: '周额度',
      period: 'weekly',
      unit: 'percent',
      remaining: '72',
      resetLabel: '3 天后重置',
    },
    {
      id: 'deep-research',
      label: '深度研究',
      period: 'other',
      unit: 'count',
      remaining: '180',
      limit: '250',
      resetAt: '2027-01-03T01:56:00Z',
    },
    {
      id: 'token-usage',
      label: '本周已用 Token',
      period: 'weekly',
      unit: 'tokens',
      used: '1250000',
    },
  ],
): UsageSnapshotV1 {
  return {
    schemaVersion: 1,
    source: 'chatgpt-usage-page',
    capturedAt,
    metrics,
  };
}

function createMemoryStorage(initial?: {
  snapshot?: UsageSnapshotV1 | null;
  readMeta?: UsageReadMetaV1 | null;
  settings?: UsageSettingsV1;
  preview?: UsagePreviewStateV1;
  writeDelayMs?: number;
}) {
  let snapshot: UsageSnapshotV1 | null = initial?.snapshot ?? null;
  let readMeta: UsageReadMetaV1 | null = initial?.readMeta ?? null;
  const settings: UsageSettingsV1 = initial?.settings ?? { ...DEFAULT_SETTINGS };
  const preview: UsagePreviewStateV1 = initial?.preview ?? { ...DEFAULT_PREVIEW_STATE };
  const delay = async () => {
    if (initial?.writeDelayMs) {
      await new Promise((resolve) => setTimeout(resolve, initial.writeDelayMs));
    } else {
      await Promise.resolve();
    }
  };

  const setSnapshotSpy = vi.fn(async (next: UsageSnapshotV1 | null) => {
    await delay();
    snapshot = next;
  });
  const setReadMetaSpy = vi.fn(async (next: UsageReadMetaV1) => {
    await delay();
    readMeta = next;
  });
  const clearSpy = vi.fn(async () => {
    await delay();
    snapshot = null;
    readMeta = {
      state: 'waiting-for-usage',
      updatedAt: new Date().toISOString(),
    };
  });

  const adapter: SnapshotStorageAdapter = {
    getSnapshot: async () => snapshot,
    setSnapshot: setSnapshotSpy,
    getReadMeta: async () => readMeta,
    setReadMeta: setReadMetaSpy,
    clearLocalQuotaData: clearSpy,
  };

  return {
    adapter,
    getState: () => ({ snapshot, readMeta, settings, preview }),
    spies: { setSnapshotSpy, setReadMetaSpy, clearSpy },
  };
}

describe('isAuthorizedContentSender & isAuthorizedExtensionSender', () => {
  it('rejects untrusted content origins, non-HTTPS, and missing tab', () => {
    expect(
      isAuthorizedContentSender({
        tab: { id: 1 } as chrome.tabs.Tab,
        url: 'https://evil.com/settings',
      }),
    ).toBe(false);

    expect(
      isAuthorizedContentSender({
        tab: { id: 1 } as chrome.tabs.Tab,
        url: 'http://chatgpt.com/settings',
      }),
    ).toBe(false);

    expect(
      isAuthorizedContentSender({
        url: 'https://chatgpt.com/settings',
      }),
    ).toBe(false);

    expect(
      isAuthorizedContentSender({
        tab: { id: 1 } as chrome.tabs.Tab,
        url: 'https://chatgpt.com/settings',
        origin: 'https://evil.com',
      }),
    ).toBe(false);
  });

  it('accepts valid https://chatgpt.com content senders', () => {
    expect(isAuthorizedContentSender(CHATGPT_SENDER)).toBe(true);
  });

  it('authorizes own extension sender and rejects web or foreign extension senders', () => {
    expect(isAuthorizedExtensionSender(EXTENSION_POPUP_SENDER, RUNTIME_ID)).toBe(true);
    expect(isAuthorizedExtensionSender(CHATGPT_SENDER, RUNTIME_ID)).toBe(false);
    expect(
      isAuthorizedExtensionSender(
        { id: 'other-extension-id', url: 'chrome-extension://other-extension-id/popup.html' },
        RUNTIME_ID,
      ),
    ).toBe(false);
  });
});

describe('SnapshotManager', () => {
  it('rejects snapshot pushes from untrusted senders without persisting', async () => {
    const store = createMemoryStorage();
    const manager = new SnapshotManager({ storage: store.adapter, runtimeId: RUNTIME_ID });
    const snapshot = makeSnapshot('2026-12-07T08:00:00Z');

    const evilRes = await manager.handleMessage(
      { type: 'USAGE_SNAPSHOT_PUSH', payload: snapshot },
      { tab: { id: 1 } as chrome.tabs.Tab, url: 'https://evil.com' },
    );
    expect(evilRes).toEqual({ ok: false, error: 'Unauthorized content sender' });

    const httpRes = await manager.handleMessage(
      { type: 'USAGE_SNAPSHOT_PUSH', payload: snapshot },
      { tab: { id: 1 } as chrome.tabs.Tab, url: 'http://chatgpt.com/settings' },
    );
    expect(httpRes).toEqual({ ok: false, error: 'Unauthorized content sender' });

    const noTabRes = await manager.handleMessage(
      { type: 'USAGE_SNAPSHOT_PUSH', payload: snapshot },
      { url: 'https://chatgpt.com/settings' },
    );
    expect(noTabRes).toEqual({ ok: false, error: 'Unauthorized content sender' });
    expect(store.getState().snapshot).toBeNull();
  });

  it('accepts https://chatgpt.com/settings sender and persists validated snapshot', async () => {
    const store = createMemoryStorage();
    const manager = new SnapshotManager({ storage: store.adapter, runtimeId: RUNTIME_ID });
    const snapshot = makeSnapshot('2026-12-07T08:00:00Z');

    const res = await manager.handleMessage(
      { type: 'USAGE_SNAPSHOT_PUSH', payload: snapshot },
      CHATGPT_SENDER,
    );

    expect(res).toEqual({ ok: true });
    expect(store.getState().snapshot).toEqual(snapshot);
    expect(store.getState().readMeta).toEqual({
      state: 'ready',
      updatedAt: '2026-12-07T08:00:00Z',
      isPriorReading: false,
    });
  });

  it('rejects malformed snapshots (bad schemaVersion, invalid capturedAt, non-numeric token)', async () => {
    const store = createMemoryStorage();
    const manager = new SnapshotManager({ storage: store.adapter, runtimeId: RUNTIME_ID });

    const badSchema = await manager.handleMessage(
      {
        type: 'USAGE_SNAPSHOT_PUSH',
        payload: { ...makeSnapshot('2026-12-07T08:00:00Z'), schemaVersion: 2 },
      },
      CHATGPT_SENDER,
    );
    expect(badSchema).toEqual({ ok: false, error: 'Invalid snapshot payload' });

    const badDate = await manager.handleMessage(
      {
        type: 'USAGE_SNAPSHOT_PUSH',
        payload: makeSnapshot('2026-12-07 08:00:00'),
      },
      CHATGPT_SENDER,
    );
    expect(badDate).toEqual({ ok: false, error: 'Invalid snapshot payload' });

    const badToken = await manager.handleMessage(
      {
        type: 'USAGE_SNAPSHOT_PUSH',
        payload: makeSnapshot('2026-12-07T08:00:00Z', [
          {
            id: 'token-usage',
            label: '本周已用 Token',
            period: 'weekly',
            unit: 'tokens',
            used: '12.5万',
          },
        ]),
      },
      CHATGPT_SENDER,
    );
    expect(badToken).toEqual({ ok: false, error: 'Invalid snapshot payload' });
    expect(store.getState().snapshot).toBeNull();
  });

  it('serializes concurrent multi-tab pushes and prevents older capturedAt from overwriting newer', async () => {
    const store = createMemoryStorage({ writeDelayMs: 10 });
    const manager = new SnapshotManager({ storage: store.adapter, runtimeId: RUNTIME_ID });

    const newer = makeSnapshot('2026-12-07T08:05:00Z', [
      {
        id: 'weekly-quota',
        label: '周额度',
        period: 'weekly',
        unit: 'percent',
        remaining: '65',
      },
    ]);
    const older = makeSnapshot('2026-12-07T08:00:00Z', [
      {
        id: 'weekly-quota',
        label: '周额度',
        period: 'weekly',
        unit: 'percent',
        remaining: '90',
      },
    ]);

    const [resNewer, resOlder] = await Promise.all([
      manager.handleMessage({ type: 'USAGE_SNAPSHOT_PUSH', payload: newer }, CHATGPT_SENDER),
      manager.handleMessage({ type: 'USAGE_SNAPSHOT_PUSH', payload: older }, CHATGPT_TAB2_SENDER),
    ]);

    expect(resNewer).toEqual({ ok: true });
    expect(resOlder).toEqual({ ok: true, ignoredStale: true });
    expect(store.getState().snapshot?.capturedAt).toBe('2026-12-07T08:05:00Z');
    expect(store.getState().snapshot?.metrics[0]?.remaining).toBe('65');
  });

  it('deduplicates repeated identical metrics when already ready without rewriting storage', async () => {
    const store = createMemoryStorage();
    const manager = new SnapshotManager({ storage: store.adapter, runtimeId: RUNTIME_ID });

    const first = makeSnapshot('2026-12-07T08:00:00Z');
    const duplicate = makeSnapshot('2026-12-07T08:01:00Z');

    const res1 = await manager.handleMessage(
      { type: 'USAGE_SNAPSHOT_PUSH', payload: first },
      CHATGPT_SENDER,
    );
    expect(res1).toEqual({ ok: true });
    expect(store.spies.setSnapshotSpy).toHaveBeenCalledTimes(1);

    const res2 = await manager.handleMessage(
      { type: 'USAGE_SNAPSHOT_PUSH', payload: duplicate },
      CHATGPT_SENDER,
    );
    expect(res2).toEqual({ ok: true, deduplicated: true });
    expect(store.spies.setSnapshotSpy).toHaveBeenCalledTimes(1);
    expect(store.getState().snapshot?.capturedAt).toBe('2026-12-07T08:00:00Z');
  });

  it('completely replaces a 3-metric snapshot with a partial 1-metric snapshot without mixing old metrics', async () => {
    const store = createMemoryStorage();
    const manager = new SnapshotManager({ storage: store.adapter, runtimeId: RUNTIME_ID });

    const fullSnap = makeSnapshot('2026-12-07T08:00:00Z');
    await manager.handleMessage({ type: 'USAGE_SNAPSHOT_PUSH', payload: fullSnap }, CHATGPT_SENDER);
    expect(store.getState().snapshot?.metrics).toHaveLength(3);

    const partialSnap = makeSnapshot('2026-12-07T08:10:00Z', [
      {
        id: 'weekly-quota',
        label: '周额度',
        period: 'weekly',
        unit: 'percent',
        remaining: '50',
      },
    ]);
    const res = await manager.handleMessage(
      { type: 'USAGE_SNAPSHOT_PUSH', payload: partialSnap },
      CHATGPT_SENDER,
    );

    expect(res).toEqual({ ok: true });
    expect(store.getState().snapshot?.metrics).toHaveLength(1);
    expect(store.getState().snapshot?.metrics[0]).toMatchObject({
      id: 'weekly-quota',
      remaining: '50',
    });
  });

  it('preserves existing snapshot during reading/waiting/unrecognized updates and marks isPriorReading when account cannot be verified', async () => {
    const existing = makeSnapshot('2026-12-07T08:00:00Z');
    const store = createMemoryStorage({
      snapshot: existing,
      readMeta: { state: 'ready', updatedAt: '2026-12-07T08:00:00Z', isPriorReading: false },
    });
    const manager = new SnapshotManager({ storage: store.adapter, runtimeId: RUNTIME_ID });

    for (const nextState of ['reading', 'waiting-for-usage', 'unrecognized'] as const) {
      const res = await manager.handleMessage(
        {
          type: 'USAGE_STATE_UPDATE',
          payload: { state: nextState, updatedAt: '2026-12-07T08:05:00Z' },
        },
        CHATGPT_SENDER,
      );

      expect(res).toEqual({ ok: true });
      expect(store.getState().snapshot).toEqual(existing);
      expect(store.getState().readMeta).toEqual({
        state: nextState,
        updatedAt: '2026-12-07T08:05:00Z',
        isPriorReading: true,
      });
    }
  });

  it('clears usageSnapshotV1 and sets signed-out when explicit signed-out state arrives', async () => {
    const existing = makeSnapshot('2026-12-07T08:00:00Z');
    const store = createMemoryStorage({
      snapshot: existing,
      readMeta: { state: 'ready', updatedAt: '2026-12-07T08:00:00Z' },
    });
    const manager = new SnapshotManager({ storage: store.adapter, runtimeId: RUNTIME_ID });

    const res = await manager.handleMessage(
      {
        type: 'USAGE_STATE_UPDATE',
        payload: {
          state: 'signed-out',
          updatedAt: '2026-12-07T08:10:00Z',
          note: 'Explicit signed-out prompt detected',
        },
      },
      CHATGPT_SENDER,
    );

    expect(res).toEqual({ ok: true });
    expect(store.getState().snapshot).toBeNull();
    expect(store.getState().readMeta).toEqual({
      state: 'signed-out',
      updatedAt: '2026-12-07T08:10:00Z',
      note: 'Explicit signed-out prompt detected',
    });
  });

  it('clears stale snapshot when accountHash switches between accounts', async () => {
    const store = createMemoryStorage();
    const manager = new SnapshotManager({ storage: store.adapter, runtimeId: RUNTIME_ID });

    const accountASnap = makeSnapshot('2026-12-07T08:10:00Z', [
      { id: 'weekly-quota', label: '周额度', period: 'weekly', unit: 'percent', remaining: '80' },
    ]);
    await manager.handleMessage(
      { type: 'USAGE_SNAPSHOT_PUSH', payload: accountASnap, accountHash: 'acct-a-hash' },
      CHATGPT_SENDER,
    );
    expect(store.getState().snapshot?.metrics[0]?.remaining).toBe('80');

    // Even if account B's capturedAt is earlier or metrics differ, account switch replaces cleanly
    const accountBSnap = makeSnapshot('2026-12-07T08:09:00Z', [
      { id: 'weekly-quota', label: '周额度', period: 'weekly', unit: 'percent', remaining: '20' },
    ]);
    const switchPushRes = await manager.handleMessage(
      { type: 'USAGE_SNAPSHOT_PUSH', payload: accountBSnap, accountHash: 'acct-b-hash' },
      CHATGPT_SENDER,
    );
    expect(switchPushRes).toEqual({ ok: true });
    expect(store.getState().snapshot?.metrics[0]?.remaining).toBe('20');

    // Account switch detected during waiting-for-usage clears prior account's snapshot
    const switchStateRes = await manager.handleMessage(
      {
        type: 'USAGE_STATE_UPDATE',
        payload: {
          state: 'waiting-for-usage',
          updatedAt: '2026-12-07T08:12:00Z',
          accountHash: 'acct-c-hash',
        },
      },
      CHATGPT_SENDER,
    );
    expect(switchStateRes).toEqual({ ok: true });
    expect(store.getState().snapshot).toBeNull();
    expect(store.getState().readMeta?.isPriorReading).toBeUndefined();
  });

  it('handles USAGE_CLEAR_DATA from authorized extension sender while rejecting tab sender and preserving settings/preview', async () => {
    const customSettings: UsageSettingsV1 = { ...DEFAULT_SETTINGS, theme: 'dark' };
    const customPreview: UsagePreviewStateV1 = {
      ...DEFAULT_PREVIEW_STATE,
      enabled: true,
      weeklyPercent: '42',
    };
    const store = createMemoryStorage({
      snapshot: makeSnapshot('2026-12-07T08:00:00Z'),
      readMeta: { state: 'ready', updatedAt: '2026-12-07T08:00:00Z' },
      settings: customSettings,
      preview: customPreview,
    });
    const manager = new SnapshotManager({ storage: store.adapter, runtimeId: RUNTIME_ID });

    const unauthorizedRes = await manager.handleMessage(
      { type: 'USAGE_CLEAR_DATA' },
      CHATGPT_SENDER,
    );
    expect(unauthorizedRes).toEqual({ ok: false, error: 'Unauthorized extension sender' });
    expect(store.getState().snapshot).not.toBeNull();

    const authorizedRes = await manager.handleMessage(
      { type: 'USAGE_CLEAR_DATA' },
      EXTENSION_POPUP_SENDER,
    );
    expect(authorizedRes).toEqual({ ok: true });
    expect(store.getState().snapshot).toBeNull();
    expect(store.getState().readMeta?.state).toBe('waiting-for-usage');
    expect(store.getState().settings).toEqual(customSettings);
    expect(store.getState().preview).toEqual(customPreview);
  });

  it('restores snapshot and readMeta from storage on Service Worker wake-up', async () => {
    const savedSnapshot = makeSnapshot('2026-12-07T08:00:00Z');
    const savedMeta: UsageReadMetaV1 = {
      state: 'ready',
      updatedAt: '2026-12-07T08:00:00Z',
      isPriorReading: false,
    };
    const store = createMemoryStorage({ snapshot: savedSnapshot, readMeta: savedMeta });
    const manager = new SnapshotManager({ storage: store.adapter, runtimeId: RUNTIME_ID });

    const restored = await manager.restoreFromStorage();
    expect(restored).toEqual({
      snapshot: savedSnapshot,
      readMeta: savedMeta,
    });
  });
});
