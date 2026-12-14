// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import type { QuotaCardStatusKey, ResolvedLanguage, UsageMetric } from './types';

const ISO_WITH_TZ_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?([Zz]|[+-]\d{2}:\d{2})$/;

const WAN_UNIT = 10_000n;
const YI_UNIT = 100_000_000n;
const K_UNIT = 1_000n;
const M_UNIT = 1_000_000n;
const B_UNIT = 1_000_000_000n;
const PERCENT_PRECISION = 1_000_000n;

type ScaledDecimal = {
  value: bigint;
  scale: number;
};

const SHANGHAI_DATE_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const SHANGHAI_TIMESTAMP_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function getDaysInMonth(year: number, month: number): number {
  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

/**
 * Parses an ISO 8601 timestamp string that includes an explicit timezone (`Z` or `[+-]HH:MM`).
 * Returns `null` if the format, calendar date, or timezone offset is invalid.
 */
export function parseIsoDateWithTimezone(value: string): Date | null {
  const trimmed = value.trim();
  const match = ISO_WITH_TZ_REGEX.exec(trimmed);
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] !== undefined ? Number(match[6]) : 0;
  const tz = match[7];

  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > getDaysInMonth(year, month) ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    return null;
  }

  if (!tz) {
    return null;
  }

  if (tz.toUpperCase() !== 'Z') {
    const [tzHourStr, tzMinStr] = tz.slice(1).split(':');
    const tzHour = Number(tzHourStr);
    const tzMin = Number(tzMinStr);
    if (tzHour > 23 || tzMin > 59) {
      return null;
    }
  }

  const timestamp = Date.parse(trimmed);
  if (Number.isNaN(timestamp)) {
    return null;
  }

  return new Date(timestamp);
}

function getPartMap(
  formatter: Intl.DateTimeFormat,
  date: Date,
): Record<Intl.DateTimeFormatPartTypes, string> {
  const parts = formatter.formatToParts(date);
  const map = {} as Record<Intl.DateTimeFormatPartTypes, string>;
  for (const part of parts) {
    map[part.type] = part.value;
  }
  return map;
}

function parseNonNegativeDecimal(raw: string | undefined): ScaledDecimal | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  const match = /^(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match) {
    return null;
  }
  const intPart = match[1];
  const fracPart = match[2] ?? '';
  return {
    value: BigInt(intPart + fracPart),
    scale: fracPart.length,
  };
}

function alignScales(a: ScaledDecimal, b: ScaledDecimal): [bigint, bigint] {
  const maxScale = Math.max(a.scale, b.scale);
  return [
    a.value * 10n ** BigInt(maxScale - a.scale),
    b.value * 10n ** BigInt(maxScale - b.scale),
  ];
}

function computePercentScaled(numerator: bigint, denominator: bigint): number {
  if (numerator <= 0n) {
    return 0;
  }
  if (numerator >= denominator) {
    return 100;
  }
  const scaled = (numerator * 100n * PERCENT_PRECISION + denominator / 2n) / denominator;
  const percent = Number(scaled) / Number(PERCENT_PRECISION);
  return Math.min(100, Math.max(0, percent));
}

function formatScaledUnit(scaled: bigint, unitLabel: string): string {
  const whole = scaled / 100n;
  const fraction = String(scaled % 100n)
    .padStart(2, '0')
    .replace(/0+$/, '');
  const wholeFormatted = formatBigIntWithCommas(whole);
  return fraction ? `${wholeFormatted}.${fraction} ${unitLabel}` : `${wholeFormatted} ${unitLabel}`;
}

/**
 * Parses non-negative token counts from decimal integer strings, safe integers, or bigints.
 */
export function parseTokenCount(value: unknown): bigint | null {
  if (typeof value === 'bigint') {
    return value >= 0n ? value : null;
  }
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value >= 0 ? BigInt(value) : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^\d+$/.test(trimmed)) {
      return BigInt(trimmed);
    }
    return null;
  }
  return null;
}

/**
 * Formats an arbitrarily large bigint with thousand-separator commas without converting to Number.
 */
export function formatBigIntWithCommas(count: bigint): string {
  const sign = count < 0n ? '-' : '';
  const digits = (count < 0n ? -count : count).toString();
  return sign + digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * Compacts token counts using exact BigInt half-up rounding, localized per language:
 * - CJK (`zh-CN`/`zh-TW`/`ja`/`ko`): `< 10,000` raw, `10,000..99,999,999` in 万/萬/万/만, `>= 100,000,000` in 亿/億/億/억.
 * - English (`en`): `< 1,000` raw, `K` / `M` / `B`.
 */
export function compactTokenCount(count: bigint, lang: ResolvedLanguage = 'zh-CN'): string {
  if (lang === 'en') {
    if (count < K_UNIT) {
      return formatBigIntWithCommas(count);
    }
    if (count >= B_UNIT) {
      const scaledB = (count * 100n + B_UNIT / 2n) / B_UNIT;
      return formatScaledUnit(scaledB, 'B');
    }
    if (count >= M_UNIT) {
      const scaledM = (count * 100n + M_UNIT / 2n) / M_UNIT;
      if (scaledM >= 100_000n) {
        const scaledB = (count * 100n + B_UNIT / 2n) / B_UNIT;
        return formatScaledUnit(scaledB, 'B');
      }
      return formatScaledUnit(scaledM, 'M');
    }
    const scaledK = (count * 100n + K_UNIT / 2n) / K_UNIT;
    if (scaledK >= 100_000n) {
      const scaledM = (count * 100n + M_UNIT / 2n) / M_UNIT;
      return formatScaledUnit(scaledM, 'M');
    }
    return formatScaledUnit(scaledK, 'K');
  }

  const wanLabel = lang === 'zh-TW' ? '萬' : lang === 'ko' ? '만' : '万';
  const yiLabel = lang === 'zh-TW' || lang === 'ja' ? '億' : lang === 'ko' ? '억' : '亿';

  if (count < WAN_UNIT) {
    return formatBigIntWithCommas(count);
  }
  if (count >= YI_UNIT) {
    const scaledYi = (count * 100n + YI_UNIT / 2n) / YI_UNIT;
    return formatScaledUnit(scaledYi, yiLabel);
  }
  const scaledWan = (count * 100n + WAN_UNIT / 2n) / WAN_UNIT;
  if (scaledWan >= 1_000_000n) {
    const scaledYi = (count * 100n + YI_UNIT / 2n) / YI_UNIT;
    return formatScaledUnit(scaledYi, yiLabel);
  }
  return formatScaledUnit(scaledWan, wanLabel);
}

/**
 * Formats an integer or decimal string with thousand-separator commas on the integer part
 * while preserving exact fractional precision.
 */
export function formatDecimalString(value: string): string {
  const trimmed = value.trim();
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match) {
    return value;
  }
  const sign = match[1] ?? '';
  const intPart = match[2];
  const fracPart = match[3];
  if (intPart === undefined) {
    return value;
  }
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return fracPart !== undefined ? `${sign}${formattedInt}.${fracPart}` : `${sign}${formattedInt}`;
}

/**
 * Calculates remaining percentage in `[0, 100]`, or returns `null` when it cannot be derived.
 */
export function calculateRemainingPercent(metric: UsageMetric): number | null {
  if (metric.unit === 'percent') {
    const remaining = parseNonNegativeDecimal(metric.remaining);
    if (remaining !== null) {
      const numeric = Number(metric.remaining!.trim());
      if (Number.isNaN(numeric)) {
        return 100;
      }
      return Math.min(100, Math.max(0, numeric));
    }
    const used = parseNonNegativeDecimal(metric.used);
    const limit = parseNonNegativeDecimal(metric.limit);
    if (used !== null && limit !== null && limit.value > 0n) {
      const [usedVal, limitVal] = alignScales(used, limit);
      return computePercentScaled(limitVal - usedVal, limitVal);
    }
    return null;
  }

  const remaining = parseNonNegativeDecimal(metric.remaining);
  const limit = parseNonNegativeDecimal(metric.limit);
  if (remaining !== null && limit !== null && limit.value > 0n) {
    const [remVal, limitVal] = alignScales(remaining, limit);
    return computePercentScaled(remVal, limitVal);
  }

  const used = parseNonNegativeDecimal(metric.used);
  if (used !== null && limit !== null && limit.value > 0n) {
    const [usedVal, limitVal] = alignScales(used, limit);
    return computePercentScaled(limitVal - usedVal, limitVal);
  }

  return null;
}

const QUOTA_STATUS_LABELS: Record<
  ResolvedLanguage,
  {
    empty: string;
    healthy: string;
    low: string;
    critical: string;
    read: string;
    missing: string;
  }
> = {
  'zh-CN': {
    empty: '已用尽',
    healthy: '充足',
    low: '额度下降',
    critical: '即将用尽',
    read: '已读取',
    missing: '暂无数据',
  },
  'zh-TW': {
    empty: '已用盡',
    healthy: '充足',
    low: '額度下降',
    critical: '即將用盡',
    read: '已讀取',
    missing: '暫無資料',
  },
  en: {
    empty: 'Depleted',
    healthy: 'Plenty',
    low: 'Getting low',
    critical: 'Almost out',
    read: 'Synced',
    missing: 'No data',
  },
  ja: {
    empty: '上限到達',
    healthy: '余裕あり',
    low: '残量低下',
    critical: '残りわずか',
    read: '取得済み',
    missing: 'データなし',
  },
  ko: {
    empty: '소진됨',
    healthy: '충분함',
    low: '한도 감소',
    critical: '거의 소진',
    read: '동기화됨',
    missing: '데이터 없음',
  },
};

/**
 * Resolves the quota card status key and localized display label.
 */
export function getQuotaStatus(
  percent: number | null,
  hasRemainingValue: boolean,
  remainingIsZero: boolean,
  lang: ResolvedLanguage = 'zh-CN',
): { key: QuotaCardStatusKey; label: string } {
  const labels = QUOTA_STATUS_LABELS[lang];
  if (remainingIsZero) {
    return { key: 'empty', label: labels.empty };
  }
  if (percent !== null && Number.isFinite(percent)) {
    if (percent <= 0) {
      return { key: 'empty', label: labels.empty };
    }
    if (percent >= 60) {
      return { key: 'healthy', label: labels.healthy };
    }
    if (percent >= 25) {
      return { key: 'low', label: labels.low };
    }
    return { key: 'critical', label: labels.critical };
  }
  if (hasRemainingValue) {
    return { key: 'missing', label: labels.read };
  }
  return { key: 'missing', label: labels.missing };
}

const NOT_PROVIDED_BY_LANG: Record<ResolvedLanguage, string> = {
  'zh-CN': '未提供',
  'zh-TW': '未提供',
  en: 'Not provided',
  ja: '未提供',
  ko: '미제공',
};

const EN_SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const EN_MONTH_TO_NUM: Record<string, number> = {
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

const BARE_RESET_PLACEHOLDER_REGEX =
  /^(?:使用限额重置|用量限额重置|额度重置|重置时间|下次重置|重置于|重置|刷新时间|恢复时间|未提供|暂无|暂无数据|usage\s+limit\s+resets?|limit\s+resets?|reset\s+time|resets?(?:\s+(?:at|on))?|not\s+provided|n\/a|none|—|-)\s*[:：]?$/i;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatMonthDayTimeForLang(
  lang: ResolvedLanguage,
  month: number,
  day: number,
  hour?: number,
  minute?: number,
  year?: number,
): string {
  const timePart =
    hour !== undefined && minute !== undefined ? `${pad2(hour)}:${pad2(minute)}` : '';
  if (lang === 'en') {
    const mon = EN_SHORT_MONTHS[month - 1] ?? String(month);
    if (year !== undefined) {
      const ymd = `${year}-${pad2(month)}-${pad2(day)}`;
      return timePart ? `${ymd} ${timePart}` : ymd;
    }
    return timePart ? `${mon} ${day}, ${timePart}` : `${mon} ${day}`;
  }
  if (lang === 'ko') {
    const dateStr =
      year !== undefined ? `${year}년 ${month}월 ${day}일` : `${month}월 ${day}일`;
    return timePart ? `${dateStr} ${timePart}` : dateStr;
  }
  if (lang === 'ja') {
    const dateStr =
      year !== undefined ? `${year}年${month}月${day}日` : `${month}月${day}日`;
    return timePart ? `${dateStr} ${timePart}` : dateStr;
  }
  const dateStr =
    year !== undefined ? `${year}年${month}月${day}日` : `${month}月${day}日`;
  return timePart ? `${dateStr} ${timePart}` : dateStr;
}

/**
 * Localizes scraped reset time labels (such as `"12月11日3:25"`, `"Dec 11, 3:25 AM"`,
 * or bare Chinese/English headers like `"使用限额重置"`) into the active UI language.
 */
export function localizeResetLabel(
  raw: string | undefined,
  lang: ResolvedLanguage = 'zh-CN',
): string {
  if (!raw) {
    return NOT_PROVIDED_BY_LANG[lang];
  }
  const trimmed = raw.trim();
  if (!trimmed || BARE_RESET_PLACEHOLDER_REGEX.test(trimmed)) {
    return NOT_PROVIDED_BY_LANG[lang];
  }

  // Strip accidental leading reset prefix if present
  const cleaned = trimmed
    .replace(
      /^(?:使用限额重置|用量限额重置|重置时间|下次重置|重置于|重置|usage\s+limit\s+resets?|reset\s+time|resets?(?:\s+(?:at|on))?)\s*[:：]?\s*/i,
      '',
    )
    .trim();

  if (!cleaned || BARE_RESET_PLACEHOLDER_REGEX.test(cleaned)) {
    return NOT_PROVIDED_BY_LANG[lang];
  }

  // 1. Chinese date/time: "2026年12月10日 15:26" or "12月11日3:25"
  const zhDateMatch =
    /^(?:(\d{4})\s*年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*日(?:\s*(\d{1,2}):(\d{2}))?(?:\s*[（(]?(?:北京时间|UTC\+8)[）)]?)?$/i.exec(
      cleaned,
    );
  if (zhDateMatch && zhDateMatch[2] && zhDateMatch[3]) {
    const year = zhDateMatch[1] ? Number(zhDateMatch[1]) : undefined;
    const month = Number(zhDateMatch[2]);
    const day = Number(zhDateMatch[3]);
    const hour = zhDateMatch[4] !== undefined ? Number(zhDateMatch[4]) : undefined;
    const minute = zhDateMatch[5] !== undefined ? Number(zhDateMatch[5]) : undefined;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return formatMonthDayTimeForLang(lang, month, day, hour, minute, year);
    }
  }

  // 2. English month-day (+ optional year & time): "Dec 11, 3:25 AM" / "Dec 11 15:25"
  const enDateMatch =
    /^([A-Za-z]{3,9})\s+(\d{1,2})(?:,?\s*(\d{4}))?(?:[,\s]+(?:at\s+)?(\d{1,2}):(\d{2})(?:\s*(AM|PM))?)?$/i.exec(
      cleaned,
    );
  if (enDateMatch && enDateMatch[1] && enDateMatch[2]) {
    const month = EN_MONTH_TO_NUM[enDateMatch[1].toLowerCase()];
    const day = Number(enDateMatch[2]);
    const year = enDateMatch[3] ? Number(enDateMatch[3]) : undefined;
    let hour = enDateMatch[4] !== undefined ? Number(enDateMatch[4]) : undefined;
    const minute = enDateMatch[5] !== undefined ? Number(enDateMatch[5]) : undefined;
    const ampm = enDateMatch[6]?.toUpperCase();
    if (hour !== undefined && ampm) {
      if (ampm === 'PM' && hour < 12) hour += 12;
      if (ampm === 'AM' && hour === 12) hour = 0;
    }
    if (month && day >= 1 && day <= 31) {
      return formatMonthDayTimeForLang(lang, month, day, hour, minute, year);
    }
  }

  // 3. Bare 24h time like "7:25" or "22:25" — already universal across all languages
  return cleaned;
}

/**
 * Formats a decimal string compactly up to `maxDecimals` fractional digits (half-up rounded,
 * trailing zeros stripped), e.g. `"24.8746485000"` -> `"24.87"`.
 */
export function formatCompactDecimal(value: string, maxDecimals = 2): string {
  const trimmed = value.trim();
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match || match[2] === undefined) {
    return value;
  }
  const sign = match[1] ?? '';
  const intPart = match[2];
  const fracPart = match[3] ?? '';
  if (maxDecimals <= 0 || fracPart.length === 0) {
    const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return `${sign}${formattedInt}`;
  }
  const factor = 10n ** BigInt(maxDecimals);
  const scale = BigInt(fracPart.length);
  const rawBig = BigInt(intPart + fracPart);
  let scaled: bigint;
  if (fracPart.length <= maxDecimals) {
    scaled = rawBig * 10n ** BigInt(maxDecimals - fracPart.length);
  } else {
    const divisor = 10n ** (scale - BigInt(maxDecimals));
    scaled = (rawBig + divisor / 2n) / divisor;
  }
  const whole = scaled / factor;
  const frac = String(scaled % factor)
    .padStart(maxDecimals, '0')
    .replace(/0+$/, '');
  const formattedWhole = formatBigIntWithCommas(whole);
  return frac ? `${sign}${formattedWhole}.${frac}` : `${sign}${formattedWhole}`;
}

/**
 * Formats a metric's reset time in Beijing time (`Asia/Shanghai`) when `resetAt` has an explicit
 * timezone, or falls back to `resetLabel` / localized "Not provided".
 */
export function formatResetTime(
  metric: UsageMetric,
  lang: ResolvedLanguage = 'zh-CN',
): {
  display: string;
  datetime?: string;
  isBeijingTime: boolean;
} {
  if (typeof metric.resetAt === 'string') {
    const date = parseIsoDateWithTimezone(metric.resetAt);
    if (date !== null) {
      const parts = getPartMap(SHANGHAI_DATE_FORMATTER, date);
      let display: string;
      if (lang === 'zh-CN') {
        display = `${parts.year} 年 ${parts.month} 月 ${parts.day} 日 ${parts.hour}:${parts.minute}（北京时间）`;
      } else if (lang === 'zh-TW') {
        display = `${parts.year} 年 ${parts.month} 月 ${parts.day} 日 ${parts.hour}:${parts.minute}（UTC+8）`;
      } else if (lang === 'ja') {
        display = `${parts.year}年${parts.month}月${parts.day}日 ${parts.hour}:${parts.minute} (UTC+8)`;
      } else if (lang === 'ko') {
        display = `${parts.year}년 ${parts.month}월 ${parts.day}일 ${parts.hour}:${parts.minute} (UTC+8)`;
      } else {
        display = `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')} ${parts.hour}:${parts.minute} (UTC+8)`;
      }
      return {
        display,
        datetime: metric.resetAt.trim(),
        isBeijingTime: true,
      };
    }
  }

  if (typeof metric.resetLabel === 'string') {
    const trimmed = metric.resetLabel.trim();
    if (trimmed !== '') {
      return { display: localizeResetLabel(trimmed, lang), isBeijingTime: false };
    }
  }

  return { display: NOT_PROVIDED_BY_LANG[lang], isBeijingTime: false };
}

/**
 * Formats an ISO timestamp in Beijing time (`Asia/Shanghai`) localized per language.
 */
export function formatCapturedAt(iso: string, lang: ResolvedLanguage = 'zh-CN'): string {
  const date = parseIsoDateWithTimezone(iso);
  if (date === null) {
    return iso;
  }
  const parts = getPartMap(SHANGHAI_TIMESTAMP_FORMATTER, date);
  const base = `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
  if (lang === 'zh-CN') return `${base}（北京时间）`;
  if (lang === 'zh-TW') return `${base}（UTC+8）`;
  return `${base} (UTC+8)`;
}
