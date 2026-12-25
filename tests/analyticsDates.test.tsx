// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {afterEach, expect, it, vi} from 'vitest';
import {analyticsDates, isCurrentToken} from '../src/shared/analyticsDates';
import {TelemetryDashboard} from '../src/components/TelemetryDashboard';
import {createEmptyTelemetry} from '../src/shared/telemetryTypes';
import {parseDailyWorkspaceUsageWindow} from '../src/adapter/telemetryParsers';

afterEach(() => vi.useRealTimers());

it('includes the current Beijing date across leap days and year boundaries', () => {
  expect(analyticsDates(Date.parse('2028-02-29T16:00:00Z'))).toEqual({
    start7:'2028-02-24', start30:'2028-02-01', end:'2028-03-01',
  });
  expect(analyticsDates(Date.parse('2023-12-31T16:00:00Z'))).toEqual({
    start7:'2023-12-26', start30:'2023-12-03', end:'2024-01-01',
  });
  expect(isCurrentToken({id:'token-usage',period:'weekly',unit:'tokens',label:'7d',
    periodLabel:'rolling:7',observedAt:'2023-12-31T15:59:59Z'}, Date.parse('2023-12-31T16:00:00Z'))).toBe(false);
});

it('shows one tab per duration, ignores later-arriving yesterday data and retains selection over midnight', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2023-12-25T15:59:55Z'));
  const data = createEmptyTelemetry();
  for(const [start,end,days,total] of [
    ['2023-12-18','2023-12-24',7,8888],['2023-11-25','2023-12-24',30,9999],
    ['2023-12-19','2023-12-25',7,1111],['2023-11-26','2023-12-25',30,2222],
  ] as const) {
    const windowKey = start+'..'+end;
    data.workspaceUsageWindows[windowKey] = parseDailyWorkspaceUsageWindow(
      {data:[{date:end,totals:{text_total_tokens:total}}]},
      {windowKey,startDate:start,endDate:end,days}, end.endsWith('24') ? '2023-12-25T15:00:00Z':'2023-12-25T14:00:00Z')!;
  }
  const host=document.createElement('div');
  const root=createRoot(host);
  try {
    flushSync(()=>root.render(<TelemetryDashboard telemetry={data}/>));
    const tabs=host.querySelectorAll<HTMLButtonElement>('[role=tab]');
    expect([...tabs].map(tab=>tab.textContent)).toEqual(['近 7 天','近 30 天','自定义']);
    expect(host.textContent).toContain('2023-12-19 ~ 2023-12-25');
    expect(host.textContent).toContain('1,111');
    expect(host.textContent).not.toContain('8,888');
    flushSync(()=>tabs[1]!.click());
    expect(host.textContent).toContain('2023-11-26 ~ 2023-12-25');
    expect(host.textContent).toContain('2,222');
    expect(host.textContent).not.toContain('9,999');
    flushSync(()=>vi.advanceTimersByTime(15000));
    expect(host.textContent).toContain('2023-11-27 ~ 2023-12-26');
    expect(host.textContent).not.toContain('2,222');
    expect(tabs[1]!.getAttribute('aria-selected')).toBe('true');
  } finally { root.unmount(); }
});
