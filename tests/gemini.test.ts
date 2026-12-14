// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest';
import {
  computeGoogleAccountHash,
  extractGeminiAccountProfileFromDocument,
  extractGeminiUsageFromDocument,
  extractGoogleOneCreditsFromDocument,
} from '../src/adapter/geminiExtractor';
import {
  parseGeminiExecuteQueryResponse,
  parseGeminiUsageFromHtml,
  parseGoogleOneCreditsFromHtml,
  parseGoogleOneDrWK4Response,
} from '../src/adapter/geminiHtmlParser';
import {
  isAuthorizedGeminiSender,
  SnapshotManager,
  type SnapshotStorageAdapter,
} from '../src/background/snapshotManager';
import { buildGeminiExportPayload, buildUsageExportPayload } from '../src/shared/exportData';
import { formatGeminiPlanName, type GeminiSnapshotV1 } from '../src/shared/geminiTypes';
import {
  DEFAULT_SETTINGS,
  type ActivePlatform,
  type UsageChannelSnapshotsV1,
  type UsageReadMetaV1,
  type UsageSettingsV1,
  type UsageSnapshotV1,
} from '../src/shared/types';
import type { UsageTelemetryV1 } from '../src/shared/telemetryTypes';

function createDoc(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

function createFullMemoryAdapter(initialSettings?: Partial<UsageSettingsV1>): SnapshotStorageAdapter & {
  state: {
    snapshot: UsageSnapshotV1 | null;
    readMeta: UsageReadMetaV1 | null;
    channels: UsageChannelSnapshotsV1;
    telemetry: UsageTelemetryV1 | null;
    gemini: GeminiSnapshotV1 | null;
    settings: UsageSettingsV1;
    activePlatform: ActivePlatform;
  };
} {
  const state = {
    snapshot: null as UsageSnapshotV1 | null,
    readMeta: null as UsageReadMetaV1 | null,
    channels: {} as UsageChannelSnapshotsV1,
    telemetry: null as UsageTelemetryV1 | null,
    gemini: null as GeminiSnapshotV1 | null,
    settings: { ...DEFAULT_SETTINGS, ...initialSettings },
    activePlatform: 'chatgpt' as ActivePlatform,
  };

  return {
    state,
    getSnapshot: async () => state.snapshot,
    setSnapshot: async (s) => {
      state.snapshot = s;
    },
    getReadMeta: async () => state.readMeta,
    setReadMeta: async (m) => {
      state.readMeta = m;
    },
    getChannels: async () => state.channels,
    setChannels: async (c) => {
      state.channels = c ?? {};
    },
    getTelemetry: async () => state.telemetry,
    setTelemetry: async (t) => {
      state.telemetry = t;
    },
    getGeminiSnapshot: async () => state.gemini,
    setGeminiSnapshot: async (g) => {
      state.gemini = g;
    },
    clearGeminiData: async () => {
      state.gemini = null;
    },
    getSettings: async () => state.settings,
    setActivePlatform: async (p) => {
      state.activePlatform = p;
    },
    clearLocalQuotaData: async () => {
      state.snapshot = null;
      state.channels = {};
      state.telemetry = null;
      state.gemini = null;
      state.readMeta = { state: 'waiting-for-usage', updatedAt: new Date().toISOString() };
    },
  };
}

describe('Gemini Usage & Google One AI Credits DOM Extractors (Manual Regression)', () => {
  it('extracts Dec 7 Chinese Gemini Usage sample: PRO, 刚刚更新, 5h 0%->100% (7:55), weekly 11%->89% (12月9日2:55)', () => {
    const doc = createDoc(`
      <html>
        <body>
          <header>
            <span class="plan-chip">PRO</span>
            <button aria-label="Google 账号：李白 (user@example.com)">L</button>
          </header>
          <main>
            <h1>用量限额</h1>
            <p>刚刚更新</p>
            <section aria-label="用量周期">
              <h2>用量周期</h2>
              <article>
                <h3>当前用量</h3>
                <p>统计 5 小时内的用量</p>
                <div>已使用 0%</div>
                <div>重置时间 7:55</div>
              </article>
              <article>
                <h3>每周限额</h3>
                <div>已使用 11%</div>
                <div>重置时间 12月9日2:55</div>
              </article>
            </section>
          </main>
        </body>
      </html>
    `);

    const result = extractGeminiUsageFromDocument(doc, {
      sourceUrl: 'https://gemini.google.com/usage',
      now: () => '2026-12-07T08:45:00.000Z',
    });

    expect(result.status).toBe('available');
    expect(result.planBadge).toBe('PRO');
    expect(formatGeminiPlanName(result.planBadge)).toBe('Google AI Pro');
    expect(result.freshnessText).toBe('刚刚更新');
    expect(result.accountHash).toBeDefined();
    expect(result.periods).toHaveLength(2);

    const fiveHour = result.periods.find((p) => p.periodId === 'five_hour');
    expect(fiveHour).toEqual({
      periodId: 'five_hour',
      windowSeconds: 18000,
      usedPercent: 0,
      remainingPercent: 100,
      resetTimeText: '7:55',
      resetAt: null,
    });

    const weekly = result.periods.find((p) => p.periodId === 'weekly');
    expect(weekly).toEqual({
      periodId: 'weekly',
      windowSeconds: 604800,
      usedPercent: 11,
      remainingPercent: 89,
      resetTimeText: '12月9日2:55',
      resetAt: null,
    });
  });

  it('extracts Dec 7 Chinese Google One AI Credits sample: real 0 balance and empty personal/family activities', () => {
    const doc = createDoc(`
      <html>
        <body>
          <header>
            <button aria-label="Google 账号：李白 (user@example.com)">L</button>
          </header>
          <main>
            <h1>AI 点数活动记录</h1>
            <section>
              <div>AI 点数余额</div>
              <strong>0</strong>
            </section>
            <section>
              <h2>您的近期活动</h2>
              <p>近期无活动</p>
            </section>
            <section>
              <h2>家人群组成员的近期活动</h2>
              <p>近期无活动</p>
            </section>
          </main>
        </body>
      </html>
    `);

    const result = extractGoogleOneCreditsFromDocument(doc, {
      sourceUrl: 'https://one.google.com/ai/activity',
      now: () => '2026-12-07T08:45:00.000Z',
    });

    expect(result.status).toBe('available');
    expect(result.balance).toBe(0);
    expect(result.personalActivityState).toBe('empty');
    expect(result.familyActivityState).toBe('empty');
    expect(result.accountHash).toBeDefined();
  });

  it('preserves non-empty Google One activity rows with +/- signs and distinguishes missing vs empty', () => {
    const doc = createDoc(`
      <html>
        <body>
          <main>
            <h1>AI 点数活动记录</h1>
            <div>AI 点数余额 1,250</div>
            <section>
              <h2>您的近期活动</h2>
              <ul>
                <li><span>12月6日</span><span>Veo 视频生成</span><span>-20</span></li>
                <li><span>12月1日</span><span>每月额度发放</span><span>+1000</span></li>
              </ul>
            </section>
          </main>
        </body>
      </html>
    `);

    const result = extractGoogleOneCreditsFromDocument(doc, {
      sourceUrl: 'https://one.google.com/ai/activity',
      now: () => '2026-12-07T08:45:00.000Z',
    });

    expect(result.status).toBe('available');
    expect(result.balance).toBe(1250);
    expect(result.personalActivityState).toBe('has-activity');
    expect(result.personalActivities?.some((a) => a.deltaText === '-20')).toBe(true);
    expect(result.familyActivityState).toBe('missing');
  });

  it('extracts Gemini avatar, nickname, email, and Pro plan from sidebar/popover DOM and parses SSR HTML', () => {
    const doc = createDoc(`
      <html>
        <body>
          <aside>
            <button>
              <img src="https://lh3.googleusercontent.com/a/avatar-sample" alt="头像" />
              <div>
                <span>李白</span>
                <span>Pro</span>
              </div>
            </button>
          </aside>
        </body>
      </html>
    `);

    const profile = extractGeminiAccountProfileFromDocument(doc, {
      extraEmail: 'tester@example.com',
      now: () => '2026-12-07T09:30:00.000Z',
    });
    expect(profile?.nickname).toBe('李白');
    expect(profile?.planBadge).toBe('PRO');
    expect(profile?.email).toBe('tester@example.com');
    expect(profile?.avatarUrl).toBe('https://lh3.googleusercontent.com/a/avatar-sample');

    const usageHtml = `
      <html><head><script>window.WIZ_global_data={"oPEP7c":"tester@example.com"};</script></head>
      <body>
        <span>PRO</span><h1>用量限额</h1><p>刚刚更新</p>
        <div>当前用量</div><div>已使用 0%</div><div>重置时间 7:55</div>
        <div>每周限额</div><div>已使用 11%</div><div>重置时间 12月9日2:55</div>
      </body></html>
    `;
    const parsedUsage = parseGeminiUsageFromHtml(usageHtml);
    expect(parsedUsage.status).toBe('available');
    expect(parsedUsage.periods).toHaveLength(2);
    expect(parsedUsage.periods[0]?.remainingPercent).toBe(100);
    expect(parsedUsage.periods[1]?.remainingPercent).toBe(89);

    const creditsHtml = `
      <html><head><script>window.WIZ_global_data={"oPEP7c":"tester@example.com"};</script></head>
      <body>
        <h1>AI 点数活动记录</h1>
        <div>AI 点数余额</div><div>0</div>
        <h2>您的近期活动</h2><p>近期无活动</p>
        <h2>家人群组成员的近期活动</h2><p>近期无活动</p>
      </body></html>
    `;
    const parsedCredits = parseGoogleOneCreditsFromHtml(creditsHtml);
    expect(parsedCredits.status).toBe('available');
    expect(parsedCredits.balance).toBe(0);
    expect(parsedCredits.personalActivityState).toBe('empty');
    expect(parsedCredits.familyActivityState).toBe('empty');
  });

  it('matches live-verified gemini.google.com/usage island DOM, one.google.com/ai/activity DOM, DrWK4 RPC, executeQuery GraphQL & unified accountHash', () => {
    // 1. Live gemini.google.com/usage island DOM (`data-usage-island-root` + `data-testid`)
    const liveUsageDoc = createDoc(`
      <html>
        <body>
          <sidenav-mavatar-footer>
            <a class="mavatar-footer-left">
              <img class="mavatar-image" src="https://lh3.googleusercontent.com/a/live-avatar" />
              <span class="mavatar-user-name">LiveUser</span>
              <span class="mavatar-tier-label">Pro</span>
            </a>
          </sidenav-mavatar-footer>
          <a class="gb_C" aria-label="Google 账号： LiveUser (demo.user@example.com), Google One 会员">
            <img class="gb_4 gbii" src="https://lh3.googleusercontent.com/a/live-avatar" />
          </a>
          <div data-usage-island-root="true">
            <h1>用量限额</h1><span><span>PRO</span></span>
            <p data-testid="usage-updated">1 分钟前更新</p>
            <ul aria-label="用量周期">
              <li data-testid="current-usage">
                <strong>当前用量</strong>
                <strong>已使用 15%</strong>
                <span style="--x-width: 15%"></span>
                <span>重置时间：7:25</span>
              </li>
              <li data-testid="weekly-usage">
                <strong>每周限额</strong>
                <span>重置时间：12月11日3:25</span>
                <strong>已使用 4%</strong>
                <span style="--x-width: 4%"></span>
              </li>
            </ul>
          </div>
        </body>
      </html>
    `);

    const liveUsage = extractGeminiUsageFromDocument(liveUsageDoc, {
      sourceUrl: 'https://gemini.google.com/usage',
      now: () => '2026-12-07T10:00:00.000Z',
    });
    expect(liveUsage.status).toBe('available');
    expect(liveUsage.planBadge).toBe('PRO');
    expect(liveUsage.freshnessText).toBe('1 分钟前更新');
    expect(liveUsage.periods).toHaveLength(2);
    expect(liveUsage.periods[0]).toMatchObject({
      periodId: 'five_hour',
      usedPercent: 15,
      remainingPercent: 85,
      resetTimeText: '7:25',
    });
    expect(liveUsage.periods[1]).toMatchObject({
      periodId: 'weekly',
      usedPercent: 4,
      remainingPercent: 96,
      resetTimeText: '12月11日3:25',
    });

    const liveProfile = extractGeminiAccountProfileFromDocument(liveUsageDoc, {
      now: () => '2026-12-07T10:00:00.000Z',
    });
    expect(liveProfile).toMatchObject({
      nickname: 'LiveUser',
      email: 'demo.user@example.com',
      planBadge: 'PRO',
      avatarUrl: 'https://lh3.googleusercontent.com/a/live-avatar',
    });

    // 2. Live one.google.com/ai/activity DOM (`.Q8IWmd` "AI 点数" + `.QhKEod .lQRnGc` "0", `.zlN9ue`, `.Rvv0Je`)
    const liveCreditsDoc = createDoc(`
      <html>
        <body>
          <a class="gb_C" aria-label="Google 账号： LiveUser (demo.user@example.com), Google One 会员"></a>
          <main>
            <h1 class="ThHcte">AI 点数活动记录</h1>
            <div class="xeDjX">
              <div class="IvR3n">
                <div class="XKWnzd">
                  <div class="Q8IWmd">AI 点数</div>
                  <div class="QhKEod"><div class="lQRnGc">0</div></div>
                </div>
              </div>
            </div>
            <div class="zlN9ue">
              <div class="wGu9ve">您的近期活动</div>
              <div class="C7jOPc">近期无活动</div>
            </div>
            <div class="Rvv0Je">
              <div class="vlv5Cc">家人群组成员的近期活动</div>
              <div class="gok72b"><div class="BeocI"><div class="C7jOPc">近期无活动</div></div></div>
            </div>
          </main>
        </body>
      </html>
    `);

    const liveCredits = extractGoogleOneCreditsFromDocument(liveCreditsDoc, {
      sourceUrl: 'https://one.google.com/ai/activity?g1_landing_page=0&otzr=1',
      now: () => '2026-12-07T10:00:00.000Z',
    });
    expect(liveCredits.status).toBe('available');
    expect(liveCredits.balance).toBe(0);
    expect(liveCredits.sourceUrl).toBe('https://one.google.com/ai/activity');
    expect(liveCredits.personalActivityState).toBe('empty');
    expect(liveCredits.familyActivityState).toBe('empty');

    // 3. Account hash MUST be strictly identical between DOM extractor & SSR HTML parser (prevents false 账号不一致)
    const ssrCreditsHtml = `
      <html><head><script>window.WIZ_global_data={"oPEP7c":"demo.user@example.com"};</script></head>
      <body>
        <h1 class="ThHcte">AI 点数活动记录</h1>
        <div class="Q8IWmd">AI 点数</div><div class="QhKEod"><div class="lQRnGc">0</div></div>
        <div class="wGu9ve">您的近期活动</div><div class="C7jOPc">近期无活动</div>
        <div class="vlv5Cc">家人群组成员的近期活动</div><div class="C7jOPc">近期无活动</div>
      </body></html>
    `;
    const parsedSsrCredits = parseGoogleOneCreditsFromHtml(ssrCreditsHtml, {
      now: () => '2026-12-07T10:00:00.000Z',
    });
    expect(parsedSsrCredits.status).toBe('available');
    expect(parsedSsrCredits.balance).toBe(0);
    expect(parsedSsrCredits.accountHash).toBe(computeGoogleAccountHash('demo.user@example.com'));
    expect(parsedSsrCredits.accountHash).toBe(liveUsage.accountHash);
    expect(parsedSsrCredits.accountHash).toBe(liveCredits.accountHash);
    expect(parsedSsrCredits.accountHash).toBe(liveProfile?.accountHash);

    // 4. Live Google One DrWK4 batchexecute RPC response (`null` balance => 0, empty arrays => 'empty')
    const drwk4Raw = `)]}'\n\n92\n[["wrb.fr","DrWK4","[[[null,[],[]]],null,null,true,null,null,null,null,1,6]",null,null,null,"1"]]\n`;
    const parsedDrwk4 = parseGoogleOneDrWK4Response(drwk4Raw, {
      accountHash: liveProfile?.accountHash,
      now: () => '2026-12-07T10:00:00.000Z',
    });
    expect(parsedDrwk4).toMatchObject({
      status: 'available',
      balance: 0,
      personalActivityState: 'empty',
      familyActivityState: 'empty',
      accountHash: liveProfile?.accountHash,
    });

    // 5. Live Gemini executeQuery GraphQL XSSI-prefixed JSON response
    const executeQueryRaw = `)]}'\n${JSON.stringify({
      data: {
        viewer: {
          planTier: 'GOOGLE_AI_PRO',
          usageLimits: {
            freshnessText: '刚刚更新',
            currentUsage: {
              windowSeconds: 18000,
              usedPercent: 12,
              resetTimeText: '14:30',
            },
            weeklyUsage: {
              windowSeconds: 604800,
              usedPercent: 25,
              resetTimeText: '12月11日3:25',
            },
          },
        },
      },
    })}`;
    const parsedGraphql = parseGeminiExecuteQueryResponse(executeQueryRaw, {
      accountHash: liveProfile?.accountHash,
      now: () => '2026-12-07T10:00:00.000Z',
    });
    expect(parsedGraphql).not.toBeNull();
    expect(parsedGraphql?.status).toBe('available');
    expect(parsedGraphql?.planBadge).toBe('PRO');
    expect(parsedGraphql?.periods).toHaveLength(2);
    expect(parsedGraphql?.periods.find((p) => p.periodId === 'five_hour')).toMatchObject({
      usedPercent: 12,
      remainingPercent: 88,
      resetTimeText: '14:30',
    });
    expect(parsedGraphql?.periods.find((p) => p.periodId === 'weekly')).toMatchObject({
      usedPercent: 25,
      remainingPercent: 75,
      resetTimeText: '12月11日3:25',
    });
  });
});

describe('SnapshotManager Gemini routing, account mismatch, platform auto-switch & per-platform export', () => {
  const GEMINI_SENDER = {
    tab: { id: 10 } as chrome.tabs.Tab,
    url: 'https://gemini.google.com/usage',
    origin: 'https://gemini.google.com',
  };
  const ONE_SENDER = {
    tab: { id: 11 } as chrome.tabs.Tab,
    url: 'https://one.google.com/ai/activity',
    origin: 'https://one.google.com',
  };
  const CHATGPT_SENDER = {
    tab: { id: 12 } as chrome.tabs.Tab,
    url: 'https://chatgpt.com/',
    origin: 'https://chatgpt.com',
  };
  const EXT_SENDER = {
    id: 'ext-id',
    url: 'chrome-extension://ext-id/options.html',
  };

  it('validates Gemini/Google One origins strictly and detects cross-account mismatch', async () => {
    expect(isAuthorizedGeminiSender(GEMINI_SENDER)).toBe(true);
    expect(isAuthorizedGeminiSender(ONE_SENDER)).toBe(true);
    expect(isAuthorizedGeminiSender(CHATGPT_SENDER)).toBe(false);

    const adapter = createFullMemoryAdapter();
    const manager = new SnapshotManager({ storage: adapter, runtimeId: 'ext-id' });

    // Reject cross-host spoofing (google-one-credits sent from gemini.google.com)
    const spoofRes = await manager.handleMessage(
      {
        type: 'GEMINI_TELEMETRY_PUSH',
        payload: {
          source: 'google-one-credits',
          data: {
            sourceUrl: 'https://one.google.com/ai/activity',
            status: 'available',
            observedAt: '2026-12-07T08:45:00.000Z',
            balance: 0,
            personalActivityState: 'empty',
            familyActivityState: 'empty',
          },
        },
      },
      GEMINI_SENDER,
    );
    expect(spoofRes.ok).toBe(false);

    // Push valid Gemini usage (account A)
    const r1 = await manager.handleMessage(
      {
        type: 'GEMINI_TELEMETRY_PUSH',
        payload: {
          source: 'gemini-usage',
          data: {
            sourceUrl: 'https://gemini.google.com/usage',
            status: 'available',
            observedAt: '2026-12-07T08:45:00.000Z',
            planBadge: 'PRO',
            freshnessText: '刚刚更新',
            accountHash: 'hash-account-A',
            periods: [
              {
                periodId: 'five_hour',
                windowSeconds: 18000,
                usedPercent: 0,
                remainingPercent: 100,
                resetTimeText: '7:55',
                resetAt: null,
              },
            ],
          },
        },
      },
      GEMINI_SENDER,
    );
    expect(r1.ok).toBe(true);
    expect(adapter.state.gemini?.accountMismatchWarning).toBe(false);

    // Push Google One credits from a DIFFERENT Google account (account B) -> flags mismatch
    const r2 = await manager.handleMessage(
      {
        type: 'GEMINI_TELEMETRY_PUSH',
        payload: {
          source: 'google-one-credits',
          data: {
            sourceUrl: 'https://one.google.com/ai/activity',
            status: 'available',
            observedAt: '2026-12-07T08:46:00.000Z',
            balance: 0,
            personalActivityState: 'empty',
            familyActivityState: 'empty',
            accountHash: 'hash-account-B',
          },
        },
      },
      ONE_SENDER,
    );
    expect(r2.ok).toBe(true);
    expect(adapter.state.gemini?.accountMismatchWarning).toBe(true);

    // Transient loading update must NOT wipe previously cached periods
    await manager.handleMessage(
      {
        type: 'GEMINI_TELEMETRY_PUSH',
        payload: {
          source: 'gemini-usage',
          data: {
            sourceUrl: 'https://gemini.google.com/usage',
            status: 'loading',
            observedAt: '2026-12-07T08:47:00.000Z',
            periods: [],
          },
        },
      },
      GEMINI_SENDER,
    );
    expect(adapter.state.gemini?.geminiUsage?.status).toBe('available');
    expect(adapter.state.gemini?.geminiUsage?.periods).toHaveLength(1);

    // Per-platform JSON export produces separate clean payloads
    const geminiExport = buildGeminiExportPayload({
      geminiSnapshot: adapter.state.gemini,
      now: new Date('2026-12-07T08:50:00.000Z'),
    });
    expect(geminiExport.platform).toBe('gemini');
    expect(geminiExport.geminiUsage?.planBadge).toBe('PRO');
    expect(geminiExport.googleOneAiCredits?.balance).toBe(0);

    const chatgptExport = buildUsageExportPayload({
      snapshot: null,
      telemetry: null,
      readMeta: null,
      now: new Date('2026-12-07T08:50:00.000Z'),
    });
    expect('geminiUsage' in chatgptExport).toBe(false);

    // GEMINI_CLEAR_DATA wipes Gemini only
    const clearRes = await manager.handleMessage({ type: 'GEMINI_CLEAR_DATA' }, EXT_SENDER);
    expect(clearRes.ok).toBe(true);
    expect(adapter.state.gemini).toBeNull();
  });

  it('auto-switches platform on PLATFORM_TAB_ACTIVE and respects master switch & autoSwitchPlatform setting', async () => {
    const adapter = createFullMemoryAdapter({
      enableGeminiStats: true,
      autoSwitchPlatform: true,
    });
    const manager = new SnapshotManager({ storage: adapter, runtimeId: 'ext-id' });

    await manager.handleMessage(
      { type: 'PLATFORM_TAB_ACTIVE', platform: 'gemini' },
      GEMINI_SENDER,
    );
    expect(adapter.state.activePlatform).toBe('gemini');

    await manager.handleMessage(
      { type: 'PLATFORM_TAB_ACTIVE', platform: 'chatgpt' },
      CHATGPT_SENDER,
    );
    expect(adapter.state.activePlatform).toBe('chatgpt');

    // Disable autoSwitchPlatform -> stays on current platform
    adapter.state.settings = { ...adapter.state.settings, autoSwitchPlatform: false };
    await manager.handleMessage(
      { type: 'PLATFORM_TAB_ACTIVE', platform: 'gemini' },
      GEMINI_SENDER,
    );
    expect(adapter.state.activePlatform).toBe('chatgpt');

    // Master switch OFF forces back to chatgpt even if previously gemini
    adapter.state.activePlatform = 'gemini';
    adapter.state.settings = {
      ...adapter.state.settings,
      enableGeminiStats: false,
      autoSwitchPlatform: true,
    };
    await manager.handleMessage(
      { type: 'PLATFORM_TAB_ACTIVE', platform: 'gemini' },
      GEMINI_SENDER,
    );
    expect(adapter.state.activePlatform).toBe('chatgpt');
  });
});
