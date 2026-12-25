// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { chatDistribution, TelemetryDashboard } from '../src/components/TelemetryDashboard';
import { parseTelemetryResponse, parseThreadUsageQueryTelemetry } from '../src/adapter/telemetryParsers';
import { createEmptyTelemetry, type UsageTelemetryV1 } from '../src/shared/telemetryTypes';
import { accountKey } from '../src/shared/accountKey';
import { modelName } from '../src/shared/modelName';
import { SnapshotManager } from '../src/background/snapshotManager';

const now = new Date().toISOString();
const win = { windowKey: 'default' };
const group = { speed: 'fast', reasoning_effort: 'medium' };
const sample = [
  { thread_id: 'private-thread', data_status: 'available', weekly_limit_percent: 0.002, groups: [group,group] },
  { data_status: 'partial', weekly_limit_percent: 0, groups: [{speed:'standard'}, group] },
  { data_status: 'unavailable', groups: null },
  { data_status: 'available', groups: [{speed:'standard'}] },
];

it('counts each chat once per mode and uses the classified denominator for each dimension', () => {
  const usage = parseThreadUsageQueryTelemetry({threads: sample}, now)!;
  expect(usage.totalThreads).toBe(4);
  expect(usage.statusCounts).toMatchObject({available:2, partial:1, unavailable:1});
  const speed = chatDistribution(usage.threads, 'speed');
  expect(speed.total).toBe(3);
  expect(speed.rows.map(([name, keys]) => [name,keys.size])).toEqual([['fast',2],['standard',2]]);
  expect(chatDistribution(usage.threads,'reasoningEffort').total).toBe(2);
  const html = renderToStaticMarkup(<TelemetryDashboard telemetry={{...createEmptyTelemetry(),threadUsage: usage}}/>);
  for (const s of ['4 个对话','66.7%','&lt;0.01%','0.00%','部分','无数据']) expect(html).toContain(s);
  expect(html).not.toContain('private-thread');
  expect(html).not.toContain(usage.threads[0]!.threadKey);
});

it('replaces readings, clears on profile switch and ignores delayed updates from the previous profile', async () => {
  let data: UsageTelemetryV1 | null = null;
  const manager = new SnapshotManager({ storage: {
    getSnapshot: async () => null, setSnapshot: async () => {}, getReadMeta: async () => null,
    setReadMeta: async () => {}, getTelemetry: async () => data, setTelemetry: async v => {data = v;},
    clearLocalQuotaData: async () => {},
  }});
  const read = (): UsageTelemetryV1 | null => data;
  const sender = {tab: {id:1} as chrome.tabs.Tab, url:'https://chatgpt.com/'};
  const login = (email: string) => manager.handleMessage({type:'USAGE_TELEMETRY_PUSH',
    payload:{endpoint:'account-profile',data:{email,capturedAt:now}}}, sender);
  const push = (email:string, threads:unknown[]) => manager.handleMessage({type:'USAGE_TELEMETRY_PUSH',
    profileKey:accountKey(email),payload:parseTelemetryResponse('thread-usage-query-v2',{threads},win,now)},sender);
  const a = 'a@example.com', b = 'b@example.com';
  await login(a);
  await push(a,sample);
  expect(read()?.threadUsage?.totalThreads).toBe(4);
  await login(b);
  expect(read()?.threadUsage).toBeUndefined();
  await push(b,sample.slice(0,1));
  await push(a,sample);
  expect(read()?.threadUsage?.totalThreads).toBe(1);
  await push(b,[]);
  expect(read()?.threadUsage?.totalThreads).toBe(0);
});

it('reads the returned default model independently of limit arrays', () => {
  const result = parseTelemetryResponse('conversation-init',{default_model_slug:'gpt-0.1-astra-wm'},win,now);
  expect(result?.data).toMatchObject({defaultModel:'gpt-0.1-astra-wm'});
  expect(modelName('gpt-0.1-astra-wm')).toBe('GPT-0.1 Astra WM');
  expect(modelName('gpt-5-mini')).toBe('GPT-5 mini');
});

it('keeps only dated history events and never infers usage from a balance', () => {
  const base = {window_start:'2026-01-01T00:00:00Z',as_of:'2026-03-01T00:00:00Z'};
  const parse = (events: unknown[]) => parseTelemetryResponse('reset-history',{...base,events},win,now)?.data;
  expect(parse([])).toMatchObject({count:0});
  const rows = parse([{kind:'granted',occurred_at:base.window_start,id:'private-id'},
    {kind:'redeemed',occurred_at:base.as_of},{kind:'other',occurred_at:'invalid'}]);
  expect(rows).toMatchObject({count:3,events:[{kind:'redeemed'},{kind:'granted'}]});
  expect(JSON.stringify(rows)).not.toContain('private-id');
});
