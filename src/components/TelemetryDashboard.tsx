// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import React, { useEffect, useMemo, useState } from 'react';
import {
  compactTokenCount,
  formatBigIntWithCommas,
  formatCapturedAt,
  formatCompactDecimal,
  formatDecimalString,
  parseIsoDateWithTimezone,
  parseTokenCount,
} from '../shared/format';
import type {
  AttributionShareEntry,
  DailyPluginMetricsWindow,
  DailySkillMetricsWindow,
  DailyUsageBreakdownWindow,
  DailyWorkspaceUsageWindow,
  DateWindowKey,
  EndpointHttpStatusInfo,
  PlanLimitHistoryTelemetry,
  QueryWindowMeta,
  ResetCreditsDetailTelemetry,
  SharedRateLimitWindow,
  StorageUsageTelemetry,
  TelemetryEndpointId,
  ThreadUsageDataStatus,
  ThreadUsageQueryTelemetry,
  UsageTelemetryV1,
  WhamUsageTelemetry,
} from '../shared/telemetryTypes';
import { createTranslator, type MessageKey, type Translator } from '../shared/i18n';
import type { ResolvedLanguage } from '../shared/types';
import { ExternalLinkIcon } from './Icons';

export interface TelemetryDashboardVisibility {
  quickLinks?: boolean;
  realtimeAndCredits?: boolean;
  storage?: boolean;
  analytics?: boolean;
}

export interface TelemetryDashboardProps {
  telemetry: UsageTelemetryV1 | null;
  lang?: ResolvedLanguage;
  onOpenUrl?: (url: string) => void;
  visibility?: TelemetryDashboardVisibility;
}

const GIB_BYTES = 1_073_741_824n; // 2 ** 30

function getQuickEntryLinks(t: Translator): ReadonlyArray<{ label: string; url: string }> {
  return [
    { label: t('dash.linkHome'), url: 'https://chatgpt.com/' },
    { label: t('dash.linkOverview'), url: 'https://chatgpt.com/settings/usage?tab=overview' },
    { label: t('dash.linkAnalytics'), url: 'https://chatgpt.com/settings/usage?tab=analytics' },
    { label: t('dash.linkStorage'), url: 'https://chatgpt.com/settings/storage' },
  ];
}

function getEndpointLabel(endpoint: TelemetryEndpointId, t: Translator): string {
  const key = `dash.ep.${endpoint}` as MessageKey;
  return t(key);
}

function getClientLabel(clientId: string, t: Translator): string {
  if (
    clientId === 'CODEX_DESKTOP_APP' ||
    clientId === 'CODEX_WORK_WEB' ||
    clientId === 'CODEX_WORK_DESKTOP'
  ) {
    return t(`dash.client.${clientId}` as MessageKey);
  }
  return clientId;
}

function getFileTypeLabel(fileType: string, t: Translator): string {
  if (
    fileType === 'image' ||
    fileType === 'pdf' ||
    fileType === 'video' ||
    fileType === 'text' ||
    fileType === 'other'
  ) {
    return t(`dash.fileType.${fileType}` as MessageKey);
  }
  return fileType;
}

function getSourceLabel(source: string, t: Translator): string {
  if (source === 'generated' || source === 'uploaded') {
    return t(`dash.source.${source}` as MessageKey);
  }
  return source;
}

function getSceneLabelMap(t: Translator): Record<string, string> {
  return {
    user: t('dash.scene.user'),
    agent_created_thread: t('dash.scene.agent_created_thread'),
    subagent: t('dash.scene.subagent'),
    memory_consolidation: t('dash.scene.memory_consolidation'),
  };
}

function getTriggerLabelMap(t: Translator): Record<string, string> {
  return {
    composer: t('dash.trigger.composer'),
    app_tool_create_thread: t('dash.trigger.app_tool_create_thread'),
    app_tool_send_message: t('dash.trigger.app_tool_send_message'),
  };
}

function getSurfaceLabelMap(t: Translator): Record<string, string> {
  return {
    desktop_app: t('dash.surface.desktop_app'),
    work_web: t('dash.surface.work_web'),
    work_desktop: t('dash.surface.work_desktop'),
  };
}

function getResetStatusLabel(status: string, t: Translator): string {
  if (
    status === 'available' ||
    status === 'redeemed' ||
    status === 'redeeming' ||
    status === 'expired'
  ) {
    return t(`dash.resetStatus.${status}` as MessageKey);
  }
  return status;
}

function getThreadStatusLabel(status: ThreadUsageDataStatus, t: Translator): string {
  return t(`dash.threadStatus.${status}` as MessageKey);
}

function formatUnitsLabel(units: string | undefined, t: Translator): string {
  if (!units) return t('dash.units.default');
  const lower = units.trim().toLowerCase();
  if (lower === 'percent' || lower === 'percentage' || lower === '%') {
    return t('dash.units.percent');
  }
  if (lower === 'tokens' || lower === 'token') {
    return t('dash.units.tokens');
  }
  if (lower === 'credits' || lower === 'credit') {
    return t('dash.units.credits');
  }
  return units;
}

const SHANGHAI_SHORT_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/**
 * Formats byte count string into GiB numeric text (`bytes / 2^30`, 2 decimals, trailing zeros stripped).
 * Example: `"7162850700"` -> `"6.67"`, `"107374182400"` -> `"100"`.
 */
export function formatGibNumber(bytesStr: string | undefined): string {
  const bytes = parseTokenCount(bytesStr);
  if (bytes === null) {
    return '—';
  }
  if (bytes === 0n) {
    return '0';
  }
  const scaled = (bytes * 100n + GIB_BYTES / 2n) / GIB_BYTES;
  if (scaled === 0n) {
    return '< 0.01';
  }
  const whole = scaled / 100n;
  const frac = String(scaled % 100n)
    .padStart(2, '0')
    .replace(/0+$/, '');
  const wholeFormatted = formatBigIntWithCommas(whole);
  return frac ? `${wholeFormatted}.${frac}` : wholeFormatted;
}

/**
 * Formats byte count string as `"X.XX GB"` using exact `bytes / (2 ** 30)` GiB convention.
 */
export function formatGibFromBytes(bytesStr: string | undefined): string {
  const num = formatGibNumber(bytesStr);
  return num === '—' ? '—' : `${num} GB`;
}

function formatBeijingShort(
  iso: string | null | undefined,
  lang: ResolvedLanguage,
  t: Translator,
): string {
  if (!iso || iso.trim() === '') {
    return t('common.notProvided');
  }
  const date = parseIsoDateWithTimezone(iso);
  if (!date) {
    return iso;
  }
  const parts = SHANGHAI_SHORT_FORMATTER.formatToParts(date);
  const map: Partial<Record<Intl.DateTimeFormatPartTypes, string>> = {};
  for (const part of parts) {
    map[part.type] = part.value;
  }
  const base = `${map.year ?? ''}-${map.month ?? ''}-${map.day ?? ''} ${map.hour ?? ''}:${map.minute ?? ''}`;
  return lang === 'zh-CN' ? `${base}（北京时间）` : `${base} (UTC+8)`;
}

function formatExactInteger(raw: string | number | undefined): string {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return '—';
    return Math.round(raw).toLocaleString('en-US');
  }
  const parsed = parseTokenCount(raw);
  if (parsed !== null) {
    return formatBigIntWithCommas(parsed);
  }
  return typeof raw === 'string' && raw.trim() !== '' ? formatDecimalString(raw) : '—';
}

function formatPercentFixed(value: number | null | undefined, decimals = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—';
  }
  return `${value.toFixed(decimals)}%`;
}

function computeBytesPercent(usedStr: string, allowedStr: string): number {
  const used = parseTokenCount(usedStr);
  const allowed = parseTokenCount(allowedStr);
  if (used === null || allowed === null || allowed <= 0n) {
    return 0;
  }
  if (used >= allowed) {
    return 100;
  }
  const scaled = (used * 10000n + allowed / 2n) / allowed;
  return Math.min(100, Math.max(0, Number(scaled) / 100));
}

function inferWindowDays(windowMeta: QueryWindowMeta): number | undefined {
  if (typeof windowMeta.days === 'number' && Number.isFinite(windowMeta.days) && windowMeta.days > 0) {
    return Math.round(windowMeta.days);
  }
  if (windowMeta.startDate && windowMeta.endDate) {
    const startMs = Date.parse(`${windowMeta.startDate}T00:00:00Z`);
    const endMs = Date.parse(`${windowMeta.endDate}T00:00:00Z`);
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs) {
      return Math.round((endMs - startMs) / 86_400_000) + 1;
    }
  }
  return undefined;
}

interface WindowTabOption {
  windowKey: DateWindowKey;
  days?: number;
  label: string;
  rangeLabel: string;
  latestCapturedAt: string;
  priority: number;
}

function buildWindowTabs(telemetry: UsageTelemetryV1 | null, t: Translator): WindowTabOption[] {
  if (!telemetry) {
    return [];
  }

  const byKey = new Map<
    DateWindowKey,
    { window: QueryWindowMeta; latestCapturedAt: string }
  >();

  const ingest = (
    records: Record<DateWindowKey, { window: QueryWindowMeta; capturedAt: string }>,
  ) => {
    for (const [key, entry] of Object.entries(records)) {
      const existing = byKey.get(key);
      if (!existing) {
        byKey.set(key, { window: entry.window, latestCapturedAt: entry.capturedAt });
      } else {
        const curTs = Date.parse(existing.latestCapturedAt);
        const nextTs = Date.parse(entry.capturedAt);
        if (Number.isFinite(nextTs) && (!Number.isFinite(curTs) || nextTs > curTs)) {
          existing.latestCapturedAt = entry.capturedAt;
        }
      }
    }
  };

  ingest(telemetry.workspaceUsageWindows);
  ingest(telemetry.usageBreakdownWindows);
  ingest(telemetry.pluginMetricsWindows);
  ingest(telemetry.skillMetricsWindows);

  const options: WindowTabOption[] = [];
  for (const [windowKey, item] of byKey.entries()) {
    const days = inferWindowDays(item.window);
    const priority = days === 7 ? 0 : days === 30 ? 1 : 2;
    const baseLabel =
      days === 7
        ? t('dash.window7d')
        : days === 30
          ? t('dash.window30d')
          : days
            ? t('dash.windowNd', { days })
            : windowKey;
    const rangeLabel =
      item.window.startDate && item.window.endDate
        ? `${item.window.startDate} ~ ${item.window.endDate}`
        : windowKey;
    options.push({
      windowKey,
      days,
      label: baseLabel,
      rangeLabel,
      latestCapturedAt: item.latestCapturedAt,
      priority,
    });
  }

  // Sort prioritizing 7d, 30d, then newest capturedAt
  options.sort((a, b) => {
    if (a.priority !== b.priority) {
      return a.priority - b.priority;
    }
    const tsA = Date.parse(a.latestCapturedAt);
    const tsB = Date.parse(b.latestCapturedAt);
    if (Number.isFinite(tsA) && Number.isFinite(tsB) && tsA !== tsB) {
      return tsB - tsA;
    }
    return b.windowKey.localeCompare(a.windowKey);
  });

  // Disambiguate duplicate day labels (e.g., two different 7-day windows)
  const labelCounts = new Map<string, number>();
  for (const opt of options) {
    labelCounts.set(opt.label, (labelCounts.get(opt.label) ?? 0) + 1);
  }
  for (const opt of options) {
    if ((labelCounts.get(opt.label) ?? 0) > 1) {
      const shortRange = opt.windowKey.replace(/\d{4}-/g, '').replace('..', '~');
      opt.label = `${opt.label} (${shortRange})`;
    }
  }

  return options;
}

function pickWindowEntry<T extends { window: QueryWindowMeta; capturedAt: string }>(
  record: Record<DateWindowKey, T>,
  selectedKey: DateWindowKey | null,
  selectedDays: number | undefined,
): T | undefined {
  if (selectedKey && record[selectedKey]) {
    return record[selectedKey];
  }
  const entries = Object.values(record);
  if (entries.length === 0) {
    return undefined;
  }
  if (selectedDays !== undefined) {
    const matchingDays = entries
      .filter((entry) => inferWindowDays(entry.window) === selectedDays)
      .sort((a, b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt));
    if (matchingDays[0]) {
      return matchingDays[0];
    }
  }
  return undefined;
}

function defaultOpenUrl(url: string): void {
  if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
    void chrome.tabs.create({ url });
  } else {
    window.open(url, '_blank', 'noopener');
  }
}

function renderHttpStatusNotice(
  error: EndpointHttpStatusInfo,
  lang: ResolvedLanguage,
  t: Translator,
) {
  let message = t('dash.httpGeneric');
  let badgeText = t('dash.httpBadge', { status: error.status });

  if (error.status === 401 || error.kind === 'unauthorized') {
    message = t('dash.http401');
  } else if (error.status === 403 || error.kind === 'forbidden') {
    message = t('dash.http403');
  } else if (error.status === 429 || error.kind === 'rate-limited') {
    message = t('dash.http429');
  }

  return (
    <div
      className={`telemetry-http-notice kind-${error.kind}`}
      role="status"
      data-http-status={error.status}
    >
      <div className="telemetry-http-notice-head">
        <span className="telemetry-badge warn">{badgeText}</span>
        <span className="telemetry-http-endpoint">
          {getEndpointLabel(error.endpoint, t)}
        </span>
      </div>
      <p className="telemetry-http-notice-text">{message}</p>
      <span className="telemetry-muted-time">{formatCapturedAt(error.observedAt, lang)}</span>
    </div>
  );
}

function WindowRateRow({
  title,
  win,
  emptyText,
  lang,
  t,
}: {
  title: string;
  win: SharedRateLimitWindow | null;
  emptyText: string;
  lang: ResolvedLanguage;
  t: Translator;
}) {
  if (!win) {
    return (
      <div className="telemetry-kv-row">
        <span className="telemetry-kv-label">{title}</span>
        <span className="telemetry-kv-value muted">{emptyText}</span>
      </div>
    );
  }
  return (
    <div className="telemetry-kv-row">
      <span className="telemetry-kv-label">{title}</span>
      <span className="telemetry-kv-value">
        {t('dash.windowSummary', {
          remaining: formatDecimalString(String(win.remainingPercent)),
          used: formatDecimalString(String(win.usedPercent)),
        })}
        {win.resetAt
          ? t('dash.windowResetSuffix', { time: formatBeijingShort(win.resetAt, lang, t) })
          : ''}
      </span>
    </div>
  );
}

function SectionRealtimeCredits({
  whamUsage,
  resetCreditsDetail,
  creditUsageEvents,
  lang,
  t,
  onOpenOverview,
}: {
  whamUsage?: WhamUsageTelemetry;
  resetCreditsDetail?: ResetCreditsDetailTelemetry;
  creditUsageEvents?: UsageTelemetryV1['creditUsageEvents'];
  lang: ResolvedLanguage;
  t: Translator;
  onOpenOverview: () => void;
}) {
  const [showAllEvents, setShowAllEvents] = useState(false);
  const hasAny = Boolean(whamUsage || resetCreditsDetail || creditUsageEvents);
  const surfaceLabels = getSurfaceLabelMap(t);

  const inventoryCount =
    resetCreditsDetail?.availableCount ?? whamUsage?.resetCreditsSummary.availableCount ?? null;
  const applicableCount = whamUsage?.resetCreditsSummary.applicableAvailableCount ?? null;

  const events = creditUsageEvents?.events ?? [];
  const visibleEvents = showAllEvents ? events : events.slice(0, 6);

  return (
    <section className="detail-card telemetry-section" aria-label={t('dash.realtimeTitle')}>
      <div className="telemetry-section-head">
        <h4>
          <span>{t('dash.realtimeTitle')}</span>
        </h4>
        <div className="telemetry-pill-row">
          {whamUsage?.planType ? (
            <span className="telemetry-badge accent">{whamUsage.planType}</span>
          ) : null}
          {whamUsage?.rateLimit.limitReached === true ? (
            <span className="telemetry-badge danger">{t('dash.limitReached')}</span>
          ) : whamUsage?.rateLimit.allowed === true ? (
            <span className="telemetry-badge ok">{t('dash.statusOk')}</span>
          ) : null}
        </div>
      </div>

      {!hasAny ? (
        <div className="telemetry-empty-box">
          <p className="telemetry-empty-text">{t('dash.realtimeEmpty')}</p>
          <button type="button" className="banner-action-btn" onClick={onOpenOverview}>
            {t('dash.openOverviewBtn')}
          </button>
        </div>
      ) : (
        <div className="telemetry-stack">
          {whamUsage ? (
            <div className="telemetry-subcard">
              <div className="telemetry-subcard-title">
                <span>{t('dash.currentQuotaSub')}</span>
                <span className="telemetry-sub-meta">
                  {formatBeijingShort(whamUsage.capturedAt, lang, t)}
                </span>
              </div>
              <div className="telemetry-kv-list">
                <WindowRateRow
                  title={
                    whamUsage.rateLimit.primaryWindow &&
                    whamUsage.rateLimit.primaryWindow.limitWindowSeconds >= 2_419_200
                      ? t('dash.monthlyShared')
                      : t('dash.weeklyShared')
                  }
                  win={whamUsage.rateLimit.primaryWindow}
                  emptyText={t('common.noData')}
                  lang={lang}
                  t={t}
                />
                <WindowRateRow
                  title={t('dash.fiveHourWindow')}
                  win={whamUsage.rateLimit.secondaryWindow}
                  emptyText={t('common.noData')}
                  lang={lang}
                  t={t}
                />
                <div className="telemetry-kv-row">
                  <span className="telemetry-kv-label">{t('dash.otherSpecialQuota')}</span>
                  <span className="telemetry-kv-value muted">
                    {t('dash.codeReviewAndAdditional', {
                      codeReview: whamUsage.codeReviewRateLimitPresent
                        ? t('dash.hasData')
                        : t('common.none'),
                      additional: whamUsage.additionalRateLimitsPresent
                        ? t('dash.hasData')
                        : t('common.none'),
                    })}
                  </span>
                </div>
                {whamUsage.rateLimitReachedType ? (
                  <div className="telemetry-kv-row">
                    <span className="telemetry-kv-label">{t('dash.limitReason')}</span>
                    <span className="telemetry-kv-value">{whamUsage.rateLimitReachedType}</span>
                  </div>
                ) : null}
              </div>

              <div className="telemetry-subsection">
                <span className="telemetry-mini-label">{t('dash.modelAvailability')}</span>
                {whamUsage.modelUsage.length > 0 ? (
                  <div className="telemetry-pill-row">
                    {whamUsage.modelUsage.map((entry) => (
                      <span
                        key={entry.model}
                        className={`telemetry-chip ${entry.available ? 'ok' : 'warn'}`}
                        title={[
                          entry.available
                            ? t('dash.modelAvailableNow')
                            : t('dash.modelUnavailableNow'),
                          entry.availableAt
                            ? t('dash.modelRestoreAt', { time: entry.availableAt })
                            : '',
                          entry.creditsWouldEnable !== null
                            ? t('dash.modelCreditsEnable', {
                                val: entry.creditsWouldEnable ? t('common.yes') : t('common.no'),
                              })
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      >
                        <span>{entry.model}</span>
                        <span>·</span>
                        <span>
                          {entry.available ? t('common.available') : t('common.unavailable')}
                        </span>
                        {!entry.available && entry.creditsWouldEnable ? (
                          <span>{t('dash.modelCreditsEnableShort')}</span>
                        ) : null}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="telemetry-muted-note">{t('dash.noModelRecords')}</p>
                )}
              </div>
            </div>
          ) : null}

          <div className="telemetry-subcard">
            <div className="telemetry-subcard-title">
              <span>{t('dash.creditsAndCards')}</span>
              <span className="telemetry-badge neutral">
                {t('dash.cardsTotalAvail', {
                  total: inventoryCount !== null ? String(inventoryCount) : '—',
                  avail: applicableCount !== null ? String(applicableCount) : '—',
                })}
              </span>
            </div>

            <div className="telemetry-kpi-grid">
              <div className="telemetry-kpi-box">
                <span className="telemetry-kpi-label">{t('dash.remainingCredits')}</span>
                <strong
                  className="telemetry-kpi-val"
                  title={
                    whamUsage?.credits.balance !== undefined
                      ? formatDecimalString(whamUsage.credits.balance)
                      : undefined
                  }
                >
                  {whamUsage?.credits.balance !== undefined
                    ? t('dash.creditsAmount', {
                        value: formatCompactDecimal(whamUsage.credits.balance, 2),
                      })
                    : t('common.none')}
                </strong>
                <div className="telemetry-pill-row">
                  {whamUsage?.credits.hasCredits !== null &&
                  whamUsage?.credits.hasCredits !== undefined ? (
                    <span className="telemetry-badge neutral">
                      {whamUsage.credits.hasCredits
                        ? t('dash.hasCredits')
                        : t('dash.noCredits')}
                    </span>
                  ) : null}
                  {whamUsage?.credits.unlimited ? (
                    <span className="telemetry-badge ok">{t('dash.unlimited')}</span>
                  ) : null}
                  {whamUsage?.credits.overageLimitReached ? (
                    <span className="telemetry-badge danger">{t('dash.overageReached')}</span>
                  ) : null}
                </div>
              </div>

              <div className="telemetry-kpi-box">
                <span className="telemetry-kpi-label">{t('dash.resetCardsLabel')}</span>
                <strong className="telemetry-kpi-val">
                  {inventoryCount !== null ? `${inventoryCount}` : '—'}{' '}
                  <span className="telemetry-kpi-sub">
                    / {applicableCount !== null ? `${applicableCount}` : '—'}
                  </span>
                </strong>
                <span className="telemetry-kpi-hint">
                  {t('dash.resetCardsHint', {
                    total:
                      inventoryCount !== null
                        ? t('dash.cardUnitCount', { count: inventoryCount })
                        : t('common.none'),
                    avail:
                      applicableCount !== null
                        ? t('dash.cardUnitCount', { count: applicableCount })
                        : t('common.none'),
                  })}
                </span>
              </div>
            </div>

            {resetCreditsDetail ? (
              <div className="telemetry-subsection">
                <div className="telemetry-kv-list">
                  <div className="telemetry-kv-row">
                    <span className="telemetry-kv-label">{t('dash.earnedAndHistory')}</span>
                    <span className="telemetry-kv-value">
                      {t('dash.earnedAndHistoryVal', {
                        total:
                          resetCreditsDetail.totalEarnedCount !== null
                            ? t('dash.cardUnitCount', {
                                count: resetCreditsDetail.totalEarnedCount,
                              })
                            : t('common.none'),
                        history:
                          resetCreditsDetail.historyEnabled === null
                            ? t('common.none')
                            : resetCreditsDetail.historyEnabled
                              ? t('common.enabled')
                              : t('common.disabled'),
                      })}
                    </span>
                  </div>
                </div>

                {resetCreditsDetail.credits.length > 0 ? (
                  <div className="telemetry-list" aria-label={t('dash.resetCardListAria')}>
                    {resetCreditsDetail.credits.map((card, idx) => (
                      <div
                        key={`${card.resetType}-${card.status}-${idx}`}
                        className="telemetry-list-row"
                      >
                        <div className="telemetry-list-main">
                          <span className="telemetry-list-title" title={card.resetType}>
                            {card.resetType === 'codex_rate_limits'
                              ? t('dash.resetCardDefaultName')
                              : card.resetType}
                          </span>
                          <span className="telemetry-list-sub">
                            {t('dash.expiresAt', {
                              time: card.expiresAt
                                ? formatBeijingShort(card.expiresAt, lang, t)
                                : t('common.notProvided'),
                            })}
                            {card.isSupportedByPlan === false
                              ? t('dash.notSupportedByPlan')
                              : ''}
                          </span>
                        </div>
                        <span
                          className={`telemetry-badge ${card.status === 'available' ? 'ok' : 'neutral'}`}
                        >
                          {getResetStatusLabel(card.status, t)}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="telemetry-muted-note">{t('dash.noResetCards')}</p>
                )}
              </div>
            ) : null}
          </div>

          <div className="telemetry-subcard">
            <div className="telemetry-subcard-title">
              <span>{t('dash.creditRecordsTitle')}</span>
              <span className="telemetry-badge neutral">
                {creditUsageEvents
                  ? t('dash.recordsCount', { count: events.length })
                  : t('common.pendingUpdate')}
              </span>
            </div>

            {!creditUsageEvents ? (
              <p className="telemetry-muted-note">{t('dash.creditRecordsWait')}</p>
            ) : events.length === 0 ? (
              <p className="telemetry-muted-note">{t('dash.creditRecordsEmpty')}</p>
            ) : (
              <>
                <div className="telemetry-list">
                  {visibleEvents.map((ev) => (
                    <div key={ev.usageId} className="telemetry-list-row">
                      <div className="telemetry-list-main">
                        <span className="telemetry-list-title">
                          {surfaceLabels[ev.productSurface] ?? ev.productSurface}
                        </span>
                        <span className="telemetry-list-sub">{ev.date}</span>
                      </div>
                      <strong className="telemetry-list-num">
                        {t('dash.creditsAmount', {
                          value: formatDecimalString(ev.creditAmount),
                        })}
                      </strong>
                    </div>
                  ))}
                </div>
                {events.length > 6 ? (
                  <button
                    type="button"
                    className="telemetry-link-btn"
                    onClick={() => setShowAllEvents((prev) => !prev)}
                  >
                    {showAllEvents
                      ? t('dash.collapseRecords')
                      : t('dash.expandRecords', { count: events.length })}
                  </button>
                ) : null}
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function SectionStorageUsage({
  storageUsage,
  t,
  onOpenStorage,
}: {
  storageUsage?: StorageUsageTelemetry;
  t: Translator;
  onOpenStorage: () => void;
}) {
  const usedPercent = storageUsage
    ? computeBytesPercent(storageUsage.usedBytes, storageUsage.allowedBytes)
    : 0;

  return (
    <section className="detail-card telemetry-section" aria-label={t('dash.storageTitle')}>
      <div className="telemetry-section-head">
        <h4>
          <span>{t('dash.storageTitle')}</span>
        </h4>
        <div className="telemetry-pill-row">
          {storageUsage?.planType ? (
            <span className="telemetry-badge accent">{storageUsage.planType}</span>
          ) : null}
          {storageUsage?.limitTier ? (
            <span className="telemetry-badge neutral">{storageUsage.limitTier}</span>
          ) : null}
          {storageUsage ? (
            <span className={`telemetry-badge ${storageUsage.isOverLimit ? 'danger' : 'ok'}`}>
              {storageUsage.isOverLimit ? t('dash.storageOver') : t('common.normal')}
            </span>
          ) : null}
        </div>
      </div>

      {!storageUsage ? (
        <div className="telemetry-empty-box">
          <p className="telemetry-empty-text">{t('dash.storageEmpty')}</p>
          <button type="button" className="banner-action-btn" onClick={onOpenStorage}>
            {t('dash.openStorageBtn')}
          </button>
        </div>
      ) : (
        <div className="telemetry-stack">
          <div className="telemetry-storage-hero">
            <div className="telemetry-storage-numbers">
              <strong>{formatGibFromBytes(storageUsage.usedBytes)}</strong>
              <span>/ {formatGibFromBytes(storageUsage.allowedBytes)}</span>
            </div>
            <span className="telemetry-storage-rem">
              {t('dash.storageRemaining', {
                remaining: formatGibFromBytes(storageUsage.remainingBytes),
                percent: usedPercent.toFixed(1),
              })}
            </span>
          </div>

          <div
            className="telemetry-storage-track"
            role="progressbar"
            aria-label={t('dash.storageTrackAria')}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(usedPercent)}
          >
            <span
              className={`telemetry-storage-fill ${storageUsage.isOverLimit || usedPercent >= 90 ? 'danger' : ''}`}
              style={{ width: `${usedPercent}%` }}
            />
          </div>

          <div className="telemetry-kpi-grid">
            <div className="telemetry-kpi-box">
              <span className="telemetry-kpi-label">{t('dash.imagesCount')}</span>
              <strong className="telemetry-kpi-val">
                {formatExactInteger(storageUsage.imagesCount)}
              </strong>
              <span className="telemetry-kpi-hint">
                {formatGibFromBytes(storageUsage.imagesBytes)}
              </span>
            </div>
            <div className="telemetry-kpi-box">
              <span className="telemetry-kpi-label">{t('dash.otherFilesCount')}</span>
              <strong className="telemetry-kpi-val">
                {formatExactInteger(storageUsage.filesCount)}
              </strong>
              <span className="telemetry-kpi-hint">
                {formatGibFromBytes(storageUsage.filesBytes)}
              </span>
            </div>
          </div>

          {storageUsage.breakdownBySource.length > 0 ? (
            <div className="telemetry-subcard">
              <div className="telemetry-subcard-title">
                <span>{t('dash.storageSourceTitle')}</span>
              </div>
              <div className="telemetry-kv-list">
                {storageUsage.breakdownBySource.map((item) => (
                  <div key={item.source} className="telemetry-kv-row">
                    <span className="telemetry-kv-label">
                      {getSourceLabel(item.source, t)}
                    </span>
                    <span className="telemetry-kv-value">
                      {formatGibFromBytes(item.usedBytes)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {storageUsage.breakdownByFileType.length > 0 ? (
            <details className="telemetry-details">
              <summary>
                <span>
                  {t('dash.storageByType', { count: storageUsage.breakdownByFileType.length })}
                </span>
              </summary>
              <div className="telemetry-kv-list telemetry-details-body">
                {storageUsage.breakdownByFileType.map((entry) => (
                  <div key={entry.fileType} className="telemetry-kv-row">
                    <span className="telemetry-kv-label">
                      {getFileTypeLabel(entry.fileType, t)}
                    </span>
                    <span className="telemetry-kv-value">
                      {t('dash.itemCount', { count: formatExactInteger(entry.count) })} ·{' '}
                      {formatGibFromBytes(entry.usedBytes)}
                    </span>
                  </div>
                ))}
              </div>
            </details>
          ) : null}
        </div>
      )}
    </section>
  );
}

function AttributionGroup({
  title,
  entries,
  labelMap,
}: {
  title: string;
  entries: AttributionShareEntry[];
  labelMap?: Record<string, string>;
}) {
  if (entries.length === 0) {
    return null;
  }
  const top = entries.slice(0, 6);
  return (
    <div className="telemetry-subsection">
      <span className="telemetry-mini-label">{title}</span>
      <div className="telemetry-bar-list">
        {top.map((item) => {
          const friendly = labelMap?.[item.key];
          const displayLabel = friendly ?? item.key;
          const clampedWidth = Math.min(100, Math.max(0, item.percent));
          return (
            <div key={item.key} className="telemetry-bar-item">
              <div className="telemetry-bar-head">
                <span className="telemetry-bar-key" title={item.key}>
                  {displayLabel}
                </span>
                <strong className="telemetry-bar-pct">{item.percent.toFixed(1)}%</strong>
              </div>
              <div className="telemetry-mini-track">
                <span className="telemetry-mini-fill" style={{ width: `${clampedWidth}%` }} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function WorkspaceUsageBlock({
  win,
  lang,
  t,
}: {
  win?: DailyWorkspaceUsageWindow;
  lang: ResolvedLanguage;
  t: Translator;
}) {
  if (!win) {
    return (
      <div className="telemetry-subcard">
        <div className="telemetry-subcard-title">
          <span>{t('dash.turnsAndTokensTitle')}</span>
          <span className="telemetry-badge neutral">{t('common.pendingUpdate')}</span>
        </div>
        <p className="telemetry-muted-note">{t('dash.turnsAndTokensEmpty')}</p>
      </div>
    );
  }

  const totalTokensBig = parseTokenCount(win.summary.textTotalTokens);
  const cachePct =
    win.summary.inputCacheRatio !== null
      ? `${(win.summary.inputCacheRatio * 100).toFixed(2)}%`
      : t('common.noData');

  return (
    <div className="telemetry-subcard">
      <div className="telemetry-subcard-title">
        <span>{t('dash.turnsAndTokensTitle')}</span>
        <div className="telemetry-pill-row">
          <span
            className={`telemetry-badge ${win.summary.tokenPartsMatchTotal ? 'ok' : 'warn'}`}
            title={t('dash.partsMatchTitle')}
          >
            {win.summary.tokenPartsMatchTotal ? t('dash.partsMatchOk') : t('dash.partsMatchDiff')}
          </span>
        </div>
      </div>

      <div className="telemetry-kpi-grid">
        <div className="telemetry-kpi-box">
          <span className="telemetry-kpi-label">{t('dash.turnsLabel')}</span>
          <strong className="telemetry-kpi-val">
            {formatExactInteger(win.summary.totalTurns)}
          </strong>
          <span className="telemetry-kpi-hint">
            {t('dash.recordedDays', { days: win.days.length })}
          </span>
        </div>
        <div className="telemetry-kpi-box">
          <span className="telemetry-kpi-label">{t('dash.cacheHitRate')}</span>
          <strong className="telemetry-kpi-val">{cachePct}</strong>
          <span className="telemetry-kpi-hint">
            {t('dash.totalTokensCompact', {
              value: totalTokensBig !== null ? compactTokenCount(totalTokensBig, lang) : '—',
            })}
          </span>
        </div>
      </div>

      <div className="telemetry-kv-list">
        <div className="telemetry-kv-row">
          <span className="telemetry-kv-label">{t('dash.tokenTotal')}</span>
          <strong className="telemetry-kv-value">
            {formatExactInteger(win.summary.textTotalTokens)}
          </strong>
        </div>
        <div className="telemetry-kv-row">
          <span className="telemetry-kv-label">{t('dash.cachedInput')}</span>
          <span className="telemetry-kv-value">
            {formatExactInteger(win.summary.cachedTextInputTokens)}
          </span>
        </div>
        <div className="telemetry-kv-row">
          <span className="telemetry-kv-label">{t('dash.uncachedInput')}</span>
          <span className="telemetry-kv-value">
            {formatExactInteger(win.summary.uncachedTextInputTokens)}
          </span>
        </div>
        <div className="telemetry-kv-row">
          <span className="telemetry-kv-label">{t('dash.outputTokens')}</span>
          <span className="telemetry-kv-value">
            {formatExactInteger(win.summary.textOutputTokens)}
          </span>
        </div>
      </div>

      {win.summary.byClient.length > 0 ? (
        <div className="telemetry-subsection">
          <span className="telemetry-mini-label">{t('dash.byClientTitle')}</span>
          <div className="telemetry-kv-list">
            {win.summary.byClient.map((client) => {
              const clientTokens = parseTokenCount(client.textTotalTokens);
              return (
                <div key={client.clientId} className="telemetry-kv-row">
                  <span className="telemetry-kv-label" title={client.clientId}>
                    {getClientLabel(client.clientId, t)}
                  </span>
                  <span
                    className="telemetry-kv-value"
                    title={
                      clientTokens !== null
                        ? `${formatBigIntWithCommas(clientTokens)} Token`
                        : undefined
                    }
                  >
                    {t('dash.countTimes', { count: formatExactInteger(client.turns) })}
                    {clientTokens !== null ? ` · ${compactTokenCount(clientTokens, lang)}` : ''}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {win.summary.byModel.length > 0 ? (
        <div className="telemetry-subsection">
          <span className="telemetry-mini-label">{t('dash.byModelTurnsTitle')}</span>
          <div className="telemetry-kv-list">
            {win.summary.byModel.slice(0, 8).map((item) => (
              <div key={item.model} className="telemetry-kv-row">
                <span className="telemetry-kv-label">{item.model}</span>
                <span className="telemetry-kv-value">
                  {t('dash.countTimes', { count: formatExactInteger(item.turns) })}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function UsageBreakdownBlock({
  win,
  t,
}: {
  win?: DailyUsageBreakdownWindow;
  t: Translator;
}) {
  const [activeDim, setActiveDim] = useState<'all' | 'trigger-surface'>('all');

  if (!win) {
    return (
      <div className="telemetry-subcard">
        <div className="telemetry-subcard-title">
          <span>{t('dash.breakdownTitle')}</span>
          <span className="telemetry-badge neutral">{t('common.pendingUpdate')}</span>
        </div>
        <p className="telemetry-muted-note">{t('dash.breakdownEmpty')}</p>
      </div>
    );
  }

  return (
    <div className="telemetry-subcard">
      <div className="telemetry-subcard-title">
        <span>{t('dash.breakdownTitle')}</span>
        <span className="telemetry-badge accent">{formatUnitsLabel(win.units, t)}</span>
      </div>

      <AttributionGroup title={t('dash.byModel')} entries={win.byModel} />
      <AttributionGroup
        title={t('dash.byScene')}
        entries={win.byThreadSource}
        labelMap={getSceneLabelMap(t)}
      />

      {win.byTurnTrigger.length > 0 || win.bySurface.length > 0 ? (
        <div className="telemetry-subsection">
          <button
            type="button"
            className="telemetry-link-btn"
            onClick={() =>
              setActiveDim((prev) => (prev === 'all' ? 'trigger-surface' : 'all'))
            }
          >
            {activeDim === 'trigger-surface'
              ? t('dash.collapseBreakdown')
              : t('dash.expandBreakdown')}
          </button>
          {activeDim === 'trigger-surface' ? (
            <div className="telemetry-stack-tight">
              <AttributionGroup
                title={t('dash.byTrigger')}
                entries={win.byTurnTrigger}
                labelMap={getTriggerLabelMap(t)}
              />
              <AttributionGroup
                title={t('dash.byDevice')}
                entries={win.bySurface}
                labelMap={getSurfaceLabelMap(t)}
              />
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function PluginAndSkillBlock({
  pluginWin,
  skillWin,
  lang,
  t,
}: {
  pluginWin?: DailyPluginMetricsWindow;
  skillWin?: DailySkillMetricsWindow;
  lang: ResolvedLanguage;
  t: Translator;
}) {
  const [showAllPlugins, setShowAllPlugins] = useState(false);
  const plugins = pluginWin?.plugins ?? [];
  const visiblePlugins = showAllPlugins ? plugins : plugins.slice(0, 6);

  return (
    <div className="telemetry-subcard">
      <div className="telemetry-subcard-title">
        <span>{t('dash.pluginsSkillsTitle')}</span>
        {pluginWin ? (
          <span className="telemetry-badge accent">
            {t('dash.countTimes', { count: formatExactInteger(pluginWin.totalInvocations) })}
          </span>
        ) : (
          <span className="telemetry-badge neutral">{t('common.pendingUpdate')}</span>
        )}
      </div>

      {pluginWin ? (
        plugins.length > 0 ? (
          <div className="telemetry-subsection">
            <div className="telemetry-list">
              {visiblePlugins.map((plugin) => (
                <div key={plugin.pluginId || plugin.pluginName} className="telemetry-list-row">
                  <div className="telemetry-list-main">
                    <span className="telemetry-list-title" title={plugin.pluginName}>
                      {plugin.displayName || plugin.pluginName}
                    </span>
                    {plugin.marketplace ? (
                      <span className="telemetry-list-sub">{plugin.marketplace}</span>
                    ) : null}
                  </div>
                  <strong className="telemetry-list-num">
                    {t('dash.countTimes', { count: formatExactInteger(plugin.invocationCounts) })}
                  </strong>
                </div>
              ))}
            </div>
            {plugins.length > 6 ? (
              <button
                type="button"
                className="telemetry-link-btn"
                onClick={() => setShowAllPlugins((prev) => !prev)}
              >
                {showAllPlugins
                  ? t('dash.collapsePlugins')
                  : t('dash.expandPlugins', { count: plugins.length })}
              </button>
            ) : null}
          </div>
        ) : (
          <p className="telemetry-muted-note">{t('dash.noPluginsUsed')}</p>
        )
      ) : (
        <p className="telemetry-muted-note">{t('dash.pluginsPending')}</p>
      )}

      <div className="telemetry-subsection">
        <div className="telemetry-kv-row">
          <span className="telemetry-kv-label">{t('dash.skillsUsage')}</span>
          {!skillWin ? (
            <span className="telemetry-badge neutral">{t('common.pendingUpdate')}</span>
          ) : skillWin.isEmpty || skillWin.itemsCount === 0 ? (
            <span className="telemetry-kv-value muted">{t('dash.noSkillsUsed')}</span>
          ) : (
            <span className="telemetry-badge ok">
              {t('dash.skillsCount', { count: skillWin.itemsCount })}
            </span>
          )}
        </div>
        {skillWin?.dataFreshnessTs ? (
          <span className="telemetry-muted-time">
            {t('dash.updatedPrefix', {
              time: formatBeijingShort(skillWin.dataFreshnessTs, lang, t),
            })}
          </span>
        ) : null}
      </div>
    </div>
  );
}

function ThreadUsageBlock({
  threadUsage,
  t,
}: {
  threadUsage?: ThreadUsageQueryTelemetry;
  t: Translator;
}) {
  const [showAllThreads, setShowAllThreads] = useState(false);

  if (!threadUsage) {
    return null;
  }

  const informativeThreads = threadUsage.threads.filter(
    (item) => item.dataStatus === 'available' || item.dataStatus === 'partial',
  );
  const visibleThreads = showAllThreads ? informativeThreads : informativeThreads.slice(0, 5);

  return (
    <div className="telemetry-subcard">
      <div className="telemetry-subcard-title">
        <span>{t('dash.threadsTitle')}</span>
        <span className="telemetry-badge neutral">
          {t('dash.threadsSummary', {
            total: threadUsage.totalThreads,
            withPct: threadUsage.threadsWithWeeklyPercent,
          })}
        </span>
      </div>

      <div className="telemetry-pill-row">
        <span className="telemetry-badge ok">
          {t('dash.threadStatus.available')} {threadUsage.statusCounts.available}
        </span>
        <span className="telemetry-badge warn">
          {t('dash.threadStatus.partial')} {threadUsage.statusCounts.partial}
        </span>
        <span className="telemetry-badge neutral">
          {t('dash.threadStatus.unavailable')} {threadUsage.statusCounts.unavailable}
        </span>
        {threadUsage.statusCounts.other > 0 ? (
          <span className="telemetry-badge neutral">
            {t('dash.threadStatus.other')} {threadUsage.statusCounts.other}
          </span>
        ) : null}
      </div>

      {visibleThreads.length > 0 ? (
        <div className="telemetry-list">
          {visibleThreads.map((thread) => {
            const firstModel = thread.groups.find((g) => g.model)?.model;
            return (
              <div key={thread.threadKey} className="telemetry-list-row">
                <div className="telemetry-list-main">
                  <span className="telemetry-list-title">
                    {t('dash.threadLabel', { key: thread.threadKey })}
                    {firstModel ? ` · ${firstModel}` : ''}
                  </span>
                  <span className="telemetry-list-sub">
                    {t('dash.threadWeeklyPct', {
                      value:
                        thread.weeklyLimitPercent !== null
                          ? formatPercentFixed(thread.weeklyLimitPercent)
                          : t('common.none'),
                    })}
                    {' · '}
                    {t('dash.threadCredits', {
                      value:
                        thread.balanceUsageCredits !== null
                          ? formatDecimalString(thread.balanceUsageCredits)
                          : t('common.none'),
                    })}
                  </span>
                </div>
                <span
                  className={`telemetry-badge ${thread.dataStatus === 'available' ? 'ok' : 'warn'}`}
                >
                  {getThreadStatusLabel(thread.dataStatus, t)}
                </span>
              </div>
            );
          })}
        </div>
      ) : null}

      {informativeThreads.length > 5 ? (
        <button
          type="button"
          className="telemetry-link-btn"
          onClick={() => setShowAllThreads((prev) => !prev)}
        >
          {showAllThreads
            ? t('dash.collapseThreads')
            : t('dash.expandThreads', { count: informativeThreads.length })}
        </button>
      ) : null}
    </div>
  );
}

function PlanLimitHistoryBlock({
  planLimitHistory,
  lang,
  t,
}: {
  planLimitHistory?: PlanLimitHistoryTelemetry;
  lang: ResolvedLanguage;
  t: Translator;
}) {
  if (!planLimitHistory) {
    return null;
  }

  const hasIncompleteAccounting = planLimitHistory.periods.some(
    (p) => p.accountingComplete === false,
  );
  const isIncomplete =
    planLimitHistory.coverageComplete === false || hasIncompleteAccounting;

  return (
    <div className="telemetry-subcard">
      <div className="telemetry-subcard-title">
        <span>{t('dash.historyTitle')}</span>
        {isIncomplete ? (
          <span className="telemetry-badge warn">{t('dash.historyIncomplete')}</span>
        ) : (
          <span className="telemetry-badge ok">{t('dash.historyComplete')}</span>
        )}
      </div>

      <p className="telemetry-muted-note">{t('dash.historyNote')}</p>

      {planLimitHistory.periods.length > 0 ? (
        <div className="telemetry-list">
          {planLimitHistory.periods.map((period, idx) => {
            const daysLabel =
              period.windowMinutes >= 1440 && period.windowMinutes % 1440 === 0
                ? t('dash.periodDays', { days: period.windowMinutes / 1440 })
                : t('dash.periodMinutes', { minutes: period.windowMinutes });
            return (
              <div
                key={`${period.startsAt ?? idx}-${period.windowMinutes}`}
                className="telemetry-period-card"
              >
                <div className="telemetry-list-row">
                  <div className="telemetry-list-main">
                    <span className="telemetry-list-title">
                      {daysLabel}
                      {period.planType ? ` · ${period.planType}` : ''}
                    </span>
                    <span className="telemetry-list-sub">
                      {period.startsAt
                        ? formatBeijingShort(period.startsAt, lang, t)
                        : t('dash.unknownStart')}{' '}
                      ~{' '}
                      {period.endsAt
                        ? formatBeijingShort(period.endsAt, lang, t)
                        : t('dash.unknownEnd')}
                    </span>
                  </div>
                  <div className="telemetry-period-right">
                    <strong className="telemetry-list-num">
                      {period.usedPercent.toFixed(1)}%
                    </strong>
                    {period.accountingComplete === false ? (
                      <span className="telemetry-badge warn">{t('dash.dataIncomplete')}</span>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="telemetry-muted-note">{t('dash.noHistory')}</p>
      )}
    </div>
  );
}

export function TelemetryDashboard({
  telemetry,
  lang = 'zh-CN',
  onOpenUrl,
  visibility,
}: TelemetryDashboardProps) {
  const t = useMemo(() => createTranslator(lang), [lang]);
  const quickEntryLinks = useMemo(() => getQuickEntryLinks(t), [t]);
  const showQuickLinks = visibility?.quickLinks ?? true;
  const showRealtimeAndCredits = visibility?.realtimeAndCredits ?? true;
  const showStorage = visibility?.storage ?? true;
  const showAnalytics = visibility?.analytics ?? true;
  const openUrl = onOpenUrl ?? defaultOpenUrl;

  const windowTabs = useMemo(() => buildWindowTabs(telemetry, t), [telemetry, t]);
  const [selectedWindowKey, setSelectedWindowKey] = useState<DateWindowKey | null>(null);

  useEffect(() => {
    if (windowTabs.length === 0) {
      setSelectedWindowKey(null);
      return;
    }
    if (
      !selectedWindowKey ||
      !windowTabs.some((tab) => tab.windowKey === selectedWindowKey)
    ) {
      setSelectedWindowKey(windowTabs[0]!.windowKey);
    }
  }, [windowTabs, selectedWindowKey]);

  const activeTab = useMemo(
    () => windowTabs.find((tab) => tab.windowKey === selectedWindowKey) ?? windowTabs[0],
    [windowTabs, selectedWindowKey],
  );

  const selectedWorkspaceWin = telemetry
    ? pickWindowEntry(
        telemetry.workspaceUsageWindows,
        activeTab?.windowKey ?? null,
        activeTab?.days,
      )
    : undefined;
  const selectedBreakdownWin = telemetry
    ? pickWindowEntry(
        telemetry.usageBreakdownWindows,
        activeTab?.windowKey ?? null,
        activeTab?.days,
      )
    : undefined;
  const selectedPluginWin = telemetry
    ? pickWindowEntry(
        telemetry.pluginMetricsWindows,
        activeTab?.windowKey ?? null,
        activeTab?.days,
      )
    : undefined;
  const selectedSkillWin = telemetry
    ? pickWindowEntry(
        telemetry.skillMetricsWindows,
        activeTab?.windowKey ?? null,
        activeTab?.days,
      )
    : undefined;

  const hasAnalyticsData = Boolean(
    windowTabs.length > 0 || telemetry?.threadUsage || telemetry?.planLimitHistory,
  );

  if (
    !showQuickLinks &&
    !showRealtimeAndCredits &&
    !showStorage &&
    !showAnalytics &&
    !telemetry?.lastHttpError
  ) {
    return null;
  }

  return (
    <div className="telemetry-dashboard" aria-label={t('dash.aria')}>
      {/* Quick Refresh Entry Bar */}
      {showQuickLinks ? (
        <nav className="detail-card telemetry-quick-card" aria-label={t('dash.quickLinksTitle')}>
          <div className="telemetry-quick-head">
            <span>{t('dash.quickLinksTitle')}</span>
            <span className="telemetry-sub-meta">{t('dash.quickLinksHint')}</span>
          </div>
          <div className="telemetry-quick-bar">
            {quickEntryLinks.map((item) => (
              <button
                key={item.url}
                type="button"
                className="telemetry-quick-pill"
                onClick={() => openUrl(item.url)}
              >
                <span>{item.label}</span>
                <ExternalLinkIcon />
              </button>
            ))}
          </div>
        </nav>
      ) : null}

      {/* HTTP Status Notice */}
      {telemetry?.lastHttpError ? renderHttpStatusNotice(telemetry.lastHttpError, lang, t) : null}

      {/* Section A: Real-time windows, model availability, credits & reset cards */}
      {showRealtimeAndCredits ? (
        <SectionRealtimeCredits
          whamUsage={telemetry?.whamUsage}
          resetCreditsDetail={telemetry?.resetCreditsDetail}
          creditUsageEvents={telemetry?.creditUsageEvents}
          lang={lang}
          t={t}
          onOpenOverview={() => openUrl('https://chatgpt.com/settings/usage?tab=overview')}
        />
      ) : null}

      {/* Section B: Storage Usage */}
      {showStorage ? (
        <SectionStorageUsage
          storageUsage={telemetry?.storageUsage}
          t={t}
          onOpenStorage={() => openUrl('https://chatgpt.com/settings/storage')}
        />
      ) : null}

      {/* Section C: 7d / 30d Analytics */}
      {showAnalytics ? (
        <section className="detail-card telemetry-section" aria-label={t('dash.analyticsTitle')}>
        <div className="telemetry-section-head">
          <h4>
            <span>{t('dash.analyticsTitle')}</span>
          </h4>
          {activeTab ? (
            <span className="telemetry-sub-meta" title={activeTab.windowKey}>
              {activeTab.rangeLabel}
            </span>
          ) : null}
        </div>

        {!hasAnalyticsData ? (
          <div className="telemetry-empty-box">
            <p className="telemetry-empty-text">{t('dash.analyticsEmpty')}</p>
            <button
              type="button"
              className="banner-action-btn"
              onClick={() => openUrl('https://chatgpt.com/settings/usage?tab=analytics')}
            >
              {t('dash.openAnalyticsBtn')}
            </button>
          </div>
        ) : (
          <div className="telemetry-stack">
            {windowTabs.length > 0 ? (
              <div
                className="telemetry-window-tabs"
                role="tablist"
                aria-label={t('dash.windowTabsAria')}
              >
                {windowTabs.map((tab) => {
                  const selected = tab.windowKey === activeTab?.windowKey;
                  return (
                    <button
                      key={tab.windowKey}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      className="telemetry-window-tab"
                      title={tab.rangeLabel}
                      onClick={() => setSelectedWindowKey(tab.windowKey)}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            ) : null}

            <WorkspaceUsageBlock win={selectedWorkspaceWin} lang={lang} t={t} />
            <UsageBreakdownBlock win={selectedBreakdownWin} t={t} />
            <PluginAndSkillBlock
              pluginWin={selectedPluginWin}
              skillWin={selectedSkillWin}
              lang={lang}
              t={t}
            />
            <ThreadUsageBlock threadUsage={telemetry?.threadUsage} t={t} />
            <PlanLimitHistoryBlock
              planLimitHistory={telemetry?.planLimitHistory}
              lang={lang}
              t={t}
            />
          </div>
        )}
      </section>
      ) : null}
    </div>
  );
}
