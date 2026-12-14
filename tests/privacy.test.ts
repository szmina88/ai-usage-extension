// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildGeminiExportPayload } from '../src/shared/exportData';
import { clearLocalGeminiData, clearLocalQuotaData } from '../src/shared/storage';
import { STORAGE_KEYS } from '../src/shared/types';

afterEach(() => vi.unstubAllGlobals());

function mockSessionStorage() {
  const session = {
    remove: vi.fn().mockResolvedValue(undefined),
    set: vi.fn().mockResolvedValue(undefined),
  };
  vi.stubGlobal('chrome', { storage: { session } });
  return session;
}

describe('Session data controls', () => {
  it('clears the Gemini query and snapshot together, leaving other settings alone', async () => {
    const session = mockSessionStorage();
    await clearLocalGeminiData();
    expect(session.remove.mock.calls).toEqual([[[STORAGE_KEYS.GEMINI, STORAGE_KEYS.GEMINI_QUERY_URL]]]);
    expect(session.set).not.toHaveBeenCalled();
  });

  it('resets the read state and clears data from both providers without resetting preferences', async () => {
    const session = mockSessionStorage();
    await clearLocalQuotaData();
    expect(session.remove).toHaveBeenCalledExactlyOnceWith([
      STORAGE_KEYS.SNAPSHOT, STORAGE_KEYS.CHANNELS, STORAGE_KEYS.TELEMETRY,
      STORAGE_KEYS.GEMINI, STORAGE_KEYS.GEMINI_QUERY_URL,
    ]);
    expect(session.set).toHaveBeenCalledExactlyOnceWith({
      [STORAGE_KEYS.READ_META]: { state: 'waiting-for-usage', updatedAt: expect.any(String) },
    });
  });

  it('replaces private tab addresses from an older snapshot in the exported copy', () => {
    const observedAt = '2026-01-05T06:30:00Z';
    const usage = {
      sourceUrl: 'https://gemini.google.com/app/example-private-thread?x=example',
      status: 'waiting' as const, observedAt, periods: [],
    };
    const report = buildGeminiExportPayload({
      geminiSnapshot: {
        schemaVersion: 1, observedAt, geminiUsage: usage,
        googleOneAiCredits: {
          observedAt, status: 'available',
          sourceUrl: 'https://one.google.com/ai/activity?account=example-private-account',
          personalActivityState: 'empty', familyActivityState: 'missing', balance: 0,
        },
      },
    });
    expect(report.geminiUsage?.sourceUrl).toBe('https://gemini.google.com/usage');
    expect(report.googleOneAiCredits?.sourceUrl).toBe('https://one.google.com/ai/activity');
    expect(JSON.stringify(report)).not.toContain('example-private');
    expect(usage.sourceUrl).toContain('example-private');
  });
});
