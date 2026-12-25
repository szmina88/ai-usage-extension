// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import { resetReminder, ALERT_COLORS } from '../src/shared/resetReminder';
import { defineBackground } from 'wxt/utils/define-background';
import {
  parseGeminiExecuteQueryResponse,
  parseGeminiUsageFromHtml,
  parseGoogleOneCreditsFromHtml,
} from '../src/adapter/geminiHtmlParser';
import {
  createChromeSnapshotStorageAdapter,
  isAuthorizedGeminiSender,
  SnapshotManager,
} from '../src/background/snapshotManager';
import { getStoredSettings, getStoredTelemetry, getStoredReadMeta } from '../src/shared/storage';
import { STORAGE_KEYS } from '../src/shared/types';

const GEMINI_USAGE_URL = 'https://gemini.google.com/usage';
const GEMINI_ORIGIN = 'https://gemini.google.com';
const EXECUTE_QUERY_PATH_PREFIX =
  '/_/BardChatUi/graphql/schemas/GEMINI_WEB_GRAPHQL/executeQuery?';
const GOOGLE_ONE_ACTIVITY_URL = 'https://one.google.com/ai/activity';
const ASYNC_SYNC_COOLDOWN_MS = 25_000;
const HARVEST_TAB_COOLDOWN_MS = 55_000;
const HARVEST_TAB_FORCE_COOLDOWN_MS = 12_000;
const HARVEST_TAB_TIMEOUT_MS = 16_000;
const HARVEST_TAB_CLOSE_GRACE_MS = 400;

function isValidExecuteQueryRelativeUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  if (raw.length === 0 || raw.length > 4096) return false;
  if (!raw.startsWith(EXECUTE_QUERY_PATH_PREFIX)) return false;
  if (/[\r\n\s]/.test(raw) || raw.includes('//')) return false;
  try {
    return decodeURIComponent(raw).includes('includeUsageLimits');
  } catch {
    return raw.includes('includeUsageLimits');
  }
}

function isOwnExtensionPageSender(sender: chrome.runtime.MessageSender): boolean {
  const runtimeId = typeof chrome !== 'undefined' ? chrome.runtime?.id : undefined;
  return Boolean(runtimeId && sender.id === runtimeId && !sender.tab);
}

export default defineBackground(() => {
  const manager = new SnapshotManager({
    storage: createChromeSnapshotStorageAdapter(),
    runtimeId: typeof chrome !== 'undefined' ? chrome.runtime?.id : undefined,
  });

  let geminiSyncInFlight = false;
  let lastGeminiSyncAt = 0;

  let activeHarvestTabId: number | null = null;
  let harvestCleanupTimer: ReturnType<typeof setTimeout> | null = null;
  let harvestGraceTimer: ReturnType<typeof setTimeout> | null = null;
  let lastHarvestAttemptAt = 0;

  const clearHarvestTimers = (): void => {
    if (harvestCleanupTimer !== null) {
      clearTimeout(harvestCleanupTimer);
      harvestCleanupTimer = null;
    }
    if (harvestGraceTimer !== null) {
      clearTimeout(harvestGraceTimer);
      harvestGraceTimer = null;
    }
  };

  const closeHarvestTab = (expectedTabId?: number): void => {
    if (activeHarvestTabId === null) {
      clearHarvestTimers();
      return;
    }
    if (expectedTabId !== undefined && activeHarvestTabId !== expectedTabId) {
      return;
    }
    const tabId = activeHarvestTabId;
    activeHarvestTabId = null;
    clearHarvestTimers();
    if (typeof chrome !== 'undefined' && chrome.tabs?.remove) {
      void chrome.tabs.remove(tabId).catch(() => {
        // Tab may already have been closed by user or browser
      });
    }
  };

  const scheduleHarvestTabClose = (tabId: number): void => {
    if (activeHarvestTabId !== tabId || harvestGraceTimer !== null) {
      return;
    }
    harvestGraceTimer = setTimeout(() => {
      harvestGraceTimer = null;
      closeHarvestTab(tabId);
    }, HARVEST_TAB_CLOSE_GRACE_MS);
  };

  /**
   * Automatically opens `https://gemini.google.com/usage` in a silent, non-active background tab
   * (`active: false`) so Angular hydrates the live usage island without stealing focus, then
   * closes that tab automatically the moment data is captured (or on safety timeout).
   */
  const triggerSilentUsageTabHarvest = async (force: boolean): Promise<boolean> => {
    if (typeof chrome === 'undefined' || !chrome.tabs?.create) {
      return false;
    }
    if (activeHarvestTabId !== null) {
      return true;
    }
    const now = Date.now();
    const minInterval = force ? HARVEST_TAB_FORCE_COOLDOWN_MS : HARVEST_TAB_COOLDOWN_MS;
    if (now - lastHarvestAttemptAt < minInterval) {
      return false;
    }

    // 1. If a non-discarded /usage tab is already open, ask it to re-scan instead of creating a tab
    if (chrome.tabs?.query && chrome.tabs?.sendMessage) {
      try {
        const existingTabs = await chrome.tabs.query({ url: 'https://gemini.google.com/usage*' });
        const readyTab = existingTabs.find(
          (t) => typeof t.id === 'number' && !t.discarded,
        );
        if (readyTab && typeof readyTab.id === 'number') {
          lastHarvestAttemptAt = now;
          try {
            const resp = await chrome.tabs.sendMessage(readyTab.id, {
              type: 'GEMINI_REQUEST_REFRESH',
            });
            if (resp && typeof resp === 'object' && (resp as { ok?: unknown }).ok === true) {
              return true;
            }
          } catch {
            // Content script not ready in existing tab; fall through to silent tab harvest
          }
        }
      } catch {
        // Ignore query error and fall through
      }
    }

    // 2. Open an inactive background tab (never steals focus or closes the popup)
    lastHarvestAttemptAt = Date.now();
    try {
      const created = await chrome.tabs.create({
        url: GEMINI_USAGE_URL,
        active: false,
      });
      if (typeof created?.id !== 'number') {
        return false;
      }
      const tabId = created.id;
      activeHarvestTabId = tabId;
      harvestCleanupTimer = setTimeout(() => {
        closeHarvestTab(tabId);
      }, HARVEST_TAB_TIMEOUT_MS);
      return true;
    } catch {
      return false;
    }
  };

  const runGeminiBackgroundAsyncSync = async (
    targets: ReadonlyArray<'gemini-usage' | 'google-one-credits'>,
    force = false,
  ): Promise<{ ok: boolean; harvesting?: boolean }> => {
    const settings = await getStoredSettings();
    if (!settings.enableGeminiStats) {
      closeHarvestTab();
      return { ok: true, harvesting: false };
    }
    const now = Date.now();
    if (geminiSyncInFlight || (!force && now - lastGeminiSyncAt < ASYNC_SYNC_COOLDOWN_MS)) {
      return { ok: true, harvesting: activeHarvestTabId !== null };
    }

    geminiSyncInFlight = true;
    lastGeminiSyncAt = now;
    let harvesting = false;

    try {
      if (targets.includes('google-one-credits')) {
        try {
          const res = await fetch(GOOGLE_ONE_ACTIVITY_URL, {
            method: 'GET',
            credentials: 'include',
            headers: { Accept: 'text/html,application/xhtml+xml' },
          });
          if (res.ok) {
            const html = await res.text();
            const parsed = parseGoogleOneCreditsFromHtml(html, {
              sourceUrl: GOOGLE_ONE_ACTIVITY_URL,
            });
            if (parsed.status === 'available') {
              await manager.applyInternalGeminiPatch({
                source: 'google-one-credits',
                data: parsed,
              });
            }
          }
        } catch {
          // Non-blocking: ignore fetch/network issues
        }
      }

      if (targets.includes('gemini-usage')) {
        let syncedUsagePeriods = false;

        // Fast path 1: Replay dynamically-captured executeQuery GraphQL URL (zero tabs)
        try {
          const stored = await chrome.storage.local.get(STORAGE_KEYS.GEMINI_QUERY_URL);
          const cachedQueryUrl = stored[STORAGE_KEYS.GEMINI_QUERY_URL];
          if (isValidExecuteQueryRelativeUrl(cachedQueryUrl)) {
            const gqlRes = await fetch(`${GEMINI_ORIGIN}${cachedQueryUrl}`, {
              method: 'GET',
              credentials: 'include',
            });
            if (gqlRes.ok) {
              const rawText = await gqlRes.text();
              const parsedGql = parseGeminiExecuteQueryResponse(rawText, {
                sourceUrl: GEMINI_USAGE_URL,
              });
              if (parsedGql && parsedGql.status === 'available' && parsedGql.periods.length > 0) {
                await manager.applyInternalGeminiPatch({
                  source: 'gemini-usage',
                  data: parsedGql,
                });
                syncedUsagePeriods = true;
              }
            }
          }
        } catch {
          // Fall through
        }

        // Fast path 2: Direct SSR HTML fetch (zero tabs if Google serves SSR usage)
        if (!syncedUsagePeriods) {
          try {
            const res = await fetch(GEMINI_USAGE_URL, {
              method: 'GET',
              credentials: 'include',
              headers: { Accept: 'text/html,application/xhtml+xml' },
            });
            if (res.ok) {
              const html = await res.text();
              const parsed = parseGeminiUsageFromHtml(html, { sourceUrl: GEMINI_USAGE_URL });
              if (parsed.status === 'available' && parsed.periods.length > 0) {
                await manager.applyInternalGeminiPatch({
                  source: 'gemini-usage',
                  data: parsed,
                });
                syncedUsagePeriods = true;
              } else if (parsed.status === 'signed-out') {
                await manager.applyInternalGeminiPatch({
                  source: 'gemini-usage',
                  data: parsed,
                });
                syncedUsagePeriods = true;
              }
            }
          } catch {
            // Fall through to silent background tab harvest
          }
        }

        // Fallback 3: Automatic silent background tab harvest (active: false -> auto-close)
        if (!syncedUsagePeriods) {
          harvesting = await triggerSilentUsageTabHarvest(force);
        }
      }

      return { ok: true, harvesting };
    } finally {
      geminiSyncInFlight = false;
    }
  };

  if (typeof chrome !== 'undefined' && chrome.tabs?.onRemoved) {
    chrome.tabs.onRemoved.addListener((tabId) => {
      if (tabId === activeHarvestTabId) {
        activeHarvestTabId = null;
        clearHarvestTimers();
      }
    });
  }

  if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'local') return;
      const settingsChange = changes[STORAGE_KEYS.SETTINGS];
      if (!settingsChange) return;
      const next = settingsChange.newValue as { enableGeminiStats?: unknown } | undefined;
      if (next && next.enableGeminiStats === false) {
        closeHarvestTab();
      }
    });
  }

  // Wake only at the next warning threshold, never poll in the service worker.
  if (chrome.alarms && chrome.action) {
    const name = 'reset-credit-expiry';
    let queue = Promise.resolve();
    const update = () => {
      queue = queue.then(async () => {
        const [data, meta] = await Promise.all([getStoredTelemetry(), getStoredReadMeta()]);
        const { level, next } = resetReminder(meta?.state === 'signed-out' ? null : data, Date.now());
        await chrome.action.setBadgeText({ text: ['', '48h', '24h', '6h', '1h'][level] ?? '' });
        if (level) await chrome.action.setBadgeBackgroundColor({ color: ALERT_COLORS[level]! });
        if (next) await chrome.alarms.create(name, { when: next });
        else await chrome.alarms.clear(name);
      }).catch(() => {});
    };
    chrome.alarms.onAlarm.addListener(a => { if (a.name === name) update(); });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && (changes[STORAGE_KEYS.TELEMETRY] || changes[STORAGE_KEYS.READ_META])) update();
    });
    update();
  }

  // Restore snapshot and read metadata immediately when the Service Worker wakes
  void manager.restoreFromStorage().catch(() => {
    // Ignore storage restore errors during early startup; next message will retry hydration
  });

  // Configure side panel behavior safely for Chrome & Microsoft Edge compatibility
  try {
    const maybePromise = chrome.sidePanel?.setPanelBehavior?.({
      openPanelOnActionClick: false,
    });
    if (maybePromise && typeof maybePromise.catch === 'function') {
      void maybePromise.catch(() => {
        // Ignore if host browser restricts or differs on sidePanel behavior
      });
    }
  } catch {
    // Ignore if chrome.sidePanel is unavailable in the host browser
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (
      typeof message === 'object' &&
      message !== null &&
      (message as { type?: unknown }).type === 'GEMINI_ASYNC_SYNC_REQUEST'
    ) {
      if (!isAuthorizedGeminiSender(sender) && !isOwnExtensionPageSender(sender)) {
        sendResponse({ ok: false, error: 'Unauthorized Gemini sync requester' });
        return false;
      }
      const rawTargets = (message as { targets?: unknown }).targets;
      const force = Boolean((message as { force?: unknown }).force);
      const targets: Array<'gemini-usage' | 'google-one-credits'> = Array.isArray(rawTargets)
        ? rawTargets.filter(
            (t): t is 'gemini-usage' | 'google-one-credits' =>
              t === 'gemini-usage' || t === 'google-one-credits',
          )
        : ['gemini-usage', 'google-one-credits'];
      void runGeminiBackgroundAsyncSync(targets, force)
        .then((res) => sendResponse(res))
        .catch(() => sendResponse({ ok: false }));
      return true;
    }

    void manager
      .handleMessage(message, sender)
      .then((response) => {
        if (
          typeof message === 'object' &&
          message !== null &&
          ((message as { type?: unknown }).type === 'GEMINI_CLEAR_DATA' ||
            (message as { type?: unknown }).type === 'USAGE_CLEAR_DATA')
        ) {
          lastGeminiSyncAt = 0;
          lastHarvestAttemptAt = 0;
        }
        // If this telemetry push came from our silent background harvest tab, close it cleanly
        if (
          activeHarvestTabId !== null &&
          sender.tab?.id === activeHarvestTabId &&
          typeof message === 'object' &&
          message !== null &&
          (message as { type?: unknown }).type === 'GEMINI_TELEMETRY_PUSH'
        ) {
          const payload = (message as { payload?: { source?: unknown; data?: { status?: unknown; periods?: unknown } } }).payload;
          if (payload?.source === 'gemini-usage') {
            const status = payload.data?.status;
            const periods = payload.data?.periods;
            const hasPeriods = Array.isArray(periods) && periods.length > 0;
            if ((status === 'available' && hasPeriods) || status === 'signed-out') {
              scheduleHarvestTabClose(activeHarvestTabId);
            }
          }
        }
        sendResponse(response);
      })
      .catch((err: unknown) => {
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : 'Internal background error',
        });
      });

    // Keep message channel open for async response
    return true;
  });
});
