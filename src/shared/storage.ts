// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import {
  DEFAULT_PREVIEW_STATE,
  DEFAULT_SETTINGS,
  SKYDIVE_PLANS,
  type UsageFeatureToggles,
  STORAGE_KEYS,
  type ActivePlatform,
  type LanguagePreference,
  type ThemePreference,
  type UsageChannelSnapshotsV1,
  type UsagePreviewStateV1,
  type UsageReadMetaV1,
  type UsageReadState,
  type UsageSettingsV1,
  type UsageSnapshotChannel,
  type UsageSnapshotV1,
} from './types';
import type {
  GeminiPeriodId,
  GeminiSnapshotV1,
  GeminiSourceStatus,
  GeminiUsageData,
  GeminiUsagePeriod,
  GoogleOneActivityItem,
  GoogleOneActivityState,
  GoogleOneAiCreditsData,
} from './geminiTypes';
import type { UsageTelemetryV1 } from './telemetryTypes';
import { validateSnapshot, validateUsageMetric } from './validation';

const VALID_GEMINI_STATUSES = new Set<GeminiSourceStatus>([
  'available',
  'waiting',
  'loading',
  'signed-out',
  'unrecognized',
]);

const VALID_GEMINI_PERIOD_IDS = new Set<GeminiPeriodId>(['five_hour', 'weekly', 'other']);

const VALID_ACTIVITY_STATES = new Set<GoogleOneActivityState>([
  'empty',
  'has-activity',
  'missing',
]);

const VALID_READ_STATES = new Set<UsageReadState>([
  'waiting-for-usage',
  'reading',
  'ready',
  'signed-out',
  'unrecognized',
]);

const VALID_THEMES = new Set<ThemePreference>(['light', 'dark', 'system']);

const VALID_LANGUAGES = new Set<LanguagePreference>([
  'system',
  'zh-CN',
  'zh-TW',
  'en',
  'ja',
  'ko',
]);

export type StorageKey = (typeof STORAGE_KEYS)[keyof typeof STORAGE_KEYS];
export type StorageChangesMap = Partial<Record<StorageKey, chrome.storage.StorageChange>>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getLocalArea(): chrome.storage.StorageArea {
  return chrome.storage.local;
}

/**
 * Reads and validates the stored `UsageSnapshotV1` from `chrome.storage.local`.
 */
export async function getStoredSnapshot(): Promise<UsageSnapshotV1 | null> {
  const result = await getLocalArea().get(STORAGE_KEYS.SNAPSHOT);
  return validateSnapshot(result[STORAGE_KEYS.SNAPSHOT]);
}

/**
 * Persists a `UsageSnapshotV1` into `chrome.storage.local`.
 */
export async function setStoredSnapshot(snapshot: UsageSnapshotV1): Promise<void> {
  await getLocalArea().set({ [STORAGE_KEYS.SNAPSHOT]: snapshot });
}

/**
 * Reads `UsageReadMetaV1` from `chrome.storage.local`, or `null` if absent or malformed.
 */
export async function getStoredReadMeta(): Promise<UsageReadMetaV1 | null> {
  const result = await getLocalArea().get(STORAGE_KEYS.READ_META);
  const raw = result[STORAGE_KEYS.READ_META];
  if (!isRecord(raw)) {
    return null;
  }
  if (typeof raw.state !== 'string' || !VALID_READ_STATES.has(raw.state as UsageReadState)) {
    return null;
  }
  if (typeof raw.updatedAt !== 'string' || raw.updatedAt.trim() === '') {
    return null;
  }

  const meta: UsageReadMetaV1 = {
    state: raw.state as UsageReadState,
    updatedAt: raw.updatedAt,
  };
  if (typeof raw.isPriorReading === 'boolean') {
    meta.isPriorReading = raw.isPriorReading;
  }
  if (typeof raw.note === 'string') {
    meta.note = raw.note;
  }
  return meta;
}

/**
 * Persists `UsageReadMetaV1` into `chrome.storage.local`.
 */
export async function setStoredReadMeta(meta: UsageReadMetaV1): Promise<void> {
  await getLocalArea().set({ [STORAGE_KEYS.READ_META]: meta });
}

/**
 * Reads `UsageSettingsV1` from `chrome.storage.local`, falling back to `DEFAULT_SETTINGS`.
 */
export async function getStoredSettings(): Promise<UsageSettingsV1> {
  const result = await getLocalArea().get(STORAGE_KEYS.SETTINGS);
  const raw = result[STORAGE_KEYS.SETTINGS];
  if (!isRecord(raw)) {
    return { ...DEFAULT_SETTINGS };
  }
  const theme =
    typeof raw.theme === 'string' && VALID_THEMES.has(raw.theme as ThemePreference)
      ? (raw.theme as ThemePreference)
      : DEFAULT_SETTINGS.theme;
  const language =
    typeof raw.language === 'string' && VALID_LANGUAGES.has(raw.language as LanguagePreference)
      ? (raw.language as LanguagePreference)
      : DEFAULT_SETTINGS.language;
  const boolOrDefault = (key: keyof UsageFeatureToggles, legacy?: keyof UsageFeatureToggles): boolean =>
    typeof raw[key] === 'boolean' ? raw[key] as boolean :
      legacy && typeof raw[legacy] === 'boolean' ? raw[legacy] as boolean : DEFAULT_SETTINGS[key];

  return {
    theme,
    language,
    middleCard: raw.middleCard === 'deep-research' ? 'deep-research' : DEFAULT_SETTINGS.middleCard,
    skydivePlan: SKYDIVE_PLANS.find((plan) => plan === raw.skydivePlan) ?? DEFAULT_SETTINGS.skydivePlan,
    showPopupModel: boolOrDefault('showPopupModel'),
    showPopupWeekly: boolOrDefault('showPopupWeekly'),
    showPopupMiddle: boolOrDefault('showPopupMiddle'),
    showPopupImage: boolOrDefault('showPopupImage'),
    showPopupReset: boolOrDefault('showPopupReset'),
    showPopupSubscription: typeof raw.showPopupSubscription === 'boolean'
      ? raw.showPopupSubscription : boolOrDefault('showPopupAccount'),
    showPopupAccount: boolOrDefault('showPopupAccount'),
    showPopupTokenRow: boolOrDefault('showPopupTokenRow'),
    showPopupTelemetryStrip: boolOrDefault('showPopupTelemetryStrip'),
    enableJsonExport: boolOrDefault('enableJsonExport'),
    showSidePanelAccount: boolOrDefault('showSidePanelAccount', 'showPopupAccount'),
    showSidePanelTokenRow: boolOrDefault('showSidePanelTokenRow', 'showPopupTokenRow'),
    showSidePanelWeekly: boolOrDefault('showSidePanelWeekly'),
    showSidePanelMiddle: boolOrDefault('showSidePanelMiddle'),
    showSidePanelImage: boolOrDefault('showSidePanelImage'),
    showSidePanelReset: boolOrDefault('showSidePanelReset'),
    showSidePanelSubscription: boolOrDefault('showSidePanelSubscription', 'showSidePanelRealtimeAndCredits'),
    showSidePanelModel: boolOrDefault('showSidePanelModel', 'showSidePanelRealtimeAndCredits'),
    showSidePanelOffers: boolOrDefault('showSidePanelOffers', 'showSidePanelRealtimeAndCredits'),
    showSidePanelResetHistory: boolOrDefault('showSidePanelResetHistory', 'showSidePanelRealtimeAndCredits'),
    showSidePanelLimits: boolOrDefault('showSidePanelLimits'),
    showSidePanelCredits: boolOrDefault('showSidePanelCredits'),
    showSidePanelCreditEvents: boolOrDefault('showSidePanelCreditEvents'),
    showSidePanelSeven: boolOrDefault('showSidePanelSeven'),
    showSidePanelThirty: boolOrDefault('showSidePanelThirty'),
    showSidePanelCustom: boolOrDefault('showSidePanelCustom'),
    showSidePanelWorkspace: boolOrDefault('showSidePanelWorkspace'),
    showSidePanelBreakdown: boolOrDefault('showSidePanelBreakdown'),
    showSidePanelTools: boolOrDefault('showSidePanelTools'),
    showSidePanelHistory: boolOrDefault('showSidePanelHistory', 'showSidePanelAnalytics'),
    showSidePanelChats: boolOrDefault('showSidePanelChats', 'showSidePanelAnalytics'),
    showSidePanelSpeed: boolOrDefault('showSidePanelSpeed'),
    showSidePanelEffort: boolOrDefault('showSidePanelEffort'),
    showSidePanelChatList: boolOrDefault('showSidePanelChatList'),
    showSidePanelTitles: boolOrDefault('showSidePanelTitles'),
    showSidePanelQuickLinks: boolOrDefault('showSidePanelQuickLinks'),
    showSidePanelRealtimeAndCredits: boolOrDefault('showSidePanelRealtimeAndCredits'),
    showSidePanelStorage: boolOrDefault('showSidePanelStorage'),
    showSidePanelAnalytics: boolOrDefault('showSidePanelAnalytics'),
    showSidePanelTokenSummary: boolOrDefault('showSidePanelTokenSummary'),
    enableGeminiStats: boolOrDefault('enableGeminiStats'),
    showPlatformSwitchButton: boolOrDefault('showPlatformSwitchButton'),
    autoSwitchPlatform: boolOrDefault('autoSwitchPlatform'),
    showGeminiFiveHour: boolOrDefault('showGeminiFiveHour'),
    showGeminiWeekly: boolOrDefault('showGeminiWeekly'),
    showGeminiAiCredits: boolOrDefault('showGeminiAiCredits'),
  };
}

/**
 * Persists `UsageSettingsV1` into `chrome.storage.local`.
 */
export async function setStoredSettings(settings: UsageSettingsV1): Promise<void> {
  await getLocalArea().set({ [STORAGE_KEYS.SETTINGS]: settings });
}

/**
 * Reads `UsagePreviewStateV1` from `chrome.storage.local`, falling back to `DEFAULT_PREVIEW_STATE`.
 */
export async function getStoredPreviewState(): Promise<UsagePreviewStateV1> {
  const result = await getLocalArea().get(STORAGE_KEYS.PREVIEW);
  const raw = result[STORAGE_KEYS.PREVIEW];
  if (!isRecord(raw)) {
    return { ...DEFAULT_PREVIEW_STATE };
  }
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : DEFAULT_PREVIEW_STATE.enabled,
    weeklyPercent:
      typeof raw.weeklyPercent === 'string' ? raw.weeklyPercent : DEFAULT_PREVIEW_STATE.weeklyPercent,
    deepResearchRemaining:
      typeof raw.deepResearchRemaining === 'string'
        ? raw.deepResearchRemaining
        : DEFAULT_PREVIEW_STATE.deepResearchRemaining,
    deepResearchLimit:
      typeof raw.deepResearchLimit === 'string'
        ? raw.deepResearchLimit
        : DEFAULT_PREVIEW_STATE.deepResearchLimit,
    imageGenRemaining:
      typeof raw.imageGenRemaining === 'string'
        ? raw.imageGenRemaining
        : DEFAULT_PREVIEW_STATE.imageGenRemaining,
    imageGenLimit:
      typeof raw.imageGenLimit === 'string' ? raw.imageGenLimit : DEFAULT_PREVIEW_STATE.imageGenLimit,
    weeklyTokensUsed:
      typeof raw.weeklyTokensUsed === 'string'
        ? raw.weeklyTokensUsed
        : DEFAULT_PREVIEW_STATE.weeklyTokensUsed,
    monthlyTokensUsed:
      typeof raw.monthlyTokensUsed === 'string'
        ? raw.monthlyTokensUsed
        : DEFAULT_PREVIEW_STATE.monthlyTokensUsed,
  };
}

/**
 * Persists `UsagePreviewStateV1` into `chrome.storage.local`.
 */
export async function setStoredPreviewState(preview: UsagePreviewStateV1): Promise<void> {
  await getLocalArea().set({ [STORAGE_KEYS.PREVIEW]: preview });
}

/**
 * Reads persisted per-channel metric snapshots across all supported channels.
 */
export async function getStoredChannelSnapshots(): Promise<UsageChannelSnapshotsV1> {
  const result = await getLocalArea().get(STORAGE_KEYS.CHANNELS);
  const raw = result[STORAGE_KEYS.CHANNELS];
  if (!isRecord(raw)) {
    return {};
  }

  const out: UsageChannelSnapshotsV1 = {};
  const channels: UsageSnapshotChannel[] = [
    'usage-page',
    'conversation-init',
    'wham-usage',
    'workspace-tokens',
  ];
  for (const channel of channels) {
    const entry = raw[channel];
    if (!isRecord(entry) || typeof entry.capturedAt !== 'string' || !Array.isArray(entry.metrics)) {
      continue;
    }
    const validMetrics = entry.metrics
      .map((item) => validateUsageMetric(item))
      .filter((m): m is NonNullable<typeof m> => m !== null);
    if (validMetrics.length > 0) {
      out[channel] = {
        capturedAt: entry.capturedAt,
        metrics: validMetrics,
      };
    }
  }
  return out;
}

/**
 * Persists per-channel metric snapshots into `chrome.storage.local`.
 */
export async function setStoredChannelSnapshots(
  channels: UsageChannelSnapshotsV1 | null,
): Promise<void> {
  if (channels === null || Object.keys(channels).length === 0) {
    await getLocalArea().remove(STORAGE_KEYS.CHANNELS);
    return;
  }
  await getLocalArea().set({ [STORAGE_KEYS.CHANNELS]: channels });
}

/**
 * Reads the stored `UsageTelemetryV1` container from `chrome.storage.local`.
 */
export async function getStoredTelemetry(): Promise<UsageTelemetryV1 | null> {
  const result = await getLocalArea().get(STORAGE_KEYS.TELEMETRY);
  const raw = result[STORAGE_KEYS.TELEMETRY];
  if (!isRecord(raw) || raw.schemaVersion !== 1 || typeof raw.updatedAt !== 'string') {
    return null;
  }

  const normalized: UsageTelemetryV1 = {
    ...(raw as UsageTelemetryV1),
    schemaVersion: 1,
    updatedAt: raw.updatedAt,
    workspaceUsageWindows: isRecord(raw.workspaceUsageWindows)
      ? (raw.workspaceUsageWindows as UsageTelemetryV1['workspaceUsageWindows'])
      : {},
    usageBreakdownWindows: isRecord(raw.usageBreakdownWindows)
      ? (raw.usageBreakdownWindows as UsageTelemetryV1['usageBreakdownWindows'])
      : {},
    pluginMetricsWindows: isRecord(raw.pluginMetricsWindows)
      ? (raw.pluginMetricsWindows as UsageTelemetryV1['pluginMetricsWindows'])
      : {},
    skillMetricsWindows: isRecord(raw.skillMetricsWindows)
      ? (raw.skillMetricsWindows as UsageTelemetryV1['skillMetricsWindows'])
      : {},
  };
  return normalized;
}

/**
 * Persists or clears `UsageTelemetryV1` in `chrome.storage.local`.
 */
export async function setStoredTelemetry(telemetry: UsageTelemetryV1 | null): Promise<void> {
  if (telemetry === null) {
    await getLocalArea().remove(STORAGE_KEYS.TELEMETRY);
    return;
  }
  await getLocalArea().set({ [STORAGE_KEYS.TELEMETRY]: telemetry });
}

function normalizeGeminiPeriod(raw: unknown): GeminiUsagePeriod | null {
  if (!isRecord(raw)) return null;
  if (
    typeof raw.periodId !== 'string' ||
    !VALID_GEMINI_PERIOD_IDS.has(raw.periodId as GeminiPeriodId) ||
    typeof raw.usedPercent !== 'number' ||
    !Number.isFinite(raw.usedPercent) ||
    typeof raw.remainingPercent !== 'number' ||
    !Number.isFinite(raw.remainingPercent)
  ) {
    return null;
  }

  return {
    periodId: raw.periodId as GeminiPeriodId,
    windowSeconds:
      typeof raw.windowSeconds === 'number' && Number.isFinite(raw.windowSeconds)
        ? raw.windowSeconds
        : null,
    usedPercent: raw.usedPercent,
    remainingPercent: raw.remainingPercent,
    ...(typeof raw.resetTimeText === 'string' && raw.resetTimeText.trim() !== ''
      ? { resetTimeText: raw.resetTimeText }
      : {}),
    resetAt: typeof raw.resetAt === 'string' && raw.resetAt.trim() !== '' ? raw.resetAt : null,
  };
}

function normalizeGoogleOneActivityItem(raw: unknown): GoogleOneActivityItem | null {
  if (!isRecord(raw)) return null;
  const item: GoogleOneActivityItem = {};
  if (typeof raw.timeText === 'string' && raw.timeText.trim() !== '') {
    item.timeText = raw.timeText;
  }
  if (typeof raw.product === 'string' && raw.product.trim() !== '') {
    item.product = raw.product;
  }
  if (typeof raw.deltaText === 'string' && raw.deltaText.trim() !== '') {
    item.deltaText = raw.deltaText;
  }
  return item.timeText || item.product || item.deltaText ? item : null;
}

function normalizeGeminiUsageData(raw: unknown): GeminiUsageData | undefined {
  if (!isRecord(raw)) return undefined;
  if (
    typeof raw.sourceUrl !== 'string' ||
    typeof raw.observedAt !== 'string' ||
    raw.observedAt.trim() === '' ||
    typeof raw.status !== 'string' ||
    !VALID_GEMINI_STATUSES.has(raw.status as GeminiSourceStatus)
  ) {
    return undefined;
  }
  const periods = Array.isArray(raw.periods)
    ? raw.periods
        .map((item) => normalizeGeminiPeriod(item))
        .filter((p): p is GeminiUsagePeriod => p !== null)
    : [];

  return {
    sourceUrl: raw.sourceUrl,
    status: raw.status as GeminiSourceStatus,
    observedAt: raw.observedAt,
    ...(typeof raw.planBadge === 'string' && raw.planBadge.trim() !== ''
      ? { planBadge: raw.planBadge }
      : {}),
    ...(typeof raw.freshnessText === 'string' && raw.freshnessText.trim() !== ''
      ? { freshnessText: raw.freshnessText }
      : {}),
    periods,
    ...(typeof raw.accountHash === 'string' && raw.accountHash.trim() !== ''
      ? { accountHash: raw.accountHash }
      : {}),
  };
}

function normalizeGoogleOneAiCreditsData(raw: unknown): GoogleOneAiCreditsData | undefined {
  if (!isRecord(raw)) return undefined;
  if (
    typeof raw.sourceUrl !== 'string' ||
    typeof raw.observedAt !== 'string' ||
    raw.observedAt.trim() === '' ||
    typeof raw.status !== 'string' ||
    !VALID_GEMINI_STATUSES.has(raw.status as GeminiSourceStatus)
  ) {
    return undefined;
  }

  const personalActivityState: GoogleOneActivityState =
    typeof raw.personalActivityState === 'string' &&
    VALID_ACTIVITY_STATES.has(raw.personalActivityState as GoogleOneActivityState)
      ? (raw.personalActivityState as GoogleOneActivityState)
      : 'missing';

  const familyActivityState: GoogleOneActivityState =
    typeof raw.familyActivityState === 'string' &&
    VALID_ACTIVITY_STATES.has(raw.familyActivityState as GoogleOneActivityState)
      ? (raw.familyActivityState as GoogleOneActivityState)
      : 'missing';

  const personalActivities = Array.isArray(raw.personalActivities)
    ? raw.personalActivities
        .map((item) => normalizeGoogleOneActivityItem(item))
        .filter((i): i is GoogleOneActivityItem => i !== null)
    : undefined;

  const familyActivities = Array.isArray(raw.familyActivities)
    ? raw.familyActivities
        .map((item) => normalizeGoogleOneActivityItem(item))
        .filter((i): i is GoogleOneActivityItem => i !== null)
    : undefined;

  return {
    sourceUrl: raw.sourceUrl,
    status: raw.status as GeminiSourceStatus,
    observedAt: raw.observedAt,
    ...(typeof raw.balance === 'number' && Number.isFinite(raw.balance)
      ? { balance: raw.balance }
      : {}),
    personalActivityState,
    familyActivityState,
    ...(personalActivities && personalActivities.length > 0 ? { personalActivities } : {}),
    ...(familyActivities && familyActivities.length > 0 ? { familyActivities } : {}),
    ...(typeof raw.accountHash === 'string' && raw.accountHash.trim() !== ''
      ? { accountHash: raw.accountHash }
      : {}),
  };
}

/**
 * Reads the stored `GeminiSnapshotV1` from `chrome.storage.local`.
 */
export async function getStoredGeminiSnapshot(): Promise<GeminiSnapshotV1 | null> {
  const result = await getLocalArea().get(STORAGE_KEYS.GEMINI);
  const raw = result[STORAGE_KEYS.GEMINI];
  if (!isRecord(raw) || raw.schemaVersion !== 1 || typeof raw.observedAt !== 'string') {
    return null;
  }

  const geminiUsage = normalizeGeminiUsageData(raw.geminiUsage);
  const googleOneAiCredits = normalizeGoogleOneAiCreditsData(raw.googleOneAiCredits);

  let accountProfile: GeminiSnapshotV1['accountProfile'];
  if (isRecord(raw.accountProfile) && typeof raw.accountProfile.capturedAt === 'string') {
    const email =
      typeof raw.accountProfile.email === 'string' && raw.accountProfile.email.includes('@')
        ? raw.accountProfile.email.trim()
        : undefined;
    const nickname =
      typeof raw.accountProfile.nickname === 'string' && raw.accountProfile.nickname.trim() !== ''
        ? raw.accountProfile.nickname.trim()
        : undefined;
    const avatarUrl =
      typeof raw.accountProfile.avatarUrl === 'string' &&
      raw.accountProfile.avatarUrl.startsWith('https://')
        ? raw.accountProfile.avatarUrl
        : undefined;
    if (email || nickname || avatarUrl) {
      accountProfile = {
        capturedAt: raw.accountProfile.capturedAt,
        ...(email ? { email } : {}),
        ...(nickname ? { nickname } : {}),
        ...(avatarUrl ? { avatarUrl } : {}),
      };
    }
  }

  const planBadge =
    typeof raw.planBadge === 'string' && raw.planBadge.trim() !== ''
      ? raw.planBadge.trim()
      : undefined;

  return {
    schemaVersion: 1,
    observedAt: raw.observedAt,
    ...(accountProfile ? { accountProfile } : {}),
    ...(planBadge ? { planBadge } : {}),
    ...(typeof raw.accountMismatchWarning === 'boolean'
      ? { accountMismatchWarning: raw.accountMismatchWarning }
      : {}),
    ...(geminiUsage ? { geminiUsage } : {}),
    ...(googleOneAiCredits ? { googleOneAiCredits } : {}),
  };
}

/**
 * Persists or clears `GeminiSnapshotV1` in `chrome.storage.local`.
 */
export async function setStoredGeminiSnapshot(snapshot: GeminiSnapshotV1 | null): Promise<void> {
  if (snapshot === null) {
    await getLocalArea().remove(STORAGE_KEYS.GEMINI);
    return;
  }
  await getLocalArea().set({ [STORAGE_KEYS.GEMINI]: snapshot });
}

/**
 * Clears cached Gemini snapshot data without affecting ChatGPT data or settings.
 */
export async function clearLocalGeminiData(): Promise<void> {
  await getLocalArea().remove([STORAGE_KEYS.GEMINI, STORAGE_KEYS.GEMINI_QUERY_URL]);
}

/**
 * Reads the persisted active platform (`'chatgpt'` | `'gemini'`), defaulting to `'chatgpt'`.
 */
export async function getStoredActivePlatform(): Promise<ActivePlatform> {
  const result = await getLocalArea().get(STORAGE_KEYS.ACTIVE_PLATFORM);
  const raw = result[STORAGE_KEYS.ACTIVE_PLATFORM];
  return raw === 'gemini' ? 'gemini' : 'chatgpt';
}

/**
 * Persists the active platform (`'chatgpt'` | `'gemini'`) so Popup and SidePanel stay synced.
 */
export async function setStoredActivePlatform(platform: ActivePlatform): Promise<void> {
  await getLocalArea().set({
    [STORAGE_KEYS.ACTIVE_PLATFORM]: platform === 'gemini' ? 'gemini' : 'chatgpt',
  });
}

/**
 * Clears cached quota snapshot, channels, telemetry, and Gemini data, resetting read state
 * to `'waiting-for-usage'` while preserving user settings.
 */
export async function clearLocalQuotaData(): Promise<void> {
  const storage = getLocalArea();
  await storage.remove([
    STORAGE_KEYS.SNAPSHOT,
    STORAGE_KEYS.CHANNELS,
    STORAGE_KEYS.TELEMETRY,
    STORAGE_KEYS.GEMINI,
    STORAGE_KEYS.GEMINI_QUERY_URL,
  ]);
  await storage.set({
    [STORAGE_KEYS.READ_META]: {
      state: 'waiting-for-usage',
      updatedAt: new Date().toISOString(),
    } satisfies UsageReadMetaV1,
  });
}

/**
 * Subscribes to `chrome.storage.onChanged` events for the `'local'` area and returns an unsubscribe function.
 */
export function subscribeStorageChanges(
  listener: (changes: StorageChangesMap) => void,
): () => void {
  if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) {
    return () => {};
  }

  const handleChange = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string,
  ): void => {
    if (areaName !== 'local') {
      return;
    }
    listener(changes as StorageChangesMap);
  };

  chrome.storage.onChanged.addListener(handleChange);
  return () => {
    chrome.storage.onChanged.removeListener(handleChange);
  };
}
