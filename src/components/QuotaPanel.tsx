// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import React, { useEffect, useState } from 'react';
import type { AccountProfileTelemetry } from '../shared/telemetryTypes';
import {
  QUOTA_CARD_ORDER,
  type QuotaCardId,
  type ResolvedLanguage,
  type ThemePreference,
  type UsageMetric,
  type UsageReadMetaV1,
  type UsageSnapshotV1,
} from '../shared/types';
import { createTranslator, type Translator } from '../shared/i18n';
import {
  calculateRemainingPercent,
  compactTokenCount,
  formatBigIntWithCommas,
  formatDecimalString,
  formatResetTime,
  getQuotaStatus,
  parseTokenCount,
} from '../shared/format';
import {
  DeepResearchIcon,
  ExportIcon,
  ImageGenerationIcon,
  MoonIcon,
  OverviewMarkIcon,
  SettingsIcon,
  SidePanelIcon,
  SunIcon,
  SwitchPlatformIcon,
  SystemThemeIcon,
  WeeklyQuotaIcon,
} from './Icons';

export interface QuotaPanelProps {
  snapshot: UsageSnapshotV1 | null;
  readMeta: UsageReadMetaV1 | null;
  isPreview: boolean;
  theme?: ThemePreference;
  lang?: ResolvedLanguage;
  accountProfile?: AccountProfileTelemetry;
  planType?: string;
  showTokenRow?: boolean;
  onSwitchPlatform?: () => void;
  switchPlatformLabel?: string;
  onExportJson?: () => void;
  onCycleTheme?: () => void;
  onExitPreview?: () => void;
  onOpenSidePanel?: () => void;
  onOpenOptions?: () => void;
  onOpenChatGPT?: () => void;
  showActions?: boolean;
  className?: string;
}

interface CardSpec {
  id: QuotaCardId;
  title: string;
  cardClass: string;
  ariaLabel: string;
  Icon: React.ComponentType;
}

function getCardSpecs(t: Translator): Record<QuotaCardId, CardSpec> {
  return {
    'weekly-quota': {
      id: 'weekly-quota',
      title: t('quota.weeklyQuota'),
      cardClass: 'card weekly',
      ariaLabel: t('quota.ariaRemainingPercent', { title: t('quota.weeklyQuota') }),
      Icon: WeeklyQuotaIcon,
    },
    'deep-research': {
      id: 'deep-research',
      title: t('quota.deepResearch'),
      cardClass: 'card research',
      ariaLabel: t('quota.ariaRemainingPercent', { title: t('quota.deepResearch') }),
      Icon: DeepResearchIcon,
    },
    'image-generation': {
      id: 'image-generation',
      title: t('quota.imageGeneration'),
      cardClass: 'card image',
      ariaLabel: t('quota.ariaRemainingPercent', { title: t('quota.imageGeneration') }),
      Icon: ImageGenerationIcon,
    },
  };
}

function isZeroDecimal(raw: string): boolean {
  return /^0+(?:\.0+)?$/.test(raw.trim());
}

function getThemeButtonMeta(
  theme: ThemePreference,
  t: Translator,
): {
  label: string;
  Icon: React.ComponentType;
} {
  if (theme === 'dark') {
    return { label: t('theme.cycleDark'), Icon: MoonIcon };
  }
  if (theme === 'system') {
    return { label: t('theme.cycleSystem'), Icon: SystemThemeIcon };
  }
  return { label: t('theme.cycleLight'), Icon: SunIcon };
}

// Percentages based on a fallback are estimates. Only the view uses this
// denominator. Preserve the original missing limit in storage and exports.
const DEFAULT_CARD_CAPACITIES: Partial<Record<QuotaCardId, number>> = {
  'deep-research': 250,
  'image-generation': 1000,
};

const FREE_CARD_CAPACITIES: Partial<Record<QuotaCardId, number>> = {
  'deep-research': 5,
  'image-generation': 10,
};

function resolveEffectiveMetricForDisplay(
  cardId: QuotaCardId,
  metric: UsageMetric,
  planType?: string,
): UsageMetric {
  if (metric.unit !== 'count' || metric.limit !== undefined) {
    return metric;
  }
  const isFreePlan = planType?.trim().toLowerCase() === 'free';
  const baseline = isFreePlan
    ? FREE_CARD_CAPACITIES[cardId]
    : DEFAULT_CARD_CAPACITIES[cardId];
  if (!baseline) {
    return metric;
  }
  const rawRemaining = metric.remaining?.trim() ?? '';
  if (!/^\d+(?:\.\d+)?$/.test(rawRemaining)) {
    return metric;
  }
  const remNum = Number(rawRemaining);
  if (!Number.isFinite(remNum) || remNum < 0) {
    return metric;
  }
  const effectiveLimit = remNum > baseline ? Math.ceil(remNum) : baseline;
  return {
    ...metric,
    limit: String(effectiveLimit),
  };
}

function buildCardDisplay(
  cardId: QuotaCardId,
  metric: UsageMetric | undefined,
  lang: ResolvedLanguage,
  t: Translator,
  planType?: string,
) {
  if (!metric) {
    return {
      status: getQuotaStatus(null, false, false, lang),
      percent: null as number | null,
      valueDisplay: '—',
      unitDisplay: '',
      showRightPercent: false,
      rightPercentDisplay: '',
      fillWidth: 0,
      ariaValueText: t('common.noData'),
      resetInfo: { display: t('common.notProvided'), isBeijingTime: false } as {
        display: string;
        datetime?: string;
        isBeijingTime: boolean;
      },
    };
  }

  const displayMetric = resolveEffectiveMetricForDisplay(cardId, metric, planType);
  const percent = calculateRemainingPercent(displayMetric);
  const rawRemaining = displayMetric.remaining?.trim() ?? '';
  const hasRemainingValue = rawRemaining.length > 0 || percent !== null;
  const remainingIsZero =
    rawRemaining.length > 0 ? isZeroDecimal(rawRemaining) : percent === 0;
  const status = getQuotaStatus(percent, hasRemainingValue, remainingIsZero, lang);

  let valueDisplay = '—';
  let unitDisplay = '';
  let showRightPercent = false;

  if (metric.unit === 'percent') {
    if (rawRemaining.length > 0) {
      valueDisplay = `${formatDecimalString(rawRemaining)}%`;
    } else if (percent !== null) {
      valueDisplay = `${formatDecimalString(String(Number(percent.toFixed(1))))}%`;
    }
    unitDisplay = valueDisplay === '—' ? '' : t('quota.remainingUnitPercent');
    showRightPercent = false;
  } else if (metric.unit === 'count') {
    if (rawRemaining.length > 0) {
      valueDisplay = formatDecimalString(rawRemaining);
      unitDisplay = t('quota.remainingUnitCount');
    }
    showRightPercent = percent !== null && cardId !== 'weekly-quota';
  } else if (metric.unit === 'credits') {
    if (rawRemaining.length > 0) {
      valueDisplay = formatDecimalString(rawRemaining);
      unitDisplay = t('quota.remainingUnitPercent');
    }
    showRightPercent = percent !== null && cardId !== 'weekly-quota';
  } else if (metric.unit === 'tokens') {
    if (rawRemaining.length > 0) {
      const parsed = parseTokenCount(rawRemaining);
      valueDisplay =
        parsed !== null ? compactTokenCount(parsed, lang) : formatDecimalString(rawRemaining);
      unitDisplay = `Token ${t('quota.remainingUnitPercent')}`;
    }
    showRightPercent = percent !== null && cardId !== 'weekly-quota';
  }

  const clampedPercent =
    percent !== null ? Math.max(0, Math.min(100, percent)) : null;
  const rightPercentDisplay =
    clampedPercent !== null
      ? `${formatDecimalString(String(Number(clampedPercent.toFixed(1))))}%`
      : '';
  const fillWidth =
    clampedPercent !== null && status.key !== 'empty' && status.key !== 'missing'
      ? clampedPercent
      : 0;

  let ariaValueText = status.label;
  if (valueDisplay !== '—') {
    ariaValueText =
      metric.unit === 'percent'
        ? t('quota.ariaRemainingValue', {
            value: valueDisplay.replace(/%$/, ''),
            status: status.label,
          })
        : t('quota.ariaRemainingCount', { value: valueDisplay, status: status.label });
  }

  const resetInfo = formatResetTime(metric, lang);

  return {
    status,
    percent: clampedPercent,
    valueDisplay,
    unitDisplay,
    showRightPercent,
    rightPercentDisplay,
    fillWidth,
    ariaValueText,
    resetInfo,
  };
}

function formatPlanBadge(planType?: string): string | null {
  if (!planType) return null;
  const trimmed = planType.trim();
  if (!trimmed) return null;
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase();
}

export function QuotaPanel({
  snapshot,
  readMeta,
  isPreview,
  theme = 'light',
  lang = 'zh-CN',
  accountProfile,
  planType,
  showTokenRow = true,
  onSwitchPlatform,
  switchPlatformLabel,
  onExportJson,
  onCycleTheme,
  onExitPreview,
  onOpenSidePanel,
  onOpenOptions,
  onOpenChatGPT,
  showActions = true,
  className,
}: QuotaPanelProps) {
  const t = createTranslator(lang);
  const cardSpecs = getCardSpecs(t);
  const resolvedSwitchLabel = switchPlatformLabel ?? t('action.switchToGemini');
  const [avatarFailed, setAvatarFailed] = useState(false);

  useEffect(() => {
    setAvatarFailed(false);
  }, [accountProfile?.avatarUrl]);

  const metrics = snapshot?.metrics ?? [];

  const weeklyTokenMetric = metrics.find(
    (m) => m.id === 'token-usage' && m.unit === 'tokens' && m.period === 'weekly',
  );
  const monthlyTokenMetric = metrics.find(
    (m) => m.id === 'token-usage' && m.unit === 'tokens' && m.period === 'monthly',
  );

  const weeklyTokenCount = showTokenRow
    ? parseTokenCount(weeklyTokenMetric?.used)
    : null;
  const monthlyTokenCount = showTokenRow
    ? parseTokenCount(monthlyTokenMetric?.used)
    : null;
  const hasTokenRow = weeklyTokenCount !== null || monthlyTokenCount !== null;

  const effectiveState = readMeta?.state ?? (snapshot ? 'ready' : 'waiting-for-usage');
  const isSignedOut = !isPreview && effectiveState === 'signed-out';

  const hasActions =
    showActions &&
    Boolean(
      onSwitchPlatform || onExportJson || onCycleTheme || onOpenSidePanel || onOpenOptions,
    );
  const themeBtn = getThemeButtonMeta(theme, t);

  const planBadge = formatPlanBadge(planType);
  const displayNickname = accountProfile?.nickname?.trim() || '';
  const displayEmail = accountProfile?.email?.trim() || '';
  const displayAvatarUrl = !avatarFailed ? accountProfile?.avatarUrl : undefined;
  const hasAccountProfile = Boolean(displayNickname || displayEmail || planBadge || displayAvatarUrl);
  const avatarInitial = (displayNickname || displayEmail || 'U').slice(0, 1).toUpperCase();

  const renderAccountIdentity = () => {
    if (!hasAccountProfile) return null;
    const tooltip = [displayNickname, planBadge, displayEmail].filter(Boolean).join(' · ');
    return (
      <div className="panel-account" title={tooltip || undefined}>
        {displayAvatarUrl ? (
          <img
            src={displayAvatarUrl}
            alt={displayNickname || t('quota.accountAvatarAlt')}
            className="panel-account-avatar"
            referrerPolicy="no-referrer"
            onError={() => setAvatarFailed(true)}
          />
        ) : (
          <span className="panel-account-avatar fallback" aria-hidden="true">
            {avatarInitial}
          </span>
        )}
        <div className="panel-account-meta">
          <div className="panel-account-line1">
            {displayNickname ? (
              <span className="panel-account-name">{displayNickname}</span>
            ) : null}
            {planBadge ? <span className="panel-account-plan">{planBadge}</span> : null}
          </div>
          {displayEmail ? (
            <span className="panel-account-email">{displayEmail}</span>
          ) : null}
        </div>
      </div>
    );
  };

  const renderActions = () => {
    if (!hasActions) return null;
    const ThemeIcon = themeBtn.Icon;
    return (
      <div className="panel-actions">
        {onSwitchPlatform ? (
          <button
            type="button"
            className="icon-btn"
            aria-label={resolvedSwitchLabel}
            title={resolvedSwitchLabel}
            onClick={onSwitchPlatform}
          >
            <SwitchPlatformIcon />
          </button>
        ) : null}
        {onExportJson ? (
          <button
            type="button"
            className="icon-btn"
            disabled={isSignedOut}
            aria-disabled={isSignedOut}
            aria-label={isSignedOut ? t('action.exportChatGPTSignedOut') : t('action.exportChatGPT')}
            title={isSignedOut ? t('action.exportChatGPTSignedOut') : t('action.exportChatGPT')}
            onClick={isSignedOut ? undefined : onExportJson}
          >
            <ExportIcon />
          </button>
        ) : null}
        {onCycleTheme ? (
          <button
            type="button"
            className="icon-btn"
            aria-label={themeBtn.label}
            title={themeBtn.label}
            onClick={onCycleTheme}
          >
            <ThemeIcon />
          </button>
        ) : null}
        {onOpenSidePanel ? (
          <button
            type="button"
            className="icon-btn"
            disabled={isSignedOut}
            aria-disabled={isSignedOut}
            aria-label={isSignedOut ? t('action.openSidePanelSignedOut') : t('action.openSidePanel')}
            title={isSignedOut ? t('action.openSidePanelSignedOut') : t('action.openSidePanel')}
            onClick={isSignedOut ? undefined : onOpenSidePanel}
          >
            <SidePanelIcon />
          </button>
        ) : null}
        {onOpenOptions ? (
          <button
            type="button"
            className="icon-btn"
            aria-label={t('action.openOptions')}
            title={t('action.openOptions')}
            onClick={onOpenOptions}
          >
            <SettingsIcon />
          </button>
        ) : null}
      </div>
    );
  };

  const renderStatusBanner = () => {
    if (isPreview) {
      return (
        <div className="status-banner" role="status" data-banner="preview">
          <div className="status-banner-main">
            <span className="status-pill">{t('quota.previewBadge')}</span>
            <span className="status-banner-text">{t('quota.previewPrompt')}</span>
          </div>
          {onExitPreview ? (
            <button
              type="button"
              className="banner-action-btn"
              onClick={onExitPreview}
            >
              {t('quota.exitPreview')}
            </button>
          ) : null}
        </div>
      );
    }

    const state = readMeta?.state ?? (snapshot ? 'ready' : 'waiting-for-usage');
    const isPrior = Boolean(readMeta?.isPriorReading);
    const hasCached = Boolean(snapshot);

    if (state === 'signed-out') {
      return (
        <div className="status-banner" role="status" data-banner="signed-out">
          <div className="status-banner-main">
            <span className="status-pill signed-out">{t('quota.signedOutBadge')}</span>
            <span className="status-banner-text">{t('quota.signedOutPrompt')}</span>
          </div>
          {onOpenChatGPT ? (
            <button
              type="button"
              className="banner-action-btn"
              onClick={onOpenChatGPT}
            >
              {t('quota.goSignIn')}
            </button>
          ) : null}
        </div>
      );
    }

    if (state === 'waiting-for-usage') {
      return (
        <div className="status-banner" role="status" data-banner="waiting">
          <div className="status-banner-main">
            {hasCached || isPrior ? (
              <span className="status-pill prior">{t('quota.priorBadge')}</span>
            ) : null}
            <span className="status-banner-text">{t('quota.waitingPrompt')}</span>
          </div>
          {onOpenChatGPT ? (
            <button
              type="button"
              className="banner-action-btn"
              onClick={onOpenChatGPT}
            >
              {t('quota.openUsage')}
            </button>
          ) : null}
        </div>
      );
    }

    if (state === 'reading') {
      return (
        <div className="status-banner" role="status" data-banner="reading">
          <div className="status-banner-main">
            <span className="status-banner-text">{t('quota.readingPrompt')}</span>
          </div>
        </div>
      );
    }

    if (state === 'unrecognized') {
      return (
        <div className="status-banner" role="status" data-banner="unrecognized">
          <div className="status-banner-main">
            {hasCached || isPrior ? (
              <span className="status-pill prior">{t('quota.priorBadge')}</span>
            ) : null}
            <span className="status-banner-text">{t('quota.unrecognizedPrompt')}</span>
          </div>
          {onOpenChatGPT ? (
            <button
              type="button"
              className="banner-action-btn"
              onClick={onOpenChatGPT}
            >
              {t('quota.openUsage')}
            </button>
          ) : null}
        </div>
      );
    }

    if (state === 'ready' && isPrior) {
      return (
        <div className="status-banner" role="status" data-banner="prior">
          <div className="status-banner-main">
            <span className="status-pill prior">{t('quota.priorBadge')}</span>
            <span className="status-banner-text">{t('quota.waitingPrompt')}</span>
          </div>
        </div>
      );
    }

    return null;
  };

  if (isSignedOut) {
    return (
      <div
        className={
          className
            ? `glass-panel is-signed-out ${className}`
            : 'glass-panel is-signed-out'
        }
      >
        {hasActions ? (
          <div className="panel-heading-top signed-out-actions">
            {renderActions()}
          </div>
        ) : null}
        <div className="signed-out-stage">{renderStatusBanner()}</div>
      </div>
    );
  }

  return (
    <div className={className ? `glass-panel ${className}` : 'glass-panel'}>
      <div className="panel-heading">
        {hasTokenRow ? (
          <>
            {hasActions || hasAccountProfile ? (
              <div
                className={
                  hasAccountProfile
                    ? 'panel-heading-top with-account'
                    : 'panel-heading-top'
                }
              >
                {renderAccountIdentity()}
                {renderActions()}
              </div>
            ) : null}
            <dl className="token-usage" aria-label={t('dash.tokenTotal')}>
              {weeklyTokenCount !== null ? (
                <div
                  className="token-stat"
                  data-token-period="weekly"
                  title={`${formatBigIntWithCommas(weeklyTokenCount)} Token`}
                >
                  <dt>{t('quota.weeklyTokensUsed')}</dt>
                  <dd>
                    <strong>{compactTokenCount(weeklyTokenCount, lang)}</strong>
                    <span>Token</span>
                  </dd>
                </div>
              ) : null}
              {monthlyTokenCount !== null ? (
                <div
                  className="token-stat"
                  data-token-period="monthly"
                  title={`${formatBigIntWithCommas(monthlyTokenCount)} Token`}
                >
                  <dt>{t('quota.monthlyTokensUsed')}</dt>
                  <dd>
                    <strong>{compactTokenCount(monthlyTokenCount, lang)}</strong>
                    <span>Token</span>
                  </dd>
                </div>
              ) : null}
            </dl>
          </>
        ) : hasAccountProfile ? (
          <div className="panel-heading-top with-account">
            {renderAccountIdentity()}
            {renderActions()}
          </div>
        ) : (
          <div className="panel-heading-bar">
            <header className="panel-header">
              <span className="mark">
                <OverviewMarkIcon />
              </span>
              <div className="panel-header-text">
                <h3>{t('quota.headerTitle')}</h3>
                <p>{t('quota.headerSubtitle')}</p>
              </div>
            </header>
            {renderActions()}
          </div>
        )}
      </div>

      {renderStatusBanner()}

      <div className="cards">
        {QUOTA_CARD_ORDER.map((cardId) => {
          const spec = cardSpecs[cardId];
          const metric = metrics.find((m) => m.id === cardId);
          const cardTitle =
            cardId === 'weekly-quota' && metric?.period === 'monthly'
              ? t('quota.monthlyQuota')
              : spec.title;
          const cardAriaLabel =
            cardId === 'weekly-quota' && metric?.period === 'monthly'
              ? t('quota.ariaRemainingPercent', { title: t('quota.monthlyQuota') })
              : spec.ariaLabel;
          const display = buildCardDisplay(cardId, metric, lang, t, planType);
          const CardIcon = spec.Icon;
          const resetLabelText = t('common.resetTime');

          return (
            <section
              key={cardId}
              className={spec.cardClass}
              data-card-id={cardId}
              data-state={display.status.key}
            >
              <div className="card-head">
                <div className="feature">
                  <span className="icon">
                    <CardIcon />
                  </span>
                  <h3>{cardTitle}</h3>
                </div>
                <span className="state">{display.status.label}</span>
              </div>

              <div className="measure">
                <div className="measure-primary">
                  <strong className="value">{display.valueDisplay}</strong>
                  {display.unitDisplay ? (
                    <span className="unit">{display.unitDisplay}</span>
                  ) : null}
                </div>
                {display.showRightPercent ? (
                  <span className="percent">{display.rightPercentDisplay}</span>
                ) : null}
              </div>

              <div
                className="track"
                role="progressbar"
                aria-label={cardAriaLabel}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={
                  display.percent !== null ? Math.round(display.percent) : undefined
                }
                aria-valuetext={display.ariaValueText}
              >
                <span
                  className="fill"
                  style={{ width: `${display.fillWidth}%` }}
                />
              </div>

              <div className="meta">
                <span>{resetLabelText}</span>
                {display.resetInfo.datetime ? (
                  <time dateTime={display.resetInfo.datetime}>
                    {display.resetInfo.display}
                  </time>
                ) : (
                  <span className="meta-value">{display.resetInfo.display}</span>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
