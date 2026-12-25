// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { watchThreadTitles } from '../src/adapter/threadTitles';
import { hashThreadIdToKey, parseThreadUsageQueryTelemetry } from '../src/adapter/telemetryParsers';
import { buildUsageExportPayload } from '../src/shared/exportData';
import { createEmptyTelemetry } from '../src/shared/telemetryTypes';
import { TelemetryDashboard } from '../src/components/TelemetryDashboard';

afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});

function fixture(ids: string[]) {
  const raw = { threads: ids.map(thread_id => ({thread_id})) };
  const projected = { threads: ids.map(id => ({
    thread_key: hashThreadIdToKey(id), data_status: 'available', weekly_limit_percent: 1,
  })) };
  return {raw,projected};
}

it('pairs late rendered titles with exact row keys, independent of sort order and equal percentages', async () => {
  vi.useFakeTimers();
  const {raw,projected} = fixture(['one','two']);
  const publish = vi.fn();
  const watch = watchThreadTitles(document, raw, projected, publish, async () => ({}))!;
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  function Row({label}: {label:string}) {
    return <tr><th scope="row"><button aria-labelledby="a-title" aria-controls="a-details">
      <span id="a-title">{label}</span>
    </button></th></tr>;
  }
  const render = (label:string) => flushSync(() =>
    root.render(<table><tbody><Row key="two" label={label}/></tbody></table>));
  try {
    render('项目计划');
    await vi.advanceTimersByTimeAsync(400);
    expect(projected.threads[0]).not.toHaveProperty('title');
    expect(projected.threads[1]).toHaveProperty('title','项目计划');
    render('已更名');
    await vi.advanceTimersByTimeAsync(400);
    expect(projected.threads[1]).toHaveProperty('title','已更名');
    expect(publish).toHaveBeenCalledTimes(2);
  } finally {watch.stop(); root.unmount();}
});

it('queries only missing titles in batches, ignores unrelated keys, and strips titles on export', async () => {
  vi.useFakeTimers();
  const {raw,projected} = fixture(Array.from({length:13},(_,i) => 'id-'+i));
  const query = vi.fn(async (ids:string[]) => ({
    [ids[0]!]: {title:'查询  \n  结果',conversation_id:'private-id'}, unknown:{title:'unrelated'},
  }));
  const watch = watchThreadTitles(document,raw,projected,vi.fn(),query)!;
  try {
    watch.receive({'id-2':{title:'工作对话'}});
    await vi.advanceTimersByTimeAsync(1600);
    expect(query.mock.calls.map(([ids])=>ids.length)).toEqual([10,2]);
    expect(query.mock.calls.flat(2)).not.toContain('id-2');
    const threadUsage = parseThreadUsageQueryTelemetry(projected,new Date().toISOString())!;
    const telemetry = {...createEmptyTelemetry(), threadUsage};
    const html = renderToStaticMarkup(<TelemetryDashboard telemetry={telemetry}/>);
    expect(html).toContain('工作对话');
    expect(html).toContain('查询 结果');
    expect(html).not.toContain('unrelated');
    expect(JSON.stringify(telemetry)).not.toContain('private-id');
    const exported = buildUsageExportPayload({snapshot:null,readMeta:null,telemetry});
    expect(JSON.stringify(exported)).not.toContain('工作对话');
    expect(threadUsage.threads[2]?.title).toBe('工作对话');
  } finally {watch.stop();}
});

it('cancels old title results on account switch and keeps numbered fallback when no titles exist', async () => {
  vi.useFakeTimers();
  const {raw,projected} = fixture(['old']);
  const publish = vi.fn();
  const watch = watchThreadTitles(document,raw,projected,publish,async () => ({}))!;
  await vi.advanceTimersByTimeAsync(1600);
  watch.stop();
  watch.receive({old:{title:'stale'}});
  expect(publish).not.toHaveBeenCalled();
  const threadUsage = parseThreadUsageQueryTelemetry(projected,new Date().toISOString())!;
  const html = renderToStaticMarkup(<TelemetryDashboard telemetry={{...createEmptyTelemetry(),threadUsage}}/>);
  expect(html).toContain('对话 #01');
});

it('keeps placeholders eligible and joins a separate conversation ID to its navigation title', async () => {
  vi.useFakeTimers();
  const {raw,projected} = fixture(['work-a','work-b','work-c']);
  Object.assign(projected.threads[0]!, {title:'无标题聊天'});
  Object.assign(projected.threads[1]!, {title:'Untitled chat'});
  document.body.innerHTML = '<nav><a href="/g/project/c/different-id">真实项目标题</a></nav>';
  const query = vi.fn(async (_ids:string[]) => ({
    'work-a': {conversation_id:'different-id',title:null},
    'work-b': {title:'无标题聊天'},
  }));
  const watch = watchThreadTitles(document,raw,projected,vi.fn(),query)!;
  try {
    await vi.advanceTimersByTimeAsync(1600);
    expect(query.mock.calls[0]?.[0]).toEqual(['work-a','work-b','work-c']);
    const threadUsage = parseThreadUsageQueryTelemetry(projected,new Date().toISOString())!;
    expect(threadUsage.threads[0]?.title).toBe('真实项目标题');
    expect(threadUsage.threads[1]?.title).toBeUndefined();
    const html = renderToStaticMarkup(<TelemetryDashboard telemetry={{...createEmptyTelemetry(),threadUsage}}/>);
    expect(html).toContain('已获取标题 1/3');
    expect(html).not.toContain('无标题聊天');
    expect(JSON.stringify(threadUsage)).not.toContain('different-id');
    watch.receive({'work-b':{title:'异步获取到的标题'}});
    expect(projected.threads[1]).toHaveProperty('title','异步获取到的标题');
  } finally {watch.stop();}
});

it('filters named conversations beyond the first five without changing the usage ranking', () => {
  const {projected} = fixture(Array.from({length:8},(_,i) => 'id-'+i));
  Object.assign(projected.threads[7]!, {title:'末行有标题'});
  const threadUsage = parseThreadUsageQueryTelemetry(projected,new Date().toISOString())!;
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  try {
    flushSync(() => root.render(<TelemetryDashboard telemetry={{...createEmptyTelemetry(),threadUsage}}/>));
    expect(host.querySelectorAll('.chat-item')).toHaveLength(5);
    flushSync(() => host.querySelector<HTMLButtonElement>('.chat-title-filter')!.click());
    expect(host.querySelectorAll('.chat-item')).toHaveLength(1);
    expect(host.querySelector('.chat-item')?.textContent).toContain('末行有标题');
    flushSync(() => host.querySelector<HTMLButtonElement>('.chat-title-filter')!.click());
    expect(host.querySelectorAll('.chat-item')).toHaveLength(5);
  } finally {root.unmount();}
});
