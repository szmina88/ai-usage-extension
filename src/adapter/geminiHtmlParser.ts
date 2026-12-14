// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import { parseResetTime } from './localeAliases';
import type {
  GeminiUsageData,
  GeminiUsagePeriod,
  GoogleOneActivityItem,
  GoogleOneActivityState,
  GoogleOneAiCreditsData,
} from '../shared/geminiTypes';

function fnv1a64Hex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x050c5d1f;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + ((i + 1) & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function decodeHtmlEntities(raw: string): string {
  return raw
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\\u003d/gi, '=')
    .replace(/\\u0026/gi, '&')
    .replace(/\\u003c/gi, '<')
    .replace(/\\u003e/gi, '>')
    .replace(/\\"/g, '"');
}

function stripTagsToText(html: string): string {
  const withoutScripts = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ');
  return decodeHtmlEntities(withoutScripts.replace(/<[^>]+>/g, '\n'))
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

function extractWizEmailAndHash(html: string): { email?: string; accountHash?: string } {
  // 1. Standard Google Wiz global email property: "oPEP7c":"user@example.com"
  const wizEmailMatch = /"oPEP7c"\s*:\s*"([^"\\]+@[^"\\]+)"/.exec(html);
  const rawEmail = wizEmailMatch?.[1]?.trim();
  if (rawEmail && rawEmail.includes('@') && rawEmail.length <= 200) {
    return {
      email: rawEmail,
      accountHash: fnv1a64Hex(rawEmail.toLowerCase()),
    };
  }
  // 2. Fallback Google Account aria-label in SSR banner
  const ariaEmailMatch =
    /aria-label="[^"]*?([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})[^"]*"/i.exec(html);
  const ariaEmail = ariaEmailMatch?.[1]?.trim();
  if (ariaEmail && ariaEmail.includes('@')) {
    return {
      email: ariaEmail,
      accountHash: fnv1a64Hex(ariaEmail.toLowerCase()),
    };
  }
  return {};
}

function extractAfInitDataBlocks(html: string): unknown[] {
  const blocks: unknown[] = [];
  const regex =
    /AF_initDataCallback\(\s*\{[\s\S]*?data\s*:\s*(\[[\s\S]*?\])\s*(?:,\s*sideChannel|\})/g;
  let match: RegExpExecArray | null;
  let count = 0;
  while ((match = regex.exec(html)) !== null && count < 40) {
    count += 1;
    const jsonStr = match[1];
    if (!jsonStr) continue;
    try {
      blocks.push(JSON.parse(jsonStr));
    } catch {
      // Ignore non-JSON JS literals
    }
  }
  return blocks;
}

function clampPercent(n: number): number {
  return Math.min(100, Math.max(0, Number(n.toFixed(4))));
}

function buildPeriod(
  periodId: 'five_hour' | 'weekly',
  usedPercent: number,
  resetTimeText?: string,
  explicitResetAt?: string | null,
): GeminiUsagePeriod {
  const used = clampPercent(usedPercent);
  const remaining = clampPercent(100 - used);
  const cleanedReset = resetTimeText?.trim() || undefined;
  const resetAt =
    explicitResetAt !== undefined
      ? explicitResetAt
      : cleanedReset
        ? (parseResetTime(cleanedReset).resetAt ?? null)
        : null;
  return {
    periodId,
    windowSeconds: periodId === 'five_hour' ? 18000 : 604800,
    usedPercent: used,
    remainingPercent: remaining,
    ...(cleanedReset ? { resetTimeText: cleanedReset } : {}),
    resetAt,
  };
}

function parsePeriodsFromText(text: string): GeminiUsagePeriod[] {
  const periods: GeminiUsagePeriod[] = [];
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const findPeriodNear = (
    periodId: 'five_hour' | 'weekly',
    labelRegex: RegExp,
  ): GeminiUsagePeriod | null => {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line || !labelRegex.test(line)) continue;
      const chunk = lines.slice(i, Math.min(lines.length, i + 7)).join('\n');
      const usedMatch =
        /(?:已使用|已用)\s*(\d+(?:\.\d+)?)\s*%|(\d+(?:\.\d+)?)\s*%\s*(?:已使用|已用|used)/i.exec(
          chunk,
        );
      if (!usedMatch) continue;
      const numStr = usedMatch[1] ?? usedMatch[2];
      if (!numStr) continue;
      const used = Number(numStr);
      if (!Number.isFinite(used) || used < 0 || used > 100) continue;

      const resetMatch =
        /(?:重置时间|下次重置|重置于|Resets?(?:\s+at|\s+on)?)\s*[:：]?\s*([^\n]{1,40})/i.exec(
          chunk,
        );
      return buildPeriod(periodId, used, resetMatch?.[1]);
    }
    return null;
  };

  const fiveHour = findPeriodNear('five_hour', /(?:当前用量|Current\s+usage|5\s*小时|5[- ]?hour)/i);
  if (fiveHour) periods.push(fiveHour);

  const weekly = findPeriodNear('weekly', /(?:每周限额|每周用量|Weekly\s+(?:limit|usage))/i);
  if (weekly) periods.push(weekly);

  return periods;
}

/**
 * Strips Google's XSSI protection prefix (`)]}'\n`) before JSON parsing.
 */
export function stripGoogleXssiPrefix(rawText: string): string {
  return rawText.replace(/^\)\]\}'\s*\n?/, '').trim();
}

function formatResetTimestampShort(iso: string, periodId: 'five_hour' | 'weekly'): string {
  try {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    const parts = new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai',
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(date);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
    const hm = `${get('hour')}:${get('minute')}`;
    if (periodId === 'five_hour') {
      return hm;
    }
    return `${get('month')}月${get('day')}日 ${hm}`;
  } catch {
    return iso;
  }
}

function parseTimestampValue(raw: unknown): { resetAt: string | null; resetTimeText?: string } {
  if (typeof raw === 'string' && raw.trim() !== '') {
    const trimmed = raw.trim();
    const parsed = parseResetTime(trimmed, trimmed);
    if (parsed.resetAt) {
      return { resetAt: parsed.resetAt, resetTimeText: trimmed };
    }
    return { resetAt: null, resetTimeText: trimmed };
  }
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 1_000_000_000) {
    const ms = raw > 1e12 ? raw : raw * 1000;
    const date = new Date(ms);
    if (!Number.isNaN(date.getTime())) {
      return { resetAt: date.toISOString() };
    }
  }
  if (isRecord(raw) && typeof raw['seconds'] === 'number' && Number.isFinite(raw['seconds'])) {
    const date = new Date(raw['seconds'] * 1000);
    if (!Number.isNaN(date.getTime())) {
      return { resetAt: date.toISOString() };
    }
  }
  if (isRecord(raw) && typeof raw['seconds'] === 'string' && /^\d+$/.test(raw['seconds'])) {
    const date = new Date(Number(raw['seconds']) * 1000);
    if (!Number.isNaN(date.getTime())) {
      return { resetAt: date.toISOString() };
    }
  }
  return { resetAt: null };
}

function detectPeriodIdFromObject(obj: Record<string, unknown>, contextKey: string): 'five_hour' | 'weekly' | null {
  const hint = [
    contextKey,
    typeof obj['id'] === 'string' ? obj['id'] : '',
    typeof obj['periodId'] === 'string' ? obj['periodId'] : '',
    typeof obj['periodType'] === 'string' ? obj['periodType'] : '',
    typeof obj['period'] === 'string' ? obj['period'] : '',
    typeof obj['windowType'] === 'string' ? obj['windowType'] : '',
    typeof obj['window'] === 'string' ? obj['window'] : '',
    typeof obj['limitType'] === 'string' ? obj['limitType'] : '',
    typeof obj['quotaType'] === 'string' ? obj['quotaType'] : '',
    typeof obj['cadence'] === 'string' ? obj['cadence'] : '',
    typeof obj['interval'] === 'string' ? obj['interval'] : '',
    typeof obj['type'] === 'string' ? obj['type'] : '',
    typeof obj['label'] === 'string' ? obj['label'] : '',
    typeof obj['title'] === 'string' ? obj['title'] : '',
    typeof obj['name'] === 'string' ? obj['name'] : '',
  ]
    .join(' ')
    .toLowerCase();

  const windowSec =
    typeof obj['windowSeconds'] === 'number'
      ? obj['windowSeconds']
      : typeof obj['limitWindowSeconds'] === 'number'
        ? obj['limitWindowSeconds']
        : typeof obj['durationSeconds'] === 'number'
          ? obj['durationSeconds']
          : typeof obj['windowDurationSeconds'] === 'number'
            ? obj['windowDurationSeconds']
            : null;

  if (
    windowSec === 18000 ||
    /(?:five_?hour|5_?hour|5h|current|short_?window|rolling|当前用量)/i.test(hint)
  ) {
    return 'five_hour';
  }
  if (windowSec === 604800 || /(?:weekly|week|7_?day|7d|每周)/i.test(hint)) {
    return 'weekly';
  }
  return null;
}

function parseNumericPercent(raw: unknown, treatUnitAsRatio: boolean): number | null {
  let num: number | null = null;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    num = raw;
  } else if (typeof raw === 'string') {
    const cleaned = raw.trim().replace(/%$/, '').trim();
    if (/^\d+(?:\.\d+)?$/.test(cleaned)) {
      const parsed = Number(cleaned);
      if (Number.isFinite(parsed)) {
        num = parsed;
      }
    }
  }
  if (num === null || num < 0) return null;
  if (treatUnitAsRatio && num > 0 && num <= 1) {
    return num * 100;
  }
  return num <= 100 ? num : null;
}

/**
 * Dynamically parses `GET /_/BardChatUi/graphql/schemas/GEMINI_WEB_GRAPHQL/executeQuery`
 * response JSON (XSSI-stripped) for usage limits (`five_hour` & `weekly`).
 */
export function parseGeminiExecuteQueryResponse(
  rawTextOrJson: string | unknown,
  options?: { sourceUrl?: string; now?: () => string; accountHash?: string },
): GeminiUsageData | null {
  const sourceUrl = options?.sourceUrl ?? 'https://gemini.google.com/usage';
  const observedAt = options?.now ? options.now() : new Date().toISOString();

  let json: unknown = rawTextOrJson;
  if (typeof rawTextOrJson === 'string') {
    const cleaned = stripGoogleXssiPrefix(rawTextOrJson);
    if (!cleaned) return null;
    try {
      json = JSON.parse(cleaned);
    } catch {
      return null;
    }
  }

  const periodsById = new Map<'five_hour' | 'weekly', GeminiUsagePeriod>();
  let planBadge: string | undefined;
  let freshnessText: string | undefined;

  const visited = new Set<unknown>();
  const visit = (node: unknown, keyHint: string, depth: number): void => {
    if (depth > 14 || node === null || node === undefined || typeof node !== 'object') {
      return;
    }
    if (visited.has(node)) return;
    visited.add(node);

    if (Array.isArray(node)) {
      for (const item of node) {
        visit(item, keyHint, depth + 1);
      }
      return;
    }

    const obj = node as Record<string, unknown>;

    // Detect plan badge if present
    for (const pk of ['planBadge', 'tierBadge', 'planTier', 'subscriptionTier', 'tier']) {
      const pv = obj[pk];
      if (typeof pv === 'string' && !planBadge) {
        if (/ultra/i.test(pv)) planBadge = 'ULTRA';
        else if (/pro/i.test(pv)) planBadge = 'PRO';
        else if (/advanced/i.test(pv)) planBadge = 'ADVANCED';
      }
    }

    // Detect freshness text if present
    for (const fk of ['freshnessText', 'updatedText', 'lastUpdatedText']) {
      const fv = obj[fk];
      if (typeof fv === 'string' && fv.trim() && !freshnessText) {
        freshnessText = fv.trim();
      }
    }

    // Detect period usage object
    const periodId = detectPeriodIdFromObject(obj, keyHint);
    if (periodId && !periodsById.has(periodId)) {
      const usedCandidate =
        obj['usedPercent'] ??
        obj['used_percent'] ??
        obj['usedPercentage'] ??
        obj['used_percentage'] ??
        obj['percentUsed'] ??
        obj['percentageUsed'] ??
        obj['utilizationPercent'] ??
        obj['usagePercentage'] ??
        obj['usagePercent'] ??
        obj['percentage'] ??
        obj['percent'];
      const ratioCandidate =
        obj['usedFraction'] ??
        obj['usedRatio'] ??
        obj['usageRatio'] ??
        obj['utilizationRatio'] ??
        obj['utilization'] ??
        obj['ratio'] ??
        obj['progress'];
      const remCandidate =
        obj['remainingPercent'] ??
        obj['remaining_percent'] ??
        obj['remainingPercentage'] ??
        obj['remaining_percentage'] ??
        obj['percentRemaining'];

      let usedPercent = parseNumericPercent(usedCandidate, /ratio|fraction/i.test(keyHint));
      if (usedPercent === null) {
        const parsedRem = parseNumericPercent(remCandidate, false);
        if (parsedRem !== null) {
          usedPercent = 100 - parsedRem;
        }
      }
      if (usedPercent === null) {
        usedPercent = parseNumericPercent(ratioCandidate, true);
      }

      if (usedPercent !== null && usedPercent >= 0 && usedPercent <= 100) {
        const resetRaw =
          obj['resetTime'] ??
          obj['resetAt'] ??
          obj['reset_at'] ??
          obj['resetsAt'] ??
          obj['nextResetTime'] ??
          obj['nextResetAt'] ??
          obj['resetTimestamp'] ??
          obj['resetTimeSeconds'] ??
          obj['resetEpochSeconds'] ??
          obj['resetDate'] ??
          obj['refreshTime'] ??
          obj['refreshAt'] ??
          obj['windowEndTime'] ??
          obj['endTime'] ??
          obj['resetTimeText'];
        const tsInfo = parseTimestampValue(resetRaw);
        const resetText =
          tsInfo.resetTimeText ??
          (tsInfo.resetAt ? formatResetTimestampShort(tsInfo.resetAt, periodId) : undefined);
        periodsById.set(periodId, buildPeriod(periodId, usedPercent, resetText, tsInfo.resetAt));
      }
    }

    for (const [k, v] of Object.entries(obj)) {
      visit(v, k, depth + 1);
    }
  };

  visit(json, '', 0);

  if (periodsById.size === 0) {
    return null;
  }

  return {
    sourceUrl,
    status: 'available',
    observedAt,
    ...(planBadge ? { planBadge } : {}),
    ...(freshnessText ? { freshnessText } : {}),
    periods: Array.from(periodsById.values()),
    ...(options?.accountHash ? { accountHash: options.accountHash } : {}),
  };
}

/**
 * Parses Google One `POST /_/SubscriptionsManagementUi/data/batchexecute?rpcids=DrWK4`
 * response payload (`[[[balanceOrNull, personal[], family[]]]]`).
 */
export function parseGoogleOneDrWK4Response(
  rawText: string,
  options?: { sourceUrl?: string; now?: () => string; accountHash?: string },
): GoogleOneAiCreditsData | null {
  const sourceUrl = options?.sourceUrl ?? 'https://one.google.com/ai/activity';
  const observedAt = options?.now ? options.now() : new Date().toISOString();

  const cleaned = stripGoogleXssiPrefix(rawText);
  if (!cleaned) return null;

  // batchexecute rt=c responses contain chunk-length lines + JSON array lines
  const lines = cleaned.split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('[')) continue;
    try {
      const outer = JSON.parse(trimmed) as unknown;
      if (!Array.isArray(outer)) continue;
      for (const frame of outer) {
        if (
          Array.isArray(frame) &&
          frame[0] === 'wrb.fr' &&
          frame[1] === 'DrWK4' &&
          typeof frame[2] === 'string'
        ) {
          const inner = JSON.parse(frame[2]) as unknown;
          if (!Array.isArray(inner) || !Array.isArray(inner[0]) || !Array.isArray(inner[0][0])) {
            continue;
          }
          const tuple = inner[0][0] as unknown[];
          const rawBalance = tuple[0];
          const rawPersonal = tuple[1];
          const rawFamily = tuple[2];

          // Live verified: `null` in tuple[0] represents 0 AI credits balance
          let balance = 0;
          if (typeof rawBalance === 'number' && Number.isFinite(rawBalance) && rawBalance >= 0) {
            balance = rawBalance;
          } else if (typeof rawBalance === 'string' && /^\d+(?:\.\d+)?$/.test(rawBalance.trim())) {
            balance = Number(rawBalance.trim());
          }

          const personalActivityState: GoogleOneActivityState = Array.isArray(rawPersonal)
            ? rawPersonal.length === 0
              ? 'empty'
              : 'has-activity'
            : 'missing';
          const familyActivityState: GoogleOneActivityState = Array.isArray(rawFamily)
            ? rawFamily.length === 0
              ? 'empty'
              : 'has-activity'
            : 'missing';

          return {
            sourceUrl,
            status: 'available',
            observedAt,
            balance,
            personalActivityState,
            familyActivityState,
            ...(options?.accountHash ? { accountHash: options.accountHash } : {}),
          };
        }
      }
    } catch {
      // Ignore non-JSON chunk length lines
    }
  }

  return null;
}

/**
 * Pure Service-Worker-safe parser for HTML fetched from `https://gemini.google.com/usage`.
 */
export function parseGeminiUsageFromHtml(
  html: string,
  options?: { sourceUrl?: string; now?: () => string },
): GeminiUsageData {
  const sourceUrl = options?.sourceUrl ?? 'https://gemini.google.com/usage';
  const observedAt = options?.now ? options.now() : new Date().toISOString();
  const { accountHash } = extractWizEmailAndHash(html);

  if (
    /accounts\.google\.com\/ServiceLogin|accounts\.google\.com\/v3\/signin/i.test(html) &&
    !accountHash
  ) {
    return { sourceUrl, status: 'signed-out', observedAt, periods: [] };
  }

  const text = stripTagsToText(html);
  const periods = parsePeriodsFromText(text);

  let planBadge: string | undefined;
  if (/\bGoogle\s+AI\s+Ultra\b|\bULTRA\b/.test(text)) planBadge = 'ULTRA';
  else if (/\bGoogle\s+AI\s+Pro\b|\bPRO\b/.test(text)) planBadge = 'PRO';
  else if (/\bGoogle\s+AI\s+Advanced\b|\bADVANCED\b/.test(text)) planBadge = 'ADVANCED';

  const freshnessMatch = /(刚刚更新|Updated\s+just\s+now|\d+\s*分钟前更新)/i.exec(text);
  const freshnessText = freshnessMatch?.[1];

  if (periods.length > 0) {
    return {
      sourceUrl,
      status: 'available',
      observedAt,
      ...(planBadge ? { planBadge } : {}),
      ...(freshnessText ? { freshnessText } : {}),
      periods,
      ...(accountHash ? { accountHash } : {}),
    };
  }

  return {
    sourceUrl,
    status: 'waiting',
    observedAt,
    ...(planBadge ? { planBadge } : {}),
    ...(freshnessText ? { freshnessText } : {}),
    periods: [],
    ...(accountHash ? { accountHash } : {}),
  };
}

function searchAfBlocksForCreditsBalance(blocks: unknown[]): number | undefined {
  for (const block of blocks) {
    // Also inspect DrWK4-shaped nested tuple `[[[null, [], []]], ...]` in AF_initDataCallback
    if (
      Array.isArray(block) &&
      Array.isArray(block[0]) &&
      Array.isArray(block[0][0]) &&
      Array.isArray(block[0][0][1]) &&
      Array.isArray(block[0][0][2])
    ) {
      const bal = block[0][0][0];
      if (bal === null) return 0;
      if (typeof bal === 'number' && Number.isFinite(bal) && bal >= 0) return bal;
    }

    let serialized = '';
    try {
      serialized = JSON.stringify(block);
    } catch {
      continue;
    }
    if (!/ai_?credit|AI\s*点数|AI\s*credit|veo|whisk|flow/i.test(serialized)) {
      continue;
    }
    const explicitKey = /"(?:balance|remaining_credits|available_credits)"\s*:\s*(\d+(?:\.\d+)?)/i.exec(
      serialized,
    );
    if (explicitKey?.[1] !== undefined) {
      const n = Number(explicitKey[1]);
      if (Number.isFinite(n) && n >= 0) {
        return n;
      }
    }
  }
  return undefined;
}

/**
 * Pure Service-Worker-safe parser for HTML fetched from `https://one.google.com/ai/activity`.
 * Supports the live verified DOM/SSR classes (`.Q8IWmd` "AI 点数" + `.lQRnGc` "0",
 * `.zlN9ue` personal activity, `.Rvv0Je` family activity) and AF_initDataCallback blocks.
 */
export function parseGoogleOneCreditsFromHtml(
  html: string,
  options?: { sourceUrl?: string; now?: () => string },
): GoogleOneAiCreditsData {
  const sourceUrl = options?.sourceUrl ?? 'https://one.google.com/ai/activity';
  const observedAt = options?.now ? options.now() : new Date().toISOString();
  const { accountHash } = extractWizEmailAndHash(html);

  if (
    /accounts\.google\.com\/ServiceLogin|accounts\.google\.com\/v3\/signin/i.test(html) &&
    !accountHash
  ) {
    return {
      sourceUrl,
      status: 'signed-out',
      observedAt,
      personalActivityState: 'missing',
      familyActivityState: 'missing',
    };
  }

  let balance: number | undefined;

  // 1. Live verified Google One balance element class: `<div class="lQRnGc">0</div>`
  const classBalanceMatch =
    /class="[^"]*\blQRnGc\b[^"]*"[^>]*>\s*(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)\s*</i.exec(
      html,
    );
  if (classBalanceMatch?.[1] !== undefined) {
    const parsed = Number(classBalanceMatch[1].replace(/,/g, ''));
    if (Number.isFinite(parsed) && parsed >= 0) {
      balance = parsed;
    }
  }

  const text = stripTagsToText(html);
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  // 2. Live verified heading-adjacent balance text: "AI 点数" / "AI 点数余额" / "AI credits" followed by number
  if (balance === undefined) {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (
        !line ||
        !/^(?:AI\s*点数(?:余额)?|点数余额|剩余点数|AI\s*credits?(?:\s*balance)?|Available\s+AI\s+credits?)$/i.test(
          line,
        ) &&
          !/(?:AI\s*点数余额|点数余额|剩余点数|AI\s*credits?\s*balance|Available\s+AI\s+credits?)/i.test(
            line,
          )
      ) {
        continue;
      }
      const chunk = lines.slice(i, Math.min(lines.length, i + 4)).join(' ');
      const numMatch =
        /(?:AI\s*点数(?:余额)?|点数余额|剩余点数|AI\s*credits?(?:\s*balance)?|Available\s+AI\s+credits?)\s*[:：]?\s*(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)/i.exec(
          chunk,
        );
      if (numMatch?.[1] !== undefined) {
        const parsed = Number(numMatch[1].replace(/,/g, ''));
        if (Number.isFinite(parsed) && parsed >= 0) {
          balance = parsed;
          break;
        }
      }
    }
  }

  // 3. Embedded AF_initDataCallback JSON fallback
  if (balance === undefined) {
    const blocks = extractAfInitDataBlocks(html);
    balance = searchAfBlocksForCreditsBalance(blocks);
  }

  const parseActivitySection = (
    headingRegex: RegExp,
    stopRegex: RegExp,
  ): { state: GoogleOneActivityState; items?: GoogleOneActivityItem[] } => {
    const startIdx = lines.findIndex((l) => headingRegex.test(l));
    if (startIdx === -1) {
      return { state: 'missing' };
    }
    const sectionLines: string[] = [];
    for (let i = startIdx + 1; i < Math.min(lines.length, startIdx + 25); i++) {
      const line = lines[i];
      if (!line) continue;
      if (stopRegex.test(line)) break;
      sectionLines.push(line);
    }
    const joined = sectionLines.join('\n');
    if (/(?:近期无活动|No\s+recent\s+activity)/i.test(joined)) {
      return { state: 'empty' };
    }
    const items: GoogleOneActivityItem[] = [];
    for (const line of sectionLines) {
      const deltaMatch = /([+-]\s*\d{1,3}(?:,\d{3})*(?:\.\d+)?)/.exec(line);
      if (deltaMatch?.[1]) {
        const deltaText = deltaMatch[1].replace(/\s+/g, '');
        const rest = line.replace(deltaMatch[0], '').trim();
        items.push({
          ...(rest ? { product: rest } : {}),
          deltaText,
        });
      }
    }
    if (items.length > 0) {
      return { state: 'has-activity', items };
    }
    return { state: 'missing' };
  };

  const personal = parseActivitySection(
    /(?:您的近期活动|Your\s+recent\s+activity)/i,
    /(?:家人群组成员的近期活动|家庭群组成员的近期活动|Family\s+group\s+members'?s?\s+recent\s+activity)/i,
  );
  const family = parseActivitySection(
    /(?:家人群组成员的近期活动|家庭群组成员的近期活动|Family\s+group\s+members'?s?\s+recent\s+activity)/i,
    /(?:管理家人群组|隐私权政策|服务条款|Privacy\s+Policy|Terms\s+of\s+Service)/i,
  );

  const hasData =
    balance !== undefined || personal.state !== 'missing' || family.state !== 'missing';

  return {
    sourceUrl,
    status: hasData ? 'available' : 'waiting',
    observedAt,
    ...(balance !== undefined ? { balance } : {}),
    personalActivityState: personal.state,
    familyActivityState: family.state,
    ...(personal.items ? { personalActivities: personal.items } : {}),
    ...(family.items ? { familyActivities: family.items } : {}),
    ...(accountHash ? { accountHash } : {}),
  };
}
