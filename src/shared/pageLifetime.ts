// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import { CONSENT_KEY, CONSENT_REVISION } from './consent';

// A page may request that observation stop. No page event can start observation.
export const STOP_EVENT = 'usage-stats:stop:v1';

export function watchRevocation(dispose: () => void): () => void {
  let stopped = false;
  function stop() {
    if (stopped) return;
    stopped = true;
    window.dispatchEvent(new Event(STOP_EVENT));
    try {
      chrome.storage.onChanged.removeListener(onChange);
    } finally {
      dispose();
    }
  }
  function onChange(changes: Record<string, chrome.storage.StorageChange>, area: string) {
    const update = changes[CONSENT_KEY];
    if (area === 'local' && update && update.newValue !== CONSENT_REVISION) stop();
  }
  chrome.storage.onChanged.addListener(onChange);
  // A page can finish loading after the user has already revoked access.
  void chrome.storage.local.get(CONSENT_KEY).then(values => {
    if (values[CONSENT_KEY] !== CONSENT_REVISION) stop();
  }).catch(stop);
  return stop;
}

// Unregistering a content script only affects future documents. Also detach
// the observers in this one, without undoing later changes made by the site.
export function pageLifetime(clear: () => void) {
  const controller = new AbortController();
  const original = window.fetch;
  const xhr = typeof XMLHttpRequest === 'undefined' ? undefined : XMLHttpRequest.prototype;
  const open = xhr?.open;
  const send = xhr?.send;
  let installed: { fetch: typeof window.fetch; open?: typeof open; send?: typeof send } | undefined;
  window.addEventListener(STOP_EVENT, () => {
    controller.abort();
    clear();
    if (installed && window.fetch === installed.fetch) window.fetch = original;
    if (xhr && open && xhr.open === installed?.open) xhr.open = open;
    if (xhr && send && xhr.send === installed?.send) xhr.send = send;
  }, { once: true });
  return {
    signal: controller.signal,
    capture() { installed = { fetch: window.fetch, open: xhr?.open, send: xhr?.send }; },
  };
}
