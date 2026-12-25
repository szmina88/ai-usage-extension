// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import type { GeminiTelemetryPatch } from './geminiTypes';
import type { EndpointHttpStatusInfo, TelemetryPatch } from './telemetryTypes';

export type UsageMetricId =
  | 'weekly-quota'
  | 'deep-research'
  | 'image-generation'
  | 'token-usage';

export type UsageMetricPeriod = 'weekly' | 'monthly' | 'other';

export type UsageMetricUnit = 'tokens' | 'credits' | 'percent' | 'count';

export type UsageMetric = {
  id: UsageMetricId;
  label: string;
  period: UsageMetricPeriod;
  periodLabel?: string;
  observedAt?: string;
  unit: UsageMetricUnit;
  used?: string;
  limit?: string;
  remaining?: string;
  resetAt?: string;
  resetLabel?: string;
};

export type UsageSnapshotV1 = {
  schemaVersion: 1;
  source: 'chatgpt-usage-page';
  capturedAt: string;
  metrics: UsageMetric[];
};

export type UsageReadState =
  | 'waiting-for-usage'
  | 'reading'
  | 'ready'
  | 'signed-out'
  | 'unrecognized';

export type UsageReadMetaV1 = {
  state: UsageReadState;
  updatedAt: string;
  /** True when cached snapshot exists from a prior session and current account cannot be verified */
  isPriorReading?: boolean;
  /** Optional non-PII note for diagnostics */
  note?: string;
};

export type ThemePreference = 'light' | 'dark' | 'system';

export type ResolvedLanguage = 'zh-CN' | 'zh-TW' | 'en' | 'ja' | 'ko';

export type LanguagePreference = 'system' | ResolvedLanguage;

export type ActivePlatform = 'chatgpt' | 'gemini';

export type UsageFeatureToggles = {
  showPopupModel: boolean;
  showPopupWeekly: boolean;
  showPopupMiddle: boolean;
  showPopupImage: boolean;
  showPopupReset: boolean;
  showPopupSubscription: boolean;
  showPopupAccount: boolean;
  showPopupTokenRow: boolean;
  showPopupTelemetryStrip: boolean;
  enableJsonExport: boolean;
  showSidePanelAccount: boolean;
  showSidePanelTokenRow: boolean;
  showSidePanelWeekly: boolean;
  showSidePanelMiddle: boolean;
  showSidePanelImage: boolean;
  showSidePanelReset: boolean;
  showSidePanelSubscription: boolean;
  showSidePanelModel: boolean;
  showSidePanelOffers: boolean;
  showSidePanelResetHistory: boolean;
  showSidePanelLimits: boolean;
  showSidePanelCredits: boolean;
  showSidePanelCreditEvents: boolean;
  showSidePanelSeven: boolean;
  showSidePanelThirty: boolean;
  showSidePanelCustom: boolean;
  showSidePanelWorkspace: boolean;
  showSidePanelBreakdown: boolean;
  showSidePanelTools: boolean;
  showSidePanelHistory: boolean;
  showSidePanelChats: boolean;
  showSidePanelSpeed: boolean;
  showSidePanelEffort: boolean;
  showSidePanelChatList: boolean;
  showSidePanelTitles: boolean;
  showSidePanelQuickLinks: boolean;
  showSidePanelRealtimeAndCredits: boolean;
  showSidePanelStorage: boolean;
  showSidePanelAnalytics: boolean;
  showSidePanelTokenSummary: boolean;
  /** Gates Gemini sync, display and export. Existing local data is cleared separately. */
  enableGeminiStats: boolean;
  /** Show the ChatGPT / Gemini switch icon button in popup & sidepanel */
  showPlatformSwitchButton: boolean;
  /** Automatically switch between ChatGPT and Gemini based on active tab site */
  autoSwitchPlatform: boolean;
  showGeminiFiveHour: boolean;
  showGeminiWeekly: boolean;
  showGeminiAiCredits: boolean;
};

export const SKYDIVE_PLANS = ['auto', 'plus', 'pro100', 'pro200', 'pro500', 'pro500-fastest', 'business-premium'] as const;
export type SkydivePlan = (typeof SKYDIVE_PLANS)[number];

export type UsageSettingsV1 = {
  middleCard: 'skydive' | 'deep-research';
  skydivePlan: SkydivePlan;
  theme: ThemePreference;
  language: LanguagePreference;
} & UsageFeatureToggles;

export type UsagePreviewStateV1 = {
  enabled: boolean;
  /** 0-100 string or empty to hide/missing */
  weeklyPercent: string;
  /** Non-negative integer string or empty */
  deepResearchRemaining: string;
  deepResearchLimit: string;
  /** Non-negative integer string or empty */
  imageGenRemaining: string;
  imageGenLimit: string;
  /** Non-negative integer string (supports BigInt) or empty to hide */
  weeklyTokensUsed: string;
  /** Non-negative integer string (supports BigInt) or empty to hide */
  monthlyTokensUsed: string;
};

export const STORAGE_KEYS = {
  SNAPSHOT: 'usageSnapshotV1',
  READ_META: 'usageReadMetaV1',
  SETTINGS: 'usageSettingsV1',
  PREVIEW: 'usagePreviewV1',
  CHANNELS: 'usageChannelSnapshotsV1',
  TELEMETRY: 'usageTelemetryV1',
  GEMINI: 'geminiSnapshotV1',
  GEMINI_QUERY_URL: 'geminiExecuteQueryUrlV1',
  ACTIVE_PLATFORM: 'usageActivePlatformV1',
} as const;

export const DEFAULT_SETTINGS: UsageSettingsV1 = {
  middleCard: 'skydive',
  skydivePlan: 'auto',
  theme: 'light',
  language: 'system',
  showPopupModel: true,
  showPopupWeekly: true,
  showPopupMiddle: true,
  showPopupImage: true,
  showPopupReset: true,
  showPopupSubscription: true,
  showPopupAccount: true,
  showPopupTokenRow: true,
  showPopupTelemetryStrip: true,
  enableJsonExport: true,
  showSidePanelAccount: true,
  showSidePanelTokenRow: true,
  showSidePanelWeekly: true,
  showSidePanelMiddle: true,
  showSidePanelImage: true,
  showSidePanelReset: true,
  showSidePanelSubscription: true,
  showSidePanelModel: true,
  showSidePanelOffers: true,
  showSidePanelResetHistory: true,
  showSidePanelLimits: true,
  showSidePanelCredits: true,
  showSidePanelCreditEvents: true,
  showSidePanelSeven: true,
  showSidePanelThirty: true,
  showSidePanelCustom: true,
  showSidePanelWorkspace: true,
  showSidePanelBreakdown: true,
  showSidePanelTools: true,
  showSidePanelHistory: true,
  showSidePanelChats: true,
  showSidePanelSpeed: true,
  showSidePanelEffort: true,
  showSidePanelChatList: true,
  showSidePanelTitles: true,
  showSidePanelQuickLinks: true,
  showSidePanelRealtimeAndCredits: true,
  showSidePanelStorage: true,
  showSidePanelAnalytics: true,
  showSidePanelTokenSummary: true,
  enableGeminiStats: true,
  showPlatformSwitchButton: true,
  autoSwitchPlatform: true,
  showGeminiFiveHour: true,
  showGeminiWeekly: true,
  showGeminiAiCredits: true,
};

export const DEFAULT_PREVIEW_STATE: UsagePreviewStateV1 = {
  enabled: false,
  weeklyPercent: '',
  deepResearchRemaining: '',
  deepResearchLimit: '',
  imageGenRemaining: '',
  imageGenLimit: '',
  weeklyTokensUsed: '',
  monthlyTokensUsed: '',
};

export type QuotaCardStatusKey = 'healthy' | 'low' | 'critical' | 'empty' | 'missing';

export type QuotaCardId = 'weekly-quota' | 'deep-research' | 'image-generation';

export type UsageSnapshotChannel =
  | 'usage-page'
  | 'conversation-init'
  | 'wham-usage'
  | 'workspace-tokens';

export type UsageChannelSnapshotsV1 = Partial<
  Record<
    UsageSnapshotChannel,
    {
      capturedAt: string;
      metrics: UsageMetric[];
    }
  >
>;

export type ExtensionMessage =
  | {
      type: 'USAGE_SNAPSHOT_PUSH';
      payload: UsageSnapshotV1;
      channel?: UsageSnapshotChannel;
      profileKey?: string;
      accountHash?: string;
    }
  | {
      type: 'USAGE_TELEMETRY_PUSH';
      payload: TelemetryPatch;
      profileKey?: string;
      accountHash?: string;
    }
  | {
      type: 'USAGE_HTTP_STATUS';
      payload: EndpointHttpStatusInfo;
    }
  | {
      type: 'GEMINI_TELEMETRY_PUSH';
      payload: GeminiTelemetryPatch;
    }
  | {
      type: 'GEMINI_CLEAR_DATA';
    }
  | {
      type: 'PLATFORM_TAB_ACTIVE';
      platform: ActivePlatform;
    }
  | {
      type: 'GEMINI_ASYNC_SYNC_REQUEST';
      targets?: Array<'gemini-usage' | 'google-one-credits'>;
      force?: boolean;
    }
  | {
      type: 'USAGE_STATE_UPDATE';
      payload: {
        state: UsageReadState;
        updatedAt: string;
        accountHash?: string;
        note?: string;
      };
    }
  | {
      type: 'USAGE_CLEAR_DATA';
    };

export type ExtensionMessageResponse = {
  ok: boolean;
  deduplicated?: boolean;
  ignoredStale?: boolean;
  error?: string;
};
