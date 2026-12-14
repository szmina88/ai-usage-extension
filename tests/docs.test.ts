// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest';
import english from '../docs/en/data.md?raw';
import chinese from '../docs/zh-CN/data.md?raw';
import { buildGeminiExportPayload } from '../src/shared/exportData';
import { validateSnapshot } from '../src/shared/validation';

describe.each([['English', english], ['Chinese', chinese]])('%s reference examples', (_, page) => {
  const examples = [...page.matchAll(/```json\s+([\s\S]*?)```/g)].map(match => JSON.parse(match[1]!));

  it('shows a valid weekly snapshot and an accurate Google One export', () => {
    expect(examples).toHaveLength(2);
    const [message, report] = examples;
    expect(message.type).toBe('USAGE_SNAPSHOT_PUSH');
    const snapshot = validateSnapshot(message.payload);
    expect(snapshot).toEqual(message.payload);
    expect(snapshot?.metrics[0]?.remaining).toBe('72');

    const generated = buildGeminiExportPayload({
      now: new Date(report.exportedAt),
      geminiSnapshot: {
        schemaVersion: 1,
        observedAt: report.googleOneAiCredits.observedAt,
        googleOneAiCredits: report.googleOneAiCredits,
      },
    });
    expect(generated).toEqual(report);
    expect(generated.googleOneAiCredits?.balance).toBe(0);
  });
});
