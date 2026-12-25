// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import { resolveAutoTier } from '../shared/skydive';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_SETTINGS,
  type ActivePlatform,
  type ExtensionMessage,
  type LanguagePreference,
  type ResolvedLanguage,
  type ThemePreference,
  type UsageReadMetaV1,
  type UsageSettingsV1,
  type UsageSnapshotV1,
} from '../shared/types';
import {
  applyDocumentLanguage,
  createTranslator,
  resolveLanguage,
  type Translator,
} from '../shared/i18n';
import type { GeminiSnapshotV1 } from '../shared/geminiTypes';
import type { UsageTelemetryV1 } from '../shared/telemetryTypes';
import {
  clearLocalGeminiData,
  clearLocalQuotaData,
  getStoredActivePlatform,
  getStoredGeminiSnapshot,
  getStoredReadMeta,
  getStoredSettings,
  getStoredSnapshot,
  getStoredTelemetry,
  setStoredActivePlatform,
  setStoredSettings,
  subscribeStorageChanges,
} from '../shared/storage';
import { applyTheme, resolveTheme } from '../shared/theme';

const THEME_CYCLE: readonly ThemePreference[] = ['light', 'dark', 'system'];

export interface ExtensionStateResult {
  loading: boolean;
  realSnapshot: UsageSnapshotV1 | null;
  readMeta: UsageReadMetaV1 | null;
  telemetry: UsageTelemetryV1 | null;
  detectedPlan: ReturnType<typeof resolveAutoTier>;
  geminiSnapshot: GeminiSnapshotV1 | null;
  settings: UsageSettingsV1;
  activePlatform: ActivePlatform;
  activeSnapshot: UsageSnapshotV1 | null;
  geminiAutoSyncing: boolean;
  isPreview: false;
  resolvedTheme: 'light' | 'dark';
  resolvedLanguage: ResolvedLanguage;
  t: Translator;
  updateTheme: (theme: ThemePreference) => Promise<void>;
  updateLanguage: (language: LanguagePreference) => Promise<void>;
  updateSettings: (patch: Partial<UsageSettingsV1>) => Promise<void>;
  setActivePlatform: (platform: ActivePlatform) => Promise<void>;
  togglePlatform: () => Promise<void>;
  cycleTheme: () => Promise<void>;
  exitPreview: () => Promise<void>;
  triggerGeminiAutoSync: (force?: boolean) => Promise<void>;
  clearData: () => Promise<void>;
  clearGeminiData: () => Promise<void>;
}

export function useExtensionState(): ExtensionStateResult {
  const [loading, setLoading] = useState(true);
  const [realSnapshot, setRealSnapshot] = useState<UsageSnapshotV1 | null>(null);
  const [readMeta, setReadMeta] = useState<UsageReadMetaV1 | null>(null);
  const [telemetry, setTelemetry] = useState<UsageTelemetryV1 | null>(null);
  const [geminiSnapshot, setGeminiSnapshot] = useState<GeminiSnapshotV1 | null>(null);
  const [settings, setSettings] = useState<UsageSettingsV1>(DEFAULT_SETTINGS);
  const [storedPlatform, setStoredPlatformState] = useState<ActivePlatform>('chatgpt');
  const [geminiAutoSyncing, setGeminiAutoSyncing] = useState(false);
  const settingsRef = useRef<UsageSettingsV1>(DEFAULT_SETTINGS);
  const storedPlatformRef = useRef<ActivePlatform>('chatgpt');
  const autoSyncedGeminiRef = useRef(false);
  const autoSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadVersion = useRef(0);
  const loadAll = useCallback(async () => {
    const version = ++loadVersion.current;
    try {
      const [snapshot, meta, storedTelemetry, storedGemini, storedSettings, platform] =
        await Promise.all([
          getStoredSnapshot(),
          getStoredReadMeta(),
          getStoredTelemetry(),
          getStoredGeminiSnapshot(),
          getStoredSettings(),
          getStoredActivePlatform(),
        ]);
      if (version !== loadVersion.current) return;
      setRealSnapshot(snapshot);
      setReadMeta(meta);
      setTelemetry(storedTelemetry);
      setGeminiSnapshot(storedGemini);
      settingsRef.current = storedSettings;
      setSettings(storedSettings);
      const effectivePlatform: ActivePlatform = storedSettings.enableGeminiStats
        ? platform
        : 'chatgpt';
      storedPlatformRef.current = effectivePlatform;
      setStoredPlatformState(effectivePlatform);
    } finally {
      if (version === loadVersion.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
    const unsubscribe = subscribeStorageChanges(() => {
      void loadAll();
    });
    return () => {
      unsubscribe();
    };
  }, [loadAll]);

  useEffect(() => {
    const cleanup = applyTheme(settings.theme);
    return () => {
      cleanup();
    };
  }, [settings.theme]);

  const setActivePlatform = useCallback(async (platform: ActivePlatform) => {
    const nextPlatform: ActivePlatform = settingsRef.current.enableGeminiStats
      ? platform
      : 'chatgpt';
    storedPlatformRef.current = nextPlatform;
    setStoredPlatformState(nextPlatform);
    await setStoredActivePlatform(nextPlatform);
  }, []);

  const togglePlatform = useCallback(async () => {
    if (!settingsRef.current.enableGeminiStats) {
      await setActivePlatform('chatgpt');
      return;
    }
    const next: ActivePlatform = storedPlatformRef.current === 'gemini' ? 'chatgpt' : 'gemini';
    await setActivePlatform(next);
  }, [setActivePlatform]);

  // Auto-detect active tab platform on mount and when switching tabs (for SidePanel live sync)
  useEffect(() => {
    if (loading || !settings.enableGeminiStats || !settings.autoSwitchPlatform) {
      return;
    }
    if (typeof chrome === 'undefined' || !chrome.tabs?.sendMessage) {
      return;
    }

    let cancelled = false;

    const pingTab = (tabId: number) => {
      try {
        chrome.tabs.sendMessage(tabId, { type: 'PING_PLATFORM' }, (response: unknown) => {
          // Consume chrome.runtime.lastError silently for tabs without our content script
          if (chrome.runtime?.lastError) {
            return;
          }
          if (cancelled || !settingsRef.current.enableGeminiStats || !settingsRef.current.autoSwitchPlatform) {
            return;
          }
          if (
            response &&
            typeof response === 'object' &&
            'platform' in response &&
            ((response as { platform: unknown }).platform === 'gemini' ||
              (response as { platform: unknown }).platform === 'chatgpt')
          ) {
            const detected = (response as { platform: ActivePlatform }).platform;
            if (detected !== storedPlatformRef.current) {
              void setActivePlatform(detected);
            }
          }
        });
      } catch {
        // Ignore non-scriptable tabs (chrome://, extensions, etc.)
      }
    };

    const detectCurrentTab = () => {
      if (!chrome.tabs?.query) return;
      try {
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
          if (chrome.runtime?.lastError || cancelled) return;
          const tabId = tabs?.[0]?.id;
          if (typeof tabId === 'number') {
            pingTab(tabId);
          }
        });
      } catch {
        // Ignore query failures
      }
    };

    detectCurrentTab();

    const handleTabActivated = (activeInfo: { tabId: number }) => {
      if (typeof activeInfo?.tabId === 'number') {
        pingTab(activeInfo.tabId);
      }
    };

    const hasOnActivated = Boolean(chrome.tabs?.onActivated);
    if (hasOnActivated) {
      chrome.tabs.onActivated.addListener(handleTabActivated);
    }

    return () => {
      cancelled = true;
      if (hasOnActivated) {
        chrome.tabs.onActivated.removeListener(handleTabActivated);
      }
    };
  }, [loading, settings.enableGeminiStats, settings.autoSwitchPlatform, setActivePlatform]);

  const updateSettings = useCallback(async (patch: Partial<UsageSettingsV1>) => {
    const nextSettings: UsageSettingsV1 = {
      ...settingsRef.current,
      ...patch,
    };
    settingsRef.current = nextSettings;
    setSettings(nextSettings);
    await setStoredSettings(nextSettings);
    if (!nextSettings.enableGeminiStats && storedPlatformRef.current !== 'chatgpt') {
      storedPlatformRef.current = 'chatgpt';
      setStoredPlatformState('chatgpt');
      await setStoredActivePlatform('chatgpt');
    }
  }, []);

  const updateTheme = useCallback(
    async (theme: ThemePreference) => {
      await updateSettings({ theme });
    },
    [updateSettings],
  );

  const updateLanguage = useCallback(
    async (language: LanguagePreference) => {
      await updateSettings({ language });
    },
    [updateSettings],
  );

  const cycleTheme = useCallback(async () => {
    const idx = THEME_CYCLE.indexOf(settings.theme);
    const nextTheme = THEME_CYCLE[(idx + 1) % THEME_CYCLE.length] ?? 'light';
    await updateTheme(nextTheme);
  }, [settings.theme, updateTheme]);

  const exitPreview = useCallback(async () => {
    // Simulation preview is disabled
  }, []);

  const clearData = useCallback(async () => {
    try {
      if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
        const msg: ExtensionMessage = { type: 'USAGE_CLEAR_DATA' };
        await chrome.runtime.sendMessage(msg);
      } else {
        await clearLocalQuotaData();
      }
    } catch {
      await clearLocalQuotaData();
    }
    setRealSnapshot(null);
    setTelemetry(null);
    setGeminiSnapshot(null);
    setReadMeta({
      state: 'waiting-for-usage',
      updatedAt: new Date().toISOString(),
    });
  }, []);

  const clearGeminiData = useCallback(async () => {
    try {
      if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
        const msg: ExtensionMessage = { type: 'GEMINI_CLEAR_DATA' };
        await chrome.runtime.sendMessage(msg);
      } else {
        await clearLocalGeminiData();
      }
    } catch {
      await clearLocalGeminiData();
    }
    setGeminiSnapshot(null);
  }, []);

  const activePlatform: ActivePlatform = settings.enableGeminiStats
    ? storedPlatform
    : 'chatgpt';

  const triggerGeminiAutoSync = useCallback(async (force = false) => {
    if (!settingsRef.current.enableGeminiStats) return;
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) return;

    setGeminiAutoSyncing(true);
    if (autoSyncTimerRef.current !== null) {
      clearTimeout(autoSyncTimerRef.current);
    }
    autoSyncTimerRef.current = setTimeout(() => {
      autoSyncTimerRef.current = null;
      setGeminiAutoSyncing(false);
    }, 15_000);

    try {
      const msg: ExtensionMessage = {
        type: 'GEMINI_ASYNC_SYNC_REQUEST',
        targets: ['gemini-usage', 'google-one-credits'],
        force,
      };
      const resp = (await chrome.runtime.sendMessage(msg)) as
        | { ok?: boolean; harvesting?: boolean }
        | undefined;
      if (!resp?.harvesting) {
        if (autoSyncTimerRef.current !== null) {
          clearTimeout(autoSyncTimerRef.current);
          autoSyncTimerRef.current = null;
        }
        setGeminiAutoSyncing(false);
      }
    } catch {
      if (autoSyncTimerRef.current !== null) {
        clearTimeout(autoSyncTimerRef.current);
        autoSyncTimerRef.current = null;
      }
      setGeminiAutoSyncing(false);
    }
  }, []);

  // Stop syncing indicator as soon as Gemini usage periods arrive or signed-out is detected
  useEffect(() => {
    const usage = geminiSnapshot?.geminiUsage;
    if (
      geminiAutoSyncing &&
      usage &&
      ((usage.status === 'available' && usage.periods.length > 0) ||
        usage.status === 'signed-out')
    ) {
      if (autoSyncTimerRef.current !== null) {
        clearTimeout(autoSyncTimerRef.current);
        autoSyncTimerRef.current = null;
      }
      setGeminiAutoSyncing(false);
    }
  }, [geminiAutoSyncing, geminiSnapshot]);

  // Automatically trigger background collection when viewing Gemini with missing usage/credits
  useEffect(() => {
    if (loading || !settings.enableGeminiStats || activePlatform !== 'gemini') {
      return;
    }
    if (autoSyncedGeminiRef.current) {
      return;
    }
    const usage = geminiSnapshot?.geminiUsage;
    const credits = geminiSnapshot?.googleOneAiCredits;
    if (usage?.status === 'signed-out') {
      return;
    }
    const missingUsage = !usage || usage.status !== 'available' || usage.periods.length === 0;
    const missingCredits = !credits || credits.status !== 'available';
    if (missingUsage || missingCredits) {
      autoSyncedGeminiRef.current = true;
      void triggerGeminiAutoSync(false);
    }
  }, [loading, settings.enableGeminiStats, activePlatform, geminiSnapshot, triggerGeminiAutoSync]);

  useEffect(() => {
    return () => {
      if (autoSyncTimerRef.current !== null) {
        clearTimeout(autoSyncTimerRef.current);
        autoSyncTimerRef.current = null;
      }
    };
  }, []);

  const resolvedTheme = useMemo(
    () => resolveTheme(settings.theme),
    [settings.theme],
  );

  const resolvedLanguage = useMemo(
    () => resolveLanguage(settings.language),
    [settings.language],
  );

  const t = useMemo(() => createTranslator(resolvedLanguage), [resolvedLanguage]);

  useEffect(() => {
    applyDocumentLanguage(resolvedLanguage);
  }, [resolvedLanguage]);

  return {
    loading,
    realSnapshot,
    readMeta,
    telemetry,
    detectedPlan: readMeta?.state === 'signed-out' ? null : resolveAutoTier(telemetry),
    geminiSnapshot,
    settings,
    activePlatform,
    activeSnapshot: realSnapshot,
    geminiAutoSyncing,
    isPreview: false,
    resolvedTheme,
    resolvedLanguage,
    t,
    updateTheme,
    updateLanguage,
    updateSettings,
    setActivePlatform,
    togglePlatform,
    cycleTheme,
    exitPreview,
    triggerGeminiAutoSync,
    clearData,
    clearGeminiData,
  };
}
