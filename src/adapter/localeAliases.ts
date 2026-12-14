// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import type { UsageMetricId, UsageMetricPeriod, UsageMetricUnit } from '../shared/types';

/**
 * Centralized bilingual (ZH / EN) selectors, heading aliases, metric aliases,
 * period/unit matchers, reset-time parsers, loading indicators, and signed-out indicators.
 */

export const USAGE_CONTAINER_SELECTORS = [
  '[data-usage-container]',
  '[data-testid*="usage" i]',
  '[role="tabpanel"]',
  '[role="dialog"]',
  'main',
  'section',
] as const;

export const USAGE_HEADING_SELECTORS = [
  'h1',
  'h2',
  'h3',
  'h4',
  '[role="heading"]',
  '[data-testid*="heading" i]',
  '[data-testid*="title" i]',
  'legend',
] as const;

export const USAGE_CONTAINER_HEADINGS = [
  '用量',
  '使用情况',
  '配额',
  'Usage',
  'Plan usage',
  'Codex usage',
  'ChatGPT usage',
] as const;

export const METRIC_ALIASES: Record<UsageMetricId, readonly string[]> = {
  'token-usage': [
    '已用 Token',
    'Token 用量',
    '本周已用',
    '本月已用',
    'Tokens used',
    'Token usage',
    'Weekly tokens',
    'Monthly tokens',
    '已用 tokens',
  ],
  'deep-research': ['深度研究', 'Deep research', 'Deep Research'],
  'image-generation': [
    '图像生成',
    '图片生成',
    'Image generation',
    'Images',
    'DALL·E',
    'DALL-E',
    'Sora image',
  ],
  'weekly-quota': [
    '每周使用限额',
    '每月使用限额',
    '周额度',
    '每周额度',
    '每周限额',
    '本周额度',
    '月额度',
    '每月额度',
    '每月限额',
    'Weekly usage limit',
    'Monthly usage limit',
    'Weekly limit',
    'Monthly limit',
    'Weekly quota',
    'Monthly quota',
    'Weekly usage',
    'Weekly',
  ],
};

export const METRIC_BLOCK_SELECTORS = [
  '[data-usage-metric]',
  '[data-metric-id]',
  '[data-testid*="usage-card" i]',
  '[data-testid*="quota-card" i]',
  '[data-testid*="metric-card" i]',
  '[data-testid*="usage-item" i]',
  'article',
  'section',
  '[role="region"]',
  'li',
  '[role="listitem"]',
  'tr',
] as const;

export const LOADING_SELECTORS = [
  '[aria-busy="true"]',
  '[data-testid*="loading" i]',
  '[data-testid*="skeleton" i]',
  '.animate-pulse',
  '.skeleton',
  '[class*="skeleton" i]',
  '[class*="shimmer" i]',
] as const;

export const LOADING_TEXT_PATTERNS: readonly RegExp[] = [
  /^\s*(?:正在)?加载中(?:\.{0,3}|…)?\s*$/,
  /^\s*读取中(?:\.{0,3}|…)?\s*$/,
  /^\s*loading(?:\s+usage)?(?:\.{0,3}|…)?\s*$/i,
  /^\s*fetching(?:\s+usage)?(?:\.{0,3}|…)?\s*$/i,
];

export const SIGNED_OUT_PATHS = ['/auth/login', '/auth/logout', '/login'] as const;

export const SIGNED_OUT_BUTTON_PATTERNS: readonly RegExp[] = [
  /^\s*(?:log\s*in|sign\s*in)\s*$/i,
  /^\s*(?:log\s*in|sign\s*in)\s+to\s+continue\s*$/i,
  /^\s*(?:立即)?登录\s*$/,
  /^\s*登录以继续\s*$/,
  /^\s*请登录(?:\s*ChatGPT)?\s*$/i,
  /^\s*重新登录\s*$/,
  /^\s*登录\s*ChatGPT\s*$/i,
];

export const SIGNED_OUT_HEADING_PATTERNS: readonly RegExp[] = [
  /^\s*(?:log\s*in|sign\s*in)(?:\s+to\s+continue)?\s*$/i,
  /^\s*welcome\s+back\s*$/i,
  /^\s*session\s+expired\s*$/i,
  /^\s*登录(?:以继续|\s*ChatGPT)?\s*$/i,
  /^\s*请登录(?:\s*ChatGPT)?\s*$/i,
  /^\s*会话已过期\s*$/,
];

export const AUTHENTICATED_WORKSPACE_SELECTORS = [
  '[data-testid="profile-button"]',
  '[data-testid="accounts-profile-button"]',
  '[data-testid="user-menu"]',
  '[data-testid="create-new-chat-button"]',
  '[data-testid="history-item"]',
  'nav[aria-label*="Chat history" i]',
  'nav[aria-label*="历史" i]',
  'button[aria-label*="Settings" i]',
  'button[aria-label*="设置" i]',
] as const;

export const RESET_KEYWORDS = [
  '重置时间',
  '重置于',
  '下次重置',
  '重置',
  '刷新时间',
  '恢复时间',
  'Resets at',
  'Resets on',
  'Resets in',
  'Resets',
  'Reset time',
  'Reset',
  'Refreshes',
  'Renews',
] as const;

export const UNIT_PATTERNS: Record<UsageMetricUnit, RegExp> = {
  tokens: /\btokens?\b/i,
  credits: /(?:\bcredits?\b|积分)/i,
  percent: /%/,
  count: /(?:次|times?\b|requests?\b|messages?\b|queries?\b|images?\b|generations?\b)/i,
};

const VALID_METRIC_ID_SET = new Set<UsageMetricId>([
  'weekly-quota',
  'deep-research',
  'image-generation',
  'token-usage',
]);

type AliasEntry = {
  id: UsageMetricId;
  alias: string;
  normalized: string;
  priority: number;
};

const SORTED_METRIC_ALIAS_ENTRIES: readonly AliasEntry[] = (() => {
  const entries: AliasEntry[] = [];
  const order: UsageMetricId[] = [
    'token-usage',
    'deep-research',
    'image-generation',
    'weekly-quota',
  ];
  for (let p = 0; p < order.length; p++) {
    const id = order[p];
    if (!id) continue;
    for (const alias of METRIC_ALIASES[id]) {
      entries.push({
        id,
        alias,
        normalized: normalizeWhitespace(alias).toLowerCase(),
        priority: p,
      });
    }
  }
  // Longer aliases win first so "Weekly tokens" matches before "Weekly"
  entries.sort((a, b) => {
    if (b.normalized.length !== a.normalized.length) {
      return b.normalized.length - a.normalized.length;
    }
    return a.priority - b.priority;
  });
  return entries;
})();

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

const ENGLISH_MONTH_PATTERN =
  'Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?';

export function normalizeWhitespace(text: string): string {
  return text.replace(/[\u00a0\u200b\ufeff\s]+/g, ' ').trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isAsciiWord(text: string): boolean {
  return /^[a-z0-9\s·-]+$/i.test(text);
}

function matchesAliasInText(normalizedLower: string, aliasLower: string): boolean {
  if (normalizedLower === aliasLower) {
    return true;
  }
  if (isAsciiWord(aliasLower)) {
    const pattern = new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(aliasLower)}(?:$|[^a-z0-9])`, 'i');
    return pattern.test(normalizedLower);
  }
  return normalizedLower.includes(aliasLower);
}

/**
 * Checks if a heading or aria-label identifies the ChatGPT Usage section container.
 */
export function isUsageContainerHeading(text: string): boolean {
  const normalized = normalizeWhitespace(text);
  if (!normalized || normalized.length > 60) {
    return false;
  }
  const lower = normalized.toLowerCase();
  for (const heading of USAGE_CONTAINER_HEADINGS) {
    const hLower = heading.toLowerCase();
    if (lower === hLower) {
      return true;
    }
    // Allow minor prefix/suffix like "ChatGPT 用量" or "Usage & limits"
    if (hLower.length >= 2 && matchesAliasInText(lower, hLower) && normalized.length <= 32) {
      return true;
    }
  }
  return false;
}

/**
 * Matches a metric ID from an explicit attribute value or visible label text.
 */
export function matchMetricId(
  text: string,
  explicitAttr?: string | null,
): { id: UsageMetricId; matchedAlias: string } | null {
  if (explicitAttr) {
    const trimmedAttr = explicitAttr.trim().toLowerCase();
    if (VALID_METRIC_ID_SET.has(trimmedAttr as UsageMetricId)) {
      return { id: trimmedAttr as UsageMetricId, matchedAlias: trimmedAttr };
    }
  }

  const normalized = normalizeWhitespace(text);
  if (!normalized) {
    return null;
  }
  // Never match the "使用限额重置 / Usage limit resets" reset-card section as a quota card
  if (
    /(?:使用限额重置|储备重置次数|使用一次重置|usage\s+limit\s+resets?|use\s+a\s+reset\s+to\s+restore)/i.test(
      normalized,
    )
  ) {
    return null;
  }
  const lower = normalized.toLowerCase();

  for (const entry of SORTED_METRIC_ALIAS_ENTRIES) {
    if (matchesAliasInText(lower, entry.normalized)) {
      return { id: entry.id, matchedAlias: entry.alias };
    }
  }

  return null;
}

/**
 * Detects a metric's period (`weekly`, `monthly`, or `other`) from bilingual text,
 * carefully avoiding false matches on calendar dates (`5月12日`) or weekdays (`周一`).
 */
export function detectPeriod(text: string): {
  period: UsageMetricPeriod;
  periodLabel?: string;
} {
  const normalized = normalizeWhitespace(text);
  if (!normalized) {
    return { period: 'other' };
  }

  // Strip calendar dates and weekdays so "5月12日" or "周一" won't misclassify period
  const sanitized = normalized
    .replace(/\d{4}\s*[-/.年]\s*\d{1,2}\s*[-/.月]\s*\d{1,2}\s*日?/g, ' ')
    .replace(/\d{1,2}\s*月\s*\d{1,2}\s*日?/g, ' ')
    .replace(/(?:下|本|这|上)?周[一二三四五六日天]/g, ' ');

  const weeklyMatch =
    /(?:本周|每周|周额度|周限额|周用量|7\s*[-–]?\s*day(?:s)?|7\s*天|\bthis\s+week\b|\bweekly\b)/i.exec(
      sanitized,
    );
  if (weeklyMatch) {
    return { period: 'weekly', periodLabel: weeklyMatch[0].trim() };
  }

  const monthlyMatch =
    /(?:本月|每月|月额度|月限额|月用量|30\s*[-–]?\s*day(?:s)?|30\s*天|\bthis\s+month\b|\bmonthly\b)/i.exec(
      sanitized,
    );
  if (monthlyMatch) {
    return { period: 'monthly', periodLabel: monthlyMatch[0].trim() };
  }

  // Standalone Chinese "周" / "月" when not part of a date/weekday
  if (/(?<![一二三四五六七八九十\d])周(?![一二三四五六日天期])/.test(sanitized)) {
    return { period: 'weekly', periodLabel: '周' };
  }
  if (/(?<!\d)月(?!\d|份?\s*\d)/.test(sanitized)) {
    return { period: 'monthly', periodLabel: '月' };
  }

  // Short / custom / rolling periods -> 'other' with periodLabel preserved
  const otherMatch =
    /(?:每\s*\d+\s*(?:小时|分钟|天)|\d+\s*[-–]?\s*(?:hour|hr|minute|min|day)s?(?:\s+window)?|每日|每天|今日|滚动周期|当前周期|\bdaily\b|\btoday\b|\brolling(?:\s+window)?\b)/i.exec(
      sanitized,
    );
  if (otherMatch) {
    return { period: 'other', periodLabel: otherMatch[0].trim() };
  }

  return { period: 'other' };
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  if (year < 1970 || year > 2999 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

function extractTimezoneOffsetMinutes(text: string): number | null {
  // Explicit UTC+8 / GMT+8 / UTC-05:30 / GMT+08:00
  const utcOffsetMatch = /\b(?:UTC|GMT)\s*([+-])\s*(\d{1,2})(?::?(\d{2}))?\b/i.exec(text);
  if (utcOffsetMatch) {
    const sign = utcOffsetMatch[1] === '-' ? -1 : 1;
    const hours = Number(utcOffsetMatch[2]);
    const minutes = utcOffsetMatch[3] ? Number(utcOffsetMatch[3]) : 0;
    if (hours <= 23 && minutes <= 59) {
      return sign * (hours * 60 + minutes);
    }
    return null;
  }

  // Explicit ISO numeric offset adjacent to time or at end: +08:00, -0500, +0800
  const isoOffsetMatch = /(?:\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?\s*)([+-])(\d{2}):?(\d{2})(?!\d)/.exec(
    text,
  );
  if (isoOffsetMatch) {
    const sign = isoOffsetMatch[1] === '-' ? -1 : 1;
    const hours = Number(isoOffsetMatch[2]);
    const minutes = Number(isoOffsetMatch[3]);
    if (hours <= 23 && minutes <= 59) {
      return sign * (hours * 60 + minutes);
    }
    return null;
  }

  // Trailing Z immediately after time (ISO UTC)
  if (/\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?Z\b/i.test(text)) {
    return 0;
  }

  // Explicit UTC / GMT token
  if (/\b(?:UTC|GMT)\b/i.test(text)) {
    return 0;
  }

  // Explicit Beijing / China time labels
  if (/(?:北京时间|中国标准时间|Asia\/Shanghai|亚洲\/上海|\bHKT\b|\bSGT\b)/i.test(text)) {
    return 8 * 60;
  }

  // CST only when explicit China context is present (otherwise ambiguous with US Central Standard Time)
  if (/\bCST\b/i.test(text)) {
    const hasChinaContext =
      /[\u4e00-\u9fff]/.test(text) || /\b(?:china|beijing|shanghai)\b/i.test(text);
    if (hasChinaContext) {
      return 8 * 60;
    }
  }

  return null;
}

function parseExplicitDateTimeAttr(dateTimeAttr: string): string | null {
  const trimmed = dateTimeAttr.trim();
  const match =
    /^(\d{4})-(\d{2})-(\d{2})[Tt ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|z|([+-])(\d{2}):?(\d{2}))$/.exec(
      trimmed,
    );
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] ? Number(match[6]) : 0;
  const fracMs = match[7] ? Number(match[7].slice(0, 3).padEnd(3, '0')) : 0;

  if (!isValidCalendarDate(year, month, day) || hour > 23 || minute > 59 || second > 59) {
    return null;
  }

  let offsetMinutes = 0;
  const tzPart = match[8];
  if (!tzPart) {
    return null;
  }
  if (tzPart.toUpperCase() !== 'Z') {
    const sign = match[9] === '-' ? -1 : 1;
    const tzHours = Number(match[10]);
    const tzMinutes = Number(match[11]);
    if (tzHours > 23 || tzMinutes > 59) {
      return null;
    }
    offsetMinutes = sign * (tzHours * 60 + tzMinutes);
  }

  const utcMs = Date.UTC(year, month - 1, day, hour, minute, second, fracMs) - offsetMinutes * 60_000;
  if (!Number.isFinite(utcMs)) {
    return null;
  }
  return new Date(utcMs).toISOString();
}

/**
 * Parses a reset-time string (and optional `<time datetime="...">` attribute).
 * ONLY returns `resetAt` when an unambiguous absolute date (with year), explicit time,
 * AND explicit timezone are all present. Otherwise returns `{ resetLabel }` without guessing.
 */
export function parseResetTime(
  rawText: string,
  dateTimeAttr?: string | null,
): { resetAt?: string; resetLabel: string } {
  const resetLabel = normalizeWhitespace(rawText);

  if (dateTimeAttr) {
    const parsedAttr = parseExplicitDateTimeAttr(dateTimeAttr);
    if (parsedAttr !== null) {
      return { resetAt: parsedAttr, resetLabel: resetLabel || dateTimeAttr.trim() };
    }
  }

  if (!resetLabel) {
    return { resetLabel: '' };
  }

  // First check if the text itself contains a full ISO timestamp with explicit timezone
  const inlineIsoMatch =
    /(\d{4}-\d{2}-\d{2}[Tt ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|z|[+-]\d{2}:?\d{2}))/.exec(
      resetLabel,
    );
  if (inlineIsoMatch && inlineIsoMatch[1]) {
    const parsedInlineIso = parseExplicitDateTimeAttr(inlineIsoMatch[1]);
    if (parsedInlineIso !== null) {
      return { resetAt: parsedInlineIso, resetLabel };
    }
  }

  const offsetMinutes = extractTimezoneOffsetMinutes(resetLabel);
  if (offsetMinutes === null) {
    return { resetLabel };
  }

  // Extract unambiguous absolute date (year + month + day)
  let year: number | null = null;
  let month: number | null = null;
  let day: number | null = null;

  const ymdMatch = /(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?/.exec(resetLabel);
  if (ymdMatch) {
    year = Number(ymdMatch[1]);
    month = Number(ymdMatch[2]);
    day = Number(ymdMatch[3]);
  } else {
    const mdyRegex = new RegExp(
      `\\b(${ENGLISH_MONTH_PATTERN})\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`,
      'i',
    );
    const mdyMatch = mdyRegex.exec(resetLabel);
    if (mdyMatch && mdyMatch[1]) {
      month = MONTH_NAME_MAP[mdyMatch[1].toLowerCase()] ?? null;
      day = Number(mdyMatch[2]);
      year = Number(mdyMatch[3]);
    } else {
      const dmyRegex = new RegExp(
        `\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${ENGLISH_MONTH_PATTERN}),?\\s+(\\d{4})\\b`,
        'i',
      );
      const dmyMatch = dmyRegex.exec(resetLabel);
      if (dmyMatch && dmyMatch[2]) {
        day = Number(dmyMatch[1]);
        month = MONTH_NAME_MAP[dmyMatch[2].toLowerCase()] ?? null;
        year = Number(dmyMatch[3]);
      }
    }
  }

  if (year === null || month === null || day === null || !isValidCalendarDate(year, month, day)) {
    return { resetLabel };
  }

  // Extract explicit time (avoiding matching timezone offset digits like +08:00)
  const textWithoutTzOffset = resetLabel.replace(/[+-]\d{2}:\d{2}/g, ' ');
  const timeMatch =
    /(?:(上午|下午|AM|PM)\s*)?(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(AM|PM|上午|下午))?/i.exec(
      textWithoutTzOffset,
    );
  if (!timeMatch) {
    return { resetLabel };
  }

  let hour = Number(timeMatch[2]);
  const minute = Number(timeMatch[3]);
  const second = timeMatch[4] ? Number(timeMatch[4]) : 0;
  const meridiem = (timeMatch[1] ?? timeMatch[5] ?? '').toUpperCase();

  if (minute > 59 || second > 59) {
    return { resetLabel };
  }

  if (meridiem === 'PM' || meridiem === '下午') {
    if (hour < 1 || hour > 12) {
      return { resetLabel };
    }
    if (hour !== 12) {
      hour += 12;
    }
  } else if (meridiem === 'AM' || meridiem === '上午') {
    if (hour < 1 || hour > 12) {
      return { resetLabel };
    }
    if (hour === 12) {
      hour = 0;
    }
  } else if (hour > 23) {
    return { resetLabel };
  }

  const utcMs = Date.UTC(year, month - 1, day, hour, minute, second) - offsetMinutes * 60_000;
  if (!Number.isFinite(utcMs)) {
    return { resetLabel };
  }

  return {
    resetAt: new Date(utcMs).toISOString(),
    resetLabel,
  };
}

/**
 * Checks whether the text matches a reset-time label or clause.
 */
export function hasResetKeyword(text: string): boolean {
  const normalized = normalizeWhitespace(text);
  if (!normalized) {
    return false;
  }
  const lower = normalized.toLowerCase();
  return RESET_KEYWORDS.some((kw) => matchesAliasInText(lower, kw.toLowerCase()));
}

/**
 * Strips leading reset prefixes (e.g. "重置时间：", "Resets ") to isolate the clean label.
 */
export function stripResetPrefix(text: string): string {
  const normalized = normalizeWhitespace(text);
  if (/^(?:resets?|refreshes?|renews?)\s+in\b/i.test(normalized)) {
    return normalized;
  }
  return normalized
    .replace(
      /^(?:使用限额重置|用量限额重置|额度重置|重置时间|下次重置|重置于|重置|刷新时间|恢复时间|usage\s+limit\s+resets?|limit\s+resets?|reset\s+time|resets?\s+(?:at|on)|refreshes?\s+(?:at|on)|renews?\s+(?:at|on)|resets?|refreshes?|renews?)\s*[:：]?\s*/i,
      '',
    )
    .trim();
}
