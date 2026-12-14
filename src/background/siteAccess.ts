// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import { ACCESS, CONSENT_KEY, CONSENT_REVISION, hasApprovedAccess, type ConsentAction } from '../shared/consent';
import { STORAGE_KEYS } from '../shared/types';

const [chat, gemini, one] = ACCESS.origins;
function registration(name: string, matches: string[], page: boolean): chrome.scripting.RegisteredContentScript {
  return {
    id: 'usage-' + name, matches, js: ['content-scripts/' + name + '.js'],
    world: page ? 'MAIN' : 'ISOLATED',
    runAt: page ? 'document_start' : 'document_idle',
    allFrames: false, persistAcrossSessions: false,
  };
}

export const REGISTRATIONS = [
  registration('init-hook', [chat], true),
  registration('usage', [chat], false),
  registration('gemini-hook', [gemini, one], true),
  registration('gemini', [gemini, one], false),
];

// Old unpacked builds could persist these fields on disk. Never hydrate them on upgrade.
export const LEGACY_PRIVATE_KEYS = [
  STORAGE_KEYS.SNAPSHOT, STORAGE_KEYS.CHANNELS, STORAGE_KEYS.TELEMETRY, STORAGE_KEYS.READ_META,
  STORAGE_KEYS.GEMINI, STORAGE_KEYS.GEMINI_QUERY_URL, STORAGE_KEYS.PREVIEW,
];

export class SiteAccess {
  private serial: Promise<unknown> = Promise.resolve();
  constructor(private readonly stop: () => Promise<void>) {}

  // Installation, startup and multiple extension pages can race. Run one transition at a time.
  update(action: ConsentAction): Promise<boolean> {
    const operation = this.serial.then(() => this.transition(action));
    this.serial = operation.catch(() => undefined);
    return operation;
  }

  private async disable(): Promise<false> {
    const drained = this.stop();
    try {
      await chrome.storage.local.remove(CONSENT_KEY);
    } finally {
      try {
        const scripts = await chrome.scripting.getRegisteredContentScripts();
        if (scripts.length) await chrome.scripting.unregisterContentScripts({ ids: scripts.map(s => s.id) });
      } finally {
        await drained;
        await chrome.storage.session.clear();
      }
    }
    return false;
  }

  private async transition(action: ConsentAction): Promise<boolean> {
    if (action === 'ACCESS_REVOKE') {
      try {
        return await this.disable();
      } finally {
        await chrome.permissions.remove(ACCESS);
      }
    }
    await chrome.storage.local.remove(LEGACY_PRIVATE_KEYS);
    if (action === 'ACCESS_ACCEPT') {
      if (!await chrome.permissions.contains(ACCESS)) return this.disable();
      await chrome.storage.local.set({ [CONSENT_KEY]: CONSENT_REVISION });
    }
    if (!await hasApprovedAccess()) return this.disable();

    try {
      const existing = await chrome.scripting.getRegisteredContentScripts();
      const registered = new Set(existing.map(s => s.id));
      const missing = REGISTRATIONS.filter(s => !registered.has(s.id));
      if (missing.length) await chrome.scripting.registerContentScripts(missing);
      // A user may have removed access from Chrome while registration was pending.
      if (!await hasApprovedAccess()) return this.disable();
      return true;
    } catch (error) {
      await this.disable();
      throw error;
    }
  }
}
