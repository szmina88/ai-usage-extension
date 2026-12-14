// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

// Increasing this revision invalidates a previous decision when data practices change.
export const CONSENT_KEY = 'usageAccessRevision';
export const CONSENT_REVISION = 1;
export const ACCESS: { origins: [string, string, string] } = {
  origins: ['https://chatgpt.com/*', 'https://gemini.google.com/*', 'https://one.google.com/*'],
};

export type ConsentAction = 'ACCESS_STATUS' | 'ACCESS_ACCEPT' | 'ACCESS_REVOKE';

export function isConsentAction(action: unknown): action is ConsentAction {
  return action === 'ACCESS_STATUS' || action === 'ACCESS_ACCEPT' || action === 'ACCESS_REVOKE';
}

export function isConsentPage(sender: chrome.runtime.MessageSender, action: ConsentAction): boolean {
  if (sender.id !== chrome.runtime.id || !sender.url) return false;
  // The popup only asks for status. An options page opened as a tab has sender.tab.
  const pages = action === 'ACCESS_STATUS' ? ['popup.html', 'sidepanel.html', 'options.html'] : ['options.html'];
  return pages.some(page => sender.url === chrome.runtime.getURL(page));
}

export async function hasApprovedAccess(): Promise<boolean> {
  try {
    const decision = await chrome.storage.local.get(CONSENT_KEY);
    return decision[CONSENT_KEY] === CONSENT_REVISION && await chrome.permissions.contains(ACCESS);
  } catch {
    return false;
  }
}

export async function accessRequest(type: ConsentAction): Promise<boolean> {
  const reply = await chrome.runtime.sendMessage({ type });
  if (!reply?.ok || typeof reply.enabled !== 'boolean') throw new Error('Access state unavailable');
  return reply.enabled;
}
