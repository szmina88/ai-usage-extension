// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment-options {"url":"https://chatgpt.com/settings/usage?tab=overview"}
import { afterEach, expect, it, vi } from 'vitest';
import { readOverviewPlan } from '../src/adapter/overviewPlan';
import { SnapshotManager, type SnapshotStorageAdapter } from '../src/background/snapshotManager';
import { accountKey } from '../src/shared/accountKey';
import { OVERVIEW_URL, resolveAutoTier } from '../src/shared/skydive';
import { createEmptyTelemetry, type UsageTelemetryV1 } from '../src/shared/telemetryTypes';
import { parseWhamUsageTelemetry } from '../src/adapter/telemetryParsers';
import { weeklySkydiveMinutes } from '../src/components/SkydiveCard';

vi.mock('wxt/utils/define-content-script', () => ({ defineContentScript: (value: unknown) => value }));

const email = 'example@test.invalid';
const capturedAt = new Date().toISOString();
const plan = { tier: 'pro200', accountHash: accountKey(email), capturedAt } as const;
const sender = { tab: { id: 1 } as chrome.tabs.Tab, url: OVERVIEW_URL };
const section = (name: string, heading = '当前套餐') =>
  `<section><div>${heading}</div><div><div>ChatGPT ${name}</div><div>每月 $200</div></div>
    <button><span>ChatGPT Pro 500</span></button><div hidden>ChatGPT Pro 100</div></section>`;

afterEach(() => {
  document.body.replaceChildren();
  history.replaceState({}, '', OVERVIEW_URL);
  vi.unstubAllGlobals();
});

it.each([
  ['Pro 200', 'pro200'], ['Pro 100', 'pro100'], ['Pro 500', 'pro500'],
  ['Business Premium', 'business-premium'], ['Plus', 'plus'], ['Pro', undefined], ['Free', null],
  ['Pro 2000', undefined],
])('reads only the actual plan name %s, never price or upgrade offers', (label, expected) => {
  document.body.innerHTML = section(label as string);
  expect(readOverviewPlan(document)).toBe(expected);
});

it('rejects unrelated pages, hidden sections and ambiguous names', () => {
  document.body.innerHTML = section('Pro 200', 'Current plan') + section('Pro 500');
  expect(readOverviewPlan(document)).toBeUndefined();
  document.querySelectorAll('section')[1]!.hidden = true;
  expect(readOverviewPlan(document)).toBe('pro200');
  for (const path of ['/', '/settings/usage?tab=analytics', '/c/test']) {
    history.replaceState({}, '', path);
    expect(readOverviewPlan(document)).toBeUndefined();
  }
});

it('prioritizes manual selection, fresh overview, explicit API and verified cache in order', () => {
  const t = createEmptyTelemetry();
  const now = Date.parse(capturedAt);
  t.accountProfile = { email, capturedAt };
  t.overviewPlan = plan;
  t.whamUsage = parseWhamUsageTelemetry({ plan_type: 'pro_500' }, capturedAt) ?? undefined;
  expect(resolveAutoTier(t, now)?.tier).toBe('pro200');
  expect(weeklySkydiveMinutes('pro500-fastest', resolveAutoTier(t, now)?.tier)).toBe(162);
  expect(resolveAutoTier(t, now + 3600000)?.tier).toBe('pro500');
  delete t.whamUsage;
  expect(resolveAutoTier(t, now + 3600000)?.source).toBe('cache');
  expect(resolveAutoTier(t, now + 86400000)).toBeNull();
  t.accountProfile.email = 'another@test.invalid';
  expect(resolveAutoTier(t, now)).toBeNull();
});

function store() {
  let data: UsageTelemetryV1 | null = null;
  const storage: SnapshotStorageAdapter = {
    getSnapshot: async () => null, setSnapshot: async () => {},
    getReadMeta: async () => null, setReadMeta: async () => {},
    getTelemetry: async () => data, setTelemetry: async next => { data = next; },
    clearLocalQuotaData: async () => { data = null; },
  };
  return { storage, read: () => data };
}

it('persists across worker restarts, clears on account change and rejects stale tabs', async () => {
  const { storage, read } = store();
  let manager = new SnapshotManager({ storage });
  const push = (endpoint: string, data: unknown) =>
    manager.handleMessage({ type: 'USAGE_TELEMETRY_PUSH', payload: { endpoint, data } }, sender);
  expect((await push('overview-plan', plan)).ok).toBe(false);
  await push('account-profile', { email, capturedAt });
  expect((await push('overview-plan', plan)).ok).toBe(true);
  manager = new SnapshotManager({ storage });
  await manager.restoreFromStorage();
  expect(resolveAutoTier(read())?.tier).toBe('pro200');
  await push('overview-plan', { ...plan, tier: 'pro500' });
  expect(resolveAutoTier(read())?.tier).toBe('pro500');
  await push('overview-plan', { ...plan, tier: null });
  expect(resolveAutoTier(read())).toBeNull();
  await push('overview-plan', plan);
  await push('account-profile', { email: 'next@test.invalid', capturedAt });
  expect(read()?.overviewPlan).toBeUndefined();
  expect((await push('overview-plan', plan)).ok).toBe(false);
});

it('bridges delayed plan DOM through the content script even with no quota metric change', async () => {
  const { storage, read } = store();
  const manager = new SnapshotManager({ storage });
  const sendMessage = vi.fn((message: unknown) => manager.handleMessage(message, sender));
  vi.stubGlobal('chrome', { runtime: { id: 'test', sendMessage } });
  const script = (await import('../entrypoints/usage.content')).default;
  let dispose = () => {};
  const ctx = { onInvalidated: (cleanup: () => void) => { dispose = cleanup; } };
  (script as unknown as { main(c: typeof ctx): void }).main(ctx);
  try {
    window.dispatchEvent(new MessageEvent('message', { origin: location.origin, source: window,
      data: { source: 'chatgpt-usage-ext-profile', profile: { email } } }));
    document.body.innerHTML = section('Pro 200');
    await vi.waitFor(() => expect(resolveAutoTier(read())?.tier).toBe('pro200'), { timeout: 2500 });
    document.body.innerHTML = section('Pro 100');
    await vi.waitFor(() => expect(resolveAutoTier(read())?.tier).toBe('pro100'), { timeout: 2500 });
    window.dispatchEvent(new MessageEvent('message', { origin: location.origin, source: window,
      data: { source: 'chatgpt-usage-ext-profile', profile: { email: 'next@test.invalid' } } }));
    await vi.waitFor(() => expect(read()?.accountProfile?.email).toBe('next@test.invalid'));
    await new Promise(resolve => setTimeout(resolve, 400));
    expect(resolveAutoTier(read())).toBeNull();
    document.body.innerHTML = section('Pro 500');
    await vi.waitFor(() => expect(resolveAutoTier(read())?.tier).toBe('pro500'), { timeout: 2500 });
  } finally {
    dispose();
  }
});
