// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import React, { useEffect, useState } from 'react';
import { ACCESS, CONSENT_KEY, accessRequest } from '../shared/consent';
import { consentText } from '../shared/consentText';
import { resolveLanguage } from '../shared/i18n';
import { getStoredSettings } from '../shared/storage';
import { STORAGE_KEYS, type ResolvedLanguage } from '../shared/types';
import '../styles/consent.css';

const POLICY = 'https://github.com/szmina88/ai-usage-extension/blob/chrome-store-candidate/PRIVACY.md';

export function ConsentGate({ page, children }: {
  page: 'popup' | 'sidepanel' | 'options';
  children: React.ReactNode;
}) {
  const [lang, setLang] = useState<ResolvedLanguage>(() => resolveLanguage('system'));
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<'inactive' | 'error' | 'ready' | 'reload' | ''>('');
  const text = consentText[lang];
  const settingsPage = page === 'options';

  useEffect(() => {
    let current = true;
    let request = 0;
    const sync = () => {
      const id = ++request;
      void accessRequest('ACCESS_STATUS').then(active => {
        if (current && id === request) setEnabled(active);
      }).catch(() => {
        if (current && id === request) {
          setEnabled(false);
          setNotice('error');
        }
      });
    };
    const updateLanguage = () => {
      void getStoredSettings().then(prefs => {
        if (current) setLang(resolveLanguage(prefs.language));
      }).catch(() => undefined);
    };
    const changed = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== 'local') return;
      if (changes[CONSENT_KEY]) {
        if (!changes[CONSENT_KEY].newValue) {
          ++request;
          setEnabled(false);
          setNotice('reload');
        } else sync();
      }
      if (changes[STORAGE_KEYS.SETTINGS]) updateLanguage();
    };
    chrome.storage.onChanged.addListener(changed);
    updateLanguage();
    sync();
    return () => {
      current = false;
      chrome.storage.onChanged.removeListener(changed);
    };
  }, []);

  const decide = async (accept: boolean) => {
    setBusy(true);
    setNotice('');
    try {
      // Chrome requires this call to run directly in the click handler.
      if (accept && !await chrome.permissions.request(ACCESS)) {
        setNotice('inactive');
        return;
      }
      const active = await accessRequest(accept ? 'ACCESS_ACCEPT' : 'ACCESS_REVOKE');
      setEnabled(active);
      setNotice(active ? 'ready' : accept ? 'error' : 'reload');
    } catch {
      setNotice('error');
    } finally {
      setBusy(false);
    }
  };

  // Do not mount the application tree or its data and sync hooks while checking.
  if (enabled === null) return <div role="status" aria-busy="true" className="access-wait">…</div>;
  if (enabled && !settingsPage) return <>{children}</>;
  return <>
    <section className={settingsPage ? 'access-card' : 'access-card compact'} lang={lang}>
      <header><img width="32" height="32" alt="" src="/icon/48.png" />
        <strong>{chrome.i18n.getMessage('extName')}</strong>
      </header>
      {enabled ? <>
        <p>{text.session}</p>
        <button type="button" disabled={busy} onClick={() => void decide(false)}>{text.revoke}</button>
      </> : <>
        <h1>{text.title}</h1>
        <p>{text.purpose}</p>
        {settingsPage && <><p>{text.sync}</p><p>{text.session}</p></>}
        <a href={lang === 'zh-CN' || lang === 'zh-TW' ? POLICY : POLICY + '#english'} target="_blank" rel="noreferrer">{text.policy}</a>
        <div className="access-actions">
          {settingsPage ? <>
            <button type="button" disabled={busy} onClick={() => void decide(true)}>{text.allow}</button>
            <button type="button" disabled={busy} onClick={() => setNotice('inactive')}>{text.later}</button>
          </> : <button type="button" onClick={() => void chrome.runtime.openOptionsPage()}>{text.review}</button>}
        </div>
      </>}
      {notice && <p className="access-note" role="status">{text[notice]}</p>}
    </section>
    {enabled && children}
  </>;
}
