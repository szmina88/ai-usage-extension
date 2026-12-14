// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import type { ThemePreference } from './types';

const DARK_MEDIA_QUERY = '(prefers-color-scheme: dark)';

/**
 * Resolves a user `ThemePreference` (`light`, `dark`, or `system`) into `'light' | 'dark'`.
 */
export function resolveTheme(preference: ThemePreference): 'light' | 'dark' {
  if (preference === 'light' || preference === 'dark') {
    return preference;
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia(DARK_MEDIA_QUERY).matches ? 'dark' : 'light';
  }
  return 'light';
}

/**
 * Applies the resolved theme to `document.documentElement.dataset.theme` and listens for OS color
 * scheme changes when `preference === 'system'`. Returns a cleanup function.
 */
export function applyTheme(preference: ThemePreference): () => void {
  const setDocumentTheme = (theme: 'light' | 'dark'): void => {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = theme;
    }
  };

  setDocumentTheme(resolveTheme(preference));

  if (
    preference !== 'system' ||
    typeof window === 'undefined' ||
    typeof window.matchMedia !== 'function'
  ) {
    return () => {};
  }

  const mediaQuery = window.matchMedia(DARK_MEDIA_QUERY);
  const handleChange = (event: MediaQueryListEvent): void => {
    setDocumentTheme(event.matches ? 'dark' : 'light');
  };

  mediaQuery.addEventListener('change', handleChange);
  return () => {
    mediaQuery.removeEventListener('change', handleChange);
  };
}
