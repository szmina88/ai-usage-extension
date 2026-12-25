// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import { isElementVisible } from './usageExtractor';
import { parseTier, type AutoTier } from '../shared/skydive';

const heading = /^(?:当前套餐|当前方案|目前方案|目前的方案|當前方案|目前的訂閱方案|Current plan|Your current plan|現在のプラン|現在の契約プラン|현재 요금제|현재 플랜)$/i;

export function isOverview(url: URL): boolean {
  return url.origin === 'https://chatgpt.com' && (
    (url.pathname.replace(/\/$/, '') === '/settings/usage' &&
      (url.searchParams.get('tab') ?? 'overview') === 'overview') ||
    (url.pathname === '/' && /^#settings\/usage\/?$/i.test(url.hash))
  );
}

// undefined means loading, missing or ambiguous. null means an explicit unsupported plan.
export function readOverviewMatch(doc: Document) {
  if (!isOverview(new URL(doc.URL))) return;
  const matches: { tier: AutoTier | null; node: Element }[] = [];
  for (const section of doc.querySelectorAll('section')) {
    if (!isElementVisible(section) || section.closest('article')) continue;
    const nodes = Array.from(section.querySelectorAll('h1,h2,h3,h4,h5,h6,div,p,span,strong,b'))
      .filter(el => el.childElementCount === 0 && el.closest('section') === section &&
        !el.closest('a,button,[role="button"],[role="option"],select'));
    if (!nodes.some(el => heading.test(el.textContent?.trim() ?? '') && isElementVisible(el))) continue;
    for (const el of nodes) {
      const text = el.textContent?.normalize('NFKC').trim() ?? '';
      if (!/^ChatGPT\s+/i.test(text)) continue;
      const tier = parseTier(text);
      if ((tier || /^ChatGPT\s+(?:Free|Plus|Go|Business|Enterprise|Edu)$/i.test(text)) &&
          isElementVisible(el)) matches.push({ tier, node: el });
    }
  }
  return matches.length === 1 ? matches[0] : undefined;
}

export function readOverviewPlan(doc: Document) {
  return readOverviewMatch(doc)?.tier;
}
