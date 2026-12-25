// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import { hashThreadIdToKey } from './telemetryParsers';
import { cleanThreadTitle } from '../shared/threadTitle';

type RecordValue = Record<string, unknown>;
function record(value: unknown): value is RecordValue {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

// Top chats renders a keyed component wrapping each title row. Only inspect
// ancestor keys, never the component state, user messages or row position.
function matchingKey(row: Element, allowed: Set<string>): string | undefined {
  const prop = Object.getOwnPropertyNames(row).find(k => k.startsWith('__reactFiber$'));
  let node: unknown = prop ? Reflect.get(row, prop) : null;
  for (let depth = 0; depth < 8 && record(node); depth++, node = node.return) {
    if (typeof node.key !== 'string') continue;
    const key = hashThreadIdToKey(node.key);
    if (allowed.has(key)) return key;
  }
}

export function visibleThreadTitles(root: Document, allowed: Set<string>, links = new Map<string,string>()) {
  const titles = new Map<string,string>();
  for (const button of root.querySelectorAll('th[scope="row"] button[aria-labelledby$="-title"][aria-controls$="-details"]')) {
    const id = button.getAttribute('aria-labelledby');
    const label = id && root.getElementById(id);
    const row = button.closest('tr');
    if (!row || !label || !button.contains(label)) continue;
    const key = matchingKey(row, allowed);
    const detail = root.getElementById(button.getAttribute('aria-controls') ?? '');
    const href = detail?.querySelector('a[href^="/c/"]')?.getAttribute('href');
    if (key && href) links.set(href.slice(3).split(/[?#]/)[0]!, key);
    const title = cleanThreadTitle(label.textContent);
    if (key && title) titles.set(key, title);
  }
  for (const link of root.querySelectorAll('a[href*="/c/"]')) {
    const id = link.getAttribute('href')?.match(/^\/(?:g\/[^/]+\/)?c\/([^/?#]+)/)?.[1];
    if (!id) continue;
    const key = links.get(id) ?? hashThreadIdToKey(id);
    if (!allowed.has(key) || titles.has(key)) continue;
    if (link.closest('table, article, [data-message-author-role]')) continue;
    const title = cleanThreadTitle(link.querySelector('[dir="auto"]')?.textContent ?? link.textContent);
    if (title) titles.set(key, title);
  }
  return titles;
}

export function workThreadTitles(json: unknown, allowed: Set<string>) {
  const titles = new Map<string,string>();
  if (record(json)) for (const [id, item] of Object.entries(json)) {
    const key = hashThreadIdToKey(id);
    const title = record(item) && cleanThreadTitle(item.title);
    if (allowed.has(key) && title) titles.set(key, title);
  }
  return titles;
}

export function watchThreadTitles(
  root: Document, raw: unknown, projected: unknown,
  publish: () => void, query: (ids: string[], signal: AbortSignal) => Promise<unknown>,
) {
  if (!record(raw) || !Array.isArray(raw.threads) ||
      !record(projected) || !Array.isArray(projected.threads)) return;
  const rows = new Map<string, RecordValue>();
  for (const row of projected.threads) {
    if (record(row) && typeof row.thread_key === 'string') rows.set(row.thread_key, row);
  }
  if (!rows.size) return;
  const allowed = new Set(rows.keys());
  const ids = raw.threads.flatMap(row =>
    record(row) && typeof row.thread_id === 'string' && /^[a-z0-9_-]{1,128}$/i.test(row.thread_id)
      ? [row.thread_id] : []);
  const controller = new AbortController();
  const { signal } = controller;
  // A work thread and its ChatGPT conversation have different IDs.
  // Keep their association only during this query, never in extension storage.
  const links = new Map<string,string>();
  const resolved = new Set<string>();
  const apply = (titles: Map<string,string>, fromServer = false) => {
    if (signal.aborted) return;
    let changed = false;
    for (const [key,title] of titles) {
      const row = rows.get(key);
      if (!row || (!fromServer && resolved.has(key))) continue;
      if (fromServer) resolved.add(key);
      if (row.title !== title) {
        row.title = title;
        changed = true;
      }
    }
    if (changed) publish();
  };
  const scan = () => apply(visibleThreadTitles(root, allowed, links));
  const receive = (json: unknown) => {
    if (!record(json) || signal.aborted) return;
    for (const [id, item] of Object.entries(json)) {
      const key = hashThreadIdToKey(id);
      if (allowed.has(key) && record(item) && typeof item.conversation_id === 'string') {
        links.set(item.conversation_id, key);
      }
    }
    apply(workThreadTitles(json, allowed), true);
    scan();
  };
  let scheduled: ReturnType<typeof setTimeout> | undefined;
  const observer = new MutationObserver(() => {
    if (scheduled !== undefined || root.hidden) return;
    scheduled = setTimeout(() => { scheduled = undefined; scan(); }, 350);
  });
  observer.observe(root, {childList: true, subtree: true, characterData: true});
  root.addEventListener('visibilitychange', scan, {signal});
  scan();

  // Give the native usage page time to resolve its own visible rows first.
  const timer = setTimeout(async () => {
    const missing = ids.filter(id => !cleanThreadTitle(rows.get(hashThreadIdToKey(id))?.title));
    try {
      for (let i = 0; i < missing.length && !signal.aborted; i += 10) {
        const result = await query(missing.slice(i, i+10), signal);
        if (!record(result)) break;
        receive(result);
      }
    } catch { /* The native page can still provide labels after a failed request. */ }
  }, 1500);

  return { receive, stop() {
    observer.disconnect();
    controller.abort();
    clearTimeout(scheduled);
    clearTimeout(timer);
  }};
}
