// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import { cleanThreadTitle } from '../shared/threadTitle';
import { TELEMETRY_ENDPOINT_IDS } from '../adapter/apiEndpoints';
import { accountKey } from '../shared/accountKey';
import { parseTier } from '../shared/skydive';
import {
  clearLocalGeminiData,
  clearLocalQuotaData,
  getStoredChannelSnapshots,
  getStoredGeminiSnapshot,
  getStoredReadMeta,
  getStoredSettings,
  getStoredSnapshot,
  getStoredTelemetry,
  setStoredActivePlatform,
  setStoredChannelSnapshots,
  setStoredGeminiSnapshot,
  setStoredReadMeta,
  setStoredSnapshot,
  setStoredTelemetry,
} from '../shared/storage';
import type {
  GeminiPeriodId,
  GeminiSnapshotV1,
  GeminiSourceStatus,
  GeminiTelemetryPatch,
  GeminiUsageData,
  GeminiUsagePeriod,
  GoogleOneActivityItem,
  GoogleOneActivityState,
  GoogleOneAiCreditsData,
} from '../shared/geminiTypes';
import {
  createEmptyTelemetry,
  type CreditUsageEventItem,
  type DateWindowKey,
  type EndpointHttpStatusInfo,
  type TelemetryEndpointId,
  type TelemetryPatch,
  type UsageTelemetryV1,
} from '../shared/telemetryTypes';
import {
  DEFAULT_SETTINGS,
  STORAGE_KEYS,
  type ActivePlatform,
  type ExtensionMessageResponse,
  type UsageChannelSnapshotsV1,
  type UsageMetric,
  type UsageReadMetaV1,
  type UsageReadState,
  type UsageSettingsV1,
  type UsageSnapshotChannel,
  type UsageSnapshotV1,
} from '../shared/types';
import { computeMetricsFingerprint, validateSnapshot } from '../shared/validation';

const VALID_CHANNELS = new Set<UsageSnapshotChannel>([
  'usage-page',
  'conversation-init',
  'wham-usage',
  'workspace-tokens',
]);

const CHANNEL_PRIORITY: Record<UsageSnapshotChannel, number> = {
  'conversation-init': 1,
  'usage-page': 2,
  'workspace-tokens': 3,
  'wham-usage': 4,
};

/**
 * When an authoritative JSON channel (`wham-usage` or `workspace-tokens`) and the DOM
 * `usage-page` channel are captured within this window, prefer the JSON channel on
 * overlapping metric IDs (e.g. `weekly-quota` with exact `reset_at` Unix seconds).
 */
const JSON_OVER_DOM_PRIORITY_WINDOW_MS = 120_000;

const MAX_CREDIT_USAGE_EVENTS = 200;
const MAX_TELEMETRY_WINDOWS = 8;

const VALID_TELEMETRY_ENDPOINTS = new Set<TelemetryEndpointId>(TELEMETRY_ENDPOINT_IDS);

const VALID_HTTP_STATUS_KINDS = new Set<EndpointHttpStatusInfo['kind']>([
  'unauthorized',
  'forbidden',
  'rate-limited',
  'error',
]);

const VALID_READ_STATES = new Set<UsageReadState>([
  'waiting-for-usage',
  'reading',
  'ready',
  'signed-out',
  'unrecognized',
]);

const VALID_GEMINI_STATUSES = new Set<GeminiSourceStatus>([
  'available',
  'waiting',
  'loading',
  'signed-out',
  'unrecognized',
]);

const VALID_GEMINI_PERIOD_IDS = new Set<GeminiPeriodId>(['five_hour', 'weekly', 'other']);

const VALID_GOOGLE_ONE_ACTIVITY_STATES = new Set<GoogleOneActivityState>([
  'empty',
  'has-activity',
  'missing',
]);

const GEMINI_TRANSIENT_STATUSES = new Set<GeminiSourceStatus>([
  'loading',
  'waiting',
  'unrecognized',
]);

export type SnapshotStorageAdapter = {
  getSnapshot: () => Promise<UsageSnapshotV1 | null>;
  setSnapshot: (snapshot: UsageSnapshotV1 | null) => Promise<void>;
  getReadMeta: () => Promise<UsageReadMetaV1 | null>;
  setReadMeta: (meta: UsageReadMetaV1) => Promise<void>;
  clearLocalQuotaData: () => Promise<void>;
  getChannels?: () => Promise<UsageChannelSnapshotsV1>;
  setChannels?: (channels: UsageChannelSnapshotsV1 | null) => Promise<void>;
  getTelemetry?: () => Promise<UsageTelemetryV1 | null>;
  setTelemetry?: (telemetry: UsageTelemetryV1 | null) => Promise<void>;
  getGeminiSnapshot?: () => Promise<GeminiSnapshotV1 | null>;
  setGeminiSnapshot?: (snapshot: GeminiSnapshotV1 | null) => Promise<void>;
  clearGeminiData?: () => Promise<void>;
  getSettings?: () => Promise<UsageSettingsV1>;
  setActivePlatform?: (platform: ActivePlatform) => Promise<void>;
};

export type SnapshotManagerOptions = {
  storage?: SnapshotStorageAdapter;
  runtimeId?: string;
};

export type SenderLike = Pick<
  chrome.runtime.MessageSender,
  'id' | 'tab' | 'url' | 'origin' | 'frameId'
>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isChatGptHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' && parsed.hostname === 'chatgpt.com';
  } catch {
    return false;
  }
}

function isExtensionOriginUrl(rawUrl: string, runtimeId: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return (
      (parsed.protocol === 'chrome-extension:' || parsed.protocol === 'extension:') &&
      parsed.hostname.toLowerCase() === runtimeId.toLowerCase()
    );
  } catch {
    return false;
  }
}

/**
 * Verifies that a runtime message came from a tab running on `https://chatgpt.com`.
 */
export function isAuthorizedContentSender(sender: SenderLike | undefined): boolean {
  if (!sender || !sender.tab) {
    return false;
  }

  const primaryUrl = sender.url ?? sender.origin;
  if (typeof primaryUrl !== 'string' || primaryUrl.trim() === '') {
    return false;
  }

  if (!isChatGptHttpsUrl(primaryUrl)) {
    return false;
  }

  // If both url and origin are provided, ensure origin also matches https://chatgpt.com
  if (typeof sender.origin === 'string' && sender.origin.trim() !== '') {
    if (!isChatGptHttpsUrl(sender.origin)) {
      return false;
    }
  }

  return true;
}

function parseGeminiHttpsHostname(rawUrl: string): 'gemini.google.com' | 'one.google.com' | null {
  try {
    const parsed = new URL(rawUrl);
    if (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'gemini.google.com' || parsed.hostname === 'one.google.com')
    ) {
      return parsed.hostname;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Verifies that a runtime message came from a tab running on `https://gemini.google.com`
 * or `https://one.google.com`.
 */
export function isAuthorizedGeminiSender(sender: SenderLike | undefined): boolean {
  if (!sender || !sender.tab) {
    return false;
  }

  const primaryUrl = sender.url ?? sender.origin;
  if (typeof primaryUrl !== 'string' || primaryUrl.trim() === '') {
    return false;
  }

  const primaryHost = parseGeminiHttpsHostname(primaryUrl);
  if (!primaryHost) {
    return false;
  }

  if (typeof sender.origin === 'string' && sender.origin.trim() !== '') {
    const originHost = parseGeminiHttpsHostname(sender.origin);
    if (!originHost || originHost !== primaryHost) {
      return false;
    }
  }

  return true;
}

/**
 * Verifies that a privileged runtime message (such as clearing local data) came from
 * this extension's own UI context rather than a web content script or external extension.
 */
export function isAuthorizedExtensionSender(
  sender: SenderLike | undefined,
  runtimeId: string | undefined,
): boolean {
  if (!sender || !runtimeId || sender.id !== runtimeId) {
    return false;
  }

  const candidateUrl = sender.url ?? sender.origin;

  if (!sender.tab) {
    if (typeof candidateUrl === 'string' && candidateUrl.trim() !== '') {
      return isExtensionOriginUrl(candidateUrl, runtimeId);
    }
    return true;
  }

  // Extension pages opened in a tab (e.g., options/sidepanel/popup tab) must have this extension's origin
  if (typeof candidateUrl === 'string' && candidateUrl.trim() !== '') {
    return isExtensionOriginUrl(candidateUrl, runtimeId);
  }

  return false;
}

/**
 * Creates the default `chrome.storage.local`-backed storage adapter for the Service Worker.
 */
export function createChromeSnapshotStorageAdapter(): SnapshotStorageAdapter {
  return {
    getSnapshot: () => getStoredSnapshot(),
    setSnapshot: async (snapshot) => {
      if (snapshot === null) {
        await chrome.storage.local.remove(STORAGE_KEYS.SNAPSHOT);
        return;
      }
      await setStoredSnapshot(snapshot);
    },
    getReadMeta: () => getStoredReadMeta(),
    setReadMeta: (meta) => setStoredReadMeta(meta),
    clearLocalQuotaData: () => clearLocalQuotaData(),
    getChannels: () => getStoredChannelSnapshots(),
    setChannels: (channels) => setStoredChannelSnapshots(channels),
    getTelemetry: () => getStoredTelemetry(),
    setTelemetry: (telemetry) => setStoredTelemetry(telemetry),
    getGeminiSnapshot: () => getStoredGeminiSnapshot(),
    setGeminiSnapshot: (snapshot) => setStoredGeminiSnapshot(snapshot),
    clearGeminiData: () => clearLocalGeminiData(),
    getSettings: () => getStoredSettings(),
    setActivePlatform: (platform) => setStoredActivePlatform(platform),
  };
}

function metricMergeKey(metric: UsageMetric): string {
  return metric.id === 'token-usage'
    ? `${metric.id}:${metric.period}:${metric.unit}`
    : metric.id;
}

function isAuthoritativeJsonChannel(channel: UsageSnapshotChannel): boolean {
  return channel === 'wham-usage' || channel === 'workspace-tokens';
}

function mergeChannelMetrics(channels: UsageChannelSnapshotsV1): {
  metrics: UsageMetric[];
  capturedAt: string;
} | null {
  const entries = (Object.entries(channels) as Array<
    [UsageSnapshotChannel, { capturedAt: string; metrics: UsageMetric[] } | undefined]
  >)
    .filter(
      (entry): entry is [UsageSnapshotChannel, { capturedAt: string; metrics: UsageMetric[] }] =>
        entry[1] !== undefined && entry[1].metrics.length > 0,
    )
    .sort((a, b) => {
      const tsA = Date.parse(a[1].capturedAt);
      const tsB = Date.parse(b[1].capturedAt);
      const bothFinite = Number.isFinite(tsA) && Number.isFinite(tsB);

      // Prefer authoritative JSON channels (`wham-usage` / `workspace-tokens`) over DOM
      // `usage-page` when their capture timestamps are close or equal.
      if (bothFinite && Math.abs(tsA - tsB) <= JSON_OVER_DOM_PRIORITY_WINDOW_MS) {
        if (a[0] === 'usage-page' && isAuthoritativeJsonChannel(b[0])) {
          return -1;
        }
        if (b[0] === 'usage-page' && isAuthoritativeJsonChannel(a[0])) {
          return 1;
        }
      }

      if (bothFinite && tsA !== tsB) {
        return tsA - tsB; // Older first so newer channel overrides overlapping keys
      }
      return CHANNEL_PRIORITY[a[0]] - CHANNEL_PRIORITY[b[0]];
    });

  if (entries.length === 0) {
    return null;
  }

  const mergedByKey = new Map<string, UsageMetric>();
  let latestCapturedAt = entries[0]![1].capturedAt;
  let latestTs = Date.parse(latestCapturedAt);

  for (const [, entry] of entries) {
    const ts = Date.parse(entry.capturedAt);
    if (Number.isFinite(ts) && (!Number.isFinite(latestTs) || ts >= latestTs)) {
      latestTs = ts;
      latestCapturedAt = entry.capturedAt;
    }
    for (const metric of entry.metrics) {
      mergedByKey.set(metricMergeKey(metric), metric);
    }
  }

  return {
    metrics: Array.from(mergedByKey.values()),
    capturedAt: latestCapturedAt,
  };
}

function pruneWindowRecord<T extends { capturedAt: string }>(
  record: Record<DateWindowKey, T>,
  maxSize: number = MAX_TELEMETRY_WINDOWS,
): Record<DateWindowKey, T> {
  const keys = Object.keys(record);
  if (keys.length <= maxSize) {
    return record;
  }

  const sorted = Object.entries(record).sort((a, b) => {
    const tsA = Date.parse(a[1].capturedAt);
    const tsB = Date.parse(b[1].capturedAt);
    if (Number.isFinite(tsA) && Number.isFinite(tsB) && tsA !== tsB) {
      return tsB - tsA; // Newest first
    }
    return b[0].localeCompare(a[0]);
  });

  const kept: Record<DateWindowKey, T> = {};
  for (const [key, value] of sorted.slice(0, maxSize)) {
    kept[key] = value;
  }
  return kept;
}

function mergeCreditUsageEvents(
  existing: CreditUsageEventItem[],
  incoming: CreditUsageEventItem[],
): CreditUsageEventItem[] {
  const byId = new Map<string, CreditUsageEventItem>();
  for (const item of existing) {
    if (typeof item.usageId === 'string' && item.usageId.trim() !== '') {
      byId.set(item.usageId, item);
    }
  }
  for (const item of incoming) {
    if (typeof item.usageId === 'string' && item.usageId.trim() !== '') {
      byId.set(item.usageId, item);
    }
  }

  return Array.from(byId.values())
    .sort((a, b) => {
      const dateCmp = b.date.localeCompare(a.date);
      if (dateCmp !== 0) {
        return dateCmp;
      }
      return b.usageId.localeCompare(a.usageId);
    })
    .slice(0, MAX_CREDIT_USAGE_EVENTS);
}

function cloneTelemetryBase(existing: UsageTelemetryV1 | null): UsageTelemetryV1 {
  if (!existing) {
    return createEmptyTelemetry();
  }
  return {
    ...existing,
    schemaVersion: 1,
    workspaceUsageWindows: { ...existing.workspaceUsageWindows },
    usageBreakdownWindows: { ...existing.usageBreakdownWindows },
    pluginMetricsWindows: { ...existing.pluginMetricsWindows },
    skillMetricsWindows: { ...existing.skillMetricsWindows },
  };
}

/**
 * Serialized state manager for ChatGPT Usage snapshots and read metadata.
 */
export class SnapshotManager {
  private readonly storage: SnapshotStorageAdapter;
  private readonly runtimeId?: string;
  private queue: Promise<unknown> = Promise.resolve();
  private hydrated = false;
  private cachedSnapshot: UsageSnapshotV1 | null = null;
  private cachedReadMeta: UsageReadMetaV1 | null = null;
  private cachedChannels: UsageChannelSnapshotsV1 = {};
  private cachedTelemetry: UsageTelemetryV1 | null = null;
  private cachedGeminiSnapshot: GeminiSnapshotV1 | null = null;
  private lastAccountHash?: string;

  constructor(options: SnapshotManagerOptions = {}) {
    this.storage = options.storage ?? createChromeSnapshotStorageAdapter();
    this.runtimeId =
      options.runtimeId ?? (typeof chrome !== 'undefined' ? chrome.runtime?.id : undefined);
  }

  /**
   * Executes an async task on the serialized FIFO queue so concurrent multi-tab messages
   * never interleave reads and writes.
   */
  enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn, fn);
    this.queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  /**
   * Restores cached snapshot and read metadata from storage when the Service Worker wakes.
   */
  restoreFromStorage(): Promise<{
    snapshot: UsageSnapshotV1 | null;
    readMeta: UsageReadMetaV1 | null;
  }> {
    return this.enqueue(async () => {
      await this.hydrateLocked();
      return {
        snapshot: this.cachedSnapshot,
        readMeta: this.cachedReadMeta,
      };
    });
  }

  /**
   * Handles incoming extension runtime messages with strict sender & schema validation.
   */
  handleMessage(
    message: unknown,
    sender?: SenderLike,
  ): Promise<ExtensionMessageResponse> {
    return this.enqueue(async () => {
      if (!isRecord(message) || typeof message.type !== 'string') {
        return { ok: false, error: 'Malformed message' };
      }

      if (!this.hydrated) {
        await this.hydrateLocked();
      }

      switch (message.type) {
        case 'USAGE_SNAPSHOT_PUSH':
          return this.handleSnapshotPushLocked(message, sender);
        case 'USAGE_TELEMETRY_PUSH':
          return this.handleTelemetryPushLocked(message, sender);
        case 'USAGE_HTTP_STATUS':
          return this.handleHttpStatusLocked(message, sender);
        case 'USAGE_STATE_UPDATE':
          return this.handleStateUpdateLocked(message, sender);
        case 'USAGE_CLEAR_DATA':
          return this.handleClearDataLocked(sender);
        case 'GEMINI_TELEMETRY_PUSH':
          return this.handleGeminiTelemetryPushLocked(message, sender);
        case 'GEMINI_CLEAR_DATA':
          return this.handleGeminiClearDataLocked(sender);
        case 'PLATFORM_TAB_ACTIVE':
          return this.handlePlatformTabActiveLocked(message, sender);
        default:
          return { ok: false, error: `Unknown message type: ${message.type}` };
      }
    });
  }

  private async hydrateLocked(): Promise<void> {
    const [snapshot, readMeta, storedChannels, storedTelemetry, storedGemini] = await Promise.all([
      this.storage.getSnapshot(),
      this.storage.getReadMeta(),
      this.storage.getChannels ? this.storage.getChannels() : Promise.resolve({}),
      this.storage.getTelemetry ? this.storage.getTelemetry() : Promise.resolve(null),
      this.storage.getGeminiSnapshot ? this.storage.getGeminiSnapshot() : Promise.resolve(null),
    ]);
    this.cachedSnapshot = snapshot;
    this.cachedReadMeta = readMeta;
    this.cachedChannels = storedChannels ?? {};
    this.cachedTelemetry = storedTelemetry ?? null;
    this.cachedGeminiSnapshot = storedGemini ?? null;
    // Backfill usage-page channel if migrating from an older single-channel snapshot
    if (snapshot && Object.keys(this.cachedChannels).length === 0) {
      this.cachedChannels = {
        'usage-page': {
          capturedAt: snapshot.capturedAt,
          metrics: snapshot.metrics,
        },
      };
    }
    this.hydrated = true;
  }

  private async clearAccountDataLocked(): Promise<void> {
    await this.storage.setSnapshot(null);
    if (this.storage.setChannels) {
      await this.storage.setChannels(null);
    }
    if (this.storage.setTelemetry) {
      await this.storage.setTelemetry(null);
    }
    this.cachedSnapshot = null;
    this.cachedChannels = {};
    this.cachedTelemetry = null;
  }

  private async handleSnapshotPushLocked(
    message: Record<string, unknown>,
    sender: SenderLike | undefined,
  ): Promise<ExtensionMessageResponse> {
    if (!isAuthorizedContentSender(sender)) {
      return { ok: false, error: 'Unauthorized content sender' };
    }

    const profile = this.cachedTelemetry?.accountProfile?.email;
    if (profile && typeof message.profileKey === 'string' &&
        accountKey(profile.trim().toLowerCase()) !== message.profileKey) {
      return { ok: true, ignoredStale: true };
    }
    const validated = validateSnapshot(message.payload);
    if (!validated) {
      return { ok: false, error: 'Invalid snapshot payload' };
    }

    const channel: UsageSnapshotChannel =
      typeof message.channel === 'string' &&
      VALID_CHANNELS.has(message.channel as UsageSnapshotChannel)
        ? (message.channel as UsageSnapshotChannel)
        : 'usage-page';

    const incomingAccountHash =
      typeof message.accountHash === 'string' && message.accountHash.trim() !== ''
        ? message.accountHash.trim()
        : undefined;

    let existingMeta = this.cachedReadMeta;

    // Detect explicit account switch: clear stale cached state across all channels and accept the new account's snapshot
    const accountSwitched =
      incomingAccountHash !== undefined &&
      this.lastAccountHash !== undefined &&
      incomingAccountHash !== this.lastAccountHash;

    if (accountSwitched) {
      await this.clearAccountDataLocked();
      this.cachedReadMeta = null;
      existingMeta = null;
      this.lastAccountHash = incomingAccountHash;
    } else if (incomingAccountHash !== undefined) {
      this.lastAccountHash = incomingAccountHash;
    }

    const existingChannelEntry = this.cachedChannels[channel];
    let nextChannelCapturedAt = validated.capturedAt;
    let nextChannelMetrics = channel === 'workspace-tokens'
      ? validated.metrics.map(metric => ({ ...metric, observedAt: validated.capturedAt }))
      : validated.metrics;

    if (existingChannelEntry !== undefined) {
      const incomingTs = Date.parse(validated.capturedAt);
      const existingTs = Date.parse(existingChannelEntry.capturedAt);
      const isOlder =
        Number.isFinite(incomingTs) && Number.isFinite(existingTs) && incomingTs < existingTs;

      if (channel === 'conversation-init' && !isOlder) {
        // Feature responses can be partial. An omitted field is not a zero.
        const seen = new Set(nextChannelMetrics.map(metricMergeKey));
        nextChannelMetrics = [...nextChannelMetrics, ...existingChannelEntry.metrics.filter(m =>
          !seen.has(metricMergeKey(m)) && (!m.resetAt || Date.parse(m.resetAt) > incomingTs))];
      }
      if (channel === 'workspace-tokens') {
        // Merge by (period) within workspace-tokens so viewing 7d then 30d keeps both weekly & monthly totals
        const mergedWorkspace = new Map<string, UsageMetric>();
        for (const existingMetric of existingChannelEntry.metrics) {
          mergedWorkspace.set(metricMergeKey(existingMetric), existingMetric);
        }

        let accepted = false;
        for (const incomingMetric of nextChannelMetrics) {
          const key = metricMergeKey(incomingMetric);
          const previousMetric = mergedWorkspace.get(key);
          if (previousMetric && incomingTs < Date.parse(previousMetric.observedAt ?? existingChannelEntry.capturedAt)) continue;
          mergedWorkspace.set(key, incomingMetric);
          accepted = true;
        }
        if (!accepted) return { ok: true, ignoredStale: true };

        nextChannelMetrics = Array.from(mergedWorkspace.values());
        if (isOlder) {
          nextChannelCapturedAt = existingChannelEntry.capturedAt;
        }
      } else if (isOlder) {
        return { ok: true, ignoredStale: true };
      }

      // Deduplicate identical metric payloads for this channel when state is already ready
      const existingFingerprint = computeMetricsFingerprint(existingChannelEntry.metrics);
      const incomingFingerprint = computeMetricsFingerprint(nextChannelMetrics);
      if (channel !== 'workspace-tokens' && existingFingerprint === incomingFingerprint && existingMeta?.state === 'ready') {
        return { ok: true, deduplicated: true };
      }
    }

    // Replace THIS channel (or period-merged workspace-tokens) while keeping independent channels coexisting.
    const nextChannels: UsageChannelSnapshotsV1 = {
      ...this.cachedChannels,
      [channel]: {
        capturedAt: nextChannelCapturedAt,
        metrics: nextChannelMetrics,
      },
    };

    const merged = mergeChannelMetrics(nextChannels);
    const nextSnapshot: UsageSnapshotV1 = {
      schemaVersion: 1,
      source: 'chatgpt-usage-page',
      capturedAt: merged?.capturedAt ?? nextChannelCapturedAt,
      metrics: merged?.metrics ?? nextChannelMetrics,
    };

    const nextMeta: UsageReadMetaV1 = {
      state: 'ready',
      updatedAt: nextSnapshot.capturedAt,
      isPriorReading: false,
    };

    await this.storage.setSnapshot(nextSnapshot);
    if (this.storage.setChannels) {
      await this.storage.setChannels(nextChannels);
    }
    await this.storage.setReadMeta(nextMeta);
    this.cachedChannels = nextChannels;
    this.cachedSnapshot = nextSnapshot;
    this.cachedReadMeta = nextMeta;

    return { ok: true };
  }

  private async handleTelemetryPushLocked(
    message: Record<string, unknown>,
    sender: SenderLike | undefined,
  ): Promise<ExtensionMessageResponse> {
    if (!isAuthorizedContentSender(sender)) {
      return { ok: false, error: 'Unauthorized content sender' };
    }

    const rawPayload = message.payload;
    if (
      !isRecord(rawPayload) ||
      typeof rawPayload.endpoint !== 'string' ||
      (rawPayload.endpoint !== 'account-profile' &&
        rawPayload.endpoint !== 'overview-plan' &&
        !VALID_TELEMETRY_ENDPOINTS.has(rawPayload.endpoint as TelemetryEndpointId)) ||
      !isRecord(rawPayload.data)
    ) {
      return { ok: false, error: 'Invalid telemetry payload' };
    }

    const incomingAccountHash =
      typeof message.accountHash === 'string' && message.accountHash.trim() !== ''
        ? message.accountHash.trim()
        : undefined;

    const accountSwitched =
      incomingAccountHash !== undefined &&
      this.lastAccountHash !== undefined &&
      incomingAccountHash !== this.lastAccountHash;

    if (accountSwitched) {
      await this.clearAccountDataLocked();
      this.cachedReadMeta = null;
      this.lastAccountHash = incomingAccountHash;
    } else if (incomingAccountHash !== undefined) {
      this.lastAccountHash = incomingAccountHash;
    }

    const patch = rawPayload as unknown as TelemetryPatch;
    const storedEmail = this.cachedTelemetry?.accountProfile?.email;
    const oldEmail = typeof storedEmail === 'string' ? storedEmail.trim().toLowerCase() : undefined;
    // Ignore readings sent by a tab that still belongs to another signed-in profile.
    if (oldEmail && typeof message.profileKey === 'string' && message.profileKey !== accountKey(oldEmail)) {
      return { ok: true };
    }
    if (patch.endpoint === 'account-profile' && oldEmail &&
        typeof patch.data.email === 'string' && patch.data.email.includes('@') &&
        oldEmail !== patch.data.email.trim().toLowerCase()) {
      await this.clearAccountDataLocked();
      this.lastAccountHash = undefined;
      this.cachedReadMeta = null;
    }
    const next = cloneTelemetryBase(this.cachedTelemetry);

    // Slow responses must not overwrite a newer observation from another tab.
    const previous = {
      'thread-usage-query-v2': next.threadUsage, 'reset-history': next.resetHistory, 'credit-offers': next.creditOffers,
      subscription: next.subscription, 'auto-top-up': next.topUp,
      'conversation-init': next.conversationInit, 'wham-usage': next.whamUsage,
      'rate-limit-reset-credits': next.resetCreditsDetail, 'storage-usage': next.storageUsage,
    } as Record<string, { capturedAt: string } | undefined>;
    const before = previous[patch.endpoint];
    if (before && Date.parse(before.capturedAt) > Date.parse(patch.data.capturedAt)) return { ok: true };

    switch (patch.endpoint) {
      case 'reset-history':
        next.resetHistory = patch.data;
        break;
      case 'credit-offers':
        next.creditOffers = patch.data;
        break;
      case 'subscription':
        next.subscription = patch.data;
        break;
      case 'auto-top-up':
        next.topUp = patch.data;
        break;
      case 'overview-plan': {
        const { tier, accountHash, capturedAt } = patch.data;
        if (!oldEmail || accountHash !== accountKey(oldEmail) ||
            (tier !== null && parseTier(tier) !== tier) ||
            typeof capturedAt !== 'string' || !Number.isFinite(Date.parse(capturedAt)) ||
            (next.overviewPlan && Date.parse(capturedAt) < Date.parse(next.overviewPlan.capturedAt))) {
          return { ok: false, error: 'Invalid or stale overview plan' };
        }
        next.overviewPlan = { tier, accountHash, capturedAt };
        break;
      }
      case 'account-profile': {
        const prev = next.accountProfile;
        const email =
          typeof patch.data.email === 'string' && patch.data.email.includes('@')
            ? patch.data.email.trim()
            : prev?.email;
        const nickname =
          typeof patch.data.nickname === 'string' && patch.data.nickname.trim() !== ''
            ? patch.data.nickname.trim()
            : prev?.nickname;
        const avatarUrl =
          typeof patch.data.avatarUrl === 'string' &&
          patch.data.avatarUrl.startsWith('https://') &&
          patch.data.avatarUrl.length <= 1024
            ? patch.data.avatarUrl
            : prev?.avatarUrl;
        if (email || nickname || avatarUrl) {
          next.accountProfile = {
            ...(email ? { email } : {}),
            ...(nickname ? { nickname } : {}),
            ...(avatarUrl ? { avatarUrl } : {}),
            capturedAt: patch.data.capturedAt || new Date().toISOString(),
          };
        }
        break;
      }
      case 'conversation-init': {
        const entry = patch.data.limitsProgress.find(e => e.recognizedId === 'image-generation');
        const previousInit = next.conversationInit;
        if (!next.imageReading && previousInit) {
          const old = previousInit.limitsProgress.find(e => e.recognizedId === 'image-generation');
          if (old) next.imageReading = { capturedAt: previousInit.capturedAt, entry: old };
        }
        if (entry) {
          next.imageReading = { capturedAt: patch.data.capturedAt, entry };
          delete next.imageError;
        }
        next.conversationInit = !patch.data.defaultModel && next.conversationInit?.defaultModel
          ? { ...patch.data, defaultModel: next.conversationInit.defaultModel }
          : patch.data;
        break;
      }
      case 'wham-usage':
        next.whamUsage = patch.data;
        break;
      case 'rate-limit-reset-credits':
        next.resetCreditsDetail = patch.data;
        break;
      case 'credit-usage-events': {
        const incomingEvents = Array.isArray(patch.data.events) ? patch.data.events : [];
        const existingEvents = next.creditUsageEvents?.events ?? [];
        next.creditUsageEvents = {
          capturedAt: patch.data.capturedAt,
          events: mergeCreditUsageEvents(existingEvents, incomingEvents),
        };
        break;
      }
      case 'storage-usage':
        next.storageUsage = patch.data;
        break;
      case 'daily-workspace-usage-counts': {
        const windowKey = patch.data.window?.windowKey;
        if (typeof windowKey !== 'string' || windowKey.trim() === '') {
          return { ok: false, error: 'Invalid workspace usage windowKey' };
        }
        const previousWindow = next.workspaceUsageWindows[windowKey];
        if (previousWindow && Date.parse(previousWindow.capturedAt) > Date.parse(patch.data.capturedAt))
          return { ok: true, ignoredStale: true };
        next.workspaceUsageWindows[windowKey] = patch.data;
        next.workspaceUsageWindows = pruneWindowRecord(next.workspaceUsageWindows);
        break;
      }
      case 'daily-token-usage-breakdown': {
        const windowKey = patch.data.window?.windowKey;
        if (typeof windowKey !== 'string' || windowKey.trim() === '') {
          return { ok: false, error: 'Invalid usage breakdown windowKey' };
        }
        const previousWindow = next.usageBreakdownWindows[windowKey];
        if (previousWindow && Date.parse(previousWindow.capturedAt) > Date.parse(patch.data.capturedAt))
          return { ok: true, ignoredStale: true };
        next.usageBreakdownWindows[windowKey] = patch.data;
        next.usageBreakdownWindows = pruneWindowRecord(next.usageBreakdownWindows);
        break;
      }
      case 'daily-plugin-usage-metrics': {
        const windowKey = patch.data.window?.windowKey;
        if (typeof windowKey !== 'string' || windowKey.trim() === '') {
          return { ok: false, error: 'Invalid plugin metrics windowKey' };
        }
        const previousWindow = next.pluginMetricsWindows[windowKey];
        if (previousWindow && Date.parse(previousWindow.capturedAt) > Date.parse(patch.data.capturedAt))
          return { ok: true, ignoredStale: true };
        next.pluginMetricsWindows[windowKey] = patch.data;
        next.pluginMetricsWindows = pruneWindowRecord(next.pluginMetricsWindows);
        break;
      }
      case 'daily-skill-usage-metrics': {
        const windowKey = patch.data.window?.windowKey;
        if (typeof windowKey !== 'string' || windowKey.trim() === '') {
          return { ok: false, error: 'Invalid skill metrics windowKey' };
        }
        const previousWindow = next.skillMetricsWindows[windowKey];
        if (previousWindow && Date.parse(previousWindow.capturedAt) > Date.parse(patch.data.capturedAt))
          return { ok: true, ignoredStale: true };
        next.skillMetricsWindows[windowKey] = patch.data;
        next.skillMetricsWindows = pruneWindowRecord(next.skillMetricsWindows);
        break;
      }
      case 'thread-usage-query-v2': {
        const titles = new Map(next.threadUsage?.threads.map(row => [row.threadKey, row.title]));
        next.threadUsage = {
          ...patch.data,
          threads: patch.data.threads.map(row => {
            const title = cleanThreadTitle(row.title) ?? cleanThreadTitle(titles.get(row.threadKey));
            return title ? { ...row, title } : row;
          }),
        };
        break;
      }
      case 'plan-limit-history':
        next.planLimitHistory = patch.data;
        break;
    }

    if (next.lastHttpError?.endpoint === patch.endpoint) {
      delete next.lastHttpError;
    }

    const patchCapturedAt =
      typeof patch.data.capturedAt === 'string' && patch.data.capturedAt.trim() !== ''
        ? patch.data.capturedAt.trim()
        : new Date().toISOString();
    next.updatedAt = patchCapturedAt;

    if (this.storage.setTelemetry) {
      await this.storage.setTelemetry(next);
    }
    this.cachedTelemetry = next;
    return { ok: true };
  }

  private async handleHttpStatusLocked(
    message: Record<string, unknown>,
    sender: SenderLike | undefined,
  ): Promise<ExtensionMessageResponse> {
    if (!isAuthorizedContentSender(sender)) {
      return { ok: false, error: 'Unauthorized content sender' };
    }

    const payload = message.payload;
    if (
      !isRecord(payload) ||
      typeof payload.endpoint !== 'string' ||
      !VALID_TELEMETRY_ENDPOINTS.has(payload.endpoint as TelemetryEndpointId) ||
      typeof payload.status !== 'number' ||
      !Number.isFinite(payload.status) ||
      typeof payload.observedAt !== 'string' ||
      payload.observedAt.trim() === '' ||
      typeof payload.kind !== 'string' ||
      !VALID_HTTP_STATUS_KINDS.has(payload.kind as EndpointHttpStatusInfo['kind'])
    ) {
      return { ok: false, error: 'Invalid HTTP status payload' };
    }

    const statusInfo: EndpointHttpStatusInfo = {
      endpoint: payload.endpoint as TelemetryEndpointId,
      status: payload.status,
      observedAt: payload.observedAt.trim(),
      kind: payload.kind as EndpointHttpStatusInfo['kind'],
    };

    // Preserve all existing cached telemetry & snapshot data; only record lastHttpError
    const nextTelemetry = cloneTelemetryBase(this.cachedTelemetry);
    if (statusInfo.status === 401) delete nextTelemetry.overviewPlan;
    if (statusInfo.endpoint === 'conversation-init') {
      nextTelemetry.imageError = statusInfo;
    }
    nextTelemetry.lastHttpError = statusInfo;
    nextTelemetry.updatedAt = statusInfo.observedAt;

    if (this.storage.setTelemetry) {
      await this.storage.setTelemetry(nextTelemetry);
    }
    this.cachedTelemetry = nextTelemetry;

    if (statusInfo.status === 401) {
      const meta: UsageReadMetaV1 = {
        state: 'signed-out',
        updatedAt: statusInfo.observedAt,
        note: 'HTTP 401',
      };
      await this.storage.setReadMeta(meta);
      this.cachedReadMeta = meta;
    } else if (statusInfo.status === 403 || statusInfo.status === 429) {
      const existingState: UsageReadState =
        this.cachedReadMeta?.state ?? (this.cachedSnapshot ? 'ready' : 'waiting-for-usage');
      const meta: UsageReadMetaV1 = {
        state: existingState,
        updatedAt: statusInfo.observedAt,
        ...(this.cachedReadMeta?.isPriorReading !== undefined
          ? { isPriorReading: this.cachedReadMeta.isPriorReading }
          : {}),
        note: `HTTP ${statusInfo.status}`,
      };
      await this.storage.setReadMeta(meta);
      this.cachedReadMeta = meta;
    }

    return { ok: true };
  }

  private async handleStateUpdateLocked(
    message: Record<string, unknown>,
    sender: SenderLike | undefined,
  ): Promise<ExtensionMessageResponse> {
    if (!isAuthorizedContentSender(sender)) {
      return { ok: false, error: 'Unauthorized content sender' };
    }

    const payload = message.payload;
    if (!isRecord(payload)) {
      return { ok: false, error: 'Invalid state update payload' };
    }

    const state = payload.state;
    const updatedAt = payload.updatedAt;
    if (typeof state !== 'string' || !VALID_READ_STATES.has(state as UsageReadState)) {
      return { ok: false, error: 'Invalid read state' };
    }
    if (typeof updatedAt !== 'string' || updatedAt.trim() === '') {
      return { ok: false, error: 'Invalid updatedAt timestamp' };
    }

    const incomingAccountHash =
      typeof payload.accountHash === 'string' && payload.accountHash.trim() !== ''
        ? payload.accountHash.trim()
        : undefined;
    const note =
      typeof payload.note === 'string' && payload.note.trim() !== ''
        ? payload.note.trim()
        : undefined;

    const readState = state as UsageReadState;

    // Detect explicit account switch during non-ready state transitions
    if (
      incomingAccountHash !== undefined &&
      this.lastAccountHash !== undefined &&
      incomingAccountHash !== this.lastAccountHash
    ) {
      await this.clearAccountDataLocked();
      this.lastAccountHash = incomingAccountHash;
    } else if (incomingAccountHash !== undefined) {
      this.lastAccountHash = incomingAccountHash;
    }

    if (readState === 'signed-out') {
      await this.clearAccountDataLocked();
      this.lastAccountHash = undefined;

      const meta: UsageReadMetaV1 = {
        state: 'signed-out',
        updatedAt: updatedAt.trim(),
        ...(note ? { note } : {}),
      };
      await this.storage.setReadMeta(meta);
      this.cachedReadMeta = meta;
      return { ok: true };
    }

    // For reading / waiting-for-usage / unrecognized: preserve stored snapshot, update readMeta only
    const hasPriorSnapshot = this.cachedSnapshot !== null;
    const accountUnverifiable =
      incomingAccountHash === undefined || this.lastAccountHash === undefined;

    const meta: UsageReadMetaV1 = {
      state: readState,
      updatedAt: updatedAt.trim(),
      ...(hasPriorSnapshot && readState !== 'ready' && accountUnverifiable
        ? { isPriorReading: true }
        : {}),
      ...(note ? { note } : {}),
    };

    await this.storage.setReadMeta(meta);
    this.cachedReadMeta = meta;
    return { ok: true };
  }

  private async handleClearDataLocked(
    sender: SenderLike | undefined,
  ): Promise<ExtensionMessageResponse> {
    if (!isAuthorizedExtensionSender(sender, this.runtimeId)) {
      return { ok: false, error: 'Unauthorized extension sender' };
    }

    await this.storage.clearLocalQuotaData();
    if (this.storage.setTelemetry) {
      await this.storage.setTelemetry(null);
    }
    if (this.storage.clearGeminiData) {
      await this.storage.clearGeminiData();
    } else if (this.storage.setGeminiSnapshot) {
      await this.storage.setGeminiSnapshot(null);
    }
    this.cachedSnapshot = null;
    this.cachedChannels = {};
    this.cachedTelemetry = null;
    this.cachedGeminiSnapshot = null;
    this.lastAccountHash = undefined;
    this.cachedReadMeta = await this.storage.getReadMeta();

    return { ok: true };
  }

  private async handleGeminiClearDataLocked(
    sender: SenderLike | undefined,
  ): Promise<ExtensionMessageResponse> {
    if (!isAuthorizedExtensionSender(sender, this.runtimeId)) {
      return { ok: false, error: 'Unauthorized extension sender' };
    }

    if (this.storage.clearGeminiData) {
      await this.storage.clearGeminiData();
    } else if (this.storage.setGeminiSnapshot) {
      await this.storage.setGeminiSnapshot(null);
    }
    this.cachedGeminiSnapshot = null;
    return { ok: true };
  }

  private async handlePlatformTabActiveLocked(
    message: Record<string, unknown>,
    sender: SenderLike | undefined,
  ): Promise<ExtensionMessageResponse> {
    const platform = message.platform;
    if (platform !== 'chatgpt' && platform !== 'gemini') {
      return { ok: false, error: 'Invalid platform' };
    }

    const authorized =
      platform === 'chatgpt'
        ? isAuthorizedContentSender(sender)
        : isAuthorizedGeminiSender(sender);
    if (!authorized) {
      return { ok: false, error: 'Unauthorized platform tab sender' };
    }

    const settings = this.storage.getSettings
      ? await this.storage.getSettings()
      : DEFAULT_SETTINGS;

    if (!settings.enableGeminiStats) {
      if (this.storage.setActivePlatform) {
        await this.storage.setActivePlatform('chatgpt');
      }
      return { ok: true };
    }

    if (settings.autoSwitchPlatform && this.storage.setActivePlatform) {
      await this.storage.setActivePlatform(platform);
    }

    return { ok: true };
  }

  /**
   * Internal helper used by the background Service Worker after async same-session fetches.
   */
  applyInternalGeminiPatch(patch: GeminiTelemetryPatch): Promise<ExtensionMessageResponse> {
    return this.enqueue(async () => {
      if (!this.hydrated) {
        await this.hydrateLocked();
      }
      const syntheticSender: SenderLike = {
        tab: { id: -1 } as chrome.tabs.Tab,
        url:
          patch.source === 'google-one-credits'
            ? 'https://one.google.com/ai/activity'
            : 'https://gemini.google.com/usage',
        origin:
          patch.source === 'google-one-credits'
            ? 'https://one.google.com'
            : 'https://gemini.google.com',
      };
      return this.handleGeminiTelemetryPushLocked({ payload: patch }, syntheticSender);
    });
  }

  private async handleGeminiTelemetryPushLocked(
    message: Record<string, unknown>,
    sender: SenderLike | undefined,
  ): Promise<ExtensionMessageResponse> {
    if (!isAuthorizedGeminiSender(sender)) {
      return { ok: false, error: 'Unauthorized Gemini sender' };
    }

    const rawPayload = message.payload;
    if (
      !isRecord(rawPayload) ||
      (rawPayload.source !== 'gemini-usage' &&
        rawPayload.source !== 'google-one-credits' &&
        rawPayload.source !== 'gemini-profile') ||
      !isRecord(rawPayload.data)
    ) {
      return { ok: false, error: 'Invalid Gemini telemetry payload' };
    }

    const senderUrl = sender?.url ?? sender?.origin ?? '';
    const senderHost = parseGeminiHttpsHostname(senderUrl);
    if (
      (rawPayload.source === 'gemini-usage' && senderHost !== 'gemini.google.com') ||
      (rawPayload.source === 'google-one-credits' && senderHost !== 'one.google.com')
    ) {
      return { ok: false, error: 'Gemini source/host mismatch' };
    }

    const prev = this.cachedGeminiSnapshot;

    if (rawPayload.source === 'gemini-profile') {
      const rawProfile = rawPayload.data.profile;
      if (!isRecord(rawProfile) || typeof rawProfile.capturedAt !== 'string') {
        return { ok: false, error: 'Invalid Gemini profile payload' };
      }
      const prevProfile = prev?.accountProfile;
      const email =
        typeof rawProfile.email === 'string' && rawProfile.email.includes('@')
          ? rawProfile.email.trim()
          : prevProfile?.email;
      const nickname =
        typeof rawProfile.nickname === 'string' && rawProfile.nickname.trim() !== ''
          ? rawProfile.nickname.trim()
          : prevProfile?.nickname;
      const avatarUrl =
        typeof rawProfile.avatarUrl === 'string' && rawProfile.avatarUrl.startsWith('https://')
          ? rawProfile.avatarUrl
          : prevProfile?.avatarUrl;
      const planBadge =
        typeof rawPayload.data.planBadge === 'string' && rawPayload.data.planBadge.trim() !== ''
          ? rawPayload.data.planBadge.trim()
          : prev?.planBadge;

      const nextSnapshot: GeminiSnapshotV1 = {
        schemaVersion: 1,
        observedAt: prev?.observedAt ?? rawProfile.capturedAt,
        ...(email || nickname || avatarUrl
          ? {
              accountProfile: {
                capturedAt: rawProfile.capturedAt,
                ...(email ? { email } : {}),
                ...(nickname ? { nickname } : {}),
                ...(avatarUrl ? { avatarUrl } : {}),
              },
            }
          : {}),
        ...(planBadge ? { planBadge } : {}),
        ...(typeof prev?.accountMismatchWarning === 'boolean'
          ? { accountMismatchWarning: prev.accountMismatchWarning }
          : {}),
        ...(prev?.geminiUsage ? { geminiUsage: prev.geminiUsage } : {}),
        ...(prev?.googleOneAiCredits ? { googleOneAiCredits: prev.googleOneAiCredits } : {}),
      };

      if (this.storage.setGeminiSnapshot) {
        await this.storage.setGeminiSnapshot(nextSnapshot);
      }
      this.cachedGeminiSnapshot = nextSnapshot;
      return { ok: true };
    }

    const rawData = rawPayload.data;
    if (
      typeof rawData.sourceUrl !== 'string' ||
      typeof rawData.observedAt !== 'string' ||
      rawData.observedAt.trim() === '' ||
      typeof rawData.status !== 'string' ||
      !VALID_GEMINI_STATUSES.has(rawData.status as GeminiSourceStatus)
    ) {
      return { ok: false, error: 'Invalid Gemini data fields' };
    }

    const incomingStatus = rawData.status as GeminiSourceStatus;
    const incomingObservedAt = rawData.observedAt.trim();

    let nextGeminiUsage: GeminiUsageData | undefined = prev?.geminiUsage;
    let nextGoogleOne: GoogleOneAiCreditsData | undefined = prev?.googleOneAiCredits;
    let preservedPriorAvailable = false;

    if (rawPayload.source === 'gemini-usage') {
      if (incomingStatus === 'signed-out') {
        nextGeminiUsage = {
          sourceUrl: rawData.sourceUrl,
          status: 'signed-out',
          observedAt: incomingObservedAt,
          periods: [],
        };
      } else if (
        GEMINI_TRANSIENT_STATUSES.has(incomingStatus) &&
        prev?.geminiUsage?.status === 'available'
      ) {
        // Preserve previous valid quota snapshot during transient loading/waiting/unrecognized states
        preservedPriorAvailable = true;
      } else {
        const periods: GeminiUsagePeriod[] = Array.isArray(rawData.periods)
          ? rawData.periods
              .filter((p): p is Record<string, unknown> => isRecord(p))
              .filter(
                (p) =>
                  typeof p.periodId === 'string' &&
                  VALID_GEMINI_PERIOD_IDS.has(p.periodId as GeminiPeriodId) &&
                  typeof p.usedPercent === 'number' &&
                  Number.isFinite(p.usedPercent) &&
                  typeof p.remainingPercent === 'number' &&
                  Number.isFinite(p.remainingPercent),
              )
              .map((p) => ({
                periodId: p.periodId as GeminiPeriodId,
                windowSeconds:
                  typeof p.windowSeconds === 'number' && Number.isFinite(p.windowSeconds)
                    ? p.windowSeconds
                    : null,
                usedPercent: p.usedPercent as number,
                remainingPercent: p.remainingPercent as number,
                ...(typeof p.resetTimeText === 'string' && p.resetTimeText.trim() !== ''
                  ? { resetTimeText: p.resetTimeText.trim() }
                  : {}),
                resetAt:
                  typeof p.resetAt === 'string' && p.resetAt.trim() !== ''
                    ? p.resetAt.trim()
                    : null,
              }))
          : [];

        nextGeminiUsage = {
          sourceUrl: rawData.sourceUrl,
          status: incomingStatus,
          observedAt: incomingObservedAt,
          ...(typeof rawData.planBadge === 'string' && rawData.planBadge.trim() !== ''
            ? { planBadge: rawData.planBadge.trim() }
            : {}),
          ...(typeof rawData.freshnessText === 'string' && rawData.freshnessText.trim() !== ''
            ? { freshnessText: rawData.freshnessText.trim() }
            : {}),
          periods,
          ...(typeof rawData.accountHash === 'string' && rawData.accountHash.trim() !== ''
            ? { accountHash: rawData.accountHash.trim() }
            : {}),
        };
      }
    } else {
      if (incomingStatus === 'signed-out') {
        nextGoogleOne = {
          sourceUrl: rawData.sourceUrl,
          status: 'signed-out',
          observedAt: incomingObservedAt,
          balance: undefined,
          personalActivityState: 'missing',
          familyActivityState: 'missing',
        };
      } else if (
        GEMINI_TRANSIENT_STATUSES.has(incomingStatus) &&
        prev?.googleOneAiCredits?.status === 'available'
      ) {
        // Preserve previous valid AI credits balance/activities during transient states
        preservedPriorAvailable = true;
      } else {
        const parseActivities = (val: unknown): GoogleOneActivityItem[] | undefined => {
          if (!Array.isArray(val)) return undefined;
          const items: GoogleOneActivityItem[] = [];
          for (const rawItem of val) {
            if (!isRecord(rawItem)) continue;
            const item: GoogleOneActivityItem = {};
            if (typeof rawItem.timeText === 'string' && rawItem.timeText.trim() !== '') {
              item.timeText = rawItem.timeText.trim();
            }
            if (typeof rawItem.product === 'string' && rawItem.product.trim() !== '') {
              item.product = rawItem.product.trim();
            }
            if (typeof rawItem.deltaText === 'string' && rawItem.deltaText.trim() !== '') {
              item.deltaText = rawItem.deltaText.trim();
            }
            if (item.timeText || item.product || item.deltaText) {
              items.push(item);
            }
          }
          return items.length > 0 ? items : undefined;
        };

        const personalActivityState: GoogleOneActivityState =
          typeof rawData.personalActivityState === 'string' &&
          VALID_GOOGLE_ONE_ACTIVITY_STATES.has(
            rawData.personalActivityState as GoogleOneActivityState,
          )
            ? (rawData.personalActivityState as GoogleOneActivityState)
            : 'missing';

        const familyActivityState: GoogleOneActivityState =
          typeof rawData.familyActivityState === 'string' &&
          VALID_GOOGLE_ONE_ACTIVITY_STATES.has(
            rawData.familyActivityState as GoogleOneActivityState,
          )
            ? (rawData.familyActivityState as GoogleOneActivityState)
            : 'missing';

        const personalActivities = parseActivities(rawData.personalActivities);
        const familyActivities = parseActivities(rawData.familyActivities);

        nextGoogleOne = {
          sourceUrl: rawData.sourceUrl,
          status: incomingStatus,
          observedAt: incomingObservedAt,
          ...(typeof rawData.balance === 'number' && Number.isFinite(rawData.balance)
            ? { balance: rawData.balance }
            : {}),
          personalActivityState,
          familyActivityState,
          ...(personalActivities ? { personalActivities } : {}),
          ...(familyActivities ? { familyActivities } : {}),
          ...(typeof rawData.accountHash === 'string' && rawData.accountHash.trim() !== ''
            ? { accountHash: rawData.accountHash.trim() }
            : {}),
        };
      }
    }

    const usageHash = nextGeminiUsage?.accountHash?.trim() || undefined;
    const creditsHash = nextGoogleOne?.accountHash?.trim() || undefined;
    const accountMismatchWarning = Boolean(
      usageHash && creditsHash && usageHash !== creditsHash,
    );

    const resolvedPlanBadge = nextGeminiUsage?.planBadge ?? prev?.planBadge;
    const nextSnapshot: GeminiSnapshotV1 = {
      schemaVersion: 1,
      observedAt: preservedPriorAvailable ? (prev?.observedAt ?? incomingObservedAt) : incomingObservedAt,
      ...(prev?.accountProfile ? { accountProfile: prev.accountProfile } : {}),
      ...(resolvedPlanBadge ? { planBadge: resolvedPlanBadge } : {}),
      accountMismatchWarning,
      ...(nextGeminiUsage ? { geminiUsage: nextGeminiUsage } : {}),
      ...(nextGoogleOne ? { googleOneAiCredits: nextGoogleOne } : {}),
    };

    if (this.storage.setGeminiSnapshot) {
      await this.storage.setGeminiSnapshot(nextSnapshot);
    }
    this.cachedGeminiSnapshot = nextSnapshot;

    return { ok: true };
  }
}
