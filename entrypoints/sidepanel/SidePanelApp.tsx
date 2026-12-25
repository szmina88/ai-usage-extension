// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import { useQuotaClock } from '../../src/hooks/useQuotaClock';
import { isCurrentToken } from '../../src/shared/analyticsDates';
import React, { useCallback, useEffect, useState } from 'react';
import { GEMINI_USAGE_URL, GeminiPanel } from '../../src/components/GeminiPanel';
import { QuotaPanel } from '../../src/components/QuotaPanel';
import { TelemetryDashboard } from '../../src/components/TelemetryDashboard';
import { ThemeToggle } from '../../src/components/ThemeToggle';
import {
  ExportIcon,
  ExternalLinkIcon,
  SettingsIcon,
  SwitchPlatformIcon,
  TrashIcon,
} from '../../src/components/Icons';
import { useExtensionState } from '../../src/hooks/useExtensionState';
import {
  downloadGeminiJsonExport,
  downloadUsageJsonExport,
} from '../../src/shared/exportData';
import {
  formatBigIntWithCommas,
  formatCapturedAt,
  parseTokenCount,
} from '../../src/shared/format';
import { applyDocumentLanguage } from '../../src/shared/i18n';

const CHATGPT_USAGE_URL = 'https://chatgpt.com/settings/usage?tab=overview';

export function SidePanelApp() {
  const {
    activeSnapshot,
    readMeta,
    telemetry,
    detectedPlan,
    geminiSnapshot,
    activePlatform,
    geminiAutoSyncing,
    isPreview,
    settings,
    resolvedLanguage,
    t,
    togglePlatform,
    updateTheme,
    exitPreview,
    triggerGeminiAutoSync,
    clearData,
  } = useExtensionState();

  useEffect(() => {
    applyDocumentLanguage(resolvedLanguage, 'doc.sidepanelTitle');
  }, [resolvedLanguage]);

  const [clearFeedback, setClearFeedback] = useState<string>('');

  const handleOpenOptions = useCallback(() => {
    if (typeof chrome !== 'undefined' && chrome.runtime?.openOptionsPage) {
      chrome.runtime.openOptionsPage();
    }
  }, []);

  const handleOpenUrl = useCallback((url: string) => {
    if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
      void chrome.tabs.create({ url });
    } else {
      window.open(url, '_blank', 'noopener');
    }
  }, []);

  const effectivePlatform = settings.enableGeminiStats ? activePlatform : 'chatgpt';
  const canSwitchPlatform =
    settings.enableGeminiStats && settings.showPlatformSwitchButton;

  const now = useQuotaClock();
  const isSignedOut = !isPreview && readMeta?.state === 'signed-out';
  const isGeminiSignedOut = geminiSnapshot?.geminiUsage?.status === 'signed-out';
  const isExportDisabled =
    effectivePlatform === 'gemini' ? isGeminiSignedOut : isSignedOut;

  const handleExportJson = useCallback(() => {
    if (effectivePlatform === 'gemini') {
      if (isGeminiSignedOut) return;
      downloadGeminiJsonExport({
        geminiSnapshot,
      });
      return;
    }
    if (isSignedOut) return;
    downloadUsageJsonExport({
      snapshot: activeSnapshot,
      telemetry,
      readMeta,
    });
  }, [
    effectivePlatform,
    isGeminiSignedOut,
    geminiSnapshot,
    isSignedOut,
    activeSnapshot,
    telemetry,
    readMeta,
  ]);

  const handleOpenChatGPT = useCallback(() => {
    handleOpenUrl(CHATGPT_USAGE_URL);
  }, [handleOpenUrl]);

  const handleOpenCurrentSite = useCallback(() => {
    handleOpenUrl(effectivePlatform === 'gemini' ? GEMINI_USAGE_URL : CHATGPT_USAGE_URL);
  }, [effectivePlatform, handleOpenUrl]);

  const handleClearData = useCallback(async () => {
    await clearData();
    setClearFeedback(t('side.clearedFeedback'));
    window.setTimeout(() => setClearFeedback(''), 2500);
  }, [clearData, t]);

  const metrics = (activeSnapshot?.metrics ?? []).filter(m => isCurrentToken(m, now));
  const tokenMetrics = metrics.filter(
    (m) => m.id === 'token-usage' && m.unit === 'tokens',
  );
  const tokenStamps = tokenMetrics.map(m => m.observedAt).filter((stamp): stamp is string => !!stamp);
  const tokenUpdatedAt = [...new Set(tokenStamps)].sort();
  const weeklyTokenCount = parseTokenCount(
    tokenMetrics.find((m) => m.period === 'weekly')?.used,
  );
  const monthlyTokenCount = parseTokenCount(
    tokenMetrics.find((m) => m.period === 'monthly')?.used,
  );

  return (
    <main
      className="sidepanel-shell"
      aria-label={
        effectivePlatform === 'gemini'
          ? t('gemini.sidepanelAria')
          : t('quota.sidepanelAria')
      }
    >
      {effectivePlatform === 'gemini' ? (
        <GeminiPanel
          geminiSnapshot={geminiSnapshot}
          variant="sidepanel"
          lang={resolvedLanguage}
          showFiveHour={settings.showGeminiFiveHour}
          showWeekly={settings.showGeminiWeekly}
          showAiCredits={settings.showGeminiAiCredits}
          isAutoSyncing={geminiAutoSyncing}
          onAutoSync={() => {
            void triggerGeminiAutoSync(true);
          }}
          onOpenUrl={handleOpenUrl}
          showActions={false}
        />
      ) : (
        <>
          {(isSignedOut || settings.showSidePanelAccount || settings.showSidePanelTokenRow ||
            settings.showSidePanelWeekly || settings.showSidePanelMiddle || settings.showSidePanelImage ||
            settings.showSidePanelReset || settings.showSidePanelSubscription) && <QuotaPanel
            snapshot={activeSnapshot}
            readMeta={readMeta}
            isPreview={isPreview}
            theme={settings.theme}
            lang={resolvedLanguage}
            accountProfile={settings.showSidePanelAccount ? telemetry?.accountProfile : undefined}
            planType={settings.showSidePanelAccount ? telemetry?.whamUsage?.planType ?? telemetry?.storageUsage?.planType : undefined}
            showTokenRow={settings.showSidePanelTokenRow}
            showWeekly={settings.showSidePanelWeekly}
            showMiddle={settings.showSidePanelMiddle}
            showImage={settings.showSidePanelImage}
            showReset={settings.showSidePanelReset}
            telemetry={telemetry}
            showSubscription={settings.showSidePanelSubscription}
            middleCard={settings.middleCard}
            skydivePlan={settings.skydivePlan}
            skydivePlanType={detectedPlan?.tier ?? ''}
            inferredTier={detectedPlan?.source === 'inferred'}
            showActions={false}
            onExitPreview={() => {
              void exitPreview();
            }}
            onOpenChatGPT={handleOpenChatGPT}
          />}

          <TelemetryDashboard
            settings={settings}
            telemetry={telemetry}
            lang={resolvedLanguage}
            onOpenUrl={handleOpenUrl}
          />

          {settings.showSidePanelTokenSummary ? (
            <section className="detail-card" aria-label={t('side.exactTokenTitle')}>
              <h4>
                <span>{t('side.exactTokenTitle')}</span>
                {readMeta?.isPriorReading ? (
                  <span className="status-pill prior">{t('quota.priorBadge')}</span>
                ) : null}
              </h4>

              <dl className="detail-list">
                <div className="detail-row">
                  <dt>{tokenMetrics.some(m => m.periodLabel === 'rolling:7') ? t('dash.window7d') + ' Token' : t('side.weeklyTokenLabel')}</dt>
                  <dd>
                    {weeklyTokenCount !== null
                      ? `${formatBigIntWithCommas(weeklyTokenCount)} Token`
                      : t('common.none')}
                  </dd>
                </div>
                <div className="detail-row">
                  <dt>{tokenMetrics.some(m => m.periodLabel === 'rolling:30') ? t('dash.window30d') + ' Token' : t('side.monthlyTokenLabel')}</dt>
                  <dd>
                    {monthlyTokenCount !== null
                      ? `${formatBigIntWithCommas(monthlyTokenCount)} Token`
                      : t('common.none')}
                  </dd>
                </div>
                <div className="detail-row">
                  <dt>{t('common.updatedAt')}</dt>
                  <dd>
                    {tokenUpdatedAt.length
                      ? tokenUpdatedAt.map(stamp => <div key={stamp}>
                        {tokenUpdatedAt.length > 1 && (tokenMetrics.find(m => m.observedAt === stamp)?.period === 'weekly'
                          ? t('dash.window7d') : t('dash.window30d'))}{' '}
                        {formatCapturedAt(stamp, resolvedLanguage)}
                      </div>) : t('common.noData')}
                  </dd>
                </div>
              </dl>
            </section>
          ) : null}
        </>
      )}

      <section className="detail-card" aria-label={t('side.appearanceAndActions')}>
        <h4>{t('side.appearanceAndActions')}</h4>
        <div>
          <ThemeToggle
            value={settings.theme}
            lang={resolvedLanguage}
            onChange={(next) => {
              void updateTheme(next);
            }}
            showLabels
          />
        </div>
        <div className="action-row">
          {canSwitchPlatform ? (
            <button
              type="button"
              className="btn"
              onClick={() => {
                void togglePlatform();
              }}
            >
              <SwitchPlatformIcon />
              <span>
                {effectivePlatform === 'gemini'
                  ? t('action.switchToChatGPT')
                  : t('action.switchToGemini')}
              </span>
            </button>
          ) : null}
          <button type="button" className="btn" onClick={handleOpenOptions}>
            <SettingsIcon />
            <span>{t('action.openOptions')}</span>
          </button>
          <button type="button" className="btn" onClick={handleOpenCurrentSite}>
            <ExternalLinkIcon />
            <span>
              {effectivePlatform === 'gemini'
                ? t('action.openGemini')
                : t('action.openChatGPT')}
            </span>
          </button>
          {settings.enableJsonExport ? (
            <button
              type="button"
              className="btn"
              disabled={isExportDisabled}
              aria-disabled={isExportDisabled}
              onClick={isExportDisabled ? undefined : handleExportJson}
              title={
                effectivePlatform === 'gemini'
                  ? isGeminiSignedOut
                    ? t('action.exportGeminiSignedOut')
                    : t('action.exportGemini')
                  : isSignedOut
                    ? t('action.exportChatGPTSignedOut')
                    : t('action.exportChatGPT')
              }
            >
              <ExportIcon />
              <span>{t('action.exportData')}</span>
            </button>
          ) : null}
          <button
            type="button"
            className="btn danger"
            onClick={() => {
              void handleClearData();
            }}
          >
            <TrashIcon />
            <span>{t('action.clearCache')}</span>
          </button>
        </div>
        {clearFeedback ? (
          <p className="feedback-note" role="status">
            {clearFeedback}
          </p>
        ) : null}
      </section>
    </main>
  );
}
