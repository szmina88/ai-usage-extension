import { parseTier } from '../shared/skydive';
// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { calculateRemainingPercent, getQuotaStatus } from '../shared/format';
import { createTranslator, type Translator } from '../shared/i18n';
import type { ResolvedLanguage, SkydivePlan, UsageMetric } from '../shared/types';

// Weekly equivalents at launch, assuming the entire shared allowance goes to Skydive.
// https://openai.com/index/meet-skydive/
const WEEKLY_MINUTES: Record<Exclude<SkydivePlan, 'auto'>, number> = {
  plus: 60, // User-specified weekly equivalent, not a guaranteed quota.
  pro100: 300,
  pro200: 600,
  pro500: 1500,
  'pro500-fastest': 162,
  'business-premium': 300,
};

export function weeklySkydiveMinutes(plan: SkydivePlan, planType?: string): number | null {
  if (plan !== 'auto') return WEEKLY_MINUTES[plan];
  const tier = parseTier(planType);
  return tier ? WEEKLY_MINUTES[tier] : null;
}

function duration(minutes: number, t: Translator): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h ? h + t('sky.hour') : '', m || !h ? m + t('sky.minute') : '']
    .filter(Boolean).join(' ');
}

interface Props {
  weekly?: UsageMetric;
  planType?: string;
  plan: SkydivePlan;
  onOpenOverview?: () => void;
  lang: ResolvedLanguage;
}

export function SkydiveCard({ weekly, planType, plan, lang, onOpenOverview }: Props) {
  const t = createTranslator(lang);
  const cap = weeklySkydiveMinutes(plan, planType);
  const percent = weekly?.period === 'weekly' && weekly.unit === 'percent'
    ? calculateRemainingPercent(weekly) : null;
  const minutes = cap !== null && percent !== null ? Math.round(cap * percent / 100) : null;
  const status = getQuotaStatus(percent, percent !== null, percent === 0, lang);
  const value = minutes === null ? '' : duration(minutes, t);
  const fastest = plan === 'pro500-fastest';

  return (
    <section className="card research skydive" data-card-id="skydive"
      data-state={status.key} title={t('sky.note')}>
      <div className="card-head">
        <div className="feature">
          <span className="icon">
            <svg viewBox="0 0 24 24" aria-hidden="true" className="glass-svg">
              <path
                fill="currentColor"
                stroke="none"
                fillRule="evenodd"
                d="M5.1 5.2C6.2.4 11.1-1.1 14.7 2.3c4.6-.8 8.5 2.7 7.1 7.5
                   3.6 3.4 2.3 8.1-2.6 9.7-1.6 4.7-6.3 5.5-9.7 2.6
                   -4.7 1-8.2-2.3-7.1-7.3C-1.2 11.5.2 6.8 5.1 5.2Z
                   M8.1 10.4C7.7 8.6 9 7.3 10.8 7.9l4.4 1.4c1.8.6 1.9 2.5.2 3.4
                   l-1.8.9-.9 1.9c-.8 1.7-2.9 1.5-3.4-.3Z"
              />
            </svg>
          </span>
          <h3>Skydive{fastest ? ' · Fastest' : ''}</h3>
        </div>
        <span className="state">{t('sky.shared')}</span>
      </div>
      {percent !== null && <>
        <div className="measure">
          <div className="measure-primary">
            <strong className="value">{value}</strong>
            {minutes !== null && <span className="unit">{t('sky.estimate')}</span>}
          </div>
          <span className="percent">{Number(percent.toFixed(1))}%</span>
        </div>
        <div className="track" role="progressbar" aria-label={t('sky.shared')}
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
          <span className="fill" style={{ width: String(percent) + '%' }} />
        </div>
      </>}
      <div className="meta">
        {percent === null ? <span>{t('sky.weekly')}</span>
          : cap === null ? <span>{t(onOpenOverview ? 'sky.unknown' : 'sky.choose')}</span>
          : <><span>{t('sky.cap')}</span><span className="meta-value">{duration(cap, t)}</span></>}
        {cap === null && onOpenOverview && (
          <button type="button" className="sky-overview-link" onClick={onOpenOverview}>
            {t('dash.openOverviewBtn')}
          </button>
        )}
      </div>
    </section>
  );
}
