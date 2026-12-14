// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import React, { useEffect, useState } from 'react';
import {
  formatGeminiPlanName,
  type GeminiSnapshotV1,
  type GeminiUsagePeriod,
  type GoogleOneActivityItem,
  type GoogleOneActivityState,
} from '../shared/geminiTypes';
import type { ResolvedLanguage, ThemePreference } from '../shared/types';
import { createTranslator, type Translator } from '../shared/i18n';
import {
  formatCapturedAt,
  formatDecimalString,
  getQuotaStatus,
  localizeResetLabel,
} from '../shared/format';
import {
  ExportIcon,
  ExternalLinkIcon,
  MoonIcon,
  SettingsIcon,
  SidePanelIcon,
  SunIcon,
  SwitchPlatformIcon,
  SystemThemeIcon,
  WeeklyQuotaIcon,
} from './Icons';

export const GEMINI_USAGE_URL = 'https://gemini.google.com/usage';
export const GOOGLE_ONE_AI_ACTIVITY_URL = 'https://one.google.com/ai/activity';

export interface GeminiPanelProps {
  geminiSnapshot: GeminiSnapshotV1 | null;
  variant: 'popup' | 'sidepanel';
  showFiveHour: boolean;
  showWeekly: boolean;
  showAiCredits: boolean;
  showAccount?: boolean;
  isAutoSyncing?: boolean;
  onAutoSync?: () => void;
  onOpenUrl: (url: string) => void;
  theme?: ThemePreference;
  lang?: ResolvedLanguage;
  onSwitchPlatform?: () => void;
  switchPlatformLabel?: string;
  onExportJson?: () => void;
  onCycleTheme?: () => void;
  onOpenSidePanel?: () => void;
  onOpenOptions?: () => void;
  showActions?: boolean;
}

function FiveHourClockIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="glass-svg">
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3.2 2" />
    </svg>
  );
}

function AiCreditsSparkleIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="glass-svg">
      <path d="M12 3.5 14.3 9.7 20.5 12l-6.2 2.3L12 20.5l-2.3-6.2L3.5 12l6.2-2.3L12 3.5Z" />
    </svg>
  );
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

function formatPercentValue(value: number): string {
  const clamped = Math.max(0, Math.min(100, value));
  const rounded = Number(clamped.toFixed(1));
  return formatDecimalString(String(rounded));
}

function renderActivityRowValue(
  state: GoogleOneActivityState,
  items: GoogleOneActivityItem[] | undefined,
  maxItems: number,
  t: Translator,
) {
  if (state === 'empty') {
    return <span className="gemini-activity-empty">{t('gemini.activityEmpty')}</span>;
  }
  if (state === 'has-activity' && items && items.length > 0) {
    return (
      <ul className="gemini-activity-items">
        {items.slice(0, maxItems).map((item, idx) => {
          const labelParts = [item.product, item.timeText].filter(Boolean).join(' · ');
          const isPositive = item.deltaText?.trim().startsWith('+');
          const isNegative = item.deltaText?.trim().startsWith('-');
          const deltaClass = isPositive
            ? 'gemini-activity-delta is-positive'
            : isNegative
              ? 'gemini-activity-delta is-negative'
              : 'gemini-activity-delta';
          return (
            <li key={`${labelParts}-${idx}`} className="gemini-activity-item">
              <span className="gemini-activity-item-label">
                {labelParts || t('gemini.activityFallbackLabel')}
              </span>
              {item.deltaText ? <span className={deltaClass}>{item.deltaText}</span> : null}
            </li>
          );
        })}
      </ul>
    );
  }
  return <span className="gemini-activity-empty">{t('gemini.activityUncollected')}</span>;
}

interface PeriodCardProps {
  cardId: 'gemini-five-hour' | 'gemini-weekly';
  title: string;
  ariaLabel: string;
  Icon: React.ComponentType;
  period: GeminiUsagePeriod | undefined;
  lang: ResolvedLanguage;
  t: Translator;
  isAutoSyncing?: boolean;
  onAutoSync?: () => void;
  onOpenUsage: () => void;
}

function GeminiPeriodCard({
  cardId,
  title,
  ariaLabel,
  Icon,
  period,
  lang,
  t,
  isAutoSyncing = false,
  onAutoSync,
  onOpenUsage,
}: PeriodCardProps) {
  if (!period) {
    return (
      <section className="card weekly" data-card-id={cardId} data-state="missing">
        <div className="card-head">
          <div className="feature">
            <span className="icon">
              <Icon />
            </span>
            <h3>{title}</h3>
          </div>
          <span className="state">
            {isAutoSyncing ? t('gemini.syncingBadge') : t('common.noData')}
          </span>
        </div>

        <div className="measure">
          <div className="measure-primary">
            <strong className="value">—</strong>
          </div>
        </div>

        <div
          className="track"
          role="progressbar"
          aria-label={ariaLabel}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuetext={isAutoSyncing ? t('gemini.syncingAria') : t('common.noData')}
        >
          <span className="fill" style={{ width: '0%' }} />
        </div>

        <div className="meta">
          <span>{isAutoSyncing ? t('gemini.syncingHint') : t('gemini.missingHint')}</span>
          {!isAutoSyncing ? (
            <button
              type="button"
              className="gemini-inline-link"
              onClick={onAutoSync ?? onOpenUsage}
            >
              {onAutoSync ? t('gemini.autoSyncBtn') : t('gemini.openCollectBtn')}
            </button>
          ) : null}
        </div>
      </section>
    );
  }

  const remaining = Math.max(0, Math.min(100, period.remainingPercent));
  const used = Math.max(0, Math.min(100, period.usedPercent));
  const status = getQuotaStatus(remaining, true, remaining <= 0, lang);
  const fillWidth = status.key === 'empty' ? 0 : remaining;
  const resetDisplay = localizeResetLabel(period.resetTimeText, lang);

  return (
    <section className="card weekly" data-card-id={cardId} data-state={status.key}>
      <div className="card-head">
        <div className="feature">
          <span className="icon">
            <Icon />
          </span>
          <h3>{title}</h3>
        </div>
        <span className="state">{status.label}</span>
      </div>

      <div className="measure">
        <div className="measure-primary">
          <strong className="value">{formatPercentValue(remaining)}%</strong>
          <span className="unit">{t('quota.remainingUnitPercent')}</span>
        </div>
        <span className="percent gemini-used-text">
          {t('gemini.usedPercent', { value: formatPercentValue(used) })}
        </span>
      </div>

      <div
        className="track"
        role="progressbar"
        aria-label={ariaLabel}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(remaining)}
        aria-valuetext={t('gemini.ariaPeriodDetail', {
          remaining: formatPercentValue(remaining),
          used: formatPercentValue(used),
          status: status.label,
        })}
      >
        <span className="fill" style={{ width: `${fillWidth}%` }} />
      </div>

      <div className="meta">
        <span>{t('common.resetTime')}</span>
        <span className="meta-value">{resetDisplay}</span>
      </div>
    </section>
  );
}

export function GeminiPanel({
  geminiSnapshot,
  variant,
  showFiveHour,
  showWeekly,
  showAiCredits,
  showAccount = true,
  isAutoSyncing = false,
  onAutoSync,
  onOpenUrl,
  theme = 'light',
  lang = 'zh-CN',
  onSwitchPlatform,
  switchPlatformLabel,
  onExportJson,
  onCycleTheme,
  onOpenSidePanel,
  onOpenOptions,
  showActions = variant === 'popup',
}: GeminiPanelProps) {
  const t = createTranslator(lang);
  const resolvedSwitchLabel = switchPlatformLabel ?? t('action.switchToChatGPT');
  const [avatarFailed, setAvatarFailed] = useState(false);
  const accountProfile = showAccount ? geminiSnapshot?.accountProfile : undefined;

  useEffect(() => {
    setAvatarFailed(false);
  }, [accountProfile?.avatarUrl]);

  const geminiUsage = geminiSnapshot?.geminiUsage;
  const googleOneAiCredits = geminiSnapshot?.googleOneAiCredits;
  const rawPlanBadge = geminiUsage?.planBadge ?? geminiSnapshot?.planBadge;
  const planName = formatGeminiPlanName(rawPlanBadge);
  const shortPlanBadge = rawPlanBadge
    ? rawPlanBadge.charAt(0).toUpperCase() + rawPlanBadge.slice(1).toLowerCase()
    : null;
  const isUsageSignedOut = geminiUsage?.status === 'signed-out';
  const isCreditsSignedOut = googleOneAiCredits?.status === 'signed-out';

  const displayNickname = accountProfile?.nickname?.trim() || '';
  const displayEmail = accountProfile?.email?.trim() || '';
  const displayAvatarUrl = !avatarFailed ? accountProfile?.avatarUrl : undefined;
  const hasAccountIdentity = Boolean(
    showAccount && (displayNickname || displayEmail || displayAvatarUrl),
  );
  const avatarInitial = (displayNickname || displayEmail || 'G').slice(0, 1).toUpperCase();

  const renderGeminiAccountIdentity = () => {
    if (!hasAccountIdentity) {
      return (
        <div className="gemini-brand-head">
          <span className="gemini-brand-title">Gemini</span>
          {shortPlanBadge ? <span className="panel-account-plan">{shortPlanBadge}</span> : null}
        </div>
      );
    }
    const tooltip = [displayNickname, planName ?? shortPlanBadge, displayEmail]
      .filter(Boolean)
      .join(' · ');
    return (
      <div className="panel-account" title={tooltip || undefined}>
        {displayAvatarUrl ? (
          <img
            src={displayAvatarUrl}
            alt={displayNickname || t('gemini.avatarAlt')}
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
            ) : (
              <span className="panel-account-name">Gemini</span>
            )}
            {shortPlanBadge ? <span className="panel-account-plan">{shortPlanBadge}</span> : null}
          </div>
          {displayEmail ? <span className="panel-account-email">{displayEmail}</span> : null}
        </div>
      </div>
    );
  };

  const usagePeriods = geminiUsage?.status === 'available' ? geminiUsage.periods : [];
  const fiveHourPeriod = usagePeriods.find((p) => p.periodId === 'five_hour');
  const weeklyPeriod = usagePeriods.find((p) => p.periodId === 'weekly');

  const hasValidBalance =
    googleOneAiCredits?.status === 'available' &&
    typeof googleOneAiCredits.balance === 'number' &&
    Number.isFinite(googleOneAiCredits.balance);
  const balanceValue = hasValidBalance ? googleOneAiCredits.balance! : null;

  const creditsStateKey = isCreditsSignedOut
    ? 'missing'
    : hasValidBalance
      ? balanceValue! > 0
        ? 'healthy'
        : 'empty'
      : 'missing';
  const creditsStatusLabel = isCreditsSignedOut
    ? t('quota.signedOutBadge')
    : hasValidBalance
      ? balanceValue! > 0
        ? t('common.available')
        : t('common.synced')
      : t('common.noData');

  const personalActivityState: GoogleOneActivityState =
    googleOneAiCredits?.status === 'available'
      ? googleOneAiCredits.personalActivityState
      : 'missing';
  const familyActivityState: GoogleOneActivityState =
    googleOneAiCredits?.status === 'available'
      ? googleOneAiCredits.familyActivityState
      : 'missing';

  const hasActions =
    showActions &&
    Boolean(onSwitchPlatform || onExportJson || onCycleTheme || onOpenSidePanel || onOpenOptions);
  const themeBtn = getThemeButtonMeta(theme, t);
  const ThemeIcon = themeBtn.Icon;
  const maxActivityItems = variant === 'popup' ? 2 : 5;
  const hasVisibleCard = showFiveHour || showWeekly || showAiCredits;

  const renderActions = () => {
    if (!hasActions) return null;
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
            disabled={isUsageSignedOut}
            aria-disabled={isUsageSignedOut}
            aria-label={isUsageSignedOut ? t('action.exportGeminiSignedOut') : t('action.exportGemini')}
            title={isUsageSignedOut ? t('action.exportGeminiSignedOut') : t('action.exportGemini')}
            onClick={isUsageSignedOut ? undefined : onExportJson}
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
            aria-label={t('action.openSidePanel')}
            title={t('action.openSidePanel')}
            onClick={onOpenSidePanel}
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

  return (
    <section
      className={
        variant === 'sidepanel'
          ? 'glass-panel gemini-panel gemini-panel-sidepanel'
          : 'glass-panel gemini-panel gemini-panel-popup'
      }
      aria-label={t('gemini.panelAria')}
    >
      <div className="panel-heading gemini-panel-heading">
        {hasActions ? (
          <div className="panel-heading-top with-account gemini-popup-topbar">
            {renderGeminiAccountIdentity()}
            {renderActions()}
          </div>
        ) : null}

        <div
          className={
            hasActions ? 'gemini-header-strip is-links-only' : 'gemini-header-strip'
          }
        >
          {!hasActions ? (
            <div className="gemini-header-meta">
              <span className="gemini-brand-title">Gemini</span>
              {planName ? <span className="panel-account-plan">{planName}</span> : null}
            </div>
          ) : null}
          <div className="gemini-quick-links">
            <button
              type="button"
              className="gemini-quick-btn"
              onClick={() => onOpenUrl(GEMINI_USAGE_URL)}
              title={t('gemini.quickUsageTitle')}
            >
              <span>{t('gemini.quickUsage')}</span>
              <ExternalLinkIcon />
            </button>
            <button
              type="button"
              className="gemini-quick-btn"
              onClick={() => onOpenUrl(GOOGLE_ONE_AI_ACTIVITY_URL)}
              title={t('gemini.quickCreditsTitle')}
            >
              <span>{t('gemini.quickCredits')}</span>
              <ExternalLinkIcon />
            </button>
          </div>
        </div>
      </div>

      {geminiSnapshot?.accountMismatchWarning ? (
        <div className="status-banner" role="status" data-banner="gemini-mismatch">
          <div className="status-banner-main">
            <span className="status-pill prior">{t('gemini.mismatchBadge')}</span>
            <span className="status-banner-text">{t('gemini.mismatchText')}</span>
          </div>
        </div>
      ) : null}

      {isUsageSignedOut ? (
        <div className="status-banner" role="status" data-banner="gemini-signed-out">
          <div className="status-banner-main">
            <span className="status-pill signed-out">{t('quota.signedOutBadge')}</span>
            <span className="status-banner-text">{t('gemini.signedOutText')}</span>
          </div>
          <button
            type="button"
            className="banner-action-btn"
            onClick={() => onOpenUrl(GEMINI_USAGE_URL)}
          >
            {t('quota.goSignIn')}
          </button>
        </div>
      ) : null}

      {hasVisibleCard ? (
        <div className="cards">
          {showFiveHour ? (
            <GeminiPeriodCard
              cardId="gemini-five-hour"
              title={t('gemini.fiveHourTitle')}
              ariaLabel={t('gemini.fiveHourAria')}
              Icon={FiveHourClockIcon}
              period={fiveHourPeriod}
              lang={lang}
              t={t}
              isAutoSyncing={isAutoSyncing}
              onAutoSync={onAutoSync}
              onOpenUsage={() => onOpenUrl(GEMINI_USAGE_URL)}
            />
          ) : null}

          {showWeekly ? (
            <GeminiPeriodCard
              cardId="gemini-weekly"
              title={t('gemini.weeklyTitle')}
              ariaLabel={t('gemini.weeklyAria')}
              Icon={WeeklyQuotaIcon}
              period={weeklyPeriod}
              lang={lang}
              t={t}
              isAutoSyncing={isAutoSyncing}
              onAutoSync={onAutoSync}
              onOpenUsage={() => onOpenUrl(GEMINI_USAGE_URL)}
            />
          ) : null}

          {showAiCredits ? (
            <section
              className="card image gemini-credits-card"
              data-card-id="gemini-ai-credits"
              data-state={creditsStateKey}
            >
              <div className="card-head">
                <div className="feature">
                  <span className="icon">
                    <AiCreditsSparkleIcon />
                  </span>
                  <h3>{t('gemini.aiCreditsTitle')}</h3>
                </div>
                <span className="state">{creditsStatusLabel}</span>
              </div>

              <div className="measure">
                <div className="measure-primary">
                  {hasValidBalance ? (
                    <>
                      <strong className="value">
                        {formatDecimalString(String(balanceValue))}
                      </strong>
                      <span className="unit">{t('gemini.creditsUnit')}</span>
                    </>
                  ) : (
                    <strong className="value">—</strong>
                  )}
                </div>
                {!hasValidBalance ? (
                  <button
                    type="button"
                    className="gemini-inline-link"
                    onClick={() => onOpenUrl(GOOGLE_ONE_AI_ACTIVITY_URL)}
                  >
                    {t('gemini.openCreditsPage')}
                  </button>
                ) : null}
              </div>

              <div className="gemini-activity-list" aria-label={t('gemini.aiCreditsTitle')}>
                <div className="gemini-activity-row">
                  <span className="gemini-activity-title">{t('gemini.personalActivity')}</span>
                  <div className="gemini-activity-content">
                    {renderActivityRowValue(
                      personalActivityState,
                      googleOneAiCredits?.personalActivities,
                      maxActivityItems,
                      t,
                    )}
                  </div>
                </div>
                <div className="gemini-activity-row">
                  <span className="gemini-activity-title">{t('gemini.familyActivity')}</span>
                  <div className="gemini-activity-content">
                    {renderActivityRowValue(
                      familyActivityState,
                      googleOneAiCredits?.familyActivities,
                      maxActivityItems,
                      t,
                    )}
                  </div>
                </div>
              </div>
            </section>
          ) : null}
        </div>
      ) : (
        <div className="telemetry-empty-box">
          <span className="telemetry-empty-text">{t('gemini.allHidden')}</span>
        </div>
      )}

      {variant === 'sidepanel' ? (
        <div className="panel-footer gemini-captured-footer">
          <span>{t('common.updatedAt')}</span>
          <span>
            {geminiSnapshot?.observedAt
              ? formatCapturedAt(geminiSnapshot.observedAt, lang)
              : t('common.noData')}
          </span>
        </div>
      ) : null}
    </section>
  );
}
