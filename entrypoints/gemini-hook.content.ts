// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

/**
 * Page bridge for Gemini and Google One. Selected response text may contain
 * account data. Keep the short replay buffer in this page and never log it.
 * The isolated reader decides which fields can enter the extension's snapshots.
 */
import { pageLifetime } from '../src/shared/pageLifetime';
import { defineContentScript } from 'wxt/utils/define-content-script';

const GEMINI_PROFILE_EVENT = 'gemini-usage-ext-profile';
const GEMINI_ACTIVITY_EVENT = 'gemini-usage-ext-activity';
const GEMINI_GRAPHQL_EVENT = 'gemini-usage-ext-graphql';
const GEMINI_DRWK4_EVENT = 'gemini-usage-ext-drwk4';
const GEMINI_READY_EVENT = 'gemini-usage-ext-ready';
const GEMINI_REPLAY_QUERY_EVENT = 'gemini-usage-ext-replay-query';
const HOOK_GUARD_KEY = '__geminiUsageHookInstalled';

const EXECUTE_QUERY_PATH_MARKER =
  '/_/BardChatUi/graphql/schemas/GEMINI_WEB_GRAPHQL/executeQuery';
const BATCHEXECUTE_PATH_MARKER = '/_/SubscriptionsManagementUi/data/batchexecute';

function readWizEmail(): string | undefined {
  try {
    const win = window as unknown as { WIZ_global_data?: Record<string, unknown> };
    const wiz = win.WIZ_global_data;
    if (!wiz || typeof wiz !== 'object') {
      return undefined;
    }
    // Standard Google Wiz non-credential user email field (never touch SNlM0e or any token)
    const rawEmail = wiz['oPEP7c'];
    if (typeof rawEmail === 'string' && rawEmail.includes('@') && rawEmail.trim().length <= 200) {
      return rawEmail.trim();
    }
  } catch {
    // Ignore
  }
  return undefined;
}

function extractUrlString(input: unknown): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  if (typeof Request !== 'undefined' && input instanceof Request) return input.url;
  return '';
}

function safeSameOriginUrl(rawUrl: string): URL | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl, window.location.origin);
    return parsed.origin === window.location.origin ? parsed : null;
  } catch {
    return null;
  }
}

function isGeminiChatTurnUrl(parsed: URL): boolean {
  return /StreamGenerate|BardFrontendService/i.test(parsed.pathname);
}

function isGeminiUsageExecuteQueryUrl(parsed: URL): boolean {
  if (!parsed.pathname.includes(EXECUTE_QUERY_PATH_MARKER)) {
    return false;
  }
  if (parsed.search.includes('includeUsageLimits')) {
    return true;
  }
  try {
    return decodeURIComponent(parsed.search).includes('includeUsageLimits');
  } catch {
    return false;
  }
}

function isGoogleOneDrwk4Url(parsed: URL): boolean {
  return (
    parsed.pathname.includes(BATCHEXECUTE_PATH_MARKER) &&
    parsed.search.includes('DrWK4')
  );
}

function isValidReplayQueryUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  if (raw.length === 0 || raw.length > 4096) return false;
  if (!raw.startsWith(`${EXECUTE_QUERY_PATH_MARKER}?`)) return false;
  if (/[\r\n\s]/.test(raw) || raw.includes('//')) return false;
  try {
    const decoded = decodeURIComponent(raw);
    return decoded.includes('includeUsageLimits');
  } catch {
    return raw.includes('includeUsageLimits');
  }
}

export default defineContentScript({
  registration: 'runtime',
  matches: ['https://gemini.google.com/*', 'https://one.google.com/*'],
  runAt: 'document_start',
  world: 'MAIN',
  main() {
    const win = window as unknown as Record<string, unknown>;
    if (win[HOOK_GUARD_KEY]) {
      return;
    }
    win[HOOK_GUARD_KEY] = true;

    const hostname = window.location.hostname.toLowerCase();
    const isGeminiHost = hostname === 'gemini.google.com';
    const isGoogleOneHost = hostname === 'one.google.com';

    let lastGraphqlPayload: { queryUrl: string; rawText: string; capturedAt: string } | null = null;
    let lastDrwk4Payload: { rawText: string; capturedAt: string } | null = null;
    let replayInFlight = false;

    const lifetime = pageLifetime(() => {
      lastGraphqlPayload = null;
      lastDrwk4Payload = null;
    });
    const { signal } = lifetime;

    const postToWindow = (payload: Record<string, unknown>): void => {
      if (signal.aborted) return;
      try {
        window.postMessage(payload, window.location.origin);
      } catch {
        // Ignore
      }
    };

    const emitProfileEmail = (): void => {
      if (signal.aborted) return;
      const email = readWizEmail();
      if (!email) return;
      postToWindow({
        source: GEMINI_PROFILE_EVENT,
        email,
      });
    };

    const emitGraphqlUsage = (queryUrl: string, rawText: string): void => {
      if (signal.aborted) return;
      if (!rawText || rawText.length > 512_000) return;
      const capturedAt = new Date().toISOString();
      lastGraphqlPayload = { queryUrl, rawText, capturedAt };
      postToWindow({
        source: GEMINI_GRAPHQL_EVENT,
        queryUrl,
        rawText,
        capturedAt,
      });
    };

    const emitDrwk4Credits = (rawText: string): void => {
      if (signal.aborted) return;
      if (!rawText || rawText.length > 512_000) return;
      const capturedAt = new Date().toISOString();
      lastDrwk4Payload = { rawText, capturedAt };
      postToWindow({
        source: GEMINI_DRWK4_EVENT,
        rawText,
        capturedAt,
      });
    };

    const originalFetch =
      typeof window.fetch === 'function' ? window.fetch.bind(window) : null;

    const replayExecuteQuery = async (queryUrl: string): Promise<void> => {
      if (signal.aborted || !isGeminiHost || !originalFetch || replayInFlight) return;
      if (!isValidReplayQueryUrl(queryUrl)) return;
      replayInFlight = true;
      try {
        const res = await originalFetch(`${window.location.origin}${queryUrl}`, {
          method: 'GET', signal,
          credentials: 'include',
        });
        if (res && res.ok) {
          const text = await res.text();
          if (text) {
            emitGraphqlUsage(queryUrl, text);
          }
        }
      } catch {
        // Silent failure: never disrupt host page
      } finally {
        replayInFlight = false;
      }
    };

    window.addEventListener('message', (event: MessageEvent) => {
      if (signal.aborted) return;
      if (event.source !== window || event.origin !== window.location.origin) {
        return;
      }
      const data = event.data as Record<string, unknown> | null | undefined;
      if (!data || typeof data !== 'object') {
        return;
      }
      const source = data['source'];
      if (source === GEMINI_READY_EVENT) {
        emitProfileEmail();
        if (lastGraphqlPayload) {
          postToWindow({
            source: GEMINI_GRAPHQL_EVENT,
            ...lastGraphqlPayload,
          });
        }
        if (lastDrwk4Payload) {
          postToWindow({
            source: GEMINI_DRWK4_EVENT,
            ...lastDrwk4Payload,
          });
        }
        return;
      }
      if (source === GEMINI_REPLAY_QUERY_EVENT && isValidReplayQueryUrl(data['queryUrl'])) {
        void replayExecuteQuery(data['queryUrl']);
      }
    });

    // 1. Passively observe window.fetch responses on gemini.google.com & one.google.com
    if (originalFetch && (isGeminiHost || isGoogleOneHost)) {
      window.fetch = function wrappedGeminiFetch(
        input: RequestInfo | URL,
        init?: RequestInit,
      ): Promise<Response> {
        if (signal.aborted) return originalFetch(input, init);
        const rawUrl = extractUrlString(input);
        const parsed = safeSameOriginUrl(rawUrl);
        const isChatTurn = Boolean(parsed && isGeminiHost && isGeminiChatTurnUrl(parsed));
        const isUsageQuery = Boolean(
          parsed && isGeminiHost && isGeminiUsageExecuteQueryUrl(parsed),
        );
        const isDrwk4 = Boolean(parsed && isGoogleOneHost && isGoogleOneDrwk4Url(parsed));

        const promise = originalFetch(input, init);
        if (isChatTurn || isUsageQuery || isDrwk4) {
          promise
            .then((res) => {
              if (signal.aborted) return;
              if (!res || !res.ok) return;
              if (isChatTurn) {
                postToWindow({ source: GEMINI_ACTIVITY_EVENT, kind: 'chat-turn' });
              }
              if (isUsageQuery && parsed) {
                const queryUrl = `${parsed.pathname}${parsed.search}`;
                res
                  .clone()
                  .text()
                  .then((text) => emitGraphqlUsage(queryUrl, text))
                  .catch(() => undefined);
              }
              if (isDrwk4) {
                res
                  .clone()
                  .text()
                  .then((text) => emitDrwk4Credits(text))
                  .catch(() => undefined);
              }
            })
            .catch(() => undefined);
        }
        return promise;
      };
    }

    // 2. Passively observe XMLHttpRequest responses (Google Wiz batchexecute & executeQuery often use XHR)
    if (typeof XMLHttpRequest !== 'undefined' && (isGeminiHost || isGoogleOneHost)) {
      const originalOpen = XMLHttpRequest.prototype.open;
      const originalSend = XMLHttpRequest.prototype.send;
      const xhrUrlMap = new WeakMap<XMLHttpRequest, URL>();

      XMLHttpRequest.prototype.open = function wrappedOpen(
        this: XMLHttpRequest,
        method: string,
        url: string | URL,
        async?: boolean,
        username?: string | null,
        password?: string | null,
      ): void {
        const parsed = signal.aborted ? null : safeSameOriginUrl(typeof url === 'string' ? url : url.href);
        if (parsed) {
          xhrUrlMap.set(this, parsed);
        }
        if (async === undefined) {
          return originalOpen.call(this, method, url, true);
        }
        return originalOpen.call(this, method, url, async, username ?? null, password ?? null);
      };

      XMLHttpRequest.prototype.send = function wrappedSend(
        this: XMLHttpRequest,
        body?: Document | XMLHttpRequestBodyInit | null,
      ): void {
        const parsed = signal.aborted ? undefined : xhrUrlMap.get(this);
        if (parsed) {
          const isUsageQuery = isGeminiHost && isGeminiUsageExecuteQueryUrl(parsed);
          const isChatTurn = isGeminiHost && isGeminiChatTurnUrl(parsed);
          const isDrwk4 = isGoogleOneHost && isGoogleOneDrwk4Url(parsed);

          if (isUsageQuery || isChatTurn || isDrwk4) {
            this.addEventListener(
              'load',
              () => {
                if (signal.aborted) return;
                if (this.status < 200 || this.status >= 300) return;
                if (isChatTurn) {
                  postToWindow({ source: GEMINI_ACTIVITY_EVENT, kind: 'chat-turn' });
                }
                if (isUsageQuery && typeof this.responseText === 'string') {
                  emitGraphqlUsage(`${parsed.pathname}${parsed.search}`, this.responseText);
                }
                if (isDrwk4 && typeof this.responseText === 'string') {
                  emitDrwk4Credits(this.responseText);
                }
              },
              { once: true },
            );
          }
        }
        return originalSend.call(this, body);
      };
    }

    // Emit non-credential WIZ email once document hydrates
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', emitProfileEmail, { once: true });
    } else {
      emitProfileEmail();
    }
    window.addEventListener('load', emitProfileEmail, { once: true });
    setTimeout(emitProfileEmail, 1_200);
    lifetime.capture();
  },
});
