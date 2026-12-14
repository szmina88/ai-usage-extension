// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

/**
 * Gemini limits and Google One credits load on separate pages and may belong to
 * different accounts. Send independent patches with their own observation times.
 * The background worker compares account hints when both are available.
 */
import { defineContentScript } from 'wxt/utils/define-content-script';
import {
  computeGoogleAccountHash,
  extractGeminiAccountProfileFromDocument,
  extractGeminiUsageFromDocument,
  extractGoogleOneCreditsFromDocument,
} from '../src/adapter/geminiExtractor';
import {
  parseGeminiExecuteQueryResponse,
  parseGoogleOneDrWK4Response,
} from '../src/adapter/geminiHtmlParser';
import type { GeminiTelemetryPatch } from '../src/shared/geminiTypes';
import { DEFAULT_SETTINGS, STORAGE_KEYS, type ExtensionMessage } from '../src/shared/types';

const DEBOUNCE_MS = 300;
const ASYNC_SYNC_COOLDOWN_MS = 35_000;
const USAGE_HYDRATION_POLL_MS = 500;
const USAGE_HYDRATION_MAX_TICKS = 24;

const GEMINI_HOST = 'gemini.google.com';
const GOOGLE_ONE_HOST = 'one.google.com';

const GEMINI_PROFILE_EVENT = 'gemini-usage-ext-profile';
const GEMINI_ACTIVITY_EVENT = 'gemini-usage-ext-activity';
const GEMINI_GRAPHQL_EVENT = 'gemini-usage-ext-graphql';
const GEMINI_DRWK4_EVENT = 'gemini-usage-ext-drwk4';
const GEMINI_READY_EVENT = 'gemini-usage-ext-ready';
const GEMINI_REPLAY_QUERY_EVENT = 'gemini-usage-ext-replay-query';

const EXECUTE_QUERY_PATH_PREFIX =
  '/_/BardChatUi/graphql/schemas/GEMINI_WEB_GRAPHQL/executeQuery?';

type SupportedGeminiHost = typeof GEMINI_HOST | typeof GOOGLE_ONE_HOST;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function resolveSupportedHost(hostname: string): SupportedGeminiHost | null {
  const lower = hostname.toLowerCase();
  if (lower === GEMINI_HOST) return GEMINI_HOST;
  if (lower === GOOGLE_ONE_HOST) return GOOGLE_ONE_HOST;
  return null;
}

function readEnableGeminiStats(rawSettings: unknown): boolean {
  if (!isRecord(rawSettings)) {
    return DEFAULT_SETTINGS.enableGeminiStats;
  }
  const flag = rawSettings['enableGeminiStats'];
  return typeof flag === 'boolean' ? flag : DEFAULT_SETTINGS.enableGeminiStats;
}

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

function canonicalizeForFingerprint(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalizeForFingerprint);
  }
  if (isRecord(value)) {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      const entry = value[key];
      if (entry !== undefined) {
        sorted[key] = canonicalizeForFingerprint(entry);
      }
    }
    return sorted;
  }
  return value;
}

function computeGeminiPatchFingerprint(patch: GeminiTelemetryPatch): string {
  if (patch.source === 'gemini-profile') {
    const { capturedAt: _ignored, ...profileRest } = patch.data.profile;
    return JSON.stringify(
      canonicalizeForFingerprint({
        source: patch.source,
        profile: profileRest,
        planBadge: patch.data.planBadge,
        accountHash: patch.data.accountHash,
      }),
    );
  }
  const { observedAt: _ignored, ...rest } = patch.data;
  return JSON.stringify(
    canonicalizeForFingerprint({
      source: patch.source,
      data: rest,
    }),
  );
}

export default defineContentScript({
  matches: ['https://gemini.google.com/*', 'https://one.google.com/*'],
  runAt: 'document_idle',
  world: 'ISOLATED',
  main(ctx) {
    if (window.self !== window.top) {
      return;
    }

    const host = resolveSupportedHost(window.location.hostname);
    if (!host) {
      return;
    }

    let disposed = false;
    let geminiEnabled = false;
    let settingsInitialized = false;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    let usagePollTimer: ReturnType<typeof setInterval> | null = null;
    let usagePollTicks = 0;
    let observer: MutationObserver | null = null;
    let lastUsageFingerprint: string | null = null;
    let lastProfileFingerprint: string | null = null;
    let wizEmail: string | undefined;
    let cachedAccountHash: string | undefined;

    let asyncSyncInFlight = false;
    let lastAsyncSyncAt = 0;

    const clearPendingTimer = (): void => {
      if (debounceTimer !== null) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
    };

    const clearUsagePollTimer = (): void => {
      if (usagePollTimer !== null) {
        clearInterval(usagePollTimer);
        usagePollTimer = null;
      }
      usagePollTicks = 0;
    };

    const stopCollection = (): void => {
      clearPendingTimer();
      clearUsagePollTimer();
      observer?.disconnect();
      observer = null;
      lastUsageFingerprint = null;
      lastProfileFingerprint = null;
    };

    const isContextInvalidatedError = (err: unknown): boolean => {
      const msg =
        typeof err === 'string'
          ? err
          : err instanceof Error
            ? err.message
            : isRecord(err) && 'message' in err
              ? String(err['message'] ?? '')
              : '';
      return /Extension context invalidated|Receiving end does not exist/i.test(msg);
    };

    const sendRuntimeMessage = (message: ExtensionMessage): void => {
      if (disposed) return;
      if (typeof chrome === 'undefined' || !chrome.runtime?.id || !chrome.runtime?.sendMessage) {
        return;
      }

      try {
        const result: unknown = chrome.runtime.sendMessage(message, () => {
          const lastError = chrome.runtime?.lastError;
          if (lastError && /Extension context invalidated/i.test(lastError.message ?? '')) {
            dispose();
          }
        });

        if (
          typeof result === 'object' &&
          result !== null &&
          'catch' in result &&
          typeof (result as { catch?: unknown }).catch === 'function'
        ) {
          (result as Promise<unknown>).catch((err: unknown) => {
            if (isContextInvalidatedError(err) && /Extension context invalidated/i.test(String(err))) {
              dispose();
            }
          });
        }
      } catch (err) {
        if (isContextInvalidatedError(err)) {
          dispose();
        }
      }
    };

    const notifyPlatformTabActive = (): void => {
      if (disposed || !geminiEnabled) return;
      if (document.visibilityState !== 'visible') return;
      sendRuntimeMessage({
        type: 'PLATFORM_TAB_ACTIVE',
        platform: 'gemini',
      });
    };

    const pushGeminiPatch = (patch: GeminiTelemetryPatch): void => {
      if (disposed || !geminiEnabled) return;
      const fp = computeGeminiPatchFingerprint(patch);
      if (patch.source === 'gemini-profile') {
        if (fp === lastProfileFingerprint) return;
        lastProfileFingerprint = fp;
      } else {
        if (fp === lastUsageFingerprint) return;
        lastUsageFingerprint = fp;
      }
      sendRuntimeMessage({
        type: 'GEMINI_TELEMETRY_PUSH',
        payload: patch,
      });
    };

    const getCurrentAccountHash = (): string | undefined => {
      if (wizEmail) {
        const h = computeGoogleAccountHash(wizEmail);
        if (h) {
          cachedAccountHash = h;
          return h;
        }
      }
      return cachedAccountHash;
    };

    const extractAndPushProfile = (): void => {
      if (disposed || !geminiEnabled) return;
      const profile = extractGeminiAccountProfileFromDocument(document, {
        extraEmail: wizEmail,
      });
      if (!profile) return;
      if (profile.accountHash) {
        cachedAccountHash = profile.accountHash;
      }
      pushGeminiPatch({
        source: 'gemini-profile',
        data: {
          profile: {
            capturedAt: profile.capturedAt,
            ...(profile.email ? { email: profile.email } : {}),
            ...(profile.nickname ? { nickname: profile.nickname } : {}),
            ...(profile.avatarUrl ? { avatarUrl: profile.avatarUrl } : {}),
          },
          ...(profile.planBadge ? { planBadge: profile.planBadge } : {}),
          ...(profile.accountHash ? { accountHash: profile.accountHash } : {}),
        },
      });
    };

    const loadCachedExecuteQueryUrl = async (): Promise<string | null> => {
      if (typeof chrome === 'undefined' || !chrome.storage?.local) {
        return null;
      }
      try {
        const result = await chrome.storage.local.get(STORAGE_KEYS.GEMINI_QUERY_URL);
        const stored = result[STORAGE_KEYS.GEMINI_QUERY_URL];
        return isValidExecuteQueryRelativeUrl(stored) ? stored : null;
      } catch {
        return null;
      }
    };

    const persistExecuteQueryUrl = async (queryUrl: string): Promise<void> => {
      if (!isValidExecuteQueryRelativeUrl(queryUrl)) return;
      if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
      try {
        await chrome.storage.local.set({ [STORAGE_KEYS.GEMINI_QUERY_URL]: queryUrl });
      } catch {
        // Ignore storage quota errors
      }
    };

    const triggerDynamicExecuteQueryReplay = async (): Promise<boolean> => {
      if (disposed || !geminiEnabled || host !== GEMINI_HOST) {
        return false;
      }
      const queryUrl = await loadCachedExecuteQueryUrl();
      if (!queryUrl) {
        return false;
      }
      try {
        window.postMessage(
          { source: GEMINI_REPLAY_QUERY_EVENT, queryUrl },
          window.location.origin,
        );
        return true;
      } catch {
        return false;
      }
    };

    const runAsyncBackgroundSync = async (force = false): Promise<void> => {
      if (disposed || !geminiEnabled || asyncSyncInFlight) {
        return;
      }
      const now = Date.now();
      if (!force && now - lastAsyncSyncAt < ASYNC_SYNC_COOLDOWN_MS) {
        return;
      }

      asyncSyncInFlight = true;
      lastAsyncSyncAt = now;

      try {
        if (host === GEMINI_HOST) {
          const onUsagePage = window.location.pathname.toLowerCase().includes('/usage');
          // Inside a hidden background harvest tab on /usage, let local DOM extraction do its job without triggering another background sync
          if (onUsagePage && document.visibilityState === 'hidden') {
            return;
          }

          // 1. Replay dynamically-captured executeQuery GraphQL URL inside page context if cached
          await triggerDynamicExecuteQueryReplay();

          // 2. Ask background Service Worker to asynchronously sync Google One AI Credits
          //    and (on non-/usage pages) ensure Gemini 5h/weekly usage is automatically harvested
          sendRuntimeMessage({
            type: 'GEMINI_ASYNC_SYNC_REQUEST',
            targets: onUsagePage
              ? ['google-one-credits']
              : ['gemini-usage', 'google-one-credits'],
            force,
          });
        } else if (host === GOOGLE_ONE_HOST) {
          sendRuntimeMessage({
            type: 'GEMINI_ASYNC_SYNC_REQUEST',
            targets: ['gemini-usage'],
            force,
          });
        }
      } finally {
        asyncSyncInFlight = false;
      }
    };

    const runExtraction = (): void => {
      if (disposed || !geminiEnabled) {
        return;
      }

      extractAndPushProfile();

      const patch: GeminiTelemetryPatch =
        host === GEMINI_HOST
          ? {
              source: 'gemini-usage',
              data: extractGeminiUsageFromDocument(document),
            }
          : {
              source: 'google-one-credits',
              data: extractGoogleOneCreditsFromDocument(document),
            };

      if (patch.data.accountHash) {
        cachedAccountHash = patch.data.accountHash;
      }
      if (
        patch.source === 'gemini-usage' &&
        ((patch.data.status === 'available' && patch.data.periods.length > 0) ||
          patch.data.status === 'signed-out')
      ) {
        clearUsagePollTimer();
      }
      pushGeminiPatch(patch);
    };

    const startUsageHydrationPollIfNeeded = (): void => {
      if (disposed || !geminiEnabled || host !== GEMINI_HOST) return;
      if (!window.location.pathname.toLowerCase().includes('/usage')) return;
      if (usagePollTimer !== null) return;
      usagePollTicks = 0;
      usagePollTimer = setInterval(() => {
        if (disposed || !geminiEnabled) {
          clearUsagePollTimer();
          return;
        }
        usagePollTicks += 1;
        runExtraction();
        if (usagePollTicks >= USAGE_HYDRATION_MAX_TICKS) {
          clearUsagePollTimer();
        }
      }, USAGE_HYDRATION_POLL_MS);
    };

    function scheduleScan(): void {
      if (disposed || !geminiEnabled) {
        return;
      }
      clearPendingTimer();
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        runExtraction();
      }, DEBOUNCE_MS);
    }

    const startCollection = (): void => {
      if (disposed || !geminiEnabled) {
        return;
      }

      if (!observer) {
        const root = document.body ?? document.documentElement;
        if (root) {
          observer = new MutationObserver(() => {
            scheduleScan();
          });
          observer.observe(root, {
            childList: true,
            subtree: true,
            characterData: true,
            attributes: true,
            attributeFilter: [
              'hidden',
              'aria-hidden',
              'aria-busy',
              'aria-label',
              'style',
              'class',
              'datetime',
            ],
          });
        }
      }

      notifyPlatformTabActive();
      runExtraction();
      startUsageHydrationPollIfNeeded();
      void runAsyncBackgroundSync(false);
    };

    const applyMasterSwitch = (nextEnabled: boolean): void => {
      if (disposed) {
        return;
      }
      const wasEnabled = geminiEnabled;
      geminiEnabled = nextEnabled;

      if (!geminiEnabled) {
        stopCollection();
        return;
      }

      if (!wasEnabled || !observer) {
        startCollection();
      }
    };

    function handleVisibilityChange(): void {
      if (disposed || !geminiEnabled) {
        return;
      }
      if (document.visibilityState === 'visible') {
        notifyPlatformTabActive();
        scheduleScan();
        void runAsyncBackgroundSync(false);
      }
    }

    function handleWindowFocus(): void {
      if (disposed || !geminiEnabled) {
        return;
      }
      notifyPlatformTabActive();
    }

    function handleWindowMessage(event: MessageEvent): void {
      if (disposed || event.source !== window || event.origin !== window.location.origin) {
        return;
      }
      if (!isRecord(event.data)) {
        return;
      }
      const source = event.data['source'];

      if (source === GEMINI_PROFILE_EVENT) {
        const rawEmail = event.data['email'];
        if (typeof rawEmail === 'string' && rawEmail.includes('@')) {
          wizEmail = rawEmail.trim();
          const h = computeGoogleAccountHash(wizEmail);
          if (h) cachedAccountHash = h;
          extractAndPushProfile();
        }
        return;
      }

      if (source === GEMINI_GRAPHQL_EVENT && host === GEMINI_HOST && geminiEnabled) {
        const queryUrl = event.data['queryUrl'];
        const rawText = event.data['rawText'];
        if (isValidExecuteQueryRelativeUrl(queryUrl)) {
          void persistExecuteQueryUrl(queryUrl);
        }
        if (typeof rawText === 'string' && rawText.length > 0) {
          const parsed = parseGeminiExecuteQueryResponse(rawText, {
            sourceUrl: 'https://gemini.google.com/usage',
            accountHash: getCurrentAccountHash(),
          });
          if (parsed && parsed.status === 'available' && parsed.periods.length > 0) {
            pushGeminiPatch({
              source: 'gemini-usage',
              data: parsed,
            });
          }
        }
        return;
      }

      if (source === GEMINI_DRWK4_EVENT && host === GOOGLE_ONE_HOST && geminiEnabled) {
        const rawText = event.data['rawText'];
        if (typeof rawText === 'string' && rawText.length > 0) {
          const parsed = parseGoogleOneDrWK4Response(rawText, {
            sourceUrl: 'https://one.google.com/ai/activity',
            accountHash: getCurrentAccountHash(),
          });
          if (parsed && parsed.status === 'available') {
            pushGeminiPatch({
              source: 'google-one-credits',
              data: parsed,
            });
          }
        }
        return;
      }

      if (source === GEMINI_ACTIVITY_EVENT && geminiEnabled) {
        // After a Gemini chat turn finishes, politely refresh usage asynchronously
        setTimeout(() => {
          void runAsyncBackgroundSync(false);
        }, 2_500);
      }
    }

    const loadInitialMasterSwitch = async (): Promise<boolean> => {
      if (typeof chrome === 'undefined' || !chrome.storage?.local) {
        settingsInitialized = true;
        return DEFAULT_SETTINGS.enableGeminiStats;
      }
      try {
        const result = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
        settingsInitialized = true;
        return readEnableGeminiStats(result[STORAGE_KEYS.SETTINGS]);
      } catch {
        settingsInitialized = true;
        return DEFAULT_SETTINGS.enableGeminiStats;
      }
    };

    const handleStorageChange = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName: string,
    ): void => {
      if (disposed || areaName !== 'local') {
        return;
      }
      const settingsChange = changes[STORAGE_KEYS.SETTINGS];
      if (!settingsChange) {
        return;
      }
      settingsInitialized = true;
      applyMasterSwitch(readEnableGeminiStats(settingsChange.newValue));
    };

    const handleRuntimeMessage = (
      message: unknown,
      _sender: chrome.runtime.MessageSender,
      sendResponse: (response?: unknown) => void,
    ): boolean | undefined => {
      if (disposed || !isRecord(message)) {
        return undefined;
      }

      if (message['type'] === 'PING_PLATFORM') {
        if (settingsInitialized) {
          sendResponse({ platform: geminiEnabled ? 'gemini' : null });
          return false;
        }
        void loadInitialMasterSwitch()
          .then((enabled) => {
            if (!disposed) {
              applyMasterSwitch(enabled);
              sendResponse({ platform: enabled ? 'gemini' : null });
            }
          })
          .catch(() => {
            sendResponse({ platform: null });
          });
        return true;
      }

      if (message['type'] === 'GEMINI_REQUEST_REFRESH') {
        if (geminiEnabled) {
          extractAndPushProfile();
          runExtraction();
          startUsageHydrationPollIfNeeded();
          void runAsyncBackgroundSync(true);
        }
        sendResponse({ ok: geminiEnabled });
        return false;
      }

      return undefined;
    };

    const dispose = (): void => {
      if (disposed) return;
      disposed = true;
      stopCollection();
      window.removeEventListener('popstate', scheduleScan);
      window.removeEventListener('hashchange', scheduleScan);
      window.removeEventListener('focus', handleWindowFocus);
      window.removeEventListener('message', handleWindowMessage);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (typeof chrome !== 'undefined' && chrome.storage?.onChanged?.removeListener) {
        chrome.storage.onChanged.removeListener(handleStorageChange);
      }
      if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage?.removeListener) {
        chrome.runtime.onMessage.removeListener(handleRuntimeMessage);
      }
    };

    window.addEventListener('popstate', scheduleScan);
    window.addEventListener('hashchange', scheduleScan);
    window.addEventListener('focus', handleWindowFocus);
    window.addEventListener('message', handleWindowMessage);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged?.addListener) {
      chrome.storage.onChanged.addListener(handleStorageChange);
    }
    if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage?.addListener) {
      chrome.runtime.onMessage.addListener(handleRuntimeMessage);
    }
    if (ctx && typeof ctx.onInvalidated === 'function') {
      ctx.onInvalidated(dispose);
    }

    // Request buffered WIZ email / early executeQuery / DrWK4 payloads from MAIN-world hook
    try {
      window.postMessage({ source: GEMINI_READY_EVENT }, window.location.origin);
    } catch {
      // Ignore
    }

    void loadInitialMasterSwitch().then((enabled) => {
      if (!disposed) {
        applyMasterSwitch(enabled);
      }
    });
  },
});
