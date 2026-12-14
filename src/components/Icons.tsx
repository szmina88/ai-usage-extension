// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import React from 'react';

interface IconProps {
  className?: string;
}

function cn(extra?: string): string {
  return extra ? `glass-svg ${extra}` : 'glass-svg';
}

/** Header mark: bar chart icon from B · 玻璃悬浮 prototype */
export function OverviewMarkIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={cn(className)}>
      <path d="M5 18v-4m5 4V9m5 9V5m5 13v-7" />
    </svg>
  );
}

/** Weekly quota card icon: calendar with checkmark */
export function WeeklyQuotaIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={cn(className)}>
      <rect x="4" y="5" width="16" height="15" rx="3" />
      <path d="M8 3v4m8-4v4M4 10h16m-11 5 2 2 4-4" />
    </svg>
  );
}

/** Deep research card icon: magnifying glass with lines */
export function DeepResearchIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={cn(className)}>
      <circle cx="10.5" cy="10.5" r="5.5" />
      <path d="m15 15 4 4m-11-8 2-2m0 4 3-3" />
    </svg>
  );
}

/** Image generation card icon: picture frame with mountain & sun */
export function ImageGenerationIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={cn(className)}>
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <circle cx="9" cy="9" r="1.4" />
      <path d="m5 16 4-4 4 4 3-4 4 4" />
    </svg>
  );
}

/** Sun icon for light theme */
export function SunIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={cn(className)}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19m0-14-1.5 1.5m-11 11L5 19" />
    </svg>
  );
}

/** Moon icon for dark theme */
export function MoonIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={cn(className)}>
      <path d="M20.9 13.2a9 9 0 0 1-10.1-10.1 9 9 0 1 0 10.1 10.1Z" />
    </svg>
  );
}

/** Monitor icon for system theme */
export function SystemThemeIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={cn(className)}>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M8 20h8m-4-4v4" />
    </svg>
  );
}

/** Side panel icon */
export function SidePanelIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={cn(className)}>
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <path d="M15 4v16" />
    </svg>
  );
}

/** Settings gear icon */
export function SettingsIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={cn(className)}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
    </svg>
  );
}

/** Platform switch (ChatGPT <-> Gemini) icon */
export function SwitchPlatformIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={cn(className)}>
      <path d="M7 10h12l-3.5-3.5M17 14H5l3.5 3.5" />
    </svg>
  );
}

/** Export / download JSON data icon */
export function ExportIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={cn(className)}>
      <path d="M12 4v10m0 0-3.5-3.5M12 14l3.5-3.5M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
    </svg>
  );
}

/** External link icon */
export function ExternalLinkIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={cn(className)}>
      <path d="M14 4h6v6M10 14 20 4M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5" />
    </svg>
  );
}

/** Trash icon for clearing local data */
export function TrashIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={cn(className)}>
      <path d="M4 7h16M10 11v6m4-6v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" />
    </svg>
  );
}
