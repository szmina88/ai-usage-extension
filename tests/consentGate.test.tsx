// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConsentGate } from '../src/components/ConsentGate';
import { ACCESS, CONSENT_KEY } from '../src/shared/consent';
import { consentText } from '../src/shared/consentText';
import { SUPPORTED_LANGUAGES } from '../src/shared/i18n';
import { STORAGE_KEYS } from '../src/shared/types';

let root: Root | undefined;
afterEach(async () => {
  await act(async () => { root?.unmount(); });
  root = undefined;
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

async function setup(approved: boolean, page: 'popup' | 'sidepanel' | 'options' = 'options') {
  const holder = document.createElement('div');
  document.body.appendChild(holder);
  const request = vi.fn(async () => approved);
  const openOptionsPage = vi.fn();
  const sendMessage = vi.fn(async ({ type }: { type: string }) => ({
    ok: true, enabled: type === 'ACCESS_ACCEPT' && approved,
  }));
  const onChanged = { addListener: vi.fn(), removeListener: vi.fn() };
  const child = vi.fn(() => <span id="mounted">Usage</span>);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('chrome', {
    runtime: { sendMessage, openOptionsPage },
    permissions: { request },
    storage: { local: { get: async () => ({ [STORAGE_KEYS.SETTINGS]: { language: 'en' } }) }, onChanged },
    i18n: { getMessage: () => 'AI Usage Stats', getUILanguage: () => 'en' },
  });
  const Child = child;
  await act(async () => {
    root = createRoot(holder);
    root.render(<ConsentGate page={page}><Child /></ConsentGate>);
  });
  const click = async (i: number) => {
    const button = holder.querySelectorAll('button').item(i);
    expect(button).toBeTruthy();
    await act(async () => { button.click(); });
  };
  return { child, holder, request, openOptionsPage, sendMessage, click, onChanged };
}

describe('First use', () => {
  it('offers a complete notice in every supported locale', () => {
    for (const locale of SUPPORTED_LANGUAGES) {
      const copy = consentText[locale];
      for (const value of Object.values(copy)) expect(value.trim().length).toBeGreaterThan(0);
      expect(copy.purpose).toContain('Google One');
      expect(copy.session).toContain('JSON');
    }
  });

  it.each(['popup','sidepanel'] as const)('only opens the notice in an unapproved %s', async page => {
    const ui = await setup(true, page);
    await ui.click(0);
    expect(ui.openOptionsPage).toHaveBeenCalledOnce();
    expect(ui.request).not.toHaveBeenCalled();
    expect(ui.child).not.toHaveBeenCalled();
  });

  it('never mounts a reader when the user defers or denies the browser prompt', async () => {
    const ui = await setup(false);
    expect(ui.holder.textContent).toContain(consentText.en.sync);
    await ui.click(1);
    expect(ui.request).not.toHaveBeenCalled();
    await ui.click(0);
    expect(ui.request).toHaveBeenCalledWith(ACCESS);
    expect(ui.sendMessage).toHaveBeenCalledExactlyOnceWith({ type: 'ACCESS_STATUS' });
    expect(ui.child).not.toHaveBeenCalled();
  });

  it('mounts after the browser and worker agree, then unmounts when consent is removed', async () => {
    const ui = await setup(true);
    expect(ui.child).not.toHaveBeenCalled();
    await ui.click(0);
    expect(ui.sendMessage).toHaveBeenLastCalledWith({ type: 'ACCESS_ACCEPT' });
    expect(ui.holder.querySelector('#mounted')).toBeTruthy();
    await act(async () => {
      ui.onChanged.addListener.mock.calls[0]![0]({ [CONSENT_KEY]: { oldValue: 1 } }, 'local');
    });
    expect(ui.holder.querySelector('#mounted')).toBeNull();
  });
});
