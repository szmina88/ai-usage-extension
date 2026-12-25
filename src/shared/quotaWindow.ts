// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import type { Translator } from './i18n';

export function windowPeriod(seconds: number) {
  if (seconds === 604800) return 'weekly';
  if ([28,29,30,31].includes(seconds / 86400)) return 'monthly';
  return 'other';
}

export function windowTitle(seconds: number, t: Translator) {
  if (seconds === 18000) return t('dash.fiveHourWindow');
  if (seconds % 86400 === 0) return t('dash.periodDays', { days: seconds / 86400 });
  return seconds % 3600 === 0 ? seconds / 3600 + t('sky.hour')
    : seconds % 60 === 0 ? seconds / 60 + t('sky.minute') : seconds + ' s';
}
