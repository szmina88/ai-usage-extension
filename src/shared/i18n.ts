// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import type { LanguagePreference, ResolvedLanguage } from './types';
import { EN_MESSAGES } from './locales/en';
import { JA_MESSAGES } from './locales/ja';
import { KO_MESSAGES } from './locales/ko';
import { ZH_CN_MESSAGES, type MessageKey } from './locales/zhCN';
import { ZH_TW_MESSAGES } from './locales/zhTW';

export type { MessageKey };

export const SUPPORTED_LANGUAGES: readonly ResolvedLanguage[] = [
  'zh-CN',
  'zh-TW',
  'en',
  'ja',
  'ko',
] as const;

export const LANGUAGE_NATIVE_LABELS: Record<ResolvedLanguage, string> = {
  'zh-CN': '简体中文',
  'zh-TW': '繁體中文',
  en: 'English',
  ja: '日本語',
  ko: '한국어',
};

const MESSAGE_BUNDLES: Record<ResolvedLanguage, Record<MessageKey, string>> = {
  'zh-CN': ZH_CN_MESSAGES,
  'zh-TW': ZH_TW_MESSAGES,
  en: EN_MESSAGES,
  ja: JA_MESSAGES,
  ko: KO_MESSAGES,
};

/**
 * Normalizes any BCP-47 browser/OS language tag into one of the extension's supported languages.
 */
export function normalizeLanguageTag(raw: string | undefined | null): ResolvedLanguage {
  if (!raw || typeof raw !== 'string') {
    return 'zh-CN';
  }
  const lower = raw.trim().toLowerCase().replace(/_/g, '-');
  if (
    lower.startsWith('zh-tw') ||
    lower.startsWith('zh-hk') ||
    lower.startsWith('zh-mo') ||
    lower.includes('hant')
  ) {
    return 'zh-TW';
  }
  if (lower.startsWith('zh')) {
    return 'zh-CN';
  }
  if (lower.startsWith('ja')) {
    return 'ja';
  }
  if (lower.startsWith('ko')) {
    return 'ko';
  }
  return 'en';
}

/**
 * Detects the active browser/OS UI language without persisting anything.
 */
export function detectSystemLanguage(overrideRaw?: string): ResolvedLanguage {
  if (overrideRaw !== undefined) {
    return normalizeLanguageTag(overrideRaw);
  }
  try {
    if (typeof chrome !== 'undefined' && typeof chrome.i18n?.getUILanguage === 'function') {
      const uiLang = chrome.i18n.getUILanguage();
      if (uiLang) {
        return normalizeLanguageTag(uiLang);
      }
    }
  } catch {
    // Fallback to navigator.language
  }
  if (typeof navigator !== 'undefined') {
    const navLang = navigator.language || navigator.languages?.[0];
    if (navLang) {
      return normalizeLanguageTag(navLang);
    }
  }
  return 'zh-CN';
}

/**
 * Resolves a user's `LanguagePreference` (`'system'` or explicit locale) into a concrete locale.
 */
export function resolveLanguage(
  preference: LanguagePreference,
  systemLanguageOverride?: string,
): ResolvedLanguage {
  if (preference === 'system') {
    return detectSystemLanguage(systemLanguageOverride);
  }
  return SUPPORTED_LANGUAGES.includes(preference) ? preference : 'zh-CN';
}

export type Translator = (
  key: MessageKey,
  params?: Record<string, string | number>,
) => string;

/**
 * Translates a typed `MessageKey` for the given `ResolvedLanguage`, replacing `{param}` tokens.
 */
export function translate(
  lang: ResolvedLanguage,
  key: MessageKey,
  params?: Record<string, string | number>,
): string {
  const bundle = MESSAGE_BUNDLES[lang] ?? ZH_CN_MESSAGES;
  let text = bundle[key] ?? ZH_CN_MESSAGES[key] ?? key;
  if (params) {
    for (const [paramKey, paramValue] of Object.entries(params)) {
      text = text.replace(new RegExp(`\\{${paramKey}\\}`, 'g'), String(paramValue));
    }
  }
  return text;
}

export function createTranslator(lang: ResolvedLanguage): Translator {
  return (key, params) => translate(lang, key, params);
}

/**
 * Applies `<html lang="...">` and optional localized document title.
 */
export function applyDocumentLanguage(lang: ResolvedLanguage, titleKey?: MessageKey): void {
  if (typeof document === 'undefined') {
    return;
  }
  document.documentElement.lang = lang;
  if (titleKey) {
    document.title = translate(lang, titleKey);
  }
}
