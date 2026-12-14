// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest';
import {
  compactTokenCount,
  formatCompactDecimal,
  formatResetTime,
  getQuotaStatus,
  localizeResetLabel,
} from '../src/shared/format';
import {
  createTranslator,
  normalizeLanguageTag,
  resolveLanguage,
  SUPPORTED_LANGUAGES,
  translate,
} from '../src/shared/i18n';
import { EN_MESSAGES } from '../src/shared/locales/en';
import { JA_MESSAGES } from '../src/shared/locales/ja';
import { KO_MESSAGES } from '../src/shared/locales/ko';
import { ZH_CN_MESSAGES, type MessageKey } from '../src/shared/locales/zhCN';
import { ZH_TW_MESSAGES } from '../src/shared/locales/zhTW';
import { DEFAULT_SETTINGS } from '../src/shared/types';

describe('i18n language detection, resolution, and locale completeness', () => {
  it('defaults settings.language to system and resolves BCP-47 tags accurately', () => {
    expect(DEFAULT_SETTINGS.language).toBe('system');

    expect(normalizeLanguageTag('zh-CN')).toBe('zh-CN');
    expect(normalizeLanguageTag('zh_SG')).toBe('zh-CN');
    expect(normalizeLanguageTag('zh-TW')).toBe('zh-TW');
    expect(normalizeLanguageTag('zh-HK')).toBe('zh-TW');
    expect(normalizeLanguageTag('zh-Hant')).toBe('zh-TW');
    expect(normalizeLanguageTag('en-US')).toBe('en');
    expect(normalizeLanguageTag('fr-FR')).toBe('en');
    expect(normalizeLanguageTag('ja-JP')).toBe('ja');
    expect(normalizeLanguageTag('ko-KR')).toBe('ko');

    expect(resolveLanguage('system', 'en-US')).toBe('en');
    expect(resolveLanguage('system', 'ja')).toBe('ja');
    expect(resolveLanguage('system', 'zh-CN')).toBe('zh-CN');
    expect(resolveLanguage('ko', 'en-US')).toBe('ko');
    expect(resolveLanguage('zh-TW', 'zh-CN')).toBe('zh-TW');
  });

  it('has complete, non-empty translations across all 5 supported languages', () => {
    const canonicalKeys = Object.keys(ZH_CN_MESSAGES) as MessageKey[];
    const bundles = [
      ZH_CN_MESSAGES,
      ZH_TW_MESSAGES,
      EN_MESSAGES,
      JA_MESSAGES,
      KO_MESSAGES,
    ];

    expect(SUPPORTED_LANGUAGES).toHaveLength(5);
    for (const bundle of bundles) {
      expect(Object.keys(bundle).sort()).toEqual([...canonicalKeys].sort());
      for (const key of canonicalKeys) {
        expect(bundle[key].trim().length).toBeGreaterThan(0);
      }
    }
  });

  it('interpolates parameters cleanly across languages', () => {
    expect(translate('zh-CN', 'lang.systemOption', { current: '简体中文' })).toBe(
      '跟随系统（当前：简体中文）',
    );
    expect(translate('en', 'lang.systemOption', { current: 'English' })).toBe(
      'Follow System (Current: English)',
    );
    const tJa = createTranslator('ja');
    expect(tJa('dash.windowNd', { days: 14 })).toBe('直近 14 日');
  });

  it('localizes compactTokenCount, getQuotaStatus, and formatResetTime', () => {
    expect(compactTokenCount(2_130_000_000n, 'zh-CN')).toBe('21.3 亿');
    expect(compactTokenCount(2_130_000_000n, 'zh-TW')).toBe('21.3 億');
    expect(compactTokenCount(2_130_000_000n, 'en')).toBe('2.13 B');
    expect(compactTokenCount(85_500_000n, 'en')).toBe('85.5 M');
    expect(compactTokenCount(12_500n, 'ko')).toBe('1.25 만');

    expect(getQuotaStatus(80, true, false, 'en').label).toBe('Plenty');
    expect(getQuotaStatus(30, true, false, 'ja').label).toBe('残量低下');
    expect(getQuotaStatus(0, true, true, 'ko').label).toBe('소진됨');

    const enReset = formatResetTime(
      {
        id: 'weekly-quota',
        label: 'Weekly',
        period: 'weekly',
        unit: 'percent',
        resetAt: '2026-12-10T07:26:00Z',
      },
      'en',
    );
    expect(enReset.display).toBe('2026-12-10 15:26 (UTC+8)');
  });

  it('localizes scraped reset labels (使用限额重置, 12月11日3:25, Dec 11) and compacts decimal credits', () => {
    expect(localizeResetLabel('使用限额重置', 'en')).toBe('Not provided');
    expect(localizeResetLabel('使用限额重置', 'zh-CN')).toBe('未提供');
    expect(localizeResetLabel('使用限额重置', 'ko')).toBe('미제공');
    expect(localizeResetLabel('Usage limit resets', 'zh-CN')).toBe('未提供');

    expect(localizeResetLabel('12月11日3:25', 'en')).toBe('Dec 11, 03:25');
    expect(localizeResetLabel('12月11日3:25', 'ko')).toBe('12월 11일 03:25');
    expect(localizeResetLabel('12月11日3:25', 'zh-CN')).toBe('12月11日 03:25');
    expect(localizeResetLabel('Dec 11, 3:25 PM', 'zh-CN')).toBe('12月11日 15:25');
    expect(localizeResetLabel('22:25', 'en')).toBe('22:25');

    expect(
      formatResetTime(
        {
          id: 'weekly-quota',
          label: 'Weekly',
          period: 'weekly',
          unit: 'percent',
          resetLabel: '使用限额重置',
        },
        'en',
      ).display,
    ).toBe('Not provided');

    expect(formatCompactDecimal('24.8746485000', 2)).toBe('24.87');
    expect(formatCompactDecimal('24.876', 2)).toBe('24.88');
    expect(formatCompactDecimal('100.000', 2)).toBe('100');
  });
});
