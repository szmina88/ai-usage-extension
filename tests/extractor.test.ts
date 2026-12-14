// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import { afterEach, describe, expect, it } from 'vitest';
import { parseResetTime } from '../src/adapter/localeAliases';
import { extractUsageFromDocument } from '../src/adapter/usageExtractor';
import fixtureHtml from '../test-fixtures/chatgpt-usage-sample.html?raw';

const FIXED_NOW = '2026-12-07T08:00:00.000Z';

function createDom(bodyHtml: string): Document {
  const doc = document.implementation.createHTMLDocument('ChatGPT Usage Test');
  doc.body.innerHTML = bodyHtml;
  return doc;
}

afterEach(() => {
  document.documentElement.innerHTML = '<head></head><body></body>';
});

describe('extractUsageFromDocument', () => {
  it('extracts Chinese full usage dialog including simultaneous weekly tokens and weekly quota card', () => {
    const doc = createDom(`
      <div role="dialog" aria-modal="true">
        <h2>用量</h2>
        <article>
          <h3>本周已用 Token</h3>
          <div>1,250,000 Token</div>
        </article>
        <article>
          <h3>本月已用 Token</h3>
          <div>6,800,000 Token</div>
        </article>
        <article>
          <h3>周额度</h3>
          <div>剩余 72%</div>
          <div role="progressbar" aria-valuenow="72" aria-valuemax="100"></div>
          <div>重置时间：3 天后重置</div>
        </article>
        <article>
          <h3>深度研究</h3>
          <div>剩余 180 / 250 次</div>
          <div role="progressbar" aria-valuenow="180" aria-valuemax="250"></div>
          <div>重置时间：<time datetime="2027-01-03T01:56:00Z">2027年1月3日 09:56 北京时间</time></div>
        </article>
        <article>
          <h3>图像生成</h3>
          <div>剩余 640 / 1000 次</div>
          <div role="progressbar" aria-valuenow="640" aria-valuemax="1000"></div>
          <div>重置时间：2026年12月5日 09:56 UTC+8</div>
        </article>
      </div>
    `);

    const result = extractUsageFromDocument(doc, { now: () => FIXED_NOW });
    expect(result.state).toBe('ready');
    expect(result.snapshot).toBeDefined();
    expect(result.snapshot?.capturedAt).toBe(FIXED_NOW);

    const metrics = result.snapshot!.metrics;
    expect(metrics).toHaveLength(5);

    const weeklyTokens = metrics.find((m) => m.id === 'token-usage' && m.period === 'weekly');
    const monthlyTokens = metrics.find((m) => m.id === 'token-usage' && m.period === 'monthly');
    const weeklyQuota = metrics.find((m) => m.id === 'weekly-quota');
    const deepResearch = metrics.find((m) => m.id === 'deep-research');
    const imageGen = metrics.find((m) => m.id === 'image-generation');

    expect(weeklyTokens).toMatchObject({
      id: 'token-usage',
      period: 'weekly',
      unit: 'tokens',
      used: '1250000',
    });
    expect(monthlyTokens).toMatchObject({
      id: 'token-usage',
      period: 'monthly',
      unit: 'tokens',
      used: '6800000',
    });
    expect(weeklyQuota).toMatchObject({
      id: 'weekly-quota',
      period: 'weekly',
      unit: 'percent',
      remaining: '72',
      resetLabel: '3 天后重置',
    });
    expect(weeklyQuota?.resetAt).toBeUndefined();

    expect(deepResearch).toMatchObject({
      id: 'deep-research',
      unit: 'count',
      remaining: '180',
      limit: '250',
      resetAt: '2027-01-03T01:56:00.000Z',
    });
    expect(imageGen).toMatchObject({
      id: 'image-generation',
      unit: 'count',
      remaining: '640',
      limit: '1000',
      resetAt: '2026-12-05T01:56:00.000Z',
    });
  });

  it('extracts English full usage dialog accurately', () => {
    const doc = createDom(`
      <div role="dialog">
        <h2>Usage</h2>
        <section>
          <h3>Weekly tokens used</h3>
          <p>100,000,000 tokens</p>
        </section>
        <section>
          <h3>Monthly tokens used</h3>
          <p>900719925474099312345 tokens</p>
        </section>
        <section>
          <h3>Weekly limit</h3>
          <p>45% remaining</p>
          <p>Resets in 4 days</p>
        </section>
        <section>
          <h3>Deep research</h3>
          <p>100 of 250 remaining</p>
          <p>Resets at <time datetime="2027-01-03T01:56:00Z">Jan 3, 2027 01:56 UTC</time></p>
        </section>
        <section>
          <h3>Image generation</h3>
          <p>0 / 1000 remaining</p>
          <p>Resets Dec 5, 2026 09:56 UTC+8</p>
        </section>
      </div>
    `);

    const result = extractUsageFromDocument(doc, { now: () => FIXED_NOW });
    expect(result.state).toBe('ready');
    const metrics = result.snapshot!.metrics;

    expect(metrics.find((m) => m.id === 'token-usage' && m.period === 'weekly')?.used).toBe(
      '100000000',
    );
    expect(metrics.find((m) => m.id === 'token-usage' && m.period === 'monthly')?.used).toBe(
      '900719925474099312345',
    );
    expect(metrics.find((m) => m.id === 'weekly-quota')).toMatchObject({
      unit: 'percent',
      remaining: '45',
      resetLabel: 'Resets in 4 days',
    });
    expect(metrics.find((m) => m.id === 'deep-research')).toMatchObject({
      unit: 'count',
      remaining: '100',
      limit: '250',
      resetAt: '2027-01-03T01:56:00.000Z',
    });
    expect(metrics.find((m) => m.id === 'image-generation')).toMatchObject({
      unit: 'count',
      remaining: '0',
      limit: '1000',
      resetAt: '2026-12-05T01:56:00.000Z',
    });
  });

  it('strictly isolates adjacent metric blocks so reset times and values never cross-link', () => {
    const doc = createDom(`
      <main>
        <h2>用量</h2>
        <div class="cards">
          <div class="card">
            <h3>周额度</h3>
            <span>剩余 85%</span>
            <span>重置时间：2027-01-03T01:56:00Z</span>
          </div>
          <div class="card">
            <h3>深度研究</h3>
            <span>剩余 10 / 50 次</span>
            <span>重置时间：5 天后重置</span>
          </div>
          <div class="card">
            <h3>图像生成</h3>
            <span>剩余 20 次</span>
          </div>
        </div>
      </main>
    `);

    const result = extractUsageFromDocument(doc, { now: () => FIXED_NOW });
    expect(result.state).toBe('ready');
    const metrics = result.snapshot!.metrics;

    const weekly = metrics.find((m) => m.id === 'weekly-quota');
    const research = metrics.find((m) => m.id === 'deep-research');
    const imageGen = metrics.find((m) => m.id === 'image-generation');

    expect(weekly?.remaining).toBe('85');
    expect(weekly?.resetAt).toBe('2027-01-03T01:56:00.000Z');

    expect(research?.remaining).toBe('10');
    expect(research?.limit).toBe('50');
    expect(research?.resetAt).toBeUndefined();
    expect(research?.resetLabel).toBe('5 天后重置');

    expect(imageGen?.remaining).toBe('20');
    expect(imageGen?.resetAt).toBeUndefined();
    expect(imageGen?.resetLabel).toBeUndefined();
  });

  it('preserves percent-only without fabricating used or limit', () => {
    const doc = createDom(`
      <section role="dialog">
        <h2>用量</h2>
        <article>
          <h3>周额度</h3>
          <div>剩余 72%</div>
        </article>
      </section>
    `);

    const result = extractUsageFromDocument(doc, { now: () => FIXED_NOW });
    expect(result.state).toBe('ready');
    const metric = result.snapshot!.metrics[0]!;
    expect(metric).toMatchObject({
      id: 'weekly-quota',
      unit: 'percent',
      remaining: '72',
    });
    expect(metric.used).toBeUndefined();
    expect(metric.limit).toBeUndefined();
  });

  it('preserves count-only without limit', () => {
    const doc = createDom(`
      <section role="dialog">
        <h2>用量</h2>
        <article>
          <h3>深度研究</h3>
          <div>剩余 42 次</div>
        </article>
      </section>
    `);

    const result = extractUsageFromDocument(doc, { now: () => FIXED_NOW });
    expect(result.state).toBe('ready');
    const metric = result.snapshot!.metrics[0]!;
    expect(metric).toMatchObject({
      id: 'deep-research',
      unit: 'count',
      remaining: '42',
    });
    expect(metric.limit).toBeUndefined();
  });

  it('preserves credits unit when credits are explicitly displayed', () => {
    const doc = createDom(`
      <section role="dialog">
        <h2>Usage</h2>
        <article>
          <h3>Deep research</h3>
          <div>150 credits remaining</div>
        </article>
      </section>
    `);

    const result = extractUsageFromDocument(doc, { now: () => FIXED_NOW });
    expect(result.state).toBe('ready');
    expect(result.snapshot!.metrics[0]).toMatchObject({
      id: 'deep-research',
      unit: 'credits',
      remaining: '150',
    });
  });

  it('captures real zeros (0%, 0 次剩余, 0 Token) as exact string "0"', () => {
    const doc = createDom(`
      <section role="dialog">
        <h2>用量</h2>
        <article>
          <h3>本周已用 Token</h3>
          <div>0 Token</div>
        </article>
        <article>
          <h3>周额度</h3>
          <div>剩余 0%</div>
        </article>
        <article>
          <h3>深度研究</h3>
          <div>0 次剩余</div>
        </article>
      </section>
    `);

    const result = extractUsageFromDocument(doc, { now: () => FIXED_NOW });
    expect(result.state).toBe('ready');
    const metrics = result.snapshot!.metrics;

    expect(metrics.find((m) => m.id === 'token-usage')?.used).toBe('0');
    expect(metrics.find((m) => m.id === 'weekly-quota')?.remaining).toBe('0');
    expect(metrics.find((m) => m.id === 'deep-research')?.remaining).toBe('0');
  });

  it('captures huge integer tokens beyond MAX_SAFE_INTEGER as exact decimal string', () => {
    const doc = createDom(`
      <section role="dialog">
        <h2>Usage</h2>
        <article>
          <h3>Monthly tokens used</h3>
          <div>900719925474099312345 Token</div>
        </article>
      </section>
    `);

    const result = extractUsageFromDocument(doc, { now: () => FIXED_NOW });
    expect(result.state).toBe('ready');
    expect(result.snapshot!.metrics[0]).toMatchObject({
      id: 'token-usage',
      period: 'monthly',
      unit: 'tokens',
      used: '900719925474099312345',
    });
  });

  it('skips numeric inference when unit is ambiguous or missing', () => {
    const doc = createDom(`
      <section role="dialog">
        <h2>用量</h2>
        <article>
          <h3>本周已用</h3>
          <div>1,250,000</div>
        </article>
        <article>
          <h3>周额度</h3>
          <div>120</div>
        </article>
      </section>
    `);

    const result = extractUsageFromDocument(doc, { now: () => FIXED_NOW });
    expect(result.state).toBe('unrecognized');
    expect(result.snapshot).toBeUndefined();
  });

  it('returns reading state without snapshot when usage container shows loading skeleton', () => {
    const doc = createDom(`
      <section role="dialog">
        <h2>用量</h2>
        <div aria-busy="true">
          <div class="skeleton"></div>
        </div>
      </section>
    `);

    const result = extractUsageFromDocument(doc, { now: () => FIXED_NOW });
    expect(result.state).toBe('reading');
    expect(result.snapshot).toBeUndefined();
  });

  it('returns waiting-for-usage when usage dialog is hidden or closed', () => {
    const doc = createDom(`
      <nav aria-label="Chat history"><div>Chat 1</div></nav>
      <button data-testid="profile-button">user@example.com</button>
      <section role="dialog" hidden style="display: none;">
        <h2>用量</h2>
        <article>
          <h3>周额度</h3>
          <div>剩余 72%</div>
        </article>
      </section>
    `);

    const result = extractUsageFromDocument(doc, { now: () => FIXED_NOW });
    expect(result.state).toBe('waiting-for-usage');
    expect(result.snapshot).toBeUndefined();
  });

  it('detects explicit signed-out screen without false-positiving on normal authenticated workspace', () => {
    const signedOutDoc = createDom(`
      <div role="dialog">
        <h2>请登录 ChatGPT</h2>
        <button data-testid="login-button">登录</button>
      </div>
    `);
    const signedOutRes = extractUsageFromDocument(signedOutDoc, { now: () => FIXED_NOW });
    expect(signedOutRes.state).toBe('signed-out');
    expect(signedOutRes.snapshot).toBeUndefined();

    const authedDoc = createDom(`
      <nav aria-label="Chat history"><div>Recent chat</div></nav>
      <button data-testid="profile-button">user@example.com</button>
      <main>
        <p>Welcome! Ask anything.</p>
      </main>
    `);
    const authedRes = extractUsageFromDocument(authedDoc, { now: () => FIXED_NOW });
    expect(authedRes.state).toBe('waiting-for-usage');
  });

  it('returns unrecognized when usage container exists but has no recognizable quota fields', () => {
    const doc = createDom(`
      <section role="dialog">
        <h2>Usage</h2>
        <article>
          <h3>Experimental feature status</h3>
          <p>Enabled for your workspace</p>
        </article>
      </section>
    `);

    const result = extractUsageFromDocument(doc, { now: () => FIXED_NOW });
    expect(result.state).toBe('unrecognized');
    expect(result.snapshot).toBeUndefined();
  });
});

describe('parseResetTime', () => {
  it('populates resetAt only when absolute date, time, and explicit timezone are all present', () => {
    expect(parseResetTime('2027-01-03T01:56:00Z')).toEqual({
      resetAt: '2027-01-03T01:56:00.000Z',
      resetLabel: '2027-01-03T01:56:00Z',
    });

    expect(parseResetTime('2027年1月3日 09:56 北京时间')).toEqual({
      resetAt: '2027-01-03T01:56:00.000Z',
      resetLabel: '2027年1月3日 09:56 北京时间',
    });

    expect(parseResetTime('Jan 3, 2027 09:56 UTC+8')).toEqual({
      resetAt: '2027-01-03T01:56:00.000Z',
      resetLabel: 'Jan 3, 2027 09:56 UTC+8',
    });

    expect(parseResetTime('Jan 3, 2027 01:56 UTC', '2027-01-03T01:56:00Z')).toEqual({
      resetAt: '2027-01-03T01:56:00.000Z',
      resetLabel: 'Jan 3, 2027 01:56 UTC',
    });
  });

  it('returns ONLY resetLabel for relative text, missing year, or missing/ambiguous timezone', () => {
    const relative = parseResetTime('3 天后重置');
    expect(relative).toEqual({ resetLabel: '3 天后重置' });
    expect(relative.resetAt).toBeUndefined();

    const noYear = parseResetTime('5月12日 08:00 北京时间');
    expect(noYear).toEqual({ resetLabel: '5月12日 08:00 北京时间' });
    expect(noYear.resetAt).toBeUndefined();

    const noTimezone = parseResetTime('2027年1月3日 09:56');
    expect(noTimezone).toEqual({ resetLabel: '2027年1月3日 09:56' });
    expect(noTimezone.resetAt).toBeUndefined();

    const ambiguousCst = parseResetTime('Jan 3, 2027 09:56 CST');
    expect(ambiguousCst).toEqual({ resetLabel: 'Jan 3, 2027 09:56 CST' });
    expect(ambiguousCst.resetAt).toBeUndefined();
  });
});

describe('test-fixtures/chatgpt-usage-sample.html interactive scenarios', () => {
  it('extracts expected states and metrics across all 7 fixture scenarios', () => {
    const parsed = new DOMParser().parseFromString(fixtureHtml, 'text/html');
    document.head.innerHTML = parsed.head.innerHTML;
    document.body.innerHTML = parsed.body.innerHTML;

    const inlineScript = parsed.querySelector('script')?.textContent;
    expect(inlineScript).toBeTruthy();
    new Function(inlineScript!)();

    const clickScenario = (name: string) => {
      const btn = document.querySelector<HTMLButtonElement>(`[data-scenario="${name}"]`);
      expect(btn).not.toBeNull();
      btn!.click();
      return extractUsageFromDocument(document, { now: () => FIXED_NOW });
    };

    const zhFull = clickScenario('zh-full');
    expect(zhFull.state).toBe('ready');
    expect(zhFull.snapshot?.metrics).toHaveLength(5);
    expect(zhFull.snapshot?.metrics.find((m) => m.id === 'weekly-quota')?.remaining).toBe('72');
    expect(zhFull.snapshot?.metrics.find((m) => m.id === 'token-usage' && m.period === 'weekly')?.used).toBe(
      '1250000',
    );
    expect(zhFull.snapshot?.metrics.find((m) => m.id === 'token-usage' && m.period === 'monthly')?.used).toBe(
      '6800000',
    );

    const enFull = clickScenario('en-full');
    expect(enFull.state).toBe('ready');
    expect(enFull.snapshot?.metrics).toHaveLength(5);
    expect(enFull.snapshot?.metrics.find((m) => m.id === 'weekly-quota')?.remaining).toBe('45');
    expect(enFull.snapshot?.metrics.find((m) => m.id === 'deep-research')).toMatchObject({
      remaining: '100',
      limit: '250',
    });
    expect(enFull.snapshot?.metrics.find((m) => m.id === 'image-generation')).toMatchObject({
      remaining: '0',
      limit: '1000',
    });
    expect(enFull.snapshot?.metrics.find((m) => m.id === 'token-usage' && m.period === 'monthly')?.used).toBe(
      '900719925474099312345',
    );

    const partial = clickScenario('partial');
    expect(partial.state).toBe('ready');
    expect(partial.snapshot?.metrics).toHaveLength(2);
    expect(partial.snapshot?.metrics.find((m) => m.id === 'deep-research')?.limit).toBeUndefined();

    expect(clickScenario('loading').state).toBe('reading');
    expect(clickScenario('closed').state).toBe('waiting-for-usage');
    expect(clickScenario('signed-out').state).toBe('signed-out');
    expect(clickScenario('unrecognized').state).toBe('unrecognized');
  });
});
