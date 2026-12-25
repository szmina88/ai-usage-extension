// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import { analyticsDates } from './analyticsDates';
import type { DailyWorkspaceUsageWindow, DailyUsageBreakdownWindow, DailySkillMetricsWindow,
  DailyPluginMetricsWindow, QueryWindowMeta } from './telemetryTypes';

export const RANGE_REQUEST = 'chatgpt-usage-ext-analytics-range';
export const rangePaths = {
  'daily-workspace-usage-counts': 'analytics/daily-workspace-usage-counts',
  'daily-token-usage-breakdown': 'usage/daily-token-usage-breakdown',
  'daily-plugin-usage-metrics': 'analytics/daily-plugin-usage-metrics',
  'daily-skill-usage-metrics': 'analytics/daily-skill-usage-metrics',
} as const;
export type RangeEndpoint = keyof typeof rangePaths;
export type RangeResult = {
  workspace?: DailyWorkspaceUsageWindow;
  breakdown?: DailyUsageBreakdownWindow;
  plugins?: DailyPluginMetricsWindow;
  skills?: DailySkillMetricsWindow;
  failed: number;
  status?: number;
};

export function customWindow(start: unknown, end: unknown, today = analyticsDates().end): QueryWindowMeta | null {
  const valid = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)
    && !s.startsWith('0000-') && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10) === s;
  if (!valid(start) || !valid(end) || end < start || end > today) return null;
  return {startDate:start, endDate:end, windowKey:start + '..' + end, groupBy:'day',
    days: 1 + (Date.parse(end) - Date.parse(start)) / 86400000};
}

// Never trust a caller-provided URL. Only these daily, same-origin reports are queried.
export async function loadRange(start: string, end: string,
  read: (path:string) => Promise<Response>, project: (endpoint:RangeEndpoint, body:unknown) => unknown) {
  const reports: Partial<Record<RangeEndpoint, unknown>> = {};
  let status = 0;
  if (!customWindow(start,end)) return { reports, status:400 };
  for (const endpoint of Object.keys(rangePaths) as RangeEndpoint[]) {
    try {
      const res = await read('/backend-api/wham/' + rangePaths[endpoint] +
        '?start_date=' + start + '&end_date=' + end + '&group_by=day');
      if (!res.ok) {
        status = res.status;
        if (status === 401 || status === 429) break;
        continue;
      }
      const body = await res.json();
      if (!Array.isArray(body?.data) || (body.group_by && body.group_by !== 'day')) continue;
      const dates = new Set<string>();
      if (!body.data.every((row: {date?:string}) => {
        const date = row?.date;
        if (!date || !customWindow(date,date,end) || date < start || dates.has(date)) return false;
        dates.add(date);
        return true;
      })) continue;
      reports[endpoint] = project(endpoint, body);
    } catch { /* Leave a failed report absent instead of fabricating zero usage. */ }
  }
  return { reports, status };
}
