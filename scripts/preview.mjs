// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

// Render both panels offline. Never read a browser profile or an exported report.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const observedAt = '2026-01-05T06:30:00Z';
const weeklyReset = '2026-01-09T01:00:00Z';
const mockUsage = {
  schemaVersion: 1, source: 'chatgpt-usage-page', capturedAt: observedAt,
  metrics: [
    { id: 'token-usage', label: 'Week', period: 'weekly', unit: 'tokens', used: '1250000' },
    { id: 'token-usage', label: 'Month', period: 'monthly', unit: 'tokens', used: '6800000' },
    { id: 'weekly-quota', label: 'Week', period: 'weekly', unit: 'percent',
      remaining: '72', used: '28', limit: '100', resetAt: weeklyReset },
    { id: 'deep-research', label: 'Research', period: 'monthly', unit: 'count',
      remaining: '105', limit: '250', resetAt: '2026-02-01T01:00:00Z' },
    { id: 'image-generation', label: 'Images', period: 'other', unit: 'count',
      remaining: '850', limit: '1000', resetAt: '2026-01-06T01:00:00Z' },
  ],
};
const mockGemini = {
  schemaVersion: 1, observedAt,
  geminiUsage: {
    status: 'available', observedAt, sourceUrl: 'https://gemini.google.com/usage',
    periods: [
      { periodId: 'five_hour', windowSeconds: 18000, remainingPercent: 64,
        usedPercent: 36, resetAt: null, resetTimeText: '16:00' },
      { periodId: 'weekly', windowSeconds: 604800, remainingPercent: 38,
        usedPercent: 62, resetAt: null, resetTimeText: 'Jan 9, 9:00 AM' },
    ],
  },
  googleOneAiCredits: {
    status: 'available', observedAt, sourceUrl: 'https://one.google.com/ai/activity',
    balance: 720, personalActivityState: 'empty', familyActivityState: 'empty',
  },
};

// Action icons appear in the illustration. The generated HTML has no JavaScript.
const noop = () => {};
const controls = {
  onSwitchPlatform: noop, onExportJson: noop, onCycleTheme: noop,
  onOpenSidePanel: noop, onOpenOptions: noop, showActions: true,
};
const css = (await readFile('src/styles/glass-theme.css', 'utf8'))
  .replaceAll(':root', '.sample')
  .replaceAll('body.popup-body', '.sample.popup-body');
const server = await createServer({
  configFile: false, server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] }, appType: 'custom',
});
try {
  const { QuotaPanel } = await server.ssrLoadModule('/src/components/QuotaPanel.tsx');
  const { GeminiPanel } = await server.ssrLoadModule('/src/components/GeminiPanel.tsx');
  await mkdir('dist/preview', { recursive: true });
  for (const lang of ['zh-CN', 'en']) {
    const zh = lang === 'zh-CN';
    // The sample quota reset dates are relative to the fixture, not the build date.
    const realNow = Date.now;
    let left;
    try {
      Date.now = () => Date.parse(observedAt);
      left = renderToStaticMarkup(createElement(QuotaPanel, {
        ...controls, lang, theme: 'light', snapshot: mockUsage, skydivePlan: 'pro200',
        readMeta: { state: 'ready', updatedAt: observedAt }, isPreview: false,
      }));
    } finally {
      Date.now = realNow;
    }
    if (!left.includes('Skydive') || !left.includes('72%') || !left.includes('850')) {
      throw new Error('Missing sample quota readings');
    }
    const right = renderToStaticMarkup(createElement(GeminiPanel, {
      ...controls, lang, theme: 'dark', geminiSnapshot: mockGemini,
      variant: 'popup', showFiveHour: true, showWeekly: true, showAiCredits: true,
      showAccount: false, onOpenUrl: noop,
    }));
    if (/@|<img\b|<script\b|\b(?:src|href)=/i.test(left + right)) {
      throw new Error('Preview contains an unexpected identifier, script or resource');
    }
    const html = `<!doctype html>
<html lang="${lang}">
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>AI Usage Extension · ${zh ? '示例数据' : 'Sample data'}</title>
<style>
${css}
html,body{background:#f5f6fb;color:#202442;font-family:system-ui,"Microsoft YaHei",sans-serif}
body{width:880px;padding:28px 42px 30px;margin:0 auto}
figure,figcaption{margin:0}
figure{display:flex;align-items:flex-start;justify-content:space-between}
figcaption{display:flex;justify-content:space-between;align-items:center;margin:0 0 13px}
figcaption strong{font-size:19px;font-weight:650;letter-spacing:-.4px}
figcaption span{font-size:13px;font-weight:500;color:#596580}
.sample.popup-body{border-radius:19px;max-height:none;overflow:hidden;
box-shadow:0 12px 24px -12px #23194b44,0 0 0 1px #56619215;background:var(--panel-bg);
color:var(--ink);pointer-events:none}
.sample.popup-body .glass-panel{padding-bottom:16px}
</style>
<figure>
  <div><figcaption><strong>ChatGPT</strong><span>${zh ? '日间模式 · 示例数据' : 'Light theme · Sample data'}</span></figcaption>
    <div class="sample popup-body" data-theme="light">${left}</div></div>
  <div><figcaption><strong>Gemini</strong><span>${zh ? '夜间模式 · 示例数据' : 'Dark theme · Sample data'}</span></figcaption>
    <div class="sample popup-body" data-theme="dark">${right}</div></div>
</figure>
</html>`;
    await writeFile(`dist/preview/${lang}.html`, html);
    console.log(`dist/preview/${lang}.html`);
  }
} finally {
  await server.close();
}
