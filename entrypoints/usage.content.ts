// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import { RANGE_REQUEST, customWindow, rangePaths, type RangeEndpoint, type RangeResult } from '../src/shared/customAnalytics';
import { analyticsDates } from '../src/shared/analyticsDates';
import { isOverview, readOverviewMatch } from '../src/adapter/overviewPlan';
import { accountKey } from '../src/shared/accountKey';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { isTelemetryEndpointId } from '../src/adapter/apiEndpoints';
import { parseLimitsProgressPayload } from '../src/adapter/initLimitsParser';
import {
  conversationInitToQuotaMetrics,
  parseTelemetryResponse,
  whamUsageToQuotaMetrics,
  workspaceWindowToTokenMetric,
} from '../src/adapter/telemetryParsers';
import { extractUsageFromDocument, isElementVisible } from '../src/adapter/usageExtractor';
import type {
  EndpointHttpStatusInfo,
  QueryWindowMeta,
  TelemetryPatch,
} from '../src/shared/telemetryTypes';
import type { ExtensionMessage, UsageMetric, UsageReadState } from '../src/shared/types';
import { computeMetricsFingerprint } from '../src/shared/validation';

const DEBOUNCE_MS = 250;
const API_EVENT_SOURCE = 'chatgpt-usage-ext-api';
const API_STATUS_SOURCE = 'chatgpt-usage-ext-api-status';
const PROFILE_EVENT_SOURCE = 'chatgpt-usage-ext-profile';
const INIT_EVENT_SOURCE = 'chatgpt-usage-ext-init';
const INIT_READY_SOURCE = 'chatgpt-usage-ext-init-ready';
const REFRESH_ALL_SOURCE = 'chatgpt-usage-ext-refresh-all';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeQueryWindowMeta(raw: unknown): QueryWindowMeta {
  if (!isRecord(raw) || typeof raw['windowKey'] !== 'string' || raw['windowKey'].trim() === '') {
    return { windowKey: 'default' };
  }
  const meta: QueryWindowMeta = {
    windowKey: raw['windowKey'].trim(),
  };
  if (typeof raw['startDate'] === 'string' && raw['startDate'].trim() !== '') {
    meta.startDate = raw['startDate'].trim();
  }
  if (typeof raw['endDate'] === 'string' && raw['endDate'].trim() !== '') {
    meta.endDate = raw['endDate'].trim();
  }
  if (typeof raw['days'] === 'number' && Number.isSafeInteger(raw['days']) && raw['days'] > 0) {
    meta.days = raw['days'];
  }
  if (typeof raw['groupBy'] === 'string' && raw['groupBy'].trim() !== '') {
    meta.groupBy = raw['groupBy'].trim();
  }
  return meta;
}

function mapHttpStatusKind(status: number): EndpointHttpStatusInfo['kind'] {
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'forbidden';
  if (status === 429) return 'rate-limited';
  return 'error';
}

function computeTelemetryFingerprint(patch: TelemetryPatch): string {
  const { capturedAt: _ignored, ...rest } = patch.data;
  return JSON.stringify(rest);
}

export default defineContentScript({
  matches: ['https://chatgpt.com/*'],
  runAt: 'document_idle',
  world: 'ISOLATED',
  main(ctx) {
    let disposed = false;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    let watchingOverview = false;
    let discoveryObserver: MutationObserver | null = null;
    let containerObserver: MutationObserver | null = null;
    let closeWatcherObserver: MutationObserver | null = null;
    let activeContainer: Element | null = null;

    let lastFingerprint: string | null = null;
    let lastInitFingerprint: string | null = null;
    let lastWhamFingerprint: string | null = null;
    let lastReadState: UsageReadState | null = null;
    let wasUsageOpen = false;
    let profileKey: string | undefined;
    let lastPlan = '';
    let previousMatch: ReturnType<typeof readOverviewMatch>;
    let staleMatch: ReturnType<typeof readOverviewMatch>;

    const telemetryFingerprints = new Map<string, string>();

    const cleanupObservers = (): void => {
      discoveryObserver?.disconnect();
      discoveryObserver = null;
      containerObserver?.disconnect();
      containerObserver = null;
      closeWatcherObserver?.disconnect();
      closeWatcherObserver = null;
      activeContainer = null;
    };

    const dispose = (): void => {
      if (disposed) return;
      disposed = true;
      if (debounceTimer !== null) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      cleanupObservers();
      window.removeEventListener('popstate', scheduleScan);
      window.removeEventListener('hashchange', scheduleScan);
      window.removeEventListener('message', handleWindowMessage);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage?.removeListener) {
        try {
          chrome.runtime.onMessage.removeListener(handleRuntimeMessage);
        } catch {
          // Ignore teardown errors
        }
      }
    };

    const isContextInvalidatedError = (err: unknown): boolean => {
      const msg =
        typeof err === 'string'
          ? err
          : err instanceof Error
            ? err.message
            : typeof err === 'object' && err !== null && 'message' in err
              ? String((err as { message?: unknown }).message ?? '')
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
          if (lastError && isContextInvalidatedError(lastError.message)) {
            if (/Extension context invalidated/i.test(lastError.message ?? '')) {
              dispose();
            }
          }
        });

        // Support promise-returning implementations without unhandled rejections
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

    const startDiscoveryMode = (): void => {
      if (disposed) return;

      containerObserver?.disconnect();
      containerObserver = null;
      closeWatcherObserver?.disconnect();
      closeWatcherObserver = null;
      activeContainer = null;

      const overview = isOverview(new URL(document.URL));
      if (discoveryObserver && watchingOverview === overview) return;
      discoveryObserver?.disconnect();
      watchingOverview = overview;

      const root = document.body ?? document.documentElement;
      if (!root) {
        return;
      }

      discoveryObserver = new MutationObserver(() => {
        scheduleScan();
      });
      discoveryObserver.observe(root, {
        characterData: overview,
        ...(overview ? { attributes: true, attributeFilter: ['hidden', 'aria-hidden', 'open'] } : {}),
        childList: true,
        subtree: true,
      });
    };

    const enterFocusedMode = (container: Element): void => {
      if (disposed) return;
      if (activeContainer === container && containerObserver) {
        return;
      }

      // Disconnect broad document.body subtree observer once usage container is located
      discoveryObserver?.disconnect();
      discoveryObserver = null;
      containerObserver?.disconnect();
      closeWatcherObserver?.disconnect();

      activeContainer = container;

      // Narrow observer strictly on the Usage container
      containerObserver = new MutationObserver(() => {
        scheduleScan();
      });
      containerObserver.observe(container, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: [
          'aria-valuenow',
          'aria-valuemax',
          'aria-valuetext',
          'aria-busy',
          'hidden',
          'aria-hidden',
          'style',
          'class',
          'datetime',
        ],
      });

      // Lightweight close/removal watcher on ancestor chain (subtree: false) so closing Settings restores discovery mode
      closeWatcherObserver = new MutationObserver(() => {
        if (!activeContainer || !activeContainer.isConnected || !isElementVisible(activeContainer)) {
          wasUsageOpen = false;
          startDiscoveryMode();
          scheduleScan();
        }
      });

      let ancestor: Element | null = container.parentElement;
      while (ancestor) {
        closeWatcherObserver.observe(ancestor, {
          childList: true,
          subtree: false,
          attributes: true,
          attributeFilter: ['hidden', 'aria-hidden', 'style', 'open'],
        });
        if (ancestor === document.body) {
          break;
        }
        ancestor = ancestor.parentElement;
      }
    };

    const runExtraction = (): void => {
      if (disposed) return;

      const result = extractUsageFromDocument(document);

      // The plan and the quota progress bar load independently in sibling sections.
      const overview = isOverview(new URL(document.URL));
      if (overview && profileKey && result.state !== 'signed-out' && !document.hidden) {
        const match = readOverviewMatch(document);
        const stale = match && match.node === staleMatch?.node && match.tier === staleMatch.tier;
        if (match && !stale) {
          previousMatch = match;
          staleMatch = undefined;
          const { tier } = match;
          const fingerprint = profileKey + ':' + tier;
          if (fingerprint !== lastPlan) {
            lastPlan = fingerprint;
            sendRuntimeMessage({
              type: 'USAGE_TELEMETRY_PUSH',
              payload: {
                endpoint: 'overview-plan',
                data: { tier, accountHash: profileKey, capturedAt: new Date().toISOString() },
              },
            });
          }
        }
      } else {
        lastPlan = '';
        if (!overview) previousMatch = staleMatch = undefined;
      }

      if (overview) {
        startDiscoveryMode();
      } else if (result.container && result.container.isConnected && isElementVisible(result.container)) {
        enterFocusedMode(result.container);
      } else {
        wasUsageOpen = false;
        startDiscoveryMode();
      }

      if (result.state === 'ready' && result.snapshot) {
        const fingerprint = computeMetricsFingerprint(result.snapshot.metrics);
        const reopened = !wasUsageOpen;
        const shouldPush =
          reopened || fingerprint !== lastFingerprint || lastReadState !== 'ready';

        wasUsageOpen = true;
        if (shouldPush) {
          lastFingerprint = fingerprint;
          lastReadState = 'ready';
          sendRuntimeMessage({
            type: 'USAGE_SNAPSHOT_PUSH',
            channel: 'usage-page',
            payload: result.snapshot,
            ...(result.accountHash ? { accountHash: result.accountHash } : {}),
          });
        }
        return;
      }

      if (!result.container) {
        wasUsageOpen = false;
      }

      if (result.state !== lastReadState) {
        lastReadState = result.state;
        if (result.state === 'signed-out') {
          lastFingerprint = null;
          lastInitFingerprint = null;
          lastWhamFingerprint = null;
          profileKey = undefined;
          staleMatch = previousMatch;
          previousMatch = undefined;
          lastPlan = '';
          telemetryFingerprints.clear();
        }
        sendRuntimeMessage({
          type: 'USAGE_STATE_UPDATE',
          payload: {
            state: result.state,
            updatedAt: new Date().toISOString(),
            ...(result.accountHash ? { accountHash: result.accountHash } : {}),
            ...(result.note ? { note: result.note } : {}),
          },
        });
      }
    };

    function scheduleScan(): void {
      if (disposed) return;
      if (debounceTimer !== null) {
        clearTimeout(debounceTimer);
      }
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        runExtraction();
      }, DEBOUNCE_MS);
    }

    function handleVisibilityChange(): void {
      if (document.visibilityState === 'visible') {
        lastPlan = '';
        scheduleScan();
        sendRuntimeMessage({ type: 'PLATFORM_TAB_ACTIVE', platform: 'chatgpt' });
      }
    }

    const pushConversationInitMetrics = (metrics: UsageMetric[], capturedAt: string): void => {
      if (metrics.length === 0) {
        return;
      }
      const fingerprint = computeMetricsFingerprint(metrics);
      if (fingerprint === lastInitFingerprint) {
        return;
      }
      lastInitFingerprint = fingerprint;
      sendRuntimeMessage({
        type: 'USAGE_SNAPSHOT_PUSH',
        channel: 'conversation-init',
          ...(profileKey ? { profileKey } : {}),
        payload: {
          schemaVersion: 1,
          source: 'chatgpt-usage-page',
          capturedAt,
          metrics,
        },
      });
    };

    const bridgeTelemetryToSnapshot = (patch: TelemetryPatch): void => {
      if (patch.endpoint === 'conversation-init') {
        const metrics = conversationInitToQuotaMetrics(patch.data);
        pushConversationInitMetrics(metrics, patch.data.capturedAt);
        return;
      }

      if (patch.endpoint === 'wham-usage') {
        const metrics = whamUsageToQuotaMetrics(patch.data);
        if (metrics.length === 0) {
          return;
        }
        const fingerprint = computeMetricsFingerprint(metrics);
        if (fingerprint === lastWhamFingerprint) {
          return;
        }
        lastWhamFingerprint = fingerprint;
        sendRuntimeMessage({
          type: 'USAGE_SNAPSHOT_PUSH',
          channel: 'wham-usage',
          ...(profileKey ? { profileKey } : {}),
          payload: {
            schemaVersion: 1,
            source: 'chatgpt-usage-page',
            capturedAt: patch.data.capturedAt,
            metrics,
          },
        });
        return;
      }

      if (patch.endpoint === 'daily-workspace-usage-counts') {
        const { start7, start30, end } = analyticsDates();
        const range = patch.data.window;
        if (range.endDate !== end || range.startDate !== (range.days === 7 ? start7 : start30)) return;
        const metric = workspaceWindowToTokenMetric(patch.data);
        if (!metric || (metric.period !== 'weekly' && metric.period !== 'monthly')) {
          return;
        }
        // Merge periods in the account-scoped background store only.
        sendRuntimeMessage({
          type: 'USAGE_SNAPSHOT_PUSH',
          channel: 'workspace-tokens',
          ...(profileKey ? { profileKey } : {}),
          payload: {
            schemaVersion: 1,
            source: 'chatgpt-usage-page',
            capturedAt: patch.data.capturedAt,
            metrics: [metric],
          },
        });
      }
    };

    function handleWindowMessage(event: MessageEvent): void {
      if (disposed) return;
      if (event.source !== window || event.origin !== window.location.origin) {
        return;
      }
      if (!isRecord(event.data)) {
        return;
      }

      const source = event.data['source'];

      if (source === API_EVENT_SOURCE) {
        const rawEndpoint = event.data['endpoint'];
        if (!isTelemetryEndpointId(rawEndpoint)) {
          return;
        }
        const windowMeta = sanitizeQueryWindowMeta(event.data['window']);
        const rawCapturedAt = event.data['capturedAt'];
        const capturedAt =
          typeof rawCapturedAt === 'string' && !Number.isNaN(Date.parse(rawCapturedAt))
            ? rawCapturedAt
            : new Date().toISOString();

        const patch = parseTelemetryResponse(
          rawEndpoint,
          event.data['payload'],
          windowMeta,
          capturedAt,
        );
        if (!patch) {
          return;
        }

        const dedupKey = `${rawEndpoint}::${windowMeta.windowKey}`;
        const fingerprint = computeTelemetryFingerprint(patch);
        // Equal values can still be a new authoritative reading after a reset.
        if (['wham-usage', 'conversation-init', 'rate-limit-reset-credits', 'subscription', 'auto-top-up',
             'thread-usage-query-v2', 'reset-history'].includes(rawEndpoint)
            || telemetryFingerprints.get(dedupKey) !== fingerprint) {
          telemetryFingerprints.set(dedupKey, fingerprint);
          sendRuntimeMessage({
            type: 'USAGE_TELEMETRY_PUSH',
            payload: patch,
            ...(profileKey ? { profileKey } : {}),
          });
        }

        bridgeTelemetryToSnapshot(patch);
        return;
      }

      if (source === API_STATUS_SOURCE) {
        const rawEndpoint = event.data['endpoint'];
        const rawStatus = event.data['status'];
        if (
          !isTelemetryEndpointId(rawEndpoint) ||
          typeof rawStatus !== 'number' ||
          !Number.isInteger(rawStatus)
        ) {
          return;
        }
        const rawObservedAt = event.data['observedAt'];
        const observedAt =
          typeof rawObservedAt === 'string' && !Number.isNaN(Date.parse(rawObservedAt))
            ? rawObservedAt
            : new Date().toISOString();

        sendRuntimeMessage({
          type: 'USAGE_HTTP_STATUS',
          payload: {
            endpoint: rawEndpoint,
            status: rawStatus,
            observedAt,
            kind: mapHttpStatusKind(rawStatus),
          },
        });
        return;
      }

      if (source === PROFILE_EVENT_SOURCE) {
        const rawProfile = event.data['profile'];
        if (!isRecord(rawProfile)) {
          return;
        }
        const email =
          typeof rawProfile['email'] === 'string' && rawProfile['email'].includes('@')
            ? rawProfile['email'].trim()
            : undefined;
        const nickname =
          typeof rawProfile['nickname'] === 'string' && rawProfile['nickname'].trim() !== ''
            ? rawProfile['nickname'].trim()
            : undefined;
        const rawAvatar = rawProfile['avatarUrl'];
        const avatarUrl =
          typeof rawAvatar === 'string' && rawAvatar.startsWith('https://') && rawAvatar.length <= 1024
            ? rawAvatar
            : undefined;
        if (!email && !nickname && !avatarUrl) {
          return;
        }
        const capturedAt =
          typeof rawProfile['updatedAt'] === 'string' && !Number.isNaN(Date.parse(rawProfile['updatedAt']))
            ? rawProfile['updatedAt']
            : new Date().toISOString();
        const fp = `${email ?? ''}|${nickname ?? ''}|${avatarUrl ?? ''}`;
        if (telemetryFingerprints.get('account-profile') !== fp) {
          telemetryFingerprints.set('account-profile', fp);
          if (email) {
            const key = accountKey(email.toLowerCase());
            if (profileKey && profileKey !== key) {
              // Do not bind the old account's still-visible plan to the new login.
              staleMatch = previousMatch;
              previousMatch = undefined;
              lastPlan = '';
              lastFingerprint = null;
              lastWhamFingerprint = null;
              lastInitFingerprint = null;
              telemetryFingerprints.clear();
            }
            profileKey = key;
            scheduleScan();
          }
          sendRuntimeMessage({
            type: 'USAGE_TELEMETRY_PUSH',
            payload: {
              endpoint: 'account-profile',
              data: {
                ...(email ? { email } : {}),
                ...(nickname ? { nickname } : {}),
                ...(avatarUrl ? { avatarUrl } : {}),
                capturedAt,
              },
            },
          });
        }
        return;
      }

      // Backward compatibility with legacy INIT_EVENT_SOURCE
      if (source === INIT_EVENT_SOURCE) {
        const metrics = parseLimitsProgressPayload(event.data['limitsProgress']);
        if (metrics.length === 0) {
          return;
        }
        const rawCapturedAt = event.data['capturedAt'];
        const capturedAt =
          typeof rawCapturedAt === 'string' && !Number.isNaN(Date.parse(rawCapturedAt))
            ? rawCapturedAt
            : new Date().toISOString();
        pushConversationInitMetrics(metrics, capturedAt);
      }
    }

    function handleRuntimeMessage(
      message: unknown,
      _sender: chrome.runtime.MessageSender,
      sendResponse: (response?: unknown) => void,
    ): boolean | undefined {
      if (disposed || !isRecord(message)) {
        return undefined;
      }
      if (message.type === RANGE_REQUEST && _sender.id === chrome.runtime.id) {
        const range = customWindow(message.start, message.end);
        if (!range) { sendResponse({status:400,failed:4}); return false; }
        const account = profileKey;
        const {port1,port2} = new MessageChannel();
        const timer = setTimeout(() => { port1.close(); sendResponse({failed:4}); }, 48000);
        port1.onmessage = event => {
          clearTimeout(timer);
          port1.close();
          if (disposed || account !== profileKey) { sendResponse({status:401,failed:4}); return; }
          const result: RangeResult = { failed:4, status:event.data?.status };
          const at = new Date().toISOString();
          for (const endpoint of Object.keys(rangePaths) as RangeEndpoint[]) {
            const raw = event.data?.reports?.[endpoint];
            if (!isRecord(raw) || !Array.isArray(raw.data)) continue;
            result.failed--;
            if (!raw.data.length && endpoint !== 'daily-skill-usage-metrics' &&
                endpoint !== 'daily-plugin-usage-metrics') continue;
            const patch = parseTelemetryResponse(endpoint, raw, range, at);
            switch (patch?.endpoint) {
              case 'daily-workspace-usage-counts': if (patch.data.days.length) result.workspace = patch.data; break;
              case 'daily-token-usage-breakdown': result.breakdown = patch.data; break;
              case 'daily-plugin-usage-metrics': result.plugins = patch.data; break;
              case 'daily-skill-usage-metrics': result.skills = patch.data; break;
              default: result.failed++;
            }
          }
          sendResponse(result);
        };
        window.postMessage({source:RANGE_REQUEST, start:range.startDate,end:range.endDate},
          window.location.origin,[port2]);
        return true;
      }
      if (message['type'] === 'PING_PLATFORM') {
        sendResponse({ platform: 'chatgpt' });
        return false;
      }
      if (message['type'] === 'USAGE_REQUEST_REFRESH') {
        if (isOverview(new URL(document.URL))) scheduleScan();
        try {
          window.postMessage({ source: REFRESH_ALL_SOURCE, quick: message['quick'] === true }, window.location.origin);
          sendResponse({ ok: true });
        } catch {
          sendResponse({ ok: false });
        }
        return false;
      }
      return undefined;
    }

    window.addEventListener('popstate', scheduleScan);
    window.addEventListener('hashchange', scheduleScan);
    window.addEventListener('message', handleWindowMessage);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage?.addListener) {
      chrome.runtime.onMessage.addListener(handleRuntimeMessage);
    }

    if (ctx && typeof ctx.onInvalidated === 'function') {
      ctx.onInvalidated(dispose);
    }

    // Request replay of ALL early buffered endpoints captured before document_idle
    try {
      window.postMessage({ source: INIT_READY_SOURCE }, window.location.origin);
    } catch {
      // Ignore
    }

    // Notify background when this ChatGPT tab is visible for auto-switch support
    if (document.visibilityState === 'visible') {
      sendRuntimeMessage({ type: 'PLATFORM_TAB_ACTIVE', platform: 'chatgpt' });
    }

    // Initial scan + discovery observer (DOM fallback)
    startDiscoveryMode();
    runExtraction();
  },
});
