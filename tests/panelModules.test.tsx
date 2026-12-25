// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach, expect, it, vi} from 'vitest';
import {TelemetryDashboard} from '../src/components/TelemetryDashboard';
import {parseThreadUsageQueryTelemetry} from '../src/adapter/telemetryParsers';
import {createEmptyTelemetry} from '../src/shared/telemetryTypes';
import {STORAGE_KEYS, DEFAULT_SETTINGS} from '../src/shared/types';
import {getStoredSettings, setStoredSettings} from '../src/shared/storage';

afterEach(() => vi.unstubAllGlobals());

it('inherits hidden groups on upgrade and persists independent preferences', async () => {
  const data = {[STORAGE_KEYS.SETTINGS]: {showPopupTokenRow:false, showSidePanelAnalytics:false,
    showSidePanelRealtimeAndCredits:false}};
  vi.stubGlobal('chrome',{storage:{local:{get:async()=>data,set:async (patch:object)=>Object.assign(data,patch)}}});
  const old = await getStoredSettings();
  expect(old).toMatchObject({showSidePanelTokenRow:false,showSidePanelChats:false,
    showSidePanelHistory:false,showSidePanelSubscription:false,showSidePanelCustom:true});
  const next = {...old,showSidePanelTokenRow:true,showSidePanelChats:true,showSidePanelTitles:false};
  await setStoredSettings(next);
  expect(await getStoredSettings()).toEqual(next);
});

it('selects the first visible date range and hides empty groups', () => {
  const render = (more:Partial<typeof DEFAULT_SETTINGS>)=>renderToStaticMarkup(
    <TelemetryDashboard telemetry={null} settings={{...DEFAULT_SETTINGS,showSidePanelSeven:false,...more}}/>);
  const monthly = render({showSidePanelCustom:false});
  expect(monthly).toMatch(/aria-selected="true"[^>]*>近 30 天/);
  expect(monthly).not.toContain('自定义');
  expect(render({showSidePanelThirty:false})).toContain('range-form');
  expect(render({showSidePanelThirty:false,showSidePanelCustom:false})).not.toContain('telemetry-window-tabs');
  expect(render({showSidePanelWorkspace:false,showSidePanelTools:false,showSidePanelBreakdown:false}))
    .not.toContain('telemetry-window-tabs');
});

it('keeps conversation metrics independent and removes hidden titles, filters and mode labels', () => {
  const threadUsage = parseThreadUsageQueryTelemetry({threads:[{thread_id:'test',data_status:'available',
    groups:[{speed:'fast',reasoning_effort:'medium'}]}]}, new Date().toISOString())!;
  threadUsage.threads[0]!.title='Sample title';
  const telemetry = {...createEmptyTelemetry(),threadUsage};
  const settings = {...DEFAULT_SETTINGS,showSidePanelAnalytics:false,showSidePanelTitles:false,showSidePanelSpeed:false};
  const markup = renderToStaticMarkup(<TelemetryDashboard telemetry={telemetry} settings={settings}/>);
  expect(markup).toContain('思考强度');
  expect(markup).toContain('对话 #01');
  for (const text of ['Sample title','chat-title-filter','响应模式','Fast 快速']) expect(markup).not.toContain(text);
  const hidden = renderToStaticMarkup(<TelemetryDashboard telemetry={telemetry} settings={{...settings,showSidePanelChats:false}}/>);
  expect(hidden).not.toContain('思考强度');
});

it('removes the dashboard when all sections are hidden', () => {
  const settings = Object.fromEntries(Object.keys(DEFAULT_SETTINGS).filter(k=>k.startsWith('showSidePanel')).map(k=>[k,false]));
  expect(renderToStaticMarkup(<TelemetryDashboard telemetry={createEmptyTelemetry()} settings={settings}/>)).toBe('');
});
