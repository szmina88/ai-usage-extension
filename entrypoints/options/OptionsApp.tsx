// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import { OVERVIEW_URL, TIER_LABELS } from '../../src/shared/skydive';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ThemeToggle } from '../../src/components/ThemeToggle';
import { TrashIcon } from '../../src/components/Icons';
import { useExtensionState } from '../../src/hooks/useExtensionState';
import { formatCapturedAt } from '../../src/shared/format';
import {
  applyDocumentLanguage,
  detectSystemLanguage,
  LANGUAGE_NATIVE_LABELS,
  SUPPORTED_LANGUAGES,
  type MessageKey,
} from '../../src/shared/i18n';
import {
  DEFAULT_SETTINGS,
  SKYDIVE_PLANS,
  type SkydivePlan,
  type LanguagePreference,
  type UsageFeatureToggles,
  type UsageReadState,
} from '../../src/shared/types';

interface ToggleItemConfig {
  key: keyof UsageFeatureToggles;
  titleKey: MessageKey;
  descKey: MessageKey;
}

const POPUP_TOGGLES: readonly ToggleItemConfig[] = [
  {
    key: 'showPopupAccount',
    titleKey: 'options.toggle.showPopupAccount.title',
    descKey: 'options.toggle.showPopupAccount.desc',
  },
  {
    key: 'showPopupTokenRow',
    titleKey: 'options.toggle.showPopupTokenRow.title',
    descKey: 'options.toggle.showPopupTokenRow.desc',
  },
  {
    key: 'showPopupTelemetryStrip',
    titleKey: 'options.toggle.showPopupTelemetryStrip.title',
    descKey: 'options.toggle.showPopupTelemetryStrip.desc',
  },
  {
    key: 'enableJsonExport',
    titleKey: 'options.toggle.enableJsonExport.title',
    descKey: 'options.toggle.enableJsonExport.desc',
  },
];

const GEMINI_SUB_TOGGLES: readonly ToggleItemConfig[] = [
  {
    key: 'showPlatformSwitchButton',
    titleKey: 'options.toggle.showPlatformSwitchButton.title',
    descKey: 'options.toggle.showPlatformSwitchButton.desc',
  },
  {
    key: 'autoSwitchPlatform',
    titleKey: 'options.toggle.autoSwitchPlatform.title',
    descKey: 'options.toggle.autoSwitchPlatform.desc',
  },
  {
    key: 'showGeminiFiveHour',
    titleKey: 'options.toggle.showGeminiFiveHour.title',
    descKey: 'options.toggle.showGeminiFiveHour.desc',
  },
  {
    key: 'showGeminiWeekly',
    titleKey: 'options.toggle.showGeminiWeekly.title',
    descKey: 'options.toggle.showGeminiWeekly.desc',
  },
  {
    key: 'showGeminiAiCredits',
    titleKey: 'options.toggle.showGeminiAiCredits.title',
    descKey: 'options.toggle.showGeminiAiCredits.desc',
  },
];

interface NeoSwitchRowProps {
  id: string;
  title: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}

function NeoSwitchRow({
  id,
  title,
  description,
  checked,
  disabled = false,
  onChange,
}: NeoSwitchRowProps) {
  return (
    <div className={disabled ? 'neo-setting-row is-disabled' : 'neo-setting-row'}>
      <label className="neo-setting-text" htmlFor={id}>
        <span className="neo-setting-title">{title}</span>
        <span className="neo-setting-desc">{description}</span>
      </label>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={title}
        disabled={disabled}
        aria-disabled={disabled ? 'true' : undefined}
        className={checked ? 'neo-switch is-on' : 'neo-switch'}
        onClick={() => {
          if (!disabled) {
            onChange(!checked);
          }
        }}
      >
        <span className="neo-switch-thumb" aria-hidden="true" />
      </button>
    </div>
  );
}

export function OptionsApp() {
  const {
    realSnapshot,
    detectedPlan,
    readMeta,
    geminiSnapshot,
    settings,
    resolvedLanguage,
    t,
    updateTheme,
    updateLanguage,
    updateSettings,
    clearData,
    clearGeminiData,
  } = useExtensionState();

  const autoLabel = detectedPlan
    ? t('sky.auto') + ' · ' + TIER_LABELS[detectedPlan.tier]
    : t('sky.auto');
  const [draftLanguage, setDraftLanguage] = useState<LanguagePreference>(settings.language);
  const [languageSavedFlag, setLanguageSavedFlag] = useState(false);
  const [clearNotice, setClearNotice] = useState('');

  useEffect(() => {
    applyDocumentLanguage(resolvedLanguage, 'doc.optionsTitle');
  }, [resolvedLanguage]);

  // Keep draft dropdown synced whenever persisted settings hydrate or update externally
  useEffect(() => {
    setDraftLanguage(settings.language);
  }, [settings.language]);

  const systemDetectedLang = useMemo(() => detectSystemLanguage(), []);
  const isLanguageDirty = draftLanguage !== settings.language;

  const handleSaveLanguage = useCallback(async () => {
    if (!isLanguageDirty) {
      return;
    }
    await updateLanguage(draftLanguage);
    setLanguageSavedFlag(true);
    window.setTimeout(() => setLanguageSavedFlag(false), 3000);
  }, [draftLanguage, isLanguageDirty, updateLanguage]);

  const handleClearData = useCallback(async () => {
    await clearData();
    setClearNotice(t('options.clearedAllNotice'));
    window.setTimeout(() => setClearNotice(''), 3000);
  }, [clearData, t]);

  const handleClearGeminiData = useCallback(async () => {
    await clearGeminiData();
    setClearNotice(t('options.clearedGeminiNotice'));
    window.setTimeout(() => setClearNotice(''), 3000);
  }, [clearGeminiData, t]);

  const defaults = Object.keys(DEFAULT_SETTINGS).filter(key =>
    typeof DEFAULT_SETTINGS[key as keyof typeof DEFAULT_SETTINGS] === 'boolean') as (keyof UsageFeatureToggles)[];
  const restoreButton = (prefix: 'showPopup' | 'showSidePanel') => {
    const keys = defaults.filter(key => key.startsWith(prefix) && !settings[key]);
    return keys.length ? <button type="button" className="btn"
      onClick={() => void updateSettings(Object.fromEntries(keys.map(key => [key, true])))}>
      {t('action.restoreAllToggles')}
    </button> : null;
  };

  const middle = settings.middleCard === 'skydive' ? 'Skydive' : t('quota.deepResearch');
  const group = (title: string, items: [keyof UsageFeatureToggles, string][],
    master?: keyof UsageFeatureToggles) => {
    const enabled = !master || settings[master];
    const toggle = (key: keyof UsageFeatureToggles, name: string, disabled = false) =>
      <button type="button" key={key} id={'toggle-'+key} role="switch" aria-label={name}
        aria-checked={settings[key]} disabled={disabled}
        className="module-toggle" onClick={()=>void updateSettings({[key]: !settings[key]})}>
        <span>{name}</span><span aria-hidden="true" className={'neo-switch' + (settings[key]?' is-on':'')}>
          <span className="neo-switch-thumb"/>
        </span>
      </button>;
    return <section className="module-group" aria-label={title}>
      <div className="module-heading">
        {master ? toggle(master,title) : <strong>{title}</strong>}
        <span className="module-count">{enabled ? items.filter(([k])=>settings[k] &&
          (k !== 'showSidePanelTitles' || settings.showSidePanelChatList)).length : 0} / {items.length}</span>
      </div>
      <div className="module-grid">
        {items.map(([key,label])=>toggle(key,label,!enabled ||
          (key === 'showSidePanelTitles' && !settings.showSidePanelChatList)))}
      </div>
    </section>;
  };

  const stateKey: UsageReadState =
    readMeta?.state ?? (realSnapshot ? 'ready' : 'waiting-for-usage');
  const readStateLabel = t(`options.readState.${stateKey}` as MessageKey);

  const geminiCacheStatusLabel = !settings.enableGeminiStats
    ? t('common.closed')
    : geminiSnapshot?.geminiUsage?.status === 'available' ||
        geminiSnapshot?.googleOneAiCredits?.status === 'available'
      ? t('common.synced')
      : geminiSnapshot?.geminiUsage?.status === 'signed-out'
        ? t('quota.signedOutBadge')
        : t('common.noData');

  return (
    <main className="options-shell options-shell-centered" aria-label={t('options.shellAria')}>
      <div className="options-controls">
        {/* Section 1: Theme */}
        <section className="options-section" aria-labelledby="section-theme">
          <div className="options-section-head">
            <div>
              <h2 id="section-theme">{t('options.themeTitle')}</h2>
              <p className="options-section-desc">{t('options.themeDesc')}</p>
            </div>
            <ThemeToggle
              value={settings.theme}
              lang={resolvedLanguage}
              onChange={(next) => {
                void updateTheme(next);
              }}
              showLabels
            />
          </div>
        </section>

        {/* Section 2: Language Settings (Dropdown + Save button) */}
        <section className="options-section" aria-labelledby="section-language">
          <div className="options-section-head">
            <div>
              <h2 id="section-language">{t('lang.sectionTitle')}</h2>
              <p className="options-section-desc">{t('lang.sectionDesc')}</p>
            </div>

            <div className="lang-control-group">
              <select
                id="select-language"
                className="glass-select"
                aria-label={t('lang.selectAria')}
                value={draftLanguage}
                onChange={(e) => {
                  setDraftLanguage(e.target.value as LanguagePreference);
                  setLanguageSavedFlag(false);
                }}
              >
                <option value="system">
                  {t('lang.systemOption', {
                    current: LANGUAGE_NATIVE_LABELS[systemDetectedLang],
                  })}
                </option>
                {SUPPORTED_LANGUAGES.map((code) => (
                  <option key={code} value={code}>
                    {LANGUAGE_NATIVE_LABELS[code]}
                  </option>
                ))}
              </select>

              <button
                type="button"
                className="btn primary lang-save-btn"
                disabled={!isLanguageDirty}
                onClick={() => {
                  void handleSaveLanguage();
                }}
              >
                {t('common.save')}
              </button>
            </div>
          </div>

          <p
            className={
              isLanguageDirty
                ? 'lang-status-line is-dirty'
                : languageSavedFlag
                  ? 'lang-status-line is-saved'
                  : 'lang-status-line'
            }
            role="status"
          >
            {isLanguageDirty
              ? t('lang.unsavedHint')
              : languageSavedFlag
                ? t('lang.savedNotice')
                : t('lang.currentApplied', {
                    current: LANGUAGE_NATIVE_LABELS[resolvedLanguage],
                  })}
          </p>
        </section>

        {/* Section 3: Popup & Export Toggles */}
        <section className="options-section" aria-labelledby="section-popup-toggles">
          <div className="options-section-head">
            <div>
              <h2 id="section-popup-toggles">{t('options.popupTitle')}</h2>
              <p className="options-section-desc">{t('options.popupDesc')}</p>
            </div>
            {restoreButton('showPopup')}
          </div>

          <div className="neo-setting-list">
            <div className="neo-setting-row quota-choice">
              <label className="neo-setting-title" htmlFor="middle-card">{t('sky.middle')}</label>
              <select id="middle-card" className="glass-select" value={settings.middleCard}
                onChange={(e) => void updateSettings({
                  middleCard: e.target.value === 'deep-research' ? 'deep-research' : 'skydive',
                })}>
                <option value="skydive">Skydive</option>
                <option value="deep-research">{t('quota.deepResearch')}</option>
              </select>
            </div>
            {settings.middleCard === 'skydive' && (
              <div className="neo-setting-row quota-choice">
                <div className="neo-setting-text">
                  <label className="neo-setting-title" htmlFor="skydive-plan">{t('sky.plan')}</label>
                  <span className="neo-setting-desc">{t('sky.note')}</span>
                  {settings.skydivePlan === 'auto' && (
                    <div className="sky-plan-status" role="status">
                      {detectedPlan
                        ? t(detectedPlan.source === 'overview' ? 'sky.overview'
                          : detectedPlan.source === 'inferred' ? 'sky.inferred'
                          : detectedPlan.source === 'api' ? 'sky.api' : 'sky.cache')
                        : t('sky.unknown')}
                      {detectedPlan?.source !== 'overview' && (
                        <a className="sky-overview-link" href={OVERVIEW_URL} target="_blank" rel="noreferrer">
                          {t('dash.openOverviewBtn')}
                        </a>
                      )}
                    </div>
                  )}
                </div>
                <select id="skydive-plan" className="glass-select" value={settings.skydivePlan}
                  onChange={(e) => void updateSettings({ skydivePlan: e.target.value as SkydivePlan })}>
                  {SKYDIVE_PLANS.map((plan) => (
                    <option key={plan} value={plan}>
                      {plan === 'auto' ? autoLabel : plan === 'pro500-fastest'
                        ? 'Pro 500 · Fastest' : TIER_LABELS[plan]}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {group(t('options.cards'), [
              ['showPopupModel',t('live.model')], ['showPopupWeekly',t('quota.weeklyQuota')],
              ['showPopupMiddle',middle], ['showPopupImage',t('quota.imageGeneration')],
              ['showPopupReset',t('live.card')], ['showPopupSubscription',t('live.sub')],
            ])}
            {POPUP_TOGGLES.map((item) => (
              <NeoSwitchRow
                key={item.key}
                id={`toggle-${item.key}`}
                title={t(item.titleKey)}
                description={t(item.descKey)}
                checked={settings[item.key]}
                onChange={(checked) => {
                  void updateSettings({ [item.key]: checked });
                }}
              />
            ))}
          </div>
        </section>

        {/* Section 4: SidePanel Module Toggles */}
        <section className="options-section" aria-labelledby="section-sidepanel-toggles">
          <div className="options-section-head">
            <div>
              <h2 id="section-sidepanel-toggles">{t('options.sidepanelTitle')}</h2>
              <p className="options-section-desc">{t('options.sidepanelDesc')}</p>
            </div>
            {restoreButton('showSidePanel')}
          </div>

          <div className="neo-setting-list">
            {group(t('modules.overview'), [
              ['showSidePanelAccount',t('options.toggle.showPopupAccount.title')],
              ['showSidePanelTokenRow',t('options.toggle.showPopupTokenRow.title')],
              ['showSidePanelWeekly',t('quota.weeklyQuota')], ['showSidePanelMiddle',middle],
              ['showSidePanelImage',t('quota.imageGeneration')], ['showSidePanelReset',t('live.card')],
              ['showSidePanelSubscription',t('live.sub')], ['showSidePanelModel',t('live.model')],
            ])}
            {group(t('modules.details'), [
              ['showSidePanelQuickLinks',t('dash.quickLinksTitle')], ['showSidePanelOffers',t('dash.ep.credit-offers')],
              ['showSidePanelResetHistory',t('dash.ep.reset-history')], ['showSidePanelStorage',t('dash.storageTitle')],
              ['showSidePanelHistory',t('dash.historyTitle')], ['showSidePanelTokenSummary',t('side.exactTokenTitle')],
            ])}
            {group(t('dash.realtimeTitle'), [
              ['showSidePanelLimits',t('dash.currentQuotaSub')], ['showSidePanelCredits',t('dash.creditsAndCards')],
              ['showSidePanelCreditEvents',t('dash.creditRecordsTitle')],
            ],'showSidePanelRealtimeAndCredits')}
            {group(t('range.title'), [
              ['showSidePanelSeven',t('dash.window7d')], ['showSidePanelThirty',t('dash.window30d')],
              ['showSidePanelCustom',t('modules.custom')], ['showSidePanelWorkspace',t('dash.turnsAndTokensTitle')],
              ['showSidePanelBreakdown',t('dash.breakdownTitle')], ['showSidePanelTools',t('dash.pluginsSkillsTitle')],
            ],'showSidePanelAnalytics')}
            {group(t('insight.title'), [
              ['showSidePanelSpeed',t('insight.speed')+' · Fast'], ['showSidePanelEffort',t('insight.effort')],
              ['showSidePanelChatList',t('dash.threadsTitle')], ['showSidePanelTitles',t('modules.titles')],
            ],'showSidePanelChats')}
          </div>
        </section>

        {/* Section 5: Gemini Quota Statistics */}
        <section className="options-section" aria-labelledby="section-gemini-toggles">
          <div className="options-section-head">
            <div>
              <h2 id="section-gemini-toggles">{t('options.geminiTitle')}</h2>
              <p className="options-section-desc">{t('options.geminiDesc')}</p>
            </div>
          </div>

          <div className="neo-setting-list">
            <NeoSwitchRow
              id="toggle-enableGeminiStats"
              title={t('options.geminiMasterTitle')}
              description={t('options.geminiMasterDesc')}
              checked={settings.enableGeminiStats}
              onChange={(checked) => {
                void updateSettings({ enableGeminiStats: checked });
              }}
            />

            <div
              className={
                settings.enableGeminiStats ? 'neo-sub-group' : 'neo-sub-group is-disabled'
              }
            >
              {GEMINI_SUB_TOGGLES.map((item) => (
                <NeoSwitchRow
                  key={item.key}
                  id={`toggle-${item.key}`}
                  title={t(item.titleKey)}
                  description={t(item.descKey)}
                  checked={settings[item.key]}
                  disabled={!settings.enableGeminiStats}
                  onChange={(checked) => {
                    void updateSettings({ [item.key]: checked });
                  }}
                />
              ))}
            </div>
          </div>
        </section>

        {/* Section 6: Local Cache Data */}
        <section className="options-section" aria-labelledby="section-data">
          <div className="options-section-head">
            <div>
              <h2 id="section-data">{t('options.cacheTitle')}</h2>
              <p className="options-section-desc">{t('options.cacheDesc')}</p>
            </div>
            <div className="action-row">
              {geminiSnapshot ? (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    void handleClearGeminiData();
                  }}
                >
                  <TrashIcon />
                  <span>{t('action.clearGeminiCache')}</span>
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
                <span>{t('action.clearAllCache')}</span>
              </button>
            </div>
          </div>

          <dl className="detail-list">
            <div className="detail-row">
              <dt>{t('options.chatgptStatus')}</dt>
              <dd>
                {readStateLabel}
                {readMeta?.isPriorReading ? t('options.priorSuffix') : ''}
              </dd>
            </div>
            <div className="detail-row">
              <dt>{t('options.lastUpdated')}</dt>
              <dd>
                {realSnapshot?.capturedAt
                  ? formatCapturedAt(realSnapshot.capturedAt, resolvedLanguage)
                  : t('common.noData')}
              </dd>
            </div>
            <div className="detail-row">
              <dt>{t('options.savedCount')}</dt>
              <dd>
                {t('dash.itemCount', {
                  count: realSnapshot ? realSnapshot.metrics.length : 0,
                })}
              </dd>
            </div>
            <div className="detail-row">
              <dt>{t('options.geminiStatus')}</dt>
              <dd>{geminiCacheStatusLabel}</dd>
            </div>
          </dl>

          {clearNotice ? (
            <p className="feedback-note" role="status">
              {clearNotice}
            </p>
          ) : null}
        </section>
      </div>
    </main>
  );
}
