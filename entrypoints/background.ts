// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

/**
 * The worker coordinates two independent lifetimes. SnapshotManager owns persisted
 * usage. This module owns short-lived requests, timers and the tab it creates.
 * A worker restart can discard these handles while leaving earlier snapshots intact.
 */
import { defineBackground } from 'wxt/utils/define-background';
import {
  parseGeminiUsageFromHtml,
  parseGoogleOneCreditsFromHtml,
} from '../src/adapter/geminiHtmlParser';
import {
  createChromeSnapshotStorageAdapter,
  isAuthorizedGeminiSender,
  SnapshotManager,
} from '../src/background/snapshotManager';
import { getStoredSettings } from '../src/shared/storage';
import { SiteAccess } from '../src/background/siteAccess';
import { hasApprovedAccess, isConsentAction, isConsentPage } from '../src/shared/consent';
import { STORAGE_KEYS } from '../src/shared/types';

const GEMINI_USAGE_URL = 'https://gemini.google.com/usage';
const GOOGLE_ONE_ACTIVITY_URL = 'https://one.google.com/ai/activity';
const ASYNC_SYNC_COOLDOWN_MS = 25_000;
const HARVEST_TAB_COOLDOWN_MS = 55_000;
const HARVEST_TAB_FORCE_COOLDOWN_MS = 12_000;
const HARVEST_TAB_TIMEOUT_MS = 16_000;
const HARVEST_TAB_CLOSE_GRACE_MS = 400;

function isOwnExtensionPageSender(sender: chrome.runtime.MessageSender): boolean {
  const runtimeId = typeof chrome !== 'undefined' ? chrome.runtime?.id : undefined;
  return Boolean(runtimeId && sender.id === runtimeId && !sender.tab);
}

export default defineBackground(() => {
  const newManager = () => new SnapshotManager({
    storage: createChromeSnapshotStorageAdapter(),
    runtimeId: typeof chrome !== 'undefined' ? chrome.runtime?.id : undefined,
  });

  let manager = newManager();
  let lifecycle = new AbortController();
  const pending = new Set<Promise<unknown>>();
  // Drain pending writes before clearing a revoked session.
  function track<T>(work: Promise<T>): Promise<T> {
    pending.add(work);
    void work.then(() => pending.delete(work), () => pending.delete(work));
    return work;
  }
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
    // A timer from an earlier refresh can run after a new tab has been opened.
    // Only close the tab for which this callback was scheduled.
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
    const { signal } = lifecycle;
    if (signal.aborted || typeof chrome === 'undefined' || !chrome.tabs?.create) {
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
    if (signal.aborted) return false;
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
      if (signal.aborted) {
        closeHarvestTab(tabId);
        return false;
      }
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
    const { signal } = lifecycle;
    const currentManager = manager;
    const settings = await getStoredSettings();
    if (!await hasApprovedAccess() || signal.aborted) return { ok: false };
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
            method: 'GET', signal,
            credentials: 'include',
            headers: { Accept: 'text/html,application/xhtml+xml' },
          });
          if (res.ok) {
            const html = await res.text();
            const parsed = parseGoogleOneCreditsFromHtml(html, {
              sourceUrl: GOOGLE_ONE_ACTIVITY_URL,
            });
            if (parsed.status === 'available') {
              if (signal.aborted) return { ok: false };
              await currentManager.applyInternalGeminiPatch({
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

        // Only request the published usage page. Do not replay a private query from another tab.
        try {
          const res = await fetch(GEMINI_USAGE_URL, {
            method: 'GET', signal,
            credentials: 'include',
            headers: { Accept: 'text/html,application/xhtml+xml' },
          });
          if (res.ok) {
            const html = await res.text();
            const parsed = parseGeminiUsageFromHtml(html, { sourceUrl: GEMINI_USAGE_URL });
            if (parsed.status === 'available' && parsed.periods.length > 0) {
              if (signal.aborted) return { ok: false };
              await currentManager.applyInternalGeminiPatch({
                source: 'gemini-usage',
                data: parsed,
              });
              syncedUsagePeriods = true;
            } else if (parsed.status === 'signed-out') {
              if (signal.aborted) return { ok: false };
              await currentManager.applyInternalGeminiPatch({
                source: 'gemini-usage',
                data: parsed,
              });
              syncedUsagePeriods = true;
            }
          }
        } catch {
          // Fall through to silent background tab harvest
        }

        // If direct requests lack the data, briefly open the usage page in a background tab.
        if (!syncedUsagePeriods) {
          if (signal.aborted) return { ok: false };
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

  const access = new SiteAccess(async () => {
    lifecycle.abort();
    closeHarvestTab();
    await Promise.allSettled([...pending]);
    manager = newManager();
    lastGeminiSyncAt = 0;
    lastHarvestAttemptAt = 0;
  });

  const reconcile = () => {
    void access.update('ACCESS_STATUS').then(enabled => {
      if (enabled && lifecycle.signal.aborted) lifecycle = new AbortController();
    }).catch(() => undefined);
  };
  chrome.runtime.onInstalled.addListener(reconcile);
  chrome.runtime.onStartup.addListener(reconcile);
  chrome.permissions.onRemoved.addListener(reconcile);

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

  async function dispatch(message: unknown, sender: chrome.runtime.MessageSender,
                          sendResponse: (response: unknown) => void) {
    const type = (message as { type?: unknown } | null)?.type;
    if (isConsentAction(type)) {
      if (!isConsentPage(sender, type)) return sendResponse({ ok: false });
      const enabled = await access.update(type);
      if (enabled && lifecycle.signal.aborted) lifecycle = new AbortController();
      return sendResponse({ ok: true, enabled });
    }
    const signal = lifecycle.signal;
    if (sender.id !== chrome.runtime.id || !(await hasApprovedAccess()) || signal.aborted) {
      return sendResponse({ ok: false });
    }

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
      await track(runGeminiBackgroundAsyncSync(targets, force))
        .then((res) => sendResponse(res))
        .catch(() => sendResponse({ ok: false }));
      return;
    }

    await track(manager.handleMessage(message, sender))
      .then((response) => {
        if (
          typeof message === 'object' &&
          message !== null &&
          ((message as { type?: unknown }).type === 'GEMINI_CLEAR_DATA' ||
            (message as { type?: unknown }).type === 'USAGE_CLEAR_DATA')
        ) {
          closeHarvestTab();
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

  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    void dispatch(message, sender, sendResponse).catch(() => sendResponse({ ok: false }));
    // Keep message channel open for async response
    return true;
  });
});
