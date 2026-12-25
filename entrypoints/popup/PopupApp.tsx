// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import { useQuotaClock } from '../../src/hooks/useQuotaClock';
import { resetReminder } from '../../src/shared/resetReminder';
import React, { useCallback, useEffect, useMemo } from 'react';
import { GeminiPanel } from '../../src/components/GeminiPanel';
import { QuotaPanel } from '../../src/components/QuotaPanel';
import { formatGibNumber } from '../../src/components/TelemetryDashboard';
import { useExtensionState } from '../../src/hooks/useExtensionState';
import {
  downloadGeminiJsonExport,
  downloadUsageJsonExport,
} from '../../src/shared/exportData';
import { formatCompactDecimal } from '../../src/shared/format';
import { applyDocumentLanguage } from '../../src/shared/i18n';

const CHATGPT_USAGE_URL = 'https://chatgpt.com/settings/usage?tab=overview';

export function PopupApp() {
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
    cycleTheme,
    exitPreview,
    triggerGeminiAutoSync,
  } = useExtensionState();

  useEffect(() => {
    applyDocumentLanguage(resolvedLanguage, 'doc.popupTitle');
  }, [resolvedLanguage]);

  const handleOpenSidePanel = useCallback(() => {
    if (typeof chrome === 'undefined' || !chrome.sidePanel?.open) {
      return;
    }
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const windowId = tabs[0]?.windowId;
      if (typeof windowId === 'number') {
        void chrome.sidePanel
          .open({ windowId })
          .then(() => {
            window.close();
          })
          .catch(() => {
            // Ignore if browser rejects side panel open
          });
      }
    });
  }, []);

  const handleExportChatGptJson = useCallback(() => {
    downloadUsageJsonExport({
      snapshot: activeSnapshot,
      telemetry,
      readMeta,
    });
  }, [activeSnapshot, telemetry, readMeta]);

  const handleExportGeminiJson = useCallback(() => {
    downloadGeminiJsonExport({
      geminiSnapshot,
    });
  }, [geminiSnapshot]);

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

  const isSignedOut = !isPreview && readMeta?.state === 'signed-out';

  const handleOpenChatGPT = useCallback(() => {
    const targetUrl = isSignedOut ? 'https://chatgpt.com/' : CHATGPT_USAGE_URL;
    handleOpenUrl(targetUrl);
  }, [isSignedOut, handleOpenUrl]);

  const canSwitchPlatform =
    settings.enableGeminiStats && settings.showPlatformSwitchButton;
  const effectivePlatform = settings.enableGeminiStats ? activePlatform : 'chatgpt';

  const now = useQuotaClock();
  const telemetryMiniSegments = useMemo(() => {
    if (!telemetry || isSignedOut || !settings.showPopupTelemetryStrip) {
      return [];
    }
    const parts: string[] = [];

    if (telemetry.whamUsage?.credits.balance !== undefined) {
      parts.push(
        t('quota.miniCredits', { value: formatCompactDecimal(telemetry.whamUsage.credits.balance, 2) }),
      );
    }

    const { count: invCount, applicable: appCount } = resetReminder(telemetry, now);
    if (invCount !== null || appCount !== null) {
      parts.push(
        t('quota.miniResetCards', {
          inv: invCount ?? '—',
          app: appCount ?? '—',
        }),
      );
    }

    if (telemetry.storageUsage) {
      const usedGib = formatGibNumber(telemetry.storageUsage.usedBytes);
      const allowedGib = formatGibNumber(telemetry.storageUsage.allowedBytes);
      parts.push(t('quota.miniStorage', { used: usedGib, allowed: allowedGib }));
    }

    return parts;
  }, [telemetry, isSignedOut, settings.showPopupTelemetryStrip, t, now]);

  if (effectivePlatform === 'gemini') {
    return (
      <main className="popup-shell" aria-label={t('gemini.panelAria')}>
        <GeminiPanel
          geminiSnapshot={geminiSnapshot}
          variant="popup"
          lang={resolvedLanguage}
          showFiveHour={settings.showGeminiFiveHour}
          showWeekly={settings.showGeminiWeekly}
          showAiCredits={settings.showGeminiAiCredits}
          showAccount={settings.showPopupAccount}
          isAutoSyncing={geminiAutoSyncing}
          onAutoSync={() => {
            void triggerGeminiAutoSync(true);
          }}
          theme={settings.theme}
          onOpenUrl={handleOpenUrl}
          onSwitchPlatform={
            canSwitchPlatform
              ? () => {
                  void togglePlatform();
                }
              : undefined
          }
          switchPlatformLabel={t('action.switchToChatGPT')}
          onExportJson={settings.enableJsonExport ? handleExportGeminiJson : undefined}
          onCycleTheme={() => {
            void cycleTheme();
          }}
          onOpenSidePanel={handleOpenSidePanel}
          onOpenOptions={handleOpenOptions}
          showActions
        />
      </main>
    );
  }

  return (
    <main className="popup-shell" aria-label={t('quota.panelAria')}>
      <QuotaPanel
        snapshot={activeSnapshot}
        readMeta={readMeta}
        isPreview={isPreview}
        theme={settings.theme}
        lang={resolvedLanguage}
        accountProfile={settings.showPopupAccount ? telemetry?.accountProfile : undefined}
        planType={
          settings.showPopupAccount
            ? (telemetry?.whamUsage?.planType ?? telemetry?.storageUsage?.planType)
            : undefined
        }
        showTokenRow={settings.showPopupTokenRow}
        telemetry={telemetry}
        showSubscription={settings.showPopupSubscription}
        showModel={settings.showPopupModel}
        showWeekly={settings.showPopupWeekly}
        showMiddle={settings.showPopupMiddle}
        showImage={settings.showPopupImage}
        showReset={settings.showPopupReset}
        middleCard={settings.middleCard}
        skydivePlan={settings.skydivePlan}
        skydivePlanType={detectedPlan?.tier ?? ''}
        inferredTier={detectedPlan?.source === 'inferred'}
        onSwitchPlatform={
          canSwitchPlatform
            ? () => {
                void togglePlatform();
              }
            : undefined
        }
        switchPlatformLabel={t('action.switchToGemini')}
        onExportJson={settings.enableJsonExport ? handleExportChatGptJson : undefined}
        onCycleTheme={() => {
          void cycleTheme();
        }}
        onExitPreview={() => {
          void exitPreview();
        }}
        onOpenSidePanel={handleOpenSidePanel}
        onOpenOptions={handleOpenOptions}
        onOpenChatGPT={handleOpenChatGPT}
      />

      {telemetryMiniSegments.length > 0 ? (
        <div className="popup-telemetry-wrap">
          <button
            type="button"
            className="popup-telemetry-strip"
            onClick={handleOpenSidePanel}
            title={t('quota.telemetryStripTitle')}
            aria-label={t('quota.telemetryStripAria')}
          >
            <span className="popup-telemetry-text">
              {telemetryMiniSegments.join(' · ')}
            </span>
            <span className="popup-telemetry-arrow" aria-hidden="true">
              {t('common.detailArrow')}
            </span>
          </button>
        </div>
      ) : null}
    </main>
  );
}
