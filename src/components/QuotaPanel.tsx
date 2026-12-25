// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import { isCurrentToken } from '../shared/analyticsDates';
import { windowTitle } from '../shared/quotaWindow';
import { modelName } from '../shared/modelName';
import { ResetReminderCard, SubscriptionCard, useLiveQuota, localStamp } from './LiveQuota';
import type { UsageTelemetryV1 } from '../shared/telemetryTypes';
import { parseTier, TIER_LABELS } from '../shared/skydive';
import React, { useEffect, useState } from 'react';
import { SkydiveCard } from './SkydiveCard';
import type { AccountProfileTelemetry } from '../shared/telemetryTypes';
import {
  type UsageSettingsV1,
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
  middleCard?: UsageSettingsV1['middleCard'];
  skydivePlan?: UsageSettingsV1['skydivePlan'];
  skydivePlanType?: string;
  inferredTier?: boolean;
  showTokenRow?: boolean;
  telemetry?: UsageTelemetryV1 | null;
  showModel?: boolean;
  showWeekly?: boolean;
  showMiddle?: boolean;
  showImage?: boolean;
  showReset?: boolean;
  showSubscription?: boolean;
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

function buildCardDisplay(
  cardId: QuotaCardId,
  metric: UsageMetric | undefined,
  lang: ResolvedLanguage,
  t: Translator,
) {
  if (!metric) {
    return {
      status: getQuotaStatus(null, false, false, lang),
      percent: null as number | null,
      valueDisplay: '',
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

  const percent = calculateRemainingPercent(metric);
  const rawRemaining = metric.remaining?.trim() ?? '';
  const hasRemainingValue = rawRemaining.length > 0 || percent !== null;
  const remainingIsZero =
    rawRemaining.length > 0 ? isZeroDecimal(rawRemaining) : percent === 0;
  const status = getQuotaStatus(percent, hasRemainingValue, remainingIsZero, lang);

  let valueDisplay = '';
  let unitDisplay = '';
  let showRightPercent = false;

  if (metric.unit === 'percent') {
    if (rawRemaining.length > 0) {
      valueDisplay = `${formatDecimalString(rawRemaining)}%`;
    } else if (percent !== null) {
      valueDisplay = `${formatDecimalString(String(Number(percent.toFixed(1))))}%`;
    }
    unitDisplay = valueDisplay ? t('quota.remainingUnitPercent') : '';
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
  if (valueDisplay) {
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
  middleCard = 'skydive',
  skydivePlan = 'auto',
  skydivePlanType = planType,
  inferredTier = false,
  showTokenRow = true,
  telemetry,
  showModel = false,
  showWeekly = true,
  showMiddle = true,
  showImage = true,
  showReset = true,
  showSubscription = true,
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

  const { now, connected } = useLiveQuota(!isPreview && readMeta?.state !== 'signed-out');
  const metrics = (snapshot?.metrics ?? []).filter(m => isCurrentToken(m, now) && (!m.resetAt || !(Date.parse(m.resetAt) <= now)));
  const init = telemetry?.conversationInit;
  const entry = init?.limitsProgress.find(m => m.recognizedId === 'image-generation');
  const reading = entry && init ? { entry, capturedAt: init.capturedAt } : telemetry?.imageReading;
  const imageTime = reading?.capturedAt;
  const previousImage = snapshot?.metrics.find(m => m.id === 'image-generation');
  const expired = (value?: string) => !!value && Date.parse(value) <= now;
  const imageExpired = expired(reading?.entry.resetAt ?? previousImage?.resetAt);
  const imageError = telemetry?.imageError;
  const imageReason = connected === false ? t('img.connect')
    : imageError ? (imageError.status ? 'HTTP ' + imageError.status : t('img.failed'))
    : imageExpired ? t('img.reset') : init && !entry ? t('img.omitted') : t('img.wait');
  // The telemetry and merged snapshot are delivered separately. Accept a newer
  // valid reading even if the other channel has not been written yet.
  if (reading && !imageExpired && (entry || !previousImage || expired(previousImage.resetAt) ||
      Date.parse(reading.capturedAt) >= Date.parse(snapshot?.capturedAt ?? '') ||
      previousImage.remaining === undefined)) {
    const item = reading.entry;
    const index = metrics.findIndex(m => m.id === 'image-generation');
    const image: UsageMetric = {
      id: 'image-generation', period: 'other', unit: 'count', label: t('quota.imageGeneration'),
      remaining: item.remaining,
      ...(item.limit ? { limit: item.limit } : {}),
      ...(item.resetAt ? { resetAt: item.resetAt } : {}),
    };
    if (index < 0) metrics.push(image);
    else metrics[index] = image;
  }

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

  const tier = parseTier(skydivePlanType);
  const planBadge = planType && tier ? (inferredTier ? '≈ ' : '') + TIER_LABELS[tier] : formatPlanBadge(planType);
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
                  <dt>{t(weeklyTokenMetric?.periodLabel === 'rolling:7' ? 'dash.window7d' : 'quota.weeklyTokensUsed')}</dt>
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
                  <dt>{t(monthlyTokenMetric?.periodLabel === 'rolling:30' ? 'dash.window30d' : 'quota.monthlyTokensUsed')}</dt>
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

      {showModel && init?.defaultModel && (
        <div className="popup-model"><span>{t('live.model')}</span><strong>{modelName(init.defaultModel)}</strong></div>
      )}
      <div className="cards">
        {showReset && telemetry && <ResetReminderCard data={telemetry} now={now} t={t} onOpen={onOpenChatGPT} />}
        {(['weekly-quota', middleCard, 'image-generation'] as const).map((cardId) => {
          if (cardId === 'weekly-quota' ? !showWeekly :
              cardId === 'image-generation' ? !showImage : !showMiddle) return null;
          if (cardId === 'skydive') {
            return (
              <SkydiveCard
                key={cardId}
                weekly={metrics.find((m) => m.id === 'weekly-quota' && m.period === 'weekly')}
                planType={skydivePlanType}
                plan={skydivePlan}
                onOpenOverview={onOpenChatGPT}
                lang={lang}
              />
            );
          }
          const spec = cardSpecs[cardId];
          const metric = metrics.find((m) => m.id === cardId);
          const imageMissing = cardId === 'image-generation' && metric?.remaining === undefined;
          const cardTitle = cardId !== 'weekly-quota' ? spec.title
            : metric?.period === 'monthly' ? t('quota.monthlyQuota')
            : metric?.period === 'other' && Number(metric.periodLabel) > 0
              ? windowTitle(Number(metric.periodLabel), t) : spec.title;
          const cardAriaLabel = cardId === 'weekly-quota'
            ? t('quota.ariaRemainingPercent', { title: cardTitle }) : spec.ariaLabel;
          const display = buildCardDisplay(cardId, metric, lang, t);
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
                {imageMissing ? <span className="state">{t('common.pendingUpdate')}</span>
                  : cardId === 'image-generation' && metric && imageTime ? (
                  <span className="state" title={localStamp(imageTime)}>
                    {!entry || imageError || now - Date.parse(imageTime) > 120000 ? t('common.pendingUpdate') : t('common.updated')}
                    {' '}{localStamp(imageTime).slice(11)}
                  </span>
                ) : <span className="state">{display.status.label}</span>}
              </div>

              {imageMissing ? (
                <div className="image-recovery" role="status">
                  <span>{imageReason}</span>
                  <a className="sky-overview-link" href="https://chatgpt.com/" target="_blank" rel="noreferrer">
                    {t('img.open')}
                  </a>
                </div>
              ) : <>
              {(display.valueDisplay || display.showRightPercent) && <div className="measure">
                <div className="measure-primary">
                  <strong className="value">{display.valueDisplay}</strong>
                  {display.unitDisplay ? (
                    <span className="unit">{display.unitDisplay}</span>
                  ) : null}
                </div>
                {display.showRightPercent ? (
                  <span className="percent">{display.rightPercentDisplay}</span>
                ) : null}
              </div>}

              {display.percent !== null && <div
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
              </div>}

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
              </>}
            </section>
          );
        })}
        {showSubscription && telemetry && <SubscriptionCard data={telemetry} t={t} onOpen={onOpenChatGPT} />}
      </div>
    </div>
  );
}
