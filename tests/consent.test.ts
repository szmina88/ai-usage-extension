// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import { afterEach, describe, expect, it, vi } from 'vitest';
import { LEGACY_PRIVATE_KEYS, SiteAccess } from '../src/background/siteAccess';
import { ACCESS, CONSENT_KEY, CONSENT_REVISION, hasApprovedAccess, isConsentPage } from '../src/shared/consent';
import { pageLifetime, STOP_EVENT, watchRevocation } from '../src/shared/pageLifetime';
import { DEFAULT_SETTINGS, STORAGE_KEYS } from '../src/shared/types';
import {
  getStoredSnapshot, setStoredSettings, setStoredReadMeta, setStoredActivePlatform,
  subscribeStorageChanges,
} from '../src/shared/storage';

afterEach(() => vi.unstubAllGlobals());

function fixture(approved = false) {
  const disk: Record<string, unknown> = {};
  if (approved) disk[CONSENT_KEY] = CONSENT_REVISION;
  const permission = { allowed: approved };
  const local = {
    get: vi.fn(async (key: string) => ({ [key]: disk[key] })),
    set: vi.fn(async (data: object) => { Object.assign(disk, data); }),
    remove: vi.fn(async (keys: string | string[]) => {
      for (const key of [keys].flat()) delete disk[key];
    }),
  };
  const session = {
    clear: vi.fn(async () => {}),
    get: vi.fn(async () => ({})),
    set: vi.fn(async () => {}),
  };
  const listeners = new Set<(changes: Record<string, chrome.storage.StorageChange>, area: string) => void>();
  const onChanged = { addListener: listeners.add.bind(listeners), removeListener: listeners.delete.bind(listeners) };
  const scripts: chrome.scripting.RegisteredContentScript[] = [];
  const scripting = {
    getRegisteredContentScripts: vi.fn(async () => scripts.slice()),
    unregisterContentScripts: vi.fn(async () => { scripts.length = 0; }),
    registerContentScripts: vi.fn(async (entries: typeof scripts) => { scripts.push(...entries); }),
  };
  const permissions = {
    contains: vi.fn(async () => permission.allowed),
    remove: vi.fn(async () => { permission.allowed = false; return true; }),
  };
  const runtime = { id: 'app', getURL: (page: string) => 'chrome-extension://app/' + page };
  vi.stubGlobal('chrome', { runtime, storage: { local, session, onChanged }, permissions, scripting });
  const stop = vi.fn(async () => {});
  return { access: new SiteAccess(stop), disk, permission, scripts, scripting, permissions, stop,
    local, session, runtime, listeners };
}

describe('Privacy before and after activation', () => {
  it('does not inject when the browser has granted hosts but there is no informed choice', async () => {
    const f = fixture();
    f.permission.allowed = true;
    expect(await f.access.update('ACCESS_STATUS')).toBe(false);
    expect(f.scripting.registerContentScripts).not.toHaveBeenCalled();
  });

  it('requires every requested host even if an older decision exists', async () => {
    const f = fixture(true);
    f.permission.allowed = false;
    expect(await f.access.update('ACCESS_ACCEPT')).toBe(false);
    expect(f.permissions.contains).toHaveBeenCalledWith(ACCESS);
    expect(f.disk[CONSENT_KEY]).toBeUndefined();
    expect(f.scripts).toEqual([]);
  });

  it('never trusts a website or a popup to grant access', () => {
    const f = fixture();
    const sender = { id: 'app', url: 'https://gemini.google.com/usage' };
    expect(isConsentPage(sender, 'ACCESS_ACCEPT')).toBe(false);
    sender.url = f.runtime.getURL('popup.html');
    expect(isConsentPage(sender, 'ACCESS_ACCEPT')).toBe(false);
    expect(isConsentPage(sender, 'ACCESS_STATUS')).toBe(true);
    sender.url = f.runtime.getURL('options.html');
    expect(isConsentPage(sender, 'ACCESS_ACCEPT')).toBe(true);
    expect(isConsentPage({ ...sender, id: 'other' }, 'ACCESS_ACCEPT')).toBe(false);
  });

  it('registers the expected four top-frame scripts once even with concurrent status requests', async () => {
    const f = fixture();
    f.permission.allowed = true;
    expect(await Promise.all([f.access.update('ACCESS_ACCEPT'), f.access.update('ACCESS_STATUS')]))
      .toEqual([true, true]);
    expect(f.scripts).toHaveLength(4);
    expect(f.scripting.registerContentScripts).toHaveBeenCalledTimes(1);
    for (const item of f.scripts) {
      const hook = item.id.endsWith('-hook');
      expect(item.persistAcrossSessions).toBe(false);
      expect(item.allFrames).toBe(false);
      expect(item.world).toBe(hook ? 'MAIN' : 'ISOLATED');
      expect(item.runAt).toBe(hook ? 'document_start' : 'document_idle');
      expect(item.matches).toEqual(item.id.includes('gemini') ? ACCESS.origins.slice(1) : [ACCESS.origins[0]]);
    }
  });

  it('removes obsolete readings on upgrade and re-registers without restoring them at startup', async () => {
    const f = fixture(true);
    for (const key of LEGACY_PRIVATE_KEYS) f.disk[key] = 'old';
    f.disk[STORAGE_KEYS.SETTINGS] = DEFAULT_SETTINGS;
    expect(await f.access.update('ACCESS_STATUS')).toBe(true);
    expect(f.disk).toEqual({ [CONSENT_KEY]: CONSENT_REVISION, [STORAGE_KEYS.SETTINGS]: DEFAULT_SETTINGS });
    expect(await getStoredSnapshot()).toBeNull();
    expect(f.session.get).toHaveBeenCalledWith(STORAGE_KEYS.SNAPSHOT);
    f.scripts.length = 0;
    expect(await new SiteAccess(f.stop).update('ACCESS_STATUS')).toBe(true);
    expect(f.scripts).toHaveLength(4);
  });

  it('rolls back a failed registration and invalidates outdated disclosures', async () => {
    const f = fixture(true);
    f.scripting.registerContentScripts.mockRejectedValueOnce(new Error('denied'));
    await expect(f.access.update('ACCESS_ACCEPT')).rejects.toThrow('denied');
    expect(await hasApprovedAccess()).toBe(false);
    f.disk[CONSENT_KEY] = CONSENT_REVISION - 1;
    expect(await f.access.update('ACCESS_STATUS')).toBe(false);
    expect(f.scripts).toHaveLength(0);
  });

  it('stops pending work, drops the session and removes permissions on revocation', async () => {
    const f = fixture(true);
    await f.access.update('ACCESS_STATUS');
    expect(await f.access.update('ACCESS_REVOKE')).toBe(false);
    expect(f.stop).toHaveBeenCalledOnce();
    expect(f.scripts).toEqual([]);
    expect(f.session.clear).toHaveBeenCalledOnce();
    expect(f.permissions.remove).toHaveBeenCalledWith(ACCESS);
    expect(await hasApprovedAccess()).toBe(false);
  });

  it('stores only preferences on disk and ignores old local readings in change events', async () => {
    const f = fixture(true);
    await setStoredSettings(DEFAULT_SETTINGS);
    await setStoredActivePlatform('gemini');
    await setStoredReadMeta({ state: 'waiting-for-usage', updatedAt: '2026-12-14T14:00:00Z' });
    expect(f.local.set).toHaveBeenCalledTimes(2);
    expect(f.session.set).toHaveBeenCalledWith({ [STORAGE_KEYS.READ_META]: expect.any(Object) });
    const onChange = vi.fn();
    const remove = subscribeStorageChanges(onChange);
    const changes = { [STORAGE_KEYS.GEMINI]: { oldValue: 'obsolete' } };
    for (const fn of f.listeners) { fn(changes, 'local'); fn(changes, 'session'); }
    expect(onChange).toHaveBeenCalledExactlyOnceWith(changes);
    remove();
    expect(f.listeners.size).toBe(0);
  });

  it('notifies already loaded documents and leaves a later site wrapper in place', async () => {
    const f = fixture(true);
    const clear = vi.fn();
    const dispose = vi.fn();
    const original = window.fetch;
    const lifetime = pageLifetime(clear);
    window.fetch = vi.fn();
    lifetime.capture();
    const later = vi.fn();
    window.fetch = later;
    const stop = watchRevocation(dispose);
    for (const fn of f.listeners) fn({ [CONSENT_KEY]: { oldValue: CONSENT_REVISION } }, 'local');
    stop();
    expect(lifetime.signal.aborted).toBe(true);
    expect(clear).toHaveBeenCalledOnce();
    expect(dispose).toHaveBeenCalledOnce();
    expect(window.fetch).toBe(later);
    window.fetch = original;
  });

  it('detaches its own observer and does not allow the page to resume it', () => {
    const original = window.fetch;
    const lifetime = pageLifetime(vi.fn());
    window.fetch = vi.fn();
    lifetime.capture();
    window.dispatchEvent(new Event(STOP_EVENT));
    expect(lifetime.signal.aborted).toBe(true);
    expect(window.fetch).toBe(original);
  });
});
