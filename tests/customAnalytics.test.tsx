// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {afterEach,expect,it,vi} from 'vitest';
import {customWindow,loadRange,RANGE_REQUEST} from '../src/shared/customAnalytics';
import {TelemetryDashboard} from '../src/components/TelemetryDashboard';
import {parseDailyWorkspaceUsageWindow} from '../src/adapter/telemetryParsers';

const date='2024-02-29';
const span=customWindow(date,date)!;
afterEach(()=>vi.unstubAllGlobals());

it('validates inclusive dates including single days and rejects invalid or future ranges',()=>{
  expect(span.days).toBe(1);
  expect(customWindow('2024-02-28','2024-03-01')?.days).toBe(3);
  expect(customWindow('2024-02-30','2024-03-01')).toBeNull();
  expect(customWindow('2024-03-01',date)).toBeNull();
  expect(customWindow(date,'2024-03-01',date)).toBeNull();
  expect(customWindow(date+'?x=1',date)).toBeNull();
});

it('queries all four whitelisted routes with equal start and end, rejecting unexpected dates',async()=>{
  const calls:string[]=[];
  const res=await loadRange(date,date,async path=>{
    calls.push(path);
    const data=calls.length===2 ? [{date:'2024-03-01'}] :
      calls.length===3 ? [{date},{date}] : calls.length===4 ? [] : [{date}];
    return Response.json({group_by:'day',data});
  },(_,raw)=>raw);
  expect(calls).toHaveLength(4);
  expect(calls.every(path=>path.startsWith('/backend-api/wham/') &&
    path.endsWith('?start_date=2024-02-29&end_date=2024-02-29&group_by=day'))).toBe(true);
  expect(Object.keys(res.reports)).toEqual(['daily-workspace-usage-counts','daily-skill-usage-metrics']);
});

it('stops the remaining report requests on rate limits',async()=>{
  const fetcher=vi.fn(async()=>new Response(null,{status:429}));
  const res=await loadRange(date,date,fetcher,(_,body)=>body);
  expect(res.status).toBe(429);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(res.reports).toEqual({});
});

it('sends the actual selected dates, displays returned counts and clears them when dates change',async()=>{
  const workspace=parseDailyWorkspaceUsageWindow({data:[{date,totals:{
    text_total_tokens:56789,turns:42}}]},span,new Date().toISOString());
  const sendMessage=vi.fn(async()=>({workspace,failed:0}));
  vi.stubGlobal('chrome',{tabs:{query:async()=>[{id:42}],sendMessage}});
  const host=document.createElement('div');
  document.body.append(host);
  const root=createRoot(host);
  try {
    flushSync(()=>root.render(<TelemetryDashboard telemetry={null}/>));
    flushSync(()=>host.querySelectorAll<HTMLButtonElement>('[role=tab]')[2]!.click());
    const inputs=host.querySelectorAll('input');
    const set=(input:HTMLInputElement,value:string)=>flushSync(()=>{
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);
      input.dispatchEvent(new Event('input',{bubbles:true}));
    });
    set(inputs[0]!,date);
    set(inputs[1]!,date);
    flushSync(()=>host.querySelector<HTMLButtonElement>('button[type=submit]')!.click());
    await vi.waitFor(()=>expect(host.textContent).toContain('56,789'));
    expect(sendMessage).toHaveBeenCalledWith(42,{type:RANGE_REQUEST,start:date,end:date});
    set(inputs[0]!,'2024-02-28');
    expect(host.textContent).not.toContain('56,789');
  } finally {root.unmount();host.remove();}
});

it('uses the themed calendar for both fields, switches months and respects Beijing today',()=>{
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2024-02-29T16:01:00Z'));
  const host=document.createElement('div');
  document.body.append(host);
  const root=createRoot(host);
  const click=(selector:string)=>flushSync(()=>host.querySelector<HTMLButtonElement>(selector)!.click());
  try {
    flushSync(()=>root.render(<TelemetryDashboard telemetry={null}/>));
    flushSync(()=>host.querySelectorAll<HTMLButtonElement>('[role=tab]')[2]!.click());
    expect(host.querySelector('input[type=date]')).toBeNull();
    click('.date-box button');
    expect(host.querySelector('.date-sheet')).toBeTruthy();
    click('[aria-label="下个月"]');
    expect(host.querySelector<HTMLButtonElement>('[aria-label="2024-03-02"]')?.disabled).toBe(true);
    click('[aria-label="上个月"]');
    click('[aria-label="2024-02-29"]');
    expect(host.querySelector('.date-sheet')).toBeNull();
    expect(host.querySelector<HTMLInputElement>('input')!.value).toBe('2024/02/29');
    click('button[aria-label="结束日期"]');
    expect(host.querySelector<HTMLButtonElement>('[aria-label="2024-02-28"]')!.disabled).toBe(true);
    click('.date-tools button:first-child');
    expect(host.querySelector<HTMLButtonElement>('button[type=submit]')!.disabled).toBe(true);
    click('button[aria-label="结束日期"]');
    click('.date-tools button:last-child');
    expect(host.textContent).toContain('含首尾共 2 天');
    click('button[aria-label="结束日期"]');
    flushSync(()=>host.querySelector('input')!.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));
    expect(host.querySelector('.date-sheet')).toBeNull();
  } finally {root.unmount();host.remove();vi.useRealTimers();}
});
