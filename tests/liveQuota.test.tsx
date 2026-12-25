// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import { parseDailyWorkspaceUsageWindow, workspaceWindowToTokenMetric, whamUsageToQuotaMetrics } from '../src/adapter/telemetryParsers';
import type { UsageSnapshotV1 } from '../src/shared/types';
import { TelemetryDashboard } from '../src/components/TelemetryDashboard';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { parseTelemetryResponse, parseResetCreditsDetailTelemetry, parseWhamUsageTelemetry,
  conversationInitToQuotaMetrics } from '../src/adapter/telemetryParsers';
import { createEmptyTelemetry, type UsageTelemetryV1 } from '../src/shared/telemetryTypes';
import { resolveAutoTier } from '../src/shared/skydive';
import { resetReminder } from '../src/shared/resetReminder';
import { weeklySkydiveMinutes } from '../src/components/SkydiveCard';
import { ResetReminderCard, SubscriptionCard } from '../src/components/LiveQuota';
import { QuotaPanel } from '../src/components/QuotaPanel';
import { createTranslator } from '../src/shared/i18n';
import { SnapshotManager } from '../src/background/snapshotManager';

const now = Date.now();
const at = (h: number) => new Date(now + h * 3600000).toISOString();
const t = createTranslator('zh-CN');
const win = { windowKey: 'default' };
function resetData(hours: number[], count = hours.length) {
  const data = createEmptyTelemetry();
  data.resetCreditsDetail = parseResetCreditsDetailTelemetry({ available_count: count,
    credits: hours.map(h => ({ status: 'available', granted_at: at(-72), expires_at: at(h) })) }, at(0))!;
  return data;
}

it.each([[72,0],[48,1],[24,2],[6,3],[1,4],[0,0],[-1,0]])('reminder at %s hours', (h, level) => {
  const data = resetData([h!]);
  const r = resetReminder(data, now);
  expect(r.level).toBe(level);
  expect(r.next === null || r.next > now).toBe(true);
  const html = renderToStaticMarkup(<ResetReminderCard data={data} now={now} t={t} />);
  expect(html).toContain('data-level="' + level + '"');
});

it('sorts expirations and excludes used, invalid, expired and unsupported cards', () => {
  const data = resetData([50, 3, 1, 2, 2, -2]);
  const cards = data.resetCreditsDetail!.credits;
  cards[2]!.redeemedAt = at(-1);
  cards[3]!.expiresAt = null;
  cards[4]!.isSupportedByPlan = false;
  expect(resetReminder(data, now).left).toBe(10800000);
  expect(resetReminder(data, now + 10800000).left).toBe(47 * 3600000);
  data.whamUsage = parseWhamUsageTelemetry({ plan_type: 'pro',
    rate_limit_reset_credits: { available_count: 0 } }, at(1))!;
  expect(resetReminder(data, now).cards).toHaveLength(0);
});

it.each([['plus',60], ['chatgptplusplan',60], ['prolite',300], ['pro',null],
  ['chatgptpro',null], ['promax',1500], ['chatgptpromax',1500]])('recognizes %s', (key, minutes) => {
  expect(weeklySkydiveMinutes('auto', String(key))).toBe(minutes);
});

it('keeps distinct subscription timestamps, conditional renewal and no payment data', () => {
  const data = createEmptyTelemetry();
  const patch = parseTelemetryResponse('subscription', { will_renew: true, payment_method: 'omit',
    entitlement: { subscription_plan: 'chatgptpro', renews_at: '2099-04-08T01:15:00Z',
      expires_at: '2099-04-08T09:40:00Z' } }, win, at(0));
  if (patch?.endpoint !== 'subscription') throw Error('missing subscription');
  data.subscription = patch.data;
  expect(JSON.stringify(patch)).not.toContain('omit');
  expect(resolveAutoTier(data,now)).toEqual({tier:'pro200',source:'inferred'});
  const html = () => renderToStaticMarkup(<SubscriptionCard data={data} t={t} />);
  expect(html()).toContain('09:15');
  expect(html()).toContain('17:40');
  data.subscription.willRenew = false;
  expect(html()).not.toContain('09:15');
  expect(parseTelemetryResponse('auto-top-up',{is_enabled:false},win,at(0))?.data).toMatchObject({enabled:false});
});

it('displays a decreasing actual image count with no invented denominator or stale overwrites', async () => {
  let data: UsageTelemetryV1 | null = null;
  const manager = new SnapshotManager({ storage: {
    getSnapshot: async () => null, setSnapshot: async () => {}, getReadMeta: async () => null,
    setReadMeta: async () => {}, getTelemetry: async () => data, setTelemetry: async v => {data = v;},
    clearLocalQuotaData: async () => {},
  }});
  const read = () : UsageTelemetryV1 | null => data;
  const push = (remaining: number, h: number) => manager.handleMessage({
    type: 'USAGE_TELEMETRY_PUSH', payload: parseTelemetryResponse('conversation-init',
      { limits_progress: [{feature_name: 'image_gen', remaining, reset_after: at(24)}] }, win, at(h)),
  }, {tab: {id:1} as chrome.tabs.Tab, url:'https://chatgpt.com/'});
  await push(80,-2);
  await push(77,0);
  await push(79,-1);
  const render = () => {
    const metrics = conversationInitToQuotaMetrics(read()!.conversationInit!);
    const root = document.createElement('div');
    root.innerHTML = renderToStaticMarkup(<QuotaPanel telemetry={read()} readMeta={null}
      isPreview={false} snapshot={{metrics, capturedAt: at(0), schemaVersion:1,source:'chatgpt-usage-page'}} />);
    return root.querySelector('[data-card-id="image-generation"]')!;
  };
  expect(render().textContent).toContain('77');
  expect(render().querySelector('.track')).toBeNull();
  await push(0,1);
  expect(render().querySelector('.value')?.textContent).toBe('0');
});

it('separates actual Skydive attribution from generic computer use', () => {
  const patch = parseTelemetryResponse('daily-token-usage-breakdown', { units: 'percent',
    data:[{date:'2024-04-08', attribution:[{model:'skydive', value:2},{model:'other',value:8}]}] }, win, at(0));
  expect(patch?.data).toMatchObject({skydiveDays:[{date:'2024-04-08',value:2,share:20}]});
});

it('keeps a valid image reading across partial init responses, but hides expired counts', async () => {
  let data: UsageTelemetryV1 | null = null;
  const manager = new SnapshotManager({storage: {
    getSnapshot: async () => null, setSnapshot: async () => {}, getReadMeta: async () => null,
    setReadMeta: async () => {}, getTelemetry: async () => data, setTelemetry: async v => { data = v; },
    clearLocalQuotaData: async () => {},
  }});
  const render = () => renderToStaticMarkup(<QuotaPanel snapshot={null} readMeta={null}
    isPreview={false} telemetry={data} />);
  const push = (h: number, feature: string, count: number, reset: number) => manager.handleMessage({
    type: 'USAGE_TELEMETRY_PUSH', payload: parseTelemetryResponse('conversation-init', {
      limits_progress: [{feature_name: feature, remaining: count, reset_after: at(reset)}],
    }, win, at(h)),
  }, {tab:{id:1} as chrome.tabs.Tab,url:'https://chatgpt.com/'});
  expect(render()).toContain('打开 ChatGPT 同步');
  await push(-6,'image_gen',773,-4);
  expect(render()).toContain('额度已重置');
  expect(render()).not.toContain('>773<');
  await push(-3,'image_gen',992,12);
  expect(render()).toContain('>992<');
  await push(-2,'deep_research',44,12);
  expect(render()).toContain('>992<');
  await push(-1,'image_gen',0,12);
  expect(render()).toContain('>0<');
  expect(render()).not.toContain('>992<');
});

it('does not infer a price tier from a bare Pro label or expired usage data', () => {
  const data = createEmptyTelemetry();
  data.whamUsage = parseWhamUsageTelemetry({plan_type:'pro'}, at(0))!;
  expect(resolveAutoTier(data,now)).toBeNull();
  data.whamUsage = parseWhamUsageTelemetry({plan_type:'pro_500'}, at(-25))!;
  expect(resolveAutoTier(data,now)).toBeNull();
  data.whamUsage = parseWhamUsageTelemetry({plan_type:'pro_100'}, at(0))!;
  expect(resolveAutoTier(data,now)?.tier).toBe('pro100');
});

it('labels quota windows by duration even when reversed and handles millisecond resets', () => {
  const primary_window = {limit_window_seconds:18000, used_percent:80, reset_at:now+3600000};
  const secondary_window = {limit_window_seconds:604800, used_percent:10};
  const usage = parseWhamUsageTelemetry({rate_limit:{primary_window,secondary_window}},at(0))!;
  expect(whamUsageToQuotaMetrics(usage)[0]).toMatchObject({period:'weekly',remaining:'90'});
  const html = renderToStaticMarkup(<TelemetryDashboard telemetry={{...createEmptyTelemetry(),whamUsage:usage}}/>);
  expect(html).toMatch(/每周共享额度.{0,130}剩余 90%/);
  expect(html).toMatch(/5 小时额度.{0,130}剩余 20%/);
  const short = parseWhamUsageTelemetry({rate_limit:{primary_window}},at(0))!;
  expect(whamUsageToQuotaMetrics(short)[0]).toMatchObject({period:'other',periodLabel:'18000',resetAt:at(1)});
});

it('does not convert absent token totals into zero or arbitrary ranges into a week', () => {
  const parse = (days:number, totals:object) => workspaceWindowToTokenMetric(parseDailyWorkspaceUsageWindow({
    data:[{date:'2024-04-06',totals}]}, {...win,days}, at(0))!);
  expect(parse(7,{})).toBeNull();
  expect(parse(8,{text_total_tokens:12})).toBeNull();
  expect(parse(7,{text_total_tokens:0})).toMatchObject({used:'0',periodLabel:'rolling:7'});
  expect(parse(30,{text_total_tokens:12})).toMatchObject({used:'12',periodLabel:'rolling:30'});
});

it('expires inventory after a newer summary and never reports more applicable cards than available', () => {
  const data = resetData([2,5]);
  data.whamUsage = parseWhamUsageTelemetry({rate_limit_reset_credits:{
    available_count:2,applicable_available_count:2}},at(1))!;
  expect(resetReminder(data, now+3*3600000)).toMatchObject({count:1,applicable:null});
  expect(resetReminder(data, now+6*3600000)).toMatchObject({count:0,applicable:0});
});

it('compares asynchronous token observations separately for each reporting period', async () => {
  let snapshot:UsageSnapshotV1|null = null;
  const read = ():UsageSnapshotV1|null => snapshot;
  const manager = new SnapshotManager({storage:{
    getSnapshot:async()=>null,setSnapshot:async s=>{snapshot=s;},
    getReadMeta:async()=>null,setReadMeta:async()=>{},clearLocalQuotaData:async()=>{},
  }});
  const send = (period:string,h:number,used:string) => manager.handleMessage({
    type:'USAGE_SNAPSHOT_PUSH',channel:'workspace-tokens',
    payload:{schemaVersion:1,source:'chatgpt-usage-page',capturedAt:at(h),
      metrics:[{id:'token-usage',unit:'tokens',label:'Tokens',period,used}]}
  },{tab:{id:1} as chrome.tabs.Tab,url:'https://chatgpt.com/'});
  await send('weekly',0,'5');
  await send('monthly',3,'100');
  await send('weekly',2,'7');
  await send('weekly',1,'6');
  expect(read()?.metrics.find(m=>m.period==='weekly')).toMatchObject({used:'7',observedAt:at(2)});
  expect(read()?.metrics.find(m=>m.period==='monthly')).toMatchObject({used:'100',observedAt:at(3)});
});
