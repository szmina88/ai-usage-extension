// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { QuotaPanel, type QuotaPanelProps } from '../src/components/QuotaPanel';
import { weeklySkydiveMinutes } from '../src/components/SkydiveCard';
import { getStoredSettings, setStoredSettings } from '../src/shared/storage';
import { STORAGE_KEYS, type UsageMetric } from '../src/shared/types';

afterEach(() => vi.unstubAllGlobals());

function panel(props: Partial<QuotaPanelProps> = {}, metric: Partial<UsageMetric> = {}) {
  const root = document.createElement('div');
  root.innerHTML = renderToStaticMarkup(
    <QuotaPanel readMeta={null} isPreview={false} planType="ChatGPT Pro 200"
      snapshot={{
        schemaVersion: 1, source: 'chatgpt-usage-page', capturedAt: new Date().toISOString(),
        metrics: [
          { id: 'weekly-quota', label: 'Weekly', unit: 'percent', period: 'weekly', remaining: '65', ...metric },
          { id: 'deep-research', label: 'Research', unit: 'count', period: 'monthly', remaining: '32' },
        ],
      }} {...props} />,
  );
  return [...root.querySelectorAll<HTMLElement>('[data-card-id]')];
}

it('uses the shared weekly percentage for the default middle card', () => {
  const cards = panel();
  expect(cards.map(c => c.dataset.cardId)).toEqual(['weekly-quota', 'skydive', 'image-generation']);
  expect(cards[1]!.textContent).toContain('6小时 30分钟');
  expect(cards[1]!.textContent).toContain('10小时');
  expect(cards[1]!.querySelector('.track')?.getAttribute('aria-valuenow')).toBe('65');
  expect(panel({}, { remaining: '0' })[1]!.textContent).toContain('0分钟');
});

it('restores the original research metric when selected', () => {
  const card = panel({ middleCard: 'deep-research' })[1]!;
  expect(card.dataset.cardId).toBe('deep-research');
  expect(card.querySelector('.value')?.textContent).toBe('32');
});

it('does not infer a tier from unknown plans or time from missing or monthly data', () => {
  expect(panel({ planType: 'unknown' })[1]!.textContent).toContain('选择套餐');
  expect(panel({ snapshot: null })[1]!.textContent).toContain('暂无周额度');
  expect(panel({}, { period: 'monthly' })[1]!.textContent).toContain('暂无周额度');
  expect(panel({ planType: 'pro', skydivePlan: 'pro200' })[1]!.textContent).toContain('6小时 30分钟');
});

it('handles all default tiers and manual Fastest mode', () => {
  expect(weeklySkydiveMinutes('auto', 'pro_100')).toBe(300);
  expect(weeklySkydiveMinutes('auto', 'pro-500')).toBe(1500);
  expect(weeklySkydiveMinutes('auto', 'Business Premium')).toBe(300);
  expect(weeklySkydiveMinutes('pro500-fastest', 'pro500')).toBe(162);
  expect(weeklySkydiveMinutes('auto', 'free')).toBeNull();
});

it('migrates old settings, validates unknown values and persists choices', async () => {
  const data = { [STORAGE_KEYS.SETTINGS]: { theme: 'dark', skydivePlan: 'invalid' } };
  vi.stubGlobal('chrome', { storage: { local: {
    get: async () => data,
    set: async (value: object) => Object.assign(data, value),
  } } });
  const initial = await getStoredSettings();
  expect(initial).toMatchObject({ theme: 'dark', middleCard: 'skydive', skydivePlan: 'auto' });
  const next = { ...initial, middleCard: 'deep-research', skydivePlan: 'pro200' } as const;
  await setStoredSettings(next);
  expect(await getStoredSettings()).toEqual(next);
});

it('removes disabled popup cards from layout without empty rows', () => {
  const cards = panel({showWeekly: false, showMiddle: false});
  expect(cards.map(c => c.dataset.cardId)).toEqual(['image-generation']);
  expect(panel({showWeekly: false, showMiddle: false, showImage: false})).toHaveLength(0);
});

it('leaves unavailable values blank without suppressing real zeros', () => {
  for (const middleCard of ['skydive','deep-research'] as const) {
    const cards = panel({snapshot:null,planType:undefined,middleCard});
    for (const card of cards) {
      expect(card.textContent).not.toContain('—');
      expect(card.querySelector('.measure, .track')).toBeNull();
    }
  }
  expect(panel({}, {remaining:'0'})[0]!.querySelector('.value')?.textContent).toBe('0%');
});
