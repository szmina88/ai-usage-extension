// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

/**
 * MAIN runs alongside page scripts. Keep the current session in memory and keep
 * it out of messages, logs and storage. Only the selected usage and profile fields
 * should cross the page boundary. Communication with the page is visible to it.
 */
import { pageLifetime } from '../src/shared/pageLifetime';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { matchTelemetryEndpoint } from '../src/adapter/apiEndpoints';
import { hashThreadIdToKey } from '../src/adapter/telemetryParsers';
import type { QueryWindowMeta, TelemetryEndpointId } from '../src/shared/telemetryTypes';

const API_EVENT_SOURCE = 'chatgpt-usage-ext-api';
const API_STATUS_SOURCE = 'chatgpt-usage-ext-api-status';
const PROFILE_EVENT_SOURCE = 'chatgpt-usage-ext-profile';
const INIT_EVENT_SOURCE = 'chatgpt-usage-ext-init';
const INIT_READY_SOURCE = 'chatgpt-usage-ext-init-ready';
const REFRESH_ALL_SOURCE = 'chatgpt-usage-ext-refresh-all';
const HOOK_GUARD_KEY = '__chatgptUsageInitHookInstalled';

const MAX_BUFFER_ENTRIES = 32;
const FALLBACK_SESSION_DELAY_MS = 2_000;
const MANUAL_REFRESH_COOLDOWN_MS = 15_000;
const AUTO_REFRESH_COOLDOWN_MS = 30_000;
const AUTO_REFRESH_DEBOUNCE_MS = 2_000;
const VISIBILITY_STALE_MS = 60_000;
const RATE_LIMIT_BASE_BACKOFF_MS = 5 * 60 * 1000;
const AUTH_BLOCK_COOLDOWN_MS = 60_000;

type RawLimitItem = {
  feature_name?: unknown;
  featureName?: unknown;
  name?: unknown;
  remaining?: unknown;
  used?: unknown;
  limit?: unknown;
  total?: unknown;
  max?: unknown;
  quota?: unknown;
  cap?: unknown;
  reset_after?: unknown;
  resetAfter?: unknown;
  reset_at?: unknown;
  resetAt?: unknown;
  resets_at?: unknown;
};

type BufferedApiEntry = {
  endpoint: TelemetryEndpointId;
  window: QueryWindowMeta;
  payload: unknown;
  capturedAt: string;
};

type BufferedStatusEntry = {
  endpoint: TelemetryEndpointId;
  status: number;
  observedAt: string;
};

type BufferedLimitsPayload = {
  limitsProgress: RawLimitItem[];
  capturedAt: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function pickPrimitive(value: unknown): string | number | boolean | null | undefined {
  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    value === null
  ) {
    return value;
  }
  return undefined;
}

function pickNumberArray(value: unknown): number[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const nums: number[] = [];
  for (const item of value) {
    if (typeof item === 'number' && Number.isFinite(item)) {
      nums.push(item);
    }
  }
  return nums;
}

function pickFields<T extends readonly string[]>(
  source: Record<string, unknown>,
  keys: T,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    const val = pickPrimitive(source[key]);
    if (val !== undefined) {
      out[key] = val;
    }
  }
  return out;
}

/* ============================================================
   Route-specific whitelist projection (runs BEFORE postMessage)
   ============================================================ */

const LIMIT_ITEM_ALLOWED_KEYS = [
  'remaining',
  'used',
  'limit',
  'total',
  'max',
  'quota',
  'cap',
  'reset_after',
  'resetAfter',
  'reset_at',
  'resetAt',
  'resets_at',
] as const;

function sanitizeLimitItem(raw: unknown): RawLimitItem | null {
  if (!isRecord(raw)) {
    return null;
  }
  const feature = raw['feature_name'] ?? raw['featureName'] ?? raw['name'];
  if (typeof feature !== 'string' || feature.trim() === '') {
    return null;
  }
  const sanitized: RawLimitItem = { feature_name: feature };
  for (const key of LIMIT_ITEM_ALLOWED_KEYS) {
    const val = raw[key];
    if (typeof val === 'number' || typeof val === 'string') {
      sanitized[key] = val;
    }
  }
  return sanitized;
}

function projectConversationInit(
  json: unknown,
): { limits_progress: RawLimitItem[]; model_limits: Record<string, unknown>[] } | null {
  if (!isRecord(json)) {
    return null;
  }

  let rawLimits: unknown[] | null = Array.isArray(json['limits_progress'])
    ? (json['limits_progress'] as unknown[])
    : null;
  let rawModelLimits: unknown[] | null = Array.isArray(json['model_limits'])
    ? (json['model_limits'] as unknown[])
    : null;

  if (rawLimits === null || rawModelLimits === null) {
    const visited = new Set<unknown>();
    const queue: Array<{ node: Record<string, unknown>; depth: number }> = [
      { node: json, depth: 0 },
    ];
    while (queue.length > 0 && visited.size < 200) {
      const current = queue.shift();
      if (!current || visited.has(current.node)) {
        continue;
      }
      visited.add(current.node);
      if (rawLimits === null && Array.isArray(current.node['limits_progress'])) {
        rawLimits = current.node['limits_progress'] as unknown[];
      }
      if (rawModelLimits === null && Array.isArray(current.node['model_limits'])) {
        rawModelLimits = current.node['model_limits'] as unknown[];
      }
      if (rawLimits !== null && rawModelLimits !== null) {
        break;
      }
      if (current.depth < 6) {
        for (const value of Object.values(current.node)) {
          if (isRecord(value) && !visited.has(value)) {
            queue.push({ node: value, depth: current.depth + 1 });
          }
        }
      }
    }
  }

  if (rawLimits === null && rawModelLimits === null) {
    return null;
  }

  const limits_progress = (rawLimits ?? [])
    .map((item) => sanitizeLimitItem(item))
    .filter((item): item is RawLimitItem => item !== null);

  const model_limits: Record<string, unknown>[] = [];
  for (const entry of rawModelLimits ?? []) {
    if (!isRecord(entry)) continue;
    model_limits.push(
      pickFields(entry, [
        'model',
        'model_slug',
        'name',
        'remaining',
        'limit',
        'total',
        'max',
        'reset_after',
        'reset_at',
      ] as const),
    );
  }

  return { limits_progress, model_limits };
}

function projectRateLimitWindow(raw: unknown): Record<string, unknown> | null {
  if (!isRecord(raw)) {
    return null;
  }
  return pickFields(raw, [
    'limit_window_seconds',
    'used_percent',
    'reset_at',
    'reset_after_seconds',
  ] as const);
}

function projectWhamUsage(json: unknown): Record<string, unknown> | null {
  if (!isRecord(json)) {
    return null;
  }
  const hasKnownKey =
    'rate_limit' in json ||
    'credits' in json ||
    'plan_type' in json ||
    'model_usage' in json ||
    'rate_limit_reset_credits' in json;
  if (!hasKnownKey) {
    return null;
  }

  const out: Record<string, unknown> = {};
  if (typeof json['plan_type'] === 'string') {
    out['plan_type'] = json['plan_type'];
  }

  if (isRecord(json['rate_limit'])) {
    const rl = json['rate_limit'];
    out['rate_limit'] = {
      ...pickFields(rl, ['allowed', 'limit_reached'] as const),
      primary_window: projectRateLimitWindow(rl['primary_window']),
      secondary_window: projectRateLimitWindow(rl['secondary_window']),
    };
  }

  // Keep presence info only — never leak internal raw fields
  out['code_review_rate_limit'] =
    json['code_review_rate_limit'] !== null && json['code_review_rate_limit'] !== undefined
      ? {}
      : null;
  out['additional_rate_limits'] =
    json['additional_rate_limits'] !== null && json['additional_rate_limits'] !== undefined
      ? {}
      : null;
  out['rate_limit_reached_type'] =
    typeof json['rate_limit_reached_type'] === 'string' ? json['rate_limit_reached_type'] : null;

  if (isRecord(json['model_usage'])) {
    const projectedModels: Record<string, unknown> = {};
    for (const [model, val] of Object.entries(json['model_usage'])) {
      if (!isRecord(val)) continue;
      projectedModels[model] = pickFields(val, [
        'available',
        'available_at',
        'credits_would_enable',
      ] as const);
    }
    out['model_usage'] = projectedModels;
  }

  if (isRecord(json['credits'])) {
    const c = json['credits'];
    const creditsOut = pickFields(c, [
      'balance',
      'has_credits',
      'unlimited',
      'overage_limit_reached',
    ] as const);
    const localMsgs = pickNumberArray(c['approx_local_messages']);
    const cloudMsgs = pickNumberArray(c['approx_cloud_messages']);
    if (localMsgs !== undefined) creditsOut['approx_local_messages'] = localMsgs;
    if (cloudMsgs !== undefined) creditsOut['approx_cloud_messages'] = cloudMsgs;
    out['credits'] = creditsOut;
  }

  if (isRecord(json['rate_limit_reset_credits'])) {
    out['rate_limit_reset_credits'] = pickFields(json['rate_limit_reset_credits'], [
      'available_count',
      'applicable_available_count',
    ] as const);
  }

  return out;
}

function projectResetCreditsDetail(json: unknown): Record<string, unknown> | null {
  if (!isRecord(json)) {
    return null;
  }
  const out = pickFields(json, [
    'available_count',
    'total_earned_count',
    'history_enabled',
  ] as const);

  if (Array.isArray(json['credits'])) {
    out['credits'] = json['credits']
      .filter(isRecord)
      .map((item) =>
        pickFields(item, [
          'reset_type',
          'status',
          'is_supported_by_plan',
          'granted_at',
          'expires_at',
          'redeem_started_at',
          'redeemed_at',
        ] as const),
      );
  }

  return Object.keys(out).length > 0 ? out : null;
}

function projectCreditUsageEvents(json: unknown): Record<string, unknown> | null {
  if (!isRecord(json) || !Array.isArray(json['data'])) {
    return null;
  }
  return {
    data: json['data']
      .filter(isRecord)
      .map((item) =>
        pickFields(item, ['usage_id', 'date', 'product_surface', 'credit_amount'] as const),
      ),
  };
}

function projectStorageUsage(json: unknown): Record<string, unknown> | null {
  if (!isRecord(json)) {
    return null;
  }
  const out = pickFields(json, [
    'plan_type',
    'limit_tier',
    'used_bytes',
    'allowed_bytes',
    'remaining_bytes',
    'is_over_limit',
  ] as const);

  if (Array.isArray(json['breakdown_by_file_type'])) {
    out['breakdown_by_file_type'] = json['breakdown_by_file_type']
      .filter(isRecord)
      .map((entry) => pickFields(entry, ['file_type', 'used_bytes', 'count'] as const));
  }
  if (Array.isArray(json['breakdown_by_source'])) {
    out['breakdown_by_source'] = json['breakdown_by_source']
      .filter(isRecord)
      .map((entry) => pickFields(entry, ['source', 'used_bytes'] as const));
  }

  return 'used_bytes' in out && 'allowed_bytes' in out ? out : null;
}

const WORKSPACE_METRIC_KEYS = [
  'turns',
  'users',
  'threads',
  'credits',
  'uncached_text_input_tokens',
  'cached_text_input_tokens',
  'text_output_tokens',
  'text_total_tokens',
] as const;

function projectDailyWorkspaceUsage(json: unknown): Record<string, unknown> | null {
  if (!isRecord(json) || !Array.isArray(json['data'])) {
    return null;
  }
  const out = pickFields(json, ['balance_unit', 'group_by'] as const);
  out['data'] = json['data'].filter(isRecord).map((day) => {
    const dayOut: Record<string, unknown> = {};
    if (typeof day['date'] === 'string') dayOut['date'] = day['date'];
    if (isRecord(day['totals'])) {
      dayOut['totals'] = pickFields(day['totals'], WORKSPACE_METRIC_KEYS);
    }
    if (Array.isArray(day['clients'])) {
      dayOut['clients'] = day['clients']
        .filter(isRecord)
        .map((c) => pickFields(c, ['client_id', ...WORKSPACE_METRIC_KEYS] as const));
    }
    if (Array.isArray(day['models'])) {
      dayOut['models'] = day['models']
        .filter(isRecord)
        .map((m) => pickFields(m, ['model', 'turns', 'users', 'threads', 'credits'] as const));
    }
    return dayOut;
  });
  return out;
}

function projectDailyUsageBreakdown(json: unknown): Record<string, unknown> | null {
  if (!isRecord(json) || !Array.isArray(json['data'])) {
    return null;
  }
  const out = pickFields(json, ['units'] as const);
  out['data'] = json['data'].filter(isRecord).map((day) => {
    const dayOut: Record<string, unknown> = {};
    if (typeof day['date'] === 'string') dayOut['date'] = day['date'];
    if (Array.isArray(day['attribution'])) {
      dayOut['attribution'] = day['attribution']
        .filter(isRecord)
        .map((rec) =>
          pickFields(rec, ['thread_source', 'turn_trigger', 'model', 'surface', 'value'] as const),
        );
    }
    if (isRecord(day['product_surface_usage_values'])) {
      const surfaceMap: Record<string, number> = {};
      for (const [k, v] of Object.entries(day['product_surface_usage_values'])) {
        if (typeof v === 'number' && Number.isFinite(v)) {
          surfaceMap[k] = v;
        }
      }
      dayOut['product_surface_usage_values'] = surfaceMap;
    }
    if (Array.isArray(day['models'])) {
      dayOut['models'] = day['models']
        .filter(isRecord)
        .map((m) => pickFields(m, ['model', 'speed', 'credits', 'value'] as const));
    }
    return dayOut;
  });
  return out;
}

function projectDailyPluginMetrics(json: unknown): Record<string, unknown> | null {
  if (!isRecord(json) || !Array.isArray(json['data'])) {
    return null;
  }
  const out = pickFields(json, ['data_freshness_ts', 'group_by'] as const);
  out['data'] = json['data'].filter(isRecord).map((day) => {
    const dayOut: Record<string, unknown> = {};
    if (typeof day['date'] === 'string') dayOut['date'] = day['date'];
    if (Array.isArray(day['plugin_usage_overviews'])) {
      dayOut['plugin_usage_overviews'] = day['plugin_usage_overviews']
        .filter(isRecord)
        .map((p) =>
          pickFields(p, [
            'plugin_id',
            'plugin_name',
            'display_name',
            'marketplace',
            'invocation_counts',
          ] as const),
        );
    }
    return dayOut;
  });
  return out;
}

function projectDailySkillMetrics(json: unknown): Record<string, unknown> | null {
  if (!isRecord(json) || !Array.isArray(json['data'])) {
    return null;
  }
  const out = pickFields(json, ['data_freshness_ts', 'group_by'] as const);
  // Keep structure minimal without leaking unknown unverified fields
  out['data'] = json['data'].map((day) => {
    if (isRecord(day) && Array.isArray(day['skill_usage_overviews'])) {
      return {
        skill_usage_overviews: day['skill_usage_overviews'].map(() => ({})),
      };
    }
    return {};
  });
  return out;
}

function projectThreadUsageQuery(json: unknown): Record<string, unknown> | null {
  if (!isRecord(json) || !Array.isArray(json['threads'])) {
    return null;
  }
  const out = pickFields(json, ['comparison_plan', 'data_as_of'] as const);
  out['threads'] = json['threads'].filter(isRecord).map((item, idx) => {
    // NEVER send raw thread_id across worlds — compute pseudonymous 64-bit FNV-1a key in MAIN world
    const rawThreadId =
      typeof item['thread_id'] === 'string' && item['thread_id'].trim() !== ''
        ? item['thread_id'].trim()
        : `idx:${idx}`;
    const threadOut: Record<string, unknown> = {
      thread_key: hashThreadIdToKey(rawThreadId),
      ...pickFields(item, [
        'five_hour_limit_percent',
        'weekly_limit_percent',
        'balance_usage_credits',
        'data_status',
        'usage_source',
      ] as const),
    };
    if (Array.isArray(item['groups'])) {
      threadOut['groups'] = item['groups']
        .filter(isRecord)
        .map((g) =>
          pickFields(g, [
            'five_hour_limit_percent',
            'weekly_limit_percent',
            'balance_usage_credits',
            'product_experience',
            'model',
            'reasoning_effort',
            'speed',
          ] as const),
        );
    }
    return threadOut;
  });
  return out;
}

function projectPlanLimitHistory(json: unknown): Record<string, unknown> | null {
  if (!isRecord(json) || !Array.isArray(json['periods'])) {
    return null;
  }
  const out = pickFields(json, [
    'data_as_of',
    'coverage_start',
    'coverage_complete',
    'approximate',
    'boundary_tolerance_seconds',
  ] as const);
  out['periods'] = json['periods'].filter(isRecord).map((p) => {
    const pOut = pickFields(p, [
      'window_minutes',
      'plan_type',
      'starts_at',
      'ends_at',
      'accounting_complete',
      'used_basis_points',
    ] as const);
    if (Array.isArray(p['breakdowns'])) {
      pOut['breakdowns'] = p['breakdowns'].filter(isRecord).map((b) => {
        const bOut = pickFields(b, ['dimension'] as const);
        if (Array.isArray(b['rows'])) {
          bOut['rows'] = b['rows']
            .filter(isRecord)
            .map((r) => pickFields(r, ['key', 'basis_points'] as const));
        }
        return bOut;
      });
    }
    return pOut;
  });
  return out;
}

function projectTelemetryPayload(endpoint: TelemetryEndpointId, json: unknown): unknown | null {
  switch (endpoint) {
    case 'conversation-init':
      return projectConversationInit(json);
    case 'wham-usage':
      return projectWhamUsage(json);
    case 'rate-limit-reset-credits':
      return projectResetCreditsDetail(json);
    case 'credit-usage-events':
      return projectCreditUsageEvents(json);
    case 'storage-usage':
      return projectStorageUsage(json);
    case 'daily-workspace-usage-counts':
      return projectDailyWorkspaceUsage(json);
    case 'daily-token-usage-breakdown':
      return projectDailyUsageBreakdown(json);
    case 'daily-plugin-usage-metrics':
      return projectDailyPluginMetrics(json);
    case 'daily-skill-usage-metrics':
      return projectDailySkillMetrics(json);
    case 'thread-usage-query-v2':
      return projectThreadUsageQuery(json);
    case 'plan-limit-history':
      return projectPlanLimitHistory(json);
  }
}

/* ============================================================
   URL / Header / Calendar Date Helpers
   ============================================================ */

function extractFetchUrlAndMethod(
  input: RequestInfo | URL,
  init?: RequestInit,
): { rawUrl: string; method: string } | null {
  try {
    let rawUrl = '';
    let requestMethod: string | undefined;

    if (typeof input === 'string') {
      rawUrl = input;
    } else if (input instanceof URL) {
      rawUrl = input.href;
    } else if (typeof Request !== 'undefined' && input instanceof Request) {
      rawUrl = input.url;
      requestMethod = input.method;
    } else if (isRecord(input) && typeof input['url'] === 'string') {
      rawUrl = input['url'];
      if (typeof input['method'] === 'string') {
        requestMethod = input['method'];
      }
    }

    if (!rawUrl) {
      return null;
    }
    const method = (init?.method ?? requestMethod ?? 'GET').toUpperCase();
    return { rawUrl, method };
  } catch {
    return null;
  }
}

function isSameOriginBackendApiPath(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl, window.location.origin);
    if (parsed.origin !== window.location.origin) {
      return null;
    }
    return parsed.pathname.replace(/\/+$/, '') || '/';
  } catch {
    return null;
  }
}

function isChatTurnConversationPost(pathname: string, method: string): boolean {
  if (method !== 'POST') {
    return false;
  }
  const lower = pathname.toLowerCase();
  return lower === '/backend-api/f/conversation' || lower === '/backend-api/conversation';
}

function readHeadersFromInitOrRequest(
  input: RequestInfo | URL,
  init?: RequestInit,
): { authorization?: string; accountId?: string; deviceId?: string } {
  const result: { authorization?: string; accountId?: string; deviceId?: string } = {};

  const applyHeader = (key: string, value: string): void => {
    const lower = key.toLowerCase();
    const trimmed = value.trim();
    if (!trimmed) return;
    if (lower === 'authorization') {
      result.authorization = trimmed;
    } else if (lower === 'chatgpt-account-id') {
      result.accountId = trimmed;
    } else if (lower === 'oai-device-id') {
      result.deviceId = trimmed;
    }
  };

  const inspectHeadersLike = (headers: HeadersInit | Headers | undefined): void => {
    if (!headers) return;
    if (typeof Headers !== 'undefined' && headers instanceof Headers) {
      headers.forEach((v, k) => applyHeader(k, v));
    } else if (Array.isArray(headers)) {
      for (const pair of headers) {
        if (Array.isArray(pair) && typeof pair[0] === 'string' && typeof pair[1] === 'string') {
          applyHeader(pair[0], pair[1]);
        }
      }
    } else if (isRecord(headers)) {
      for (const [k, v] of Object.entries(headers)) {
        if (typeof v === 'string') {
          applyHeader(k, v);
        }
      }
    }
  };

  try {
    if (typeof Request !== 'undefined' && input instanceof Request) {
      inspectHeadersLike(input.headers);
    }
    if (init?.headers) {
      inspectHeadersLike(init.headers);
    }
  } catch {
    // Never disrupt page fetch
  }

  return result;
}

function formatLocalYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function computeLocalDateWindows(): { start7: string; start30: string; end: string } {
  const now = new Date();
  const endDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const start7Date = new Date(endDate);
  start7Date.setDate(endDate.getDate() - 6);
  const start30Date = new Date(endDate);
  start30Date.setDate(endDate.getDate() - 29);

  return {
    start7: formatLocalYmd(start7Date),
    start30: formatLocalYmd(start30Date),
    end: formatLocalYmd(endDate),
  };
}

function isSignedOutPathname(): boolean {
  const lower = window.location.pathname.toLowerCase();
  return lower.startsWith('/auth/') || lower === '/login';
}

type SafeAccountProfile = {
  email?: string;
  nickname?: string;
  avatarUrl?: string;
  updatedAt: string;
};

function isAccountProfilePath(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, '').toLowerCase();
  return normalized === '/api/auth/session' || normalized === '/backend-api/me';
}

function sanitizeAvatarUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') {
    return undefined;
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1024) {
    return undefined;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function extractSafeAccountProfile(json: unknown): SafeAccountProfile | null {
  if (!isRecord(json)) {
    return null;
  }
  const userObj = isRecord(json['user']) ? json['user'] : json;
  const rawEmail = userObj['email'];
  const rawName = userObj['name'] ?? userObj['nickname'] ?? userObj['display_name'];
  const rawAvatar = userObj['image'] ?? userObj['picture'] ?? userObj['avatar_url'];

  const email =
    typeof rawEmail === 'string' && rawEmail.includes('@') && rawEmail.trim().length <= 200
      ? rawEmail.trim()
      : undefined;
  const nickname =
    typeof rawName === 'string' && rawName.trim().length > 0 && rawName.trim().length <= 120
      ? rawName.trim()
      : undefined;
  const avatarUrl = sanitizeAvatarUrl(rawAvatar);

  if (!email && !nickname && !avatarUrl) {
    return null;
  }
  return {
    ...(email ? { email } : {}),
    ...(nickname ? { nickname } : {}),
    ...(avatarUrl ? { avatarUrl } : {}),
    updatedAt: new Date().toISOString(),
  };
}

export default defineContentScript({
  registration: 'runtime',
  matches: ['https://chatgpt.com/*'],
  runAt: 'document_start',
  world: 'MAIN',
  main() {
    const win = window as unknown as Record<string, unknown>;
    if (win[HOOK_GUARD_KEY]) {
      return;
    }
    win[HOOK_GUARD_KEY] = true;

    // Volatile RAM-only auth context (NEVER persisted, NEVER logged, NEVER postMessaged)
    let volatileAuthHeader: string | null = null;
    let volatileAccountId: string | null = null;
    let volatileDeviceId: string | null = null;

    // Early capture replay buffers
    const bufferedApiMap = new Map<string, BufferedApiEntry>();
    const bufferedStatusMap = new Map<TelemetryEndpointId, BufferedStatusEntry>();
    let latestInitBuffer: BufferedLimitsPayload | null = null;
    let latestProfileBuffer: SafeAccountProfile | null = null;

    const lifetime = pageLifetime(() => {
      volatileAuthHeader = volatileAccountId = volatileDeviceId = null;
      latestProfileBuffer = null;
      latestInitBuffer = null;
      bufferedApiMap.clear();
      bufferedStatusMap.clear();
      if (liveRefreshTimer !== null) clearTimeout(liveRefreshTimer);
    });
    const { signal } = lifetime;

    const emitSafeProfile = (profile: SafeAccountProfile): void => {
      if (signal.aborted) return;
      const merged: SafeAccountProfile = {
        ...(latestProfileBuffer?.email ? { email: latestProfileBuffer.email } : {}),
        ...(latestProfileBuffer?.nickname ? { nickname: latestProfileBuffer.nickname } : {}),
        ...(latestProfileBuffer?.avatarUrl ? { avatarUrl: latestProfileBuffer.avatarUrl } : {}),
        ...(profile.email ? { email: profile.email } : {}),
        ...(profile.nickname ? { nickname: profile.nickname } : {}),
        ...(profile.avatarUrl ? { avatarUrl: profile.avatarUrl } : {}),
        updatedAt: profile.updatedAt,
      };
      latestProfileBuffer = merged;
      try {
        window.postMessage(
          {
            source: PROFILE_EVENT_SOURCE,
            profile: merged,
          },
          window.location.origin,
        );
      } catch {
        // Never disrupt page execution
      }
    };

    const inspectProfileJson = (json: unknown): void => {
      if (signal.aborted) return;
      try {
        const extracted = extractSafeAccountProfile(json);
        if (extracted) {
          emitSafeProfile(extracted);
        }
      } catch {
        // Ignore malformed profile payloads
      }
    };

    // Sync lifecycle & rate-limit guards
    let didAutoSync = false;
    let syncInFlight = false;
    let lastSyncCompletedAt = 0;
    let lastManualSyncAt = 0;
    let rateLimitBackoffUntil = 0;
    let consecutive429Count = 0;
    let authBlockedUntil = 0;
    let liveRefreshTimer: ReturnType<typeof setTimeout> | null = null;
    let initialSyncScheduled = false;

    const bufferApiEntry = (entry: BufferedApiEntry): void => {
      const key = `${entry.endpoint}::${entry.window.windowKey}`;
      bufferedApiMap.delete(key);
      bufferedApiMap.set(key, entry);
      while (bufferedApiMap.size > MAX_BUFFER_ENTRIES) {
        const oldestKey = bufferedApiMap.keys().next().value;
        if (oldestKey === undefined) break;
        bufferedApiMap.delete(oldestKey);
      }
    };

    const emitApiPayload = (entry: BufferedApiEntry): void => {
      if (signal.aborted) return;
      try {
        window.postMessage(
          {
            source: API_EVENT_SOURCE,
            endpoint: entry.endpoint,
            window: entry.window,
            payload: entry.payload,
            capturedAt: entry.capturedAt,
          },
          window.location.origin,
        );
      } catch {
        // Never disrupt page execution
      }
    };

    const emitLegacyInitLimits = (limitsProgress: RawLimitItem[], capturedAt: string): void => {
      if (signal.aborted) return;
      latestInitBuffer = { limitsProgress, capturedAt };
      try {
        window.postMessage(
          {
            source: INIT_EVENT_SOURCE,
            limitsProgress,
            capturedAt,
          },
          window.location.origin,
        );
      } catch {
        // Never disrupt page execution
      }
    };

    const emitApiStatus = (endpoint: TelemetryEndpointId, status: number): void => {
      if (signal.aborted) return;
      if (status !== 401 && status !== 403 && status !== 429) {
        return;
      }
      const entry: BufferedStatusEntry = {
        endpoint,
        status,
        observedAt: new Date().toISOString(),
      };
      bufferedStatusMap.set(endpoint, entry);
      try {
        window.postMessage(
          {
            source: API_STATUS_SOURCE,
            endpoint: entry.endpoint,
            status: entry.status,
            observedAt: entry.observedAt,
          },
          window.location.origin,
        );
      } catch {
        // Never disrupt page execution
      }
    };

    const handleCapturedJson = (
      match: { endpoint: TelemetryEndpointId; window: QueryWindowMeta },
      json: unknown,
    ): void => {
      if (signal.aborted) return;
      try {
        const projected = projectTelemetryPayload(match.endpoint, json);
        if (projected === null) {
          return;
        }
        const capturedAt = new Date().toISOString();
        bufferedStatusMap.delete(match.endpoint);

        const entry: BufferedApiEntry = {
          endpoint: match.endpoint,
          window: match.window,
          payload: projected,
          capturedAt,
        };
        bufferApiEntry(entry);
        emitApiPayload(entry);

        // Preserve backward compatibility with INIT_EVENT_SOURCE consumers
        if (
          match.endpoint === 'conversation-init' &&
          isRecord(projected) &&
          Array.isArray(projected['limits_progress']) &&
          projected['limits_progress'].length > 0
        ) {
          emitLegacyInitLimits(projected['limits_progress'] as RawLimitItem[], capturedAt);
        }
      } catch {
        // Ignore malformed payloads
      }
    };

    const originalFetch =
      typeof window.fetch === 'function' ? window.fetch.bind(window) : null;

    const ensureVolatileAuth = async (): Promise<boolean> => {
      if (volatileAuthHeader) {
        return true;
      }
      if (signal.aborted || !originalFetch || isSignedOutPathname()) {
        return false;
      }
      try {
        const res = await originalFetch(`${window.location.origin}/api/auth/session`, {
          method: 'GET', signal,
          credentials: 'include',
          headers: { Accept: 'application/json' },
        });
        if (!res || !res.ok) {
          return false;
        }
        const sessionJson: unknown = await res.json();
        if (signal.aborted) return false;
        inspectProfileJson(sessionJson);
        if (isRecord(sessionJson) && typeof sessionJson['accessToken'] === 'string') {
          const token = sessionJson['accessToken'].trim();
          if (token !== '') {
            volatileAuthHeader = token.startsWith('Bearer ') ? token : `Bearer ${token}`;
            return true;
          }
        }
      } catch {
        // Ignore network/session errors
      }
      return false;
    };

    const buildReadOnlyHeaders = (): Record<string, string> => {
      const headers: Record<string, string> = {
        Accept: 'application/json',
      };
      if (volatileAuthHeader) {
        headers['Authorization'] = volatileAuthHeader;
      }
      if (volatileAccountId) {
        headers['chatgpt-account-id'] = volatileAccountId;
      }
      if (volatileDeviceId) {
        headers['oai-device-id'] = volatileDeviceId;
      }
      return headers;
    };

    const executeReadOnlySync = async (
      mode: 'full' | 'live',
      isManual: boolean,
    ): Promise<void> => {
      if (signal.aborted || !originalFetch || syncInFlight || isSignedOutPathname()) {
        return;
      }

      const now = Date.now();
      if (isManual) {
        if (now - lastManualSyncAt < MANUAL_REFRESH_COOLDOWN_MS) {
          return;
        }
      } else {
        if (now < rateLimitBackoffUntil || now < authBlockedUntil) {
          return;
        }
      }

      syncInFlight = true;
      if (isManual) {
        lastManualSyncAt = now;
      }

      try {
        // Ensure we have auth in volatile RAM (either captured from /backend-api/* or /api/auth/session)
        await ensureVolatileAuth();
        if (!volatileAuthHeader) {
          // Still allow credentials: 'include' only if not signed out, but if no token skip polite sync
          return;
        }

        const { start7, start30, end } = computeLocalDateWindows();
        const batch1Urls =
          mode === 'full'
            ? [
                '/backend-api/wham/usage',
                '/backend-api/wham/rate-limit-reset-credits',
                '/backend-api/wham/usage/credit-usage-events',
                '/backend-api/files/library/storage/usage',
              ]
            : [
                '/backend-api/wham/usage',
                '/backend-api/files/library/storage/usage',
                '/backend-api/wham/rate-limit-reset-credits',
              ];

        const batch2Urls =
          mode === 'full'
            ? [
                '/backend-api/wham/usage/plan_limit_history?days=7',
                `/backend-api/wham/analytics/daily-workspace-usage-counts?start_date=${start7}&end_date=${end}&group_by=day`,
                `/backend-api/wham/analytics/daily-workspace-usage-counts?start_date=${start30}&end_date=${end}&group_by=day`,
                `/backend-api/wham/usage/daily-token-usage-breakdown?start_date=${start7}&end_date=${end}&group_by=day`,
                `/backend-api/wham/usage/daily-token-usage-breakdown?start_date=${start30}&end_date=${end}&group_by=day`,
                `/backend-api/wham/analytics/daily-plugin-usage-metrics?start_date=${start30}&end_date=${end}&group_by=day`,
                `/backend-api/wham/analytics/daily-skill-usage-metrics?start_date=${start30}&end_date=${end}&group_by=day`,
              ]
            : [
                `/backend-api/wham/analytics/daily-workspace-usage-counts?start_date=${start7}&end_date=${end}&group_by=day`,
                `/backend-api/wham/analytics/daily-workspace-usage-counts?start_date=${start30}&end_date=${end}&group_by=day`,
              ];

        const runSequentialBatch = async (paths: readonly string[]): Promise<boolean> => {
          const headers = buildReadOnlyHeaders();
          for (const path of paths) {
            if (signal.aborted) return false;
            const fullUrl = `${window.location.origin}${path}`;
            const match = matchTelemetryEndpoint(fullUrl, 'GET', window.location.origin);
            if (!match) {
              continue;
            }
            try {
              const res = await originalFetch(fullUrl, {
                method: 'GET', signal,
                credentials: 'include',
                headers,
              });
              if (!res) {
                continue;
              }
              if (res.status === 401) {
                volatileAuthHeader = null;
                authBlockedUntil = Date.now() + AUTH_BLOCK_COOLDOWN_MS;
                emitApiStatus(match.endpoint, 401);
                return false;
              }
              if (res.status === 429) {
                const multiplier = Math.min(4, 1 << Math.min(consecutive429Count, 2));
                consecutive429Count += 1;
                rateLimitBackoffUntil = Date.now() + RATE_LIMIT_BASE_BACKOFF_MS * multiplier;
                emitApiStatus(match.endpoint, 429);
                return false;
              }
              if (res.status === 403) {
                emitApiStatus(match.endpoint, 403);
                continue;
              }
              if (res.ok) {
                consecutive429Count = 0;
                const json: unknown = await res.json();
                handleCapturedJson(match, json);
              }
            } catch {
              // Non-blocking: ignore individual fetch/parse errors
            }
          }
          return true;
        };

        const batch1Ok = await runSequentialBatch(batch1Urls);
        if (batch1Ok) {
          await runSequentialBatch(batch2Urls);
        }

        // Fetch non-credential account email, nickname & avatar once if not yet captured
        if (
          !latestProfileBuffer?.email ||
          !latestProfileBuffer?.nickname ||
          !latestProfileBuffer?.avatarUrl
        ) {
          try {
            const meRes = await originalFetch(`${window.location.origin}/backend-api/me`, {
              method: 'GET', signal,
              credentials: 'include',
              headers: buildReadOnlyHeaders(),
            });
            if (meRes && meRes.ok) {
              const meJson: unknown = await meRes.json();
              inspectProfileJson(meJson);
            }
          } catch {
            // Ignore profile fetch errors
          }
        }

        lastSyncCompletedAt = Date.now();
      } catch {
        // Never disrupt ChatGPT page execution
      } finally {
        syncInFlight = false;
      }
    };

    const triggerInitialAutoSync = (delayMs: number): void => {
      if (signal.aborted || didAutoSync || initialSyncScheduled || isSignedOutPathname()) {
        return;
      }
      initialSyncScheduled = true;
      setTimeout(() => {
        if (didAutoSync) {
          return;
        }
        didAutoSync = true;
        void executeReadOnlySync('full', false);
      }, delayMs);
    };

    const scheduleLiveRefresh = (): void => {
      try {
        if (signal.aborted || !didAutoSync || syncInFlight || isSignedOutPathname()) {
          return;
        }
        if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
          return;
        }
        const now = Date.now();
        if (now < rateLimitBackoffUntil || now < authBlockedUntil) {
          return;
        }
        if (now - lastSyncCompletedAt < AUTO_REFRESH_COOLDOWN_MS) {
          return;
        }
        if (liveRefreshTimer !== null) {
          clearTimeout(liveRefreshTimer);
        }
        liveRefreshTimer = setTimeout(() => {
          liveRefreshTimer = null;
          if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
            return;
          }
          const checkNow = Date.now();
          if (
            syncInFlight ||
            checkNow < rateLimitBackoffUntil ||
            checkNow < authBlockedUntil ||
            checkNow - lastSyncCompletedAt < AUTO_REFRESH_COOLDOWN_MS
          ) {
            return;
          }
          void executeReadOnlySync('live', false);
        }, AUTO_REFRESH_DEBOUNCE_MS);
      } catch {
        // Never disrupt page execution
      }
    };

    // Listen for ISOLATED handshake & manual refresh requests
    window.addEventListener('message', (event: MessageEvent) => {
      if (signal.aborted) return;
      if (event.source !== window || event.origin !== window.location.origin) {
        return;
      }
      if (!isRecord(event.data)) {
        return;
      }

      const source = event.data['source'];
      if (source === INIT_READY_SOURCE) {
        for (const entry of bufferedApiMap.values()) {
          emitApiPayload(entry);
        }
        for (const statusEntry of bufferedStatusMap.values()) {
          try {
            window.postMessage(
              {
                source: API_STATUS_SOURCE,
                endpoint: statusEntry.endpoint,
                status: statusEntry.status,
                observedAt: statusEntry.observedAt,
              },
              window.location.origin,
            );
          } catch {
            // Ignore
          }
        }
        if (latestInitBuffer) {
          emitLegacyInitLimits(latestInitBuffer.limitsProgress, latestInitBuffer.capturedAt);
        }
        if (latestProfileBuffer) {
          emitSafeProfile(latestProfileBuffer);
        }
        return;
      }

      if (source === REFRESH_ALL_SOURCE) {
        didAutoSync = true;
        void executeReadOnlySync('full', true);
      }
    });

    // Live refresh when ChatGPT tab returns to foreground after > 60s
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        try {
          if (
            document.visibilityState === 'visible' &&
            didAutoSync &&
            Date.now() - lastSyncCompletedAt > VISIBILITY_STALE_MS
          ) {
            scheduleLiveRefresh();
          }
        } catch {
          // Ignore
        }
      });
    }

    // Fallback initial sync if page has not emitted a /backend-api/* header within 2 seconds
    setTimeout(() => {
      if (!didAutoSync && !initialSyncScheduled && !isSignedOutPathname()) {
        triggerInitialAutoSync(0);
      }
    }, FALLBACK_SESSION_DELAY_MS);

    // Passive fetch observer (never alters requests/responses, never reads conversation bodies)
    if (originalFetch) {
      window.fetch = function wrappedFetch(
        input: RequestInfo | URL,
        init?: RequestInit,
      ): Promise<Response> {
        if (signal.aborted) return originalFetch(input, init);
        const info = extractFetchUrlAndMethod(input, init);
        const sameOriginPath = info ? isSameOriginBackendApiPath(info.rawUrl) : null;
        const isBackendApi = sameOriginPath !== null && sameOriginPath.startsWith('/backend-api/');

        if (isBackendApi) {
          const captured = readHeadersFromInitOrRequest(input, init);
          if (captured.authorization) {
            volatileAuthHeader = captured.authorization;
            authBlockedUntil = 0;
          }
          if (captured.accountId) {
            volatileAccountId = captured.accountId;
          }
          if (captured.deviceId) {
            volatileDeviceId = captured.deviceId;
          }
          if (volatileAuthHeader && !didAutoSync && !initialSyncScheduled) {
            triggerInitialAutoSync(150);
          }
        }

        const match = info
          ? matchTelemetryEndpoint(info.rawUrl, info.method, window.location.origin)
          : null;
        const isChatTurn =
          info !== null &&
          sameOriginPath !== null &&
          isChatTurnConversationPost(sameOriginPath, info.method);
        const isProfileCall =
          info !== null &&
          sameOriginPath !== null &&
          info.method === 'GET' &&
          isAccountProfilePath(sameOriginPath);

        const responsePromise = originalFetch(input, init);

        if (isProfileCall) {
          responsePromise
            .then((response) => {
              if (signal.aborted) return;
              if (!response || !response.ok) return;
              return response
                .clone()
                .json()
                .then((json) => inspectProfileJson(json))
                .catch(() => undefined);
            })
            .catch(() => undefined);
        }

        if (match) {
          responsePromise
            .then((response) => {
              if (signal.aborted) return;
              if (!response) {
                return;
              }
              if (response.status === 401 || response.status === 403 || response.status === 429) {
                emitApiStatus(match.endpoint, response.status);
                if (response.status === 429) {
                  rateLimitBackoffUntil = Date.now() + RATE_LIMIT_BASE_BACKOFF_MS;
                }
                return;
              }
              if (!response.ok) {
                return;
              }
              return response
                .clone()
                .json()
                .then((json) => {
                  handleCapturedJson(match, json);
                  if (match.endpoint === 'conversation-init' && didAutoSync) {
                    scheduleLiveRefresh();
                  }
                })
                .catch(() => undefined);
            })
            .catch(() => undefined);
        } else if (isChatTurn) {
          // Never clone/read chat conversation text — only trigger throttled usage refresh once settled
          responsePromise
            .then((response) => {
              if (signal.aborted) return;
              if (response && response.ok) {
                scheduleLiveRefresh();
              }
            })
            .catch(() => undefined);
        }

        return responsePromise;
      };
    }

    // Passive XMLHttpRequest observer fallback
    if (typeof XMLHttpRequest !== 'undefined') {
      const origOpen = XMLHttpRequest.prototype.open;
      const origSend = XMLHttpRequest.prototype.send;
      const xhrMetaMap = new WeakMap<XMLHttpRequest, { method: string; url: string }>();

      XMLHttpRequest.prototype.open = function wrappedOpen(
        method: string,
        url: string | URL,
        async?: boolean,
        username?: string | null,
        password?: string | null,
      ): void {
        try {
          if (!signal.aborted) xhrMetaMap.set(this, {
            method: typeof method === 'string' ? method.toUpperCase() : 'GET',
            url: typeof url === 'string' ? url : url.href,
          });
        } catch {
          // Ignore
        }
        if (async === undefined) {
          origOpen.call(this, method, url, true);
        } else {
          origOpen.call(this, method, url, async, username ?? null, password ?? null);
        }
      };

      XMLHttpRequest.prototype.send = function wrappedSend(
        body?: Document | XMLHttpRequestBodyInit | null,
      ): void {
        try {
          const meta = signal.aborted ? undefined : xhrMetaMap.get(this);
          const match = meta
            ? matchTelemetryEndpoint(meta.url, meta.method, window.location.origin)
            : null;
          if (match) {
            this.addEventListener(
              'load',
              () => {
                if (signal.aborted) return;
                try {
                  if (this.status === 401 || this.status === 403 || this.status === 429) {
                    emitApiStatus(match.endpoint, this.status);
                    return;
                  }
                  if (this.status >= 200 && this.status < 300) {
                    const text =
                      this.responseType === '' || this.responseType === 'text'
                        ? this.responseText
                        : typeof this.response === 'string'
                          ? this.response
                          : '';
                    if (text) {
                      handleCapturedJson(match, JSON.parse(text));
                    } else if (this.responseType === 'json' && this.response) {
                      handleCapturedJson(match, this.response);
                    }
                  }
                } catch {
                  // Ignore
                }
              },
              { once: true },
            );
          }
        } catch {
          // Ignore
        }
        origSend.call(this, body);
      };
    }
    lifetime.capture();
  },
});
