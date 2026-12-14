// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { createTranslator } from '../shared/i18n';
import type { ResolvedLanguage, ThemePreference } from '../shared/types';
import { MoonIcon, SunIcon, SystemThemeIcon } from './Icons';

interface ThemeToggleProps {
  value: ThemePreference;
  onChange: (theme: ThemePreference) => void;
  lang?: ResolvedLanguage;
  showLabels?: boolean;
  compact?: boolean;
  includeSystem?: boolean;
}

export function ThemeToggle({
  value,
  onChange,
  lang = 'zh-CN',
  showLabels = false,
  compact = false,
  includeSystem = true,
}: ThemeToggleProps) {
  const t = createTranslator(lang);
  const options: Array<{
    value: ThemePreference;
    label: string;
    title: string;
    Icon: React.ComponentType;
  }> = [
    { value: 'light', label: t('theme.light'), title: t('theme.lightTitle'), Icon: SunIcon },
    { value: 'dark', label: t('theme.dark'), title: t('theme.darkTitle'), Icon: MoonIcon },
    {
      value: 'system',
      label: t('theme.system'),
      title: t('theme.systemTitle'),
      Icon: SystemThemeIcon,
    },
  ];
  const items = includeSystem ? options : options.filter((item) => item.value !== 'system');

  return (
    <div
      className={compact ? 'theme-switch compact' : 'theme-switch'}
      role="group"
      aria-label={t('theme.groupAria')}
    >
      {items.map(({ value: choice, label, title, Icon }) => {
        const active = value === choice;
        return (
          <button
            key={choice}
            type="button"
            data-theme-choice={choice}
            aria-pressed={active}
            aria-label={title}
            title={title}
            onClick={() => onChange(choice)}
          >
            <Icon />
            {showLabels ? <span>{label}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
