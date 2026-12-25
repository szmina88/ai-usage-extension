// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment-options {"url":"https://chatgpt.com/"}
import { expect, it, vi } from 'vitest';
vi.mock('wxt/utils/define-content-script', () => ({ defineContentScript: (value: unknown) => value }));

it('refreshes image limits asynchronously, without copying any chat, and backs off on 429', async () => {
  vi.useFakeTimers();
  const messages = vi.spyOn(window, 'postMessage').mockImplementation(() => {});
  let count = 80;
  let limited = false;
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const status = limited ? 429 : 200;
    const json = url.endsWith('/conversation/init') ? {
      limits_progress: [{feature_name:'image_gen',remaining:count}], privateField: 'ignored',
    } : url.includes('/subscriptions?') ? {
      will_renew:true, entitlement:{subscription_plan:'chatgptpro', expires_at:'2030-01-01T00:00:00Z'},
      payment_method:'ignored',
    } : {};
    return new Response(JSON.stringify(json),{status});
  });
  vi.stubGlobal('fetch',fetchMock);
  try {
    const script = (await import('../entrypoints/init-hook.content')).default;
    (script as unknown as {main():void}).main();
    await window.fetch('https://chatgpt.com/backend-api/test', {headers:{
      authorization:'test-placeholder','chatgpt-account-id':'sample',
    }});
    await vi.advanceTimersByTimeAsync(2500);
    const images = () => messages.mock.calls.map(x=>x[0]).filter(m=>m.endpoint==='conversation-init')
      .map(m=>m.payload.limits_progress[0].remaining);
    expect(images()).toEqual([80]);
    const request = fetchMock.mock.calls.find(c=>String(c[0]).endsWith('/conversation/init'))!;
    expect(request[1]?.method).toBe('POST');
    expect(String(request[1]?.body)).not.toMatch(/conversation_id|gizmo_id|messages/);
    expect(JSON.stringify(messages.mock.calls)).not.toMatch(/ignored|test-placeholder|payment_method/);
    expect(messages.mock.calls.some(([m])=>m.endpoint==='subscription')).toBe(true);
    count = 76;
    await window.fetch('https://chatgpt.com/backend-api/f/conversation', { method: 'POST' });
    await vi.advanceTimersByTimeAsync(35000);
    expect(images()).toEqual([80,76]);
    limited = true;
    await vi.advanceTimersByTimeAsync(36000);
    const before = fetchMock.mock.calls.length;
    window.dispatchEvent(new MessageEvent('message',{source:window,origin:location.origin,
      data:{source:'chatgpt-usage-ext-refresh-all',quick:true}}));
    await vi.advanceTimersByTimeAsync(20000);
    expect(fetchMock.mock.calls.length).toBe(before);
  } finally {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
