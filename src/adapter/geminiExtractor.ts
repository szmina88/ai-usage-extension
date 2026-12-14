// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import type {
  GeminiPeriodId,
  GeminiUsageData,
  GeminiUsagePeriod,
  GoogleOneActivityItem,
  GoogleOneActivityState,
  GoogleOneAiCreditsData,
} from '../shared/geminiTypes';
import { GEMINI_USAGE_PAGE, GOOGLE_ONE_CREDITS_PAGE } from '../shared/geminiTypes';
import { normalizeWhitespace, parseResetTime } from './localeAliases';
import { isElementVisible } from './usageExtractor';

export type ExtractGeminiOptions = {
  sourceUrl?: string;
  now?: () => string;
  checkVisibility?: boolean;
};

const BLOCK_TAG_NAMES = new Set([
  'ADDRESS',
  'ARTICLE',
  'ASIDE',
  'BLOCKQUOTE',
  'BR',
  'DD',
  'DETAILS',
  'DIALOG',
  'DIV',
  'DL',
  'DT',
  'FIELDSET',
  'FIGCAPTION',
  'FIGURE',
  'FOOTER',
  'FORM',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'HEADER',
  'HR',
  'LI',
  'MAIN',
  'NAV',
  'OL',
  'P',
  'PRE',
  'SECTION',
  'SUMMARY',
  'TABLE',
  'TBODY',
  'TD',
  'TFOOT',
  'TH',
  'THEAD',
  'TR',
  'UL',
]);

const BLOCK_ROLES = new Set([
  'listitem',
  'row',
  'heading',
  'region',
  'dialog',
  'main',
  'tabpanel',
  'status',
  'list',
  'table',
]);

const HEADING_SELECTOR =
  'h1, h2, h3, h4, h5, h6, [role="heading"], legend, [data-testid*="heading" i], [data-testid*="title" i]';

const SIGN_IN_CTA_PATTERNS: readonly RegExp[] = [
  /^\s*(?:立即)?登录(?:\s*(?:Google|Gemini|Google\s*账号|Google\s*One))?\s*$/i,
  /^\s*请登录(?:\s*(?:Google|Gemini|Google\s*One))?\s*$/i,
  /^\s*sign\s*in(?:\s+(?:to\s+(?:google|gemini|google\s+one|continue)|with\s+google))?\s*$/i,
  /^\s*log\s*in(?:\s+to\s+continue)?\s*$/i,
];

const SIGN_IN_HEADING_PATTERNS: readonly RegExp[] = [
  /(?:登录以继续|请登录|登录\s*Google|会话已过期)/i,
  /(?:sign\s*in\s+to\s+(?:continue|view|access|gemini|google)|session\s+expired)/i,
];

const AUTHENTICATED_GEMINI_SELECTORS = [
  '[aria-label*="Google 账号" i]',
  '[aria-label*="Google 帳戶" i]',
  '[aria-label*="Google Account" i]',
  '[aria-label*="发起新对话" i]',
  '[aria-label*="New chat" i]',
  'rich-textarea',
  '[contenteditable="true"][role="textbox"]',
] as const;

const GEMINI_USAGE_SECTION_REGEX = /(?:用量限额|用量周期|usage\s+limits?|usage\s+periods?)/i;

const GEMINI_FIVE_HOUR_REGEX = /(?:当前用量|current\s+usage|5\s*[-–]?\s*hours?|5\s*小时)/i;
const GEMINI_WEEKLY_REGEX =
  /(?:每周限额|每周用量|周限额|周用量|weekly\s+limit|weekly\s+usage|\bweekly\b)/i;

const LOADING_ELEMENT_SELECTORS = [
  '[aria-busy="true"]',
  '[role="progressbar"]',
  '[data-testid*="loading" i]',
  '[data-testid*="skeleton" i]',
  '.animate-pulse',
  '.skeleton',
  '[class*="skeleton" i]',
  '[class*="shimmer" i]',
] as const;

const LOADING_TEXT_REGEX =
  /^\s*(?:正在加载|加载中|读取中|loading(?:\s+(?:usage|credits|activity|data))?)(?:\.{0,3}|…)?\s*$/i;

const PLAN_BADGE_EXACT_REGEX = /^(?:(?:google\s+ai|gemini)\s+)?(pro|ultra|advanced)$/i;
const PLAN_UPGRADE_CTA_REGEX = /(?:升级|订阅|获取|试用|upgrade|subscribe|get\s+|try\s+)/i;

const FRESHNESS_PATTERNS: readonly RegExp[] = [
  /刚刚更新/,
  /updated\s+just\s+now/i,
  /\d+\s*(?:分钟|小时|秒)\s*前更新/,
  /updated\s+\d+\s*(?:min(?:ute)?s?|hr?s?|hours?|sec(?:ond)?s?)\s+ago/i,
  /更新于\s*[^\n]+/,
  /最后更新\s*[:：]?\s*[^\n]+/,
  /updated(?:\s+(?:at|on))?\s+[^\n]+/i,
  /last\s+updated\s*[:：]?\s*[^\n]+/i,
];

const GOOGLE_ONE_SECTION_HEADING_REGEX =
  /(?:AI\s*点数活动记录|AI\s*点数余额|AI\s*点数|AI\s+credits?\s+activity|AI\s+credits?\s+balance|available\s+AI\s+credits?|AI\s+credits?)/i;

const GOOGLE_ONE_SECTION_STRICT_TEXT_REGEX =
  /(?:AI\s*点数活动记录|AI\s*点数余额|AI\s+credits?\s+activity|AI\s+credits?\s+balance|available\s+AI\s+credits?)/i;

const BALANCE_STRICT_LABEL_REGEX =
  /^(?:AI\s*点数余额|点数余额|剩余点数|可用点数|AI\s+credits?\s+balance|available\s+AI\s+credits?|AI\s+credits?\s+remaining)\s*[:：]?$/i;

const BALANCE_BROAD_LABEL_REGEX = /^(?:AI\s*点数|AI\s+credits?)\s*[:：]?$/i;

const PERSONAL_ACTIVITY_HEADING_REGEX = /(?:您的近期活动|你的近期活动|your\s+recent\s+activity)/i;

const FAMILY_ACTIVITY_HEADING_REGEX =
  /(?:家人群组成员的近期活动|家庭群组成员的近期活动|家人群组近期活动|家庭群组近期活动|family\s+group\s+members['’]?\s+recent\s+activity|family\s+members['’]?\s+recent\s+activity|family\s+recent\s+activity)/i;

const EXPLICIT_EMPTY_ACTIVITY_REGEX =
  /(?:近期无活动|暂无活动|没有近期活动|no\s+recent\s+activity)/i;

const STANDALONE_NON_NEGATIVE_NUMBER_REGEX = /^(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?$/;

const CREDIT_DELTA_REGEX =
  /(?:^|[\s:：·•|])([+\-\u2212]\s*(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(?!\s*[:\d%月日年])(?:\s*(AI\s*点数|点数|AI\s+credits?|credits?))?(?=$|[\s,，。;；)·•|])/i;

const ACTIVITY_TIME_PATTERNS: readonly RegExp[] = [
  /\d{4}\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*日(?:\s*\d{1,2}:\d{2})?/,
  /\d{1,2}\s*月\s*\d{1,2}\s*日(?:\s*\d{1,2}:\d{2})?/,
  /\d{4}[-/.]\d{1,2}[-/.]\d{1,2}(?:[T\s]+\d{1,2}:\d{2}(?::\d{2})?)?/,
  /\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2}(?:,?\s*\d{4})?(?:[,\s]+\d{1,2}:\d{2}(?:\s*[AP]M)?)?/i,
  /(?:今天|昨天|前天)(?:\s*\d{1,2}:\d{2})?/,
  /\b(?:today|yesterday)(?:[,\s]+(?:at\s+)?\d{1,2}:\d{2}(?:\s*[AP]M)?)?/i,
  /\d+\s*(?:分钟|小时|天)\s*前/,
  /\d+\s*(?:min(?:ute)?s?|hr?s?|hours?|days?)\s+ago/i,
  /\b\d{1,2}:\d{2}(?:\s*[AP]M)?\b/i,
];

const EMAIL_REGEX = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;

/**
 * Uses FNV-1a to compare account hints. This stable identifier can be guessed
 * from known email addresses. Treat it as personal data.
 */
function fnv1aHex64(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x050c5d1f;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + ((i + 1) & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function computeGoogleAccountHash(email: string): string | undefined {
  const trimmed = email.trim().toLowerCase();
  if (!trimmed || !trimmed.includes('@')) {
    return undefined;
  }
  return fnv1aHex64(trimmed);
}

function getRawUrl(doc: Document, options: ExtractGeminiOptions): string {
  if (options.sourceUrl !== undefined) {
    return options.sourceUrl;
  }
  const href = doc.location?.href ?? '';
  if (!href || href === 'about:blank') {
    return '';
  }
  return href;
}

function safeParseUrl(rawUrl: string): URL | null {
  if (!rawUrl) {
    return null;
  }
  try {
    return new URL(rawUrl);
  } catch {
    return null;
  }
}

function isGeminiUsagePath(rawUrl: string): boolean {
  const parsed = safeParseUrl(rawUrl);
  if (!parsed) {
    return false;
  }
  return /^(?:\/u\/\d+)?\/usage(?:\/|$)/i.test(parsed.pathname);
}

function isGoogleOneActivityPath(rawUrl: string): boolean {
  const parsed = safeParseUrl(rawUrl);
  if (!parsed) {
    return false;
  }
  return /^(?:\/u\/\d+)?\/ai\/activity(?:\/|$)/i.test(parsed.pathname);
}

function isBlockElement(el: Element): boolean {
  if (BLOCK_TAG_NAMES.has(el.tagName.toUpperCase())) {
    return true;
  }
  const role = el.getAttribute('role')?.toLowerCase();
  return role !== undefined && BLOCK_ROLES.has(role);
}

const NODE_TYPE_ELEMENT = 1;
const NODE_TYPE_TEXT = 3;

function collectVisibleTokens(
  node: Node,
  checkVisibility: boolean,
  excludedNodes: ReadonlySet<Element>,
  tokens: string[],
): void {
  if (node.nodeType === NODE_TYPE_TEXT) {
    const text = node.textContent ?? '';
    if (text.trim()) {
      tokens.push(text);
    }
    return;
  }

  if (node.nodeType !== NODE_TYPE_ELEMENT) {
    return;
  }

  const el = node as Element;
  if (excludedNodes.has(el)) {
    return;
  }
  if (!isElementVisible(el, checkVisibility)) {
    return;
  }
  if (el.matches('script, style, svg, noscript')) {
    return;
  }

  if (el.tagName.toUpperCase() === 'BR') {
    tokens.push('\n');
    return;
  }

  const block = isBlockElement(el);
  if (block) {
    tokens.push('\n');
  }

  for (const child of Array.from(el.childNodes)) {
    collectVisibleTokens(child, checkVisibility, excludedNodes, tokens);
  }

  if (block) {
    tokens.push('\n');
  }
}

const EMPTY_EXCLUDED_SET: ReadonlySet<Element> = new Set<Element>();

/**
 * Collects visible text preserving line breaks across block boundaries, safe in jsdom.
 */
function collectVisibleMultilineText(
  root: Node,
  checkVisibility: boolean,
  excludedNodes: ReadonlySet<Element> = EMPTY_EXCLUDED_SET,
): string {
  const tokens: string[] = [];
  collectVisibleTokens(root, checkVisibility, excludedNodes, tokens);

  let out = '';
  for (const token of tokens) {
    if (token === '\n') {
      if (out.length > 0 && !out.endsWith('\n')) {
        out += '\n';
      }
      continue;
    }
    const lines = token.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const segment = normalizeWhitespace(lines[i] ?? '');
      if (i > 0 && out.length > 0 && !out.endsWith('\n')) {
        out += '\n';
      }
      if (!segment) {
        continue;
      }
      if (out.length > 0 && !out.endsWith('\n') && !out.endsWith(' ')) {
        out += ' ';
      }
      out += segment;
    }
  }

  return out
    .split('\n')
    .map((line) => normalizeWhitespace(line))
    .filter((line) => line.length > 0)
    .join('\n');
}

function getVisibleText(
  root: Node,
  checkVisibility: boolean,
  excludedNodes: ReadonlySet<Element> = EMPTY_EXCLUDED_SET,
): string {
  return normalizeWhitespace(collectVisibleMultilineText(root, checkVisibility, excludedNodes));
}

function getVisibleLines(
  root: Node,
  checkVisibility: boolean,
  excludedNodes: ReadonlySet<Element> = EMPTY_EXCLUDED_SET,
): string[] {
  const multiline = collectVisibleMultilineText(root, checkVisibility, excludedNodes);
  return multiline ? multiline.split('\n') : [];
}

/**
 * Extracts a pseudonymous 64-bit FNV-1a hash from the visible Google account trigger (`[aria-label*="@"]`).
 * This helper returns only a comparison key. Separate profile data can include the email.
 */
function extractGoogleAccountHash(doc: Document, checkVisibility: boolean): string | undefined {
  const root = doc.body ?? doc.documentElement;
  if (!root) {
    return undefined;
  }

  const allWithAt = Array.from(root.querySelectorAll('[aria-label*="@"]')).filter((el) =>
    isElementVisible(el, checkVisibility),
  );

  // Prioritize explicit Google account buttons/links
  const prioritized = [
    ...allWithAt.filter((el) => el.matches('button, a, [role="button"]')),
    ...allWithAt.filter((el) => !el.matches('button, a, [role="button"]')),
  ];

  for (const el of prioritized) {
    const label = el.getAttribute('aria-label') ?? '';
    const match = EMAIL_REGEX.exec(label);
    if (match?.[0]) {
      return fnv1aHex64(match[0].toLowerCase());
    }
  }

  return undefined;
}

function matchesSignInCtaText(text: string): boolean {
  const normalized = normalizeWhitespace(text);
  if (!normalized || normalized.length > 48) {
    return false;
  }
  return SIGN_IN_CTA_PATTERNS.some((pattern) => pattern.test(normalized));
}

function isAccountsSignInLink(el: Element): boolean {
  const href = (el.getAttribute('href') ?? '').toLowerCase();
  if (!href.includes('accounts.google.com')) {
    return false;
  }
  const text = getVisibleText(el, false) || (el.getAttribute('aria-label') ?? '');
  return matchesSignInCtaText(text);
}

function hasAuthenticatedGoogleWorkspace(
  doc: Document,
  checkVisibility: boolean,
  accountHash: string | undefined,
): boolean {
  if (accountHash !== undefined) {
    return true;
  }
  const root = doc.body ?? doc.documentElement;
  if (!root) {
    return false;
  }
  return AUTHENTICATED_GEMINI_SELECTORS.some((selector) =>
    Array.from(root.querySelectorAll(selector)).some((el) => isElementVisible(el, checkVisibility)),
  );
}

function detectGoogleSignedOut(
  doc: Document,
  checkVisibility: boolean,
  rawUrl: string,
  primarySection: Element | null,
  accountHash: string | undefined,
): boolean {
  const parsed = safeParseUrl(rawUrl);
  if (parsed) {
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname.toLowerCase();
    if (host === 'accounts.google.com') {
      return true;
    }
    if (path.startsWith('/servicelogin') || path.startsWith('/v3/signin')) {
      return true;
    }
  }

  const root = doc.body ?? doc.documentElement;
  if (!root) {
    return false;
  }

  const hasAuthWorkspace = hasAuthenticatedGoogleWorkspace(doc, checkVisibility, accountHash);

  // Check if primary section itself explicitly asks the user to sign in
  const interactiveElements = Array.from(
    root.querySelectorAll('a, button, [role="button"]'),
  ).filter((el) => isElementVisible(el, checkVisibility));

  const accountsSignInLinks = interactiveElements.filter((el) => isAccountsSignInLink(el));
  if (accountsSignInLinks.length > 0 && !hasAuthWorkspace) {
    // If primary usage/credits section is NOT present, or sign-in link is inside it, it is signed-out
    if (!primarySection || accountsSignInLinks.some((el) => primarySection.contains(el))) {
      return true;
    }
  }

  const genericSignInButtons = interactiveElements.filter((el) => {
    const text = getVisibleText(el, checkVisibility);
    const aria = el.getAttribute('aria-label') ?? '';
    return matchesSignInCtaText(text) || matchesSignInCtaText(aria);
  });

  if (genericSignInButtons.length === 0) {
    return false;
  }

  // Never false-positive on authenticated workspace with usage/credits content unless explicit blocking dialog
  if (hasAuthWorkspace) {
    const dialogs = Array.from(root.querySelectorAll('[role="dialog"]')).filter((el) =>
      isElementVisible(el, checkVisibility),
    );
    return dialogs.some((dialog) => {
      const hasDialogSignInBtn = genericSignInButtons.some((btn) => dialog.contains(btn));
      if (!hasDialogSignInBtn) return false;
      const dialogText = getVisibleText(dialog, checkVisibility);
      return SIGN_IN_HEADING_PATTERNS.some((p) => p.test(dialogText));
    });
  }

  // Without authenticated workspace: explicit sign-in CTA + no usage/credits section (or sign-in heading present)
  if (!primarySection) {
    return true;
  }

  const sectionHasSignInBtn = genericSignInButtons.some((btn) => primarySection.contains(btn));
  if (sectionHasSignInBtn) {
    const sectionText = getVisibleText(primarySection, checkVisibility);
    if (SIGN_IN_HEADING_PATTERNS.some((p) => p.test(sectionText))) {
      return true;
    }
  }

  return false;
}

function isContainerLoading(container: Element | null, checkVisibility: boolean): boolean {
  if (!container) {
    return false;
  }
  if (
    container.getAttribute('aria-busy') === 'true' &&
    isElementVisible(container, checkVisibility)
  ) {
    return true;
  }

  const selector = LOADING_ELEMENT_SELECTORS.join(', ');
  const indicatorNodes = Array.from(container.querySelectorAll(selector));
  if (indicatorNodes.some((el) => isElementVisible(el, checkVisibility))) {
    return true;
  }

  const textCandidates = Array.from(
    container.querySelectorAll('p, span, div, h2, h3, h4, [role="status"]'),
  );
  for (const el of textCandidates) {
    if (el.children.length > 0) continue;
    if (!isElementVisible(el, checkVisibility)) continue;
    const text = getVisibleText(el, checkVisibility);
    if (text && text.length <= 60 && LOADING_TEXT_REGEX.test(text)) {
      return true;
    }
  }

  const ownText = getVisibleText(container, checkVisibility);
  return ownText.length <= 60 && LOADING_TEXT_REGEX.test(ownText);
}

// ============================================================================
// Gemini Usage Extraction (`gemini.google.com/usage`)
// ============================================================================

function findGeminiUsageSection(doc: Document, checkVisibility: boolean): Element | null {
  const root = doc.body ?? doc.documentElement;
  if (!root) {
    return null;
  }

  // 0. Live-verified Gemini usage island root (`div[data-usage-island-root]`)
  const usageIsland = root.querySelector('div[data-usage-island-root], [data-usage-island-root]');
  if (usageIsland && isElementVisible(usageIsland, checkVisibility)) {
    return usageIsland;
  }

  // 1. Look for visible headings matching 用量限额 / Usage limits / 用量周期 / Usage periods
  const headings = Array.from(root.querySelectorAll(HEADING_SELECTOR)).filter((el) => {
    if (!isElementVisible(el, checkVisibility)) return false;
    if (el.closest('nav, [role="navigation"]')) return false;
    const text = getVisibleText(el, checkVisibility);
    return text.length > 0 && text.length <= 80 && GEMINI_USAGE_SECTION_REGEX.test(text);
  });

  const primaryHeading = headings[0];
  if (primaryHeading) {
    // Prefer enclosing main / [role="main"] / [role="dialog"] so both heading, freshness, and period rows are included
    const enclosingMajor = primaryHeading.closest('main, [role="main"], [role="dialog"]');
    if (enclosingMajor && isElementVisible(enclosingMajor, checkVisibility)) {
      return enclosingMajor;
    }
    const enclosingSection = primaryHeading.closest('section, article');
    if (enclosingSection && isElementVisible(enclosingSection, checkVisibility)) {
      // If parent also contains sibling sections with usage headings, climb to parent if not body
      const parent = enclosingSection.parentElement;
      if (
        parent &&
        parent !== doc.body &&
        parent !== doc.documentElement &&
        headings.some((h) => h !== primaryHeading && !enclosingSection.contains(h) && parent.contains(h))
      ) {
        return parent;
      }
      return enclosingSection;
    }
    return primaryHeading.parentElement ?? primaryHeading;
  }

  // 2. Fallback: search visible main / [role="main"] / [role="dialog"] / section / body
  const containerSelectors = ['[role="dialog"]', 'main', '[role="main"]', 'section'];
  for (const sel of containerSelectors) {
    const matches = Array.from(root.querySelectorAll(sel)).filter((el) => {
      if (!isElementVisible(el, checkVisibility)) return false;
      if (el.closest('nav, [role="navigation"]')) return false;
      const text = getVisibleText(el, checkVisibility);
      return GEMINI_USAGE_SECTION_REGEX.test(text);
    });
    if (matches.length > 0) {
      // Pick outermost non-body section so we don't drop sibling period cards
      const outermost = matches.find(
        (el) => !matches.some((other) => other !== el && other.contains(el)),
      );
      return outermost ?? matches[0] ?? null;
    }
  }

  // 3. Last resort: body text itself matches (excluding nav)
  const navNodes = new Set(Array.from(root.querySelectorAll('nav, [role="navigation"]')));
  const bodyText = getVisibleText(root, checkVisibility, navNodes);
  if (GEMINI_USAGE_SECTION_REGEX.test(bodyText)) {
    return root;
  }

  return null;
}

function normalizePlanBadge(rawText: string): string | undefined {
  const normalized = normalizeWhitespace(rawText);
  if (!normalized || normalized.length > 32) {
    return undefined;
  }
  if (PLAN_UPGRADE_CTA_REGEX.test(normalized)) {
    return undefined;
  }
  const match = PLAN_BADGE_EXACT_REGEX.exec(normalized);
  if (!match?.[1]) {
    return undefined;
  }
  return match[1].toUpperCase();
}

function extractGeminiPlanBadge(
  doc: Document,
  usageRoot: Element | null,
  checkVisibility: boolean,
): string | undefined {
  const root = doc.body ?? doc.documentElement;
  if (!root) {
    return undefined;
  }

  // 0. Live-verified Gemini sidebar tier label (`sidenav-mavatar-footer span.mavatar-tier-label`)
  const tierLabelEl = root.querySelector('sidenav-mavatar-footer span.mavatar-tier-label');
  if (tierLabelEl && isElementVisible(tierLabelEl, checkVisibility)) {
    const tierBadge = normalizePlanBadge(getVisibleText(tierLabelEl, checkVisibility));
    if (tierBadge) {
      return tierBadge;
    }
  }

  // 0b. Live-verified usage island heading badge (`div[data-usage-island-root] h1` sibling span)
  const islandRoot = usageRoot ?? root.querySelector('[data-usage-island-root]');
  if (islandRoot) {
    const h1 = islandRoot.querySelector('h1');
    const h1Sibling = h1?.nextElementSibling;
    if (h1Sibling && isElementVisible(h1Sibling, checkVisibility)) {
      const siblingBadge = normalizePlanBadge(getVisibleText(h1Sibling, checkVisibility));
      if (siblingBadge) {
        return siblingBadge;
      }
    }
  }

  const priorityScopes = [
    ...Array.from(
      root.querySelectorAll(
        'header, nav, aside, [role="banner"], [role="navigation"], [data-testid*="plan" i], [data-testid*="badge" i], [class*="badge" i], [class*="pill" i], [class*="plan" i], [class*="tier" i]',
      ),
    ),
    ...(usageRoot ? [usageRoot] : []),
  ].filter((el) => isElementVisible(el, checkVisibility));

  const checkElementForBadge = (el: Element): string | undefined => {
    if (!isElementVisible(el, checkVisibility)) return undefined;
    const aria = el.getAttribute('aria-label') ?? '';
    if (aria && PLAN_UPGRADE_CTA_REGEX.test(aria)) {
      return undefined;
    }
    const parentInteractive = el.closest('a, button, [role="button"]');
    if (parentInteractive) {
      const parentText = getVisibleText(parentInteractive, checkVisibility);
      const parentAria = parentInteractive.getAttribute('aria-label') ?? '';
      if (PLAN_UPGRADE_CTA_REGEX.test(parentText) || PLAN_UPGRADE_CTA_REGEX.test(parentAria)) {
        return undefined;
      }
    }
    const text = getVisibleText(el, checkVisibility);
    return normalizePlanBadge(text);
  };

  for (const scope of priorityScopes) {
    const direct = checkElementForBadge(scope);
    if (direct) {
      return direct;
    }
    const descendants = Array.from(scope.querySelectorAll('*'));
    for (const el of descendants) {
      if (el.children.length > 2) continue;
      const badge = checkElementForBadge(el);
      if (badge) {
        return badge;
      }
    }
  }

  return undefined;
}

function extractGeminiFreshnessText(
  scope: Element | null,
  checkVisibility: boolean,
): string | undefined {
  if (!scope) {
    return undefined;
  }

  // 0. Live-verified Gemini usage updated indicator (`p[data-testid="usage-updated"]`)
  const explicitUpdated = scope.querySelector('[data-testid="usage-updated"]');
  if (explicitUpdated && isElementVisible(explicitUpdated, checkVisibility)) {
    const text = getVisibleText(explicitUpdated, checkVisibility);
    if (text && text.length <= 80) {
      return text;
    }
  }

  // 1. Prefer short visible leaf elements containing a freshness phrase
  const candidates = Array.from(scope.querySelectorAll('span, p, div, time, small, [role="status"]'));
  for (const el of candidates) {
    if (el.children.length > 1) continue;
    if (!isElementVisible(el, checkVisibility)) continue;
    const text = getVisibleText(el, checkVisibility);
    if (!text || text.length > 80) continue;
    for (const pattern of FRESHNESS_PATTERNS) {
      const match = pattern.exec(text);
      if (match?.[0]) {
        return normalizeWhitespace(match[0]);
      }
    }
  }

  // 2. Fallback: line-by-line search across visible lines
  for (const line of getVisibleLines(scope, checkVisibility)) {
    if (line.length > 120) continue;
    for (const pattern of FRESHNESS_PATTERNS) {
      const match = pattern.exec(line);
      if (match?.[0]) {
        return normalizeWhitespace(match[0]);
      }
    }
  }

  return undefined;
}

type PeriodMatchInfo = {
  periodId: GeminiPeriodId;
  windowSeconds: number | null;
};

function matchPeriodLabel(text: string): PeriodMatchInfo | null {
  const normalized = normalizeWhitespace(text);
  if (!normalized) {
    return null;
  }

  const isFiveHour = GEMINI_FIVE_HOUR_REGEX.test(normalized);
  const isWeekly = GEMINI_WEEKLY_REGEX.test(normalized);

  // Reject containers/strings that mention both periods simultaneously
  if (isFiveHour && isWeekly) {
    return null;
  }

  if (isFiveHour) {
    return { periodId: 'five_hour', windowSeconds: 18000 };
  }
  if (isWeekly) {
    return { periodId: 'weekly', windowSeconds: 604800 };
  }
  return null;
}

type PeriodAnchor = {
  el: Element;
  periodId: GeminiPeriodId;
  windowSeconds: number | null;
};

function findPeriodAnchors(scope: Element, checkVisibility: boolean): PeriodAnchor[] {
  const allVisible = Array.from(scope.querySelectorAll('*')).filter((el) =>
    isElementVisible(el, checkVisibility),
  );

  const anchors: PeriodAnchor[] = [];
  for (const el of allVisible) {
    if (el.matches('script, style, svg, path, noscript, time')) {
      continue;
    }
    const text = getVisibleText(el, checkVisibility);
    if (!text || text.length > 180) {
      continue;
    }
    const matched = matchPeriodLabel(text);
    if (!matched) {
      continue;
    }

    // Keep leaf-most element matching a period label
    const hasMatchingChild = Array.from(el.children).some((child) => {
      if (!isElementVisible(child, checkVisibility)) return false;
      const childText = getVisibleText(child, checkVisibility);
      return matchPeriodLabel(childText) !== null;
    });
    if (hasMatchingChild) {
      continue;
    }

    anchors.push({
      el,
      periodId: matched.periodId,
      windowSeconds: matched.windowSeconds,
    });
  }

  return anchors;
}

type PeriodSlice = {
  periodId: GeminiPeriodId;
  windowSeconds: number | null;
  elements: Element[];
};

function extractUsedPercentFromText(text: string): number | null {
  const normalized = normalizeWhitespace(text);
  if (!normalized) {
    return null;
  }

  const prefixMatch = /(?:已使用|已用|used)\s*[:：]?\s*(\d+(?:\.\d+)?)\s*%/i.exec(normalized);
  const suffixMatch = /(\d+(?:\.\d+)?)\s*%\s*(?:已使用|已用|used)/i.exec(normalized);
  const raw = prefixMatch?.[1] ?? suffixMatch?.[1];
  if (raw === undefined) {
    return null;
  }

  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > 100) {
    return null;
  }
  return value;
}

function cleanCapturedResetText(raw: string): string {
  let cleaned = normalizeWhitespace(raw);
  // Strip any trailing percentage clause if reset time and percent were on the same line
  cleaned = cleaned
    .replace(/(?:\s*[·•|；;,]\s*)?(?:已使用|已用|used)\s*[:：]?\s*\d+(?:\.\d+)?\s*%.*$/i, '')
    .replace(/(?:\s*[·•|；;,]\s*)?\d+(?:\.\d+)?\s*%\s*(?:已使用|已用|used).*$/i, '')
    .trim();
  return cleaned;
}

const RESET_PREFIX_CAPTURE_REGEX =
  /(?:重置时间|下次重置|重置于|reset\s+time|resets?(?:\s+(?:at|on))?)\s*[:：]?\s*([^\n]*)/i;

const RESET_LABEL_ONLY_REGEX =
  /^(?:重置时间|下次重置|重置于|reset\s+time|resets?(?:\s+(?:at|on))?)\s*[:：]?$/i;

function extractResetFromSlice(
  elements: readonly Element[],
  checkVisibility: boolean,
): { resetTimeText?: string; resetAt: string | null } {
  let dateTimeAttr: string | null = null;
  let timeElText: string | undefined;

  // 1. Check visible <time> elements inside this isolated slice
  for (const container of elements) {
    const timeCandidates = container.matches('time')
      ? [container]
      : Array.from(container.querySelectorAll('time'));
    const visibleTime = timeCandidates.find((el) => isElementVisible(el, checkVisibility));
    if (visibleTime) {
      dateTimeAttr = visibleTime.getAttribute('datetime');
      const text = getVisibleText(visibleTime, checkVisibility);
      if (text) {
        timeElText = text;
      }
      break;
    }
  }

  let resetTimeText: string | undefined;

  // 2. Check for dedicated reset-label element + optional sibling value element
  outer: for (const container of elements) {
    const nodes = [container, ...Array.from(container.querySelectorAll('*'))];
    for (const el of nodes) {
      if (!isElementVisible(el, checkVisibility)) continue;
      if (el.children.length > 0) continue;
      const text = getVisibleText(el, checkVisibility);
      if (!text) continue;

      if (RESET_LABEL_ONLY_REGEX.test(text)) {
        let sibling: Element | null = el.nextElementSibling;
        while (sibling && !isElementVisible(sibling, checkVisibility)) {
          sibling = sibling.nextElementSibling;
        }
        if (
          sibling &&
          elements.some((rootEl) => rootEl === sibling || rootEl.contains(sibling))
        ) {
          const siblingText = cleanCapturedResetText(getVisibleText(sibling, checkVisibility));
          if (siblingText && extractUsedPercentFromText(siblingText) === null) {
            resetTimeText = siblingText;
            break outer;
          }
        }
      }
    }
  }

  // 3. Fallback: scan multiline visible text across slice elements
  if (!resetTimeText) {
    const lines = elements.flatMap((el) => getVisibleLines(el, checkVisibility));
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? '';
      const match = RESET_PREFIX_CAPTURE_REGEX.exec(line);
      if (!match) continue;

      const sameLineRest = cleanCapturedResetText(match[1] ?? '');
      if (sameLineRest) {
        resetTimeText = sameLineRest;
        break;
      }

      // Label was followed by a newline before the actual reset time
      const nextLine = lines[i + 1];
      if (nextLine) {
        const cleanedNext = cleanCapturedResetText(nextLine);
        if (
          cleanedNext &&
          extractUsedPercentFromText(cleanedNext) === null &&
          matchPeriodLabel(cleanedNext) === null
        ) {
          resetTimeText = cleanedNext;
          break;
        }
      }
    }
  }

  if (!resetTimeText && timeElText) {
    resetTimeText = timeElText;
  }

  const parsed = parseResetTime(resetTimeText ?? '', dateTimeAttr);
  const resetAt = parsed.resetAt ?? null;

  return {
    ...(resetTimeText ? { resetTimeText } : {}),
    resetAt,
  };
}

function isolatePeriodSlices(scope: Element, checkVisibility: boolean): PeriodSlice[] {
  const anchors = findPeriodAnchors(scope, checkVisibility);
  if (anchors.length === 0) {
    return [];
  }

  const distinctPeriodIds = new Set(anchors.map((a) => a.periodId));
  const slicesByPeriod = new Map<GeminiPeriodId, PeriodSlice>();

  for (const anchor of anchors) {
    if (slicesByPeriod.has(anchor.periodId)) {
      continue;
    }

    const otherPeriodAnchors = anchors.filter((other) => other.periodId !== anchor.periodId);

    // Climb to highest ancestor inside `scope` that does not contain any anchor of another period
    let candidate: Element = anchor.el;
    let parent = candidate.parentElement;
    while (parent && parent !== scope) {
      const containsOtherPeriod = otherPeriodAnchors.some((other) => parent!.contains(other.el));
      if (containsOtherPeriod) {
        break;
      }
      candidate = parent;
      parent = candidate.parentElement;
    }

    // Check whether this isolated candidate already contains a percentage
    let sliceElements: Element[] = [candidate];
    const candidateText = getVisibleText(candidate, checkVisibility);
    if (extractUsedPercentFromText(candidateText) === null) {
      if (distinctPeriodIds.size === 1) {
        // Single period on page: safe to inspect the entire usage scope
        sliceElements = [scope];
      } else if (parent) {
        // Flat sibling layout under a shared parent: collect visible siblings up to next period anchor
        const children = Array.from(parent.children);
        const startIdx = children.indexOf(candidate);
        if (startIdx >= 0) {
          const collected: Element[] = [candidate];
          for (let i = startIdx + 1; i < children.length; i++) {
            const sib = children[i];
            if (!sib) continue;
            const hitsOtherAnchor = otherPeriodAnchors.some(
              (other) => sib === other.el || sib.contains(other.el),
            );
            if (hitsOtherAnchor) {
              break;
            }
            if (isElementVisible(sib, checkVisibility)) {
              collected.push(sib);
            }
          }
          sliceElements = collected;
        }
      }
    }

    slicesByPeriod.set(anchor.periodId, {
      periodId: anchor.periodId,
      windowSeconds: anchor.windowSeconds,
      elements: sliceElements,
    });
  }

  return Array.from(slicesByPeriod.values());
}

function parsePeriodSlice(slice: PeriodSlice, checkVisibility: boolean): GeminiUsagePeriod | null {
  const combinedText = slice.elements.map((el) => getVisibleText(el, checkVisibility)).join(' ');
  const usedPercent = extractUsedPercentFromText(combinedText);
  if (usedPercent === null) {
    return null;
  }

  const remainingPercent = Math.min(100, Math.max(0, Number((100 - usedPercent).toFixed(4))));
  const { resetTimeText, resetAt } = extractResetFromSlice(slice.elements, checkVisibility);

  const period: GeminiUsagePeriod = {
    periodId: slice.periodId,
    windowSeconds: slice.windowSeconds,
    usedPercent,
    remainingPercent,
    resetAt,
  };
  if (resetTimeText !== undefined) {
    period.resetTimeText = resetTimeText;
  }
  return period;
}

const PERIOD_SORT_ORDER: Record<GeminiPeriodId, number> = {
  five_hour: 0,
  weekly: 1,
  other: 2,
};

/**
 * Pure, jsdom-safe DOM extractor for `https://gemini.google.com/usage` (and embedded usage views).
 */
export function extractGeminiUsageFromDocument(
  doc: Document,
  options: ExtractGeminiOptions = {},
): GeminiUsageData {
  const rawUrl = getRawUrl(doc, options);
  const sourceUrl = GEMINI_USAGE_PAGE;
  const observedAt = options.now?.() ?? new Date().toISOString();
  const checkVisibility = options.checkVisibility ?? true;

  const accountHash = extractGoogleAccountHash(doc, checkVisibility);
  const usageSection = findGeminiUsageSection(doc, checkVisibility);

  if (detectGoogleSignedOut(doc, checkVisibility, rawUrl, usageSection, accountHash)) {
    return {
      sourceUrl,
      status: 'signed-out',
      observedAt,
      periods: [],
    };
  }

  const onUsagePath = isGeminiUsagePath(rawUrl);
  if (!onUsagePath && !usageSection) {
    return {
      sourceUrl,
      status: 'waiting',
      observedAt,
      periods: [],
      ...(accountHash ? { accountHash } : {}),
    };
  }

  const scope = usageSection ?? doc.body ?? doc.documentElement;
  const planBadge = extractGeminiPlanBadge(doc, usageSection, checkVisibility);
  const freshnessText = extractGeminiFreshnessText(scope, checkVisibility);

  const periods: GeminiUsagePeriod[] = [];
  const seenPeriodIds = new Set<GeminiPeriodId>();

  if (scope) {
    // 0. Live-verified fast-path selectors (`li[data-testid="current-usage"]`, `li[data-testid="weekly-usage"]`)
    const liveTestIdSpecs: ReadonlyArray<{
      selector: string;
      periodId: GeminiPeriodId;
      windowSeconds: number;
    }> = [
      { selector: '[data-testid="current-usage"]', periodId: 'five_hour', windowSeconds: 18000 },
      { selector: '[data-testid="weekly-usage"]', periodId: 'weekly', windowSeconds: 604800 },
    ];

    for (const spec of liveTestIdSpecs) {
      const itemEl = scope.querySelector(spec.selector);
      if (!itemEl || !isElementVisible(itemEl, checkVisibility)) continue;

      const text = getVisibleText(itemEl, checkVisibility);
      let usedPercent = extractUsedPercentFromText(text);
      if (usedPercent === null) {
        const barEl = itemEl.querySelector('[style*="--x-width"]');
        const styleAttr = barEl?.getAttribute('style') ?? '';
        const widthMatch = /--x-width\s*:\s*(\d+(?:\.\d+)?)\s*%/i.exec(styleAttr);
        if (widthMatch?.[1] !== undefined) {
          const parsedWidth = Number(widthMatch[1]);
          if (Number.isFinite(parsedWidth) && parsedWidth >= 0 && parsedWidth <= 100) {
            usedPercent = parsedWidth;
          }
        }
      }
      if (usedPercent === null) continue;

      const remainingPercent = Math.min(100, Math.max(0, Number((100 - usedPercent).toFixed(4))));
      const { resetTimeText, resetAt } = extractResetFromSlice([itemEl], checkVisibility);
      periods.push({
        periodId: spec.periodId,
        windowSeconds: spec.windowSeconds,
        usedPercent,
        remainingPercent,
        ...(resetTimeText !== undefined ? { resetTimeText } : {}),
        resetAt,
      });
      seenPeriodIds.add(spec.periodId);
    }

    // 1. Semantic fallback for any period not yet extracted via live data-testid
    const slices = isolatePeriodSlices(scope, checkVisibility);
    for (const slice of slices) {
      if (seenPeriodIds.has(slice.periodId)) continue;
      const parsed = parsePeriodSlice(slice, checkVisibility);
      if (parsed) {
        periods.push(parsed);
        seenPeriodIds.add(parsed.periodId);
      }
    }
  }

  periods.sort((a, b) => PERIOD_SORT_ORDER[a.periodId] - PERIOD_SORT_ORDER[b.periodId]);

  if (periods.length > 0) {
    return {
      sourceUrl,
      status: 'available',
      observedAt,
      ...(planBadge ? { planBadge } : {}),
      ...(freshnessText ? { freshnessText } : {}),
      periods,
      ...(accountHash ? { accountHash } : {}),
    };
  }

  if (isContainerLoading(scope, checkVisibility)) {
    return {
      sourceUrl,
      status: 'loading',
      observedAt,
      ...(planBadge ? { planBadge } : {}),
      ...(freshnessText ? { freshnessText } : {}),
      periods: [],
      ...(accountHash ? { accountHash } : {}),
    };
  }

  return {
    sourceUrl,
    status: 'unrecognized',
    observedAt,
    ...(planBadge ? { planBadge } : {}),
    ...(freshnessText ? { freshnessText } : {}),
    periods: [],
    ...(accountHash ? { accountHash } : {}),
  };
}

// ============================================================================
// Google One AI Credits Extraction (`one.google.com/ai/activity`)
// ============================================================================

function findGoogleOneCreditsSection(doc: Document, checkVisibility: boolean): Element | null {
  const root = doc.body ?? doc.documentElement;
  if (!root) {
    return null;
  }

  // 1. Visible headings outside navigation matching AI 点数活动记录 / AI credits activity / AI 点数 / AI credits
  const headings = Array.from(root.querySelectorAll(HEADING_SELECTOR)).filter((el) => {
    if (!isElementVisible(el, checkVisibility)) return false;
    if (el.closest('nav, aside, [role="navigation"], a, button, [role="menuitem"], [role="tab"]')) {
      return false;
    }
    const text = getVisibleText(el, checkVisibility);
    return text.length > 0 && text.length <= 100 && GOOGLE_ONE_SECTION_HEADING_REGEX.test(text);
  });

  const primaryHeading = headings[0];
  if (primaryHeading) {
    const enclosingMajor = primaryHeading.closest('main, [role="main"], [role="dialog"]');
    if (enclosingMajor && isElementVisible(enclosingMajor, checkVisibility)) {
      return enclosingMajor;
    }
    const enclosingSection = primaryHeading.closest('section, article');
    if (enclosingSection && isElementVisible(enclosingSection, checkVisibility)) {
      const parent = enclosingSection.parentElement;
      if (parent && parent !== doc.documentElement && isElementVisible(parent, checkVisibility)) {
        // Climb if sibling sections hold personal/family activity or balance
        const parentText = getVisibleText(parent, checkVisibility);
        if (
          PERSONAL_ACTIVITY_HEADING_REGEX.test(parentText) ||
          FAMILY_ACTIVITY_HEADING_REGEX.test(parentText)
        ) {
          return parent;
        }
      }
      return enclosingSection;
    }
    return primaryHeading.parentElement ?? primaryHeading;
  }

  // 2. Visible main / [role="main"] / [role="dialog"] / section with strict AI credits heading text
  const containerSelectors = ['[role="dialog"]', 'main', '[role="main"]', 'section'];
  for (const sel of containerSelectors) {
    const matches = Array.from(root.querySelectorAll(sel)).filter((el) => {
      if (!isElementVisible(el, checkVisibility)) return false;
      if (el.closest('nav, aside, [role="navigation"]')) return false;
      const text = getVisibleText(el, checkVisibility);
      return GOOGLE_ONE_SECTION_STRICT_TEXT_REGEX.test(text);
    });
    if (matches.length > 0) {
      const outermost = matches.find(
        (el) => !matches.some((other) => other !== el && other.contains(el)),
      );
      return outermost ?? matches[0] ?? null;
    }
  }

  // 3. Fallback: body excluding navigation
  const navNodes = new Set(Array.from(root.querySelectorAll('nav, aside, [role="navigation"]')));
  const bodyText = getVisibleText(root, checkVisibility, navNodes);
  if (GOOGLE_ONE_SECTION_STRICT_TEXT_REGEX.test(bodyText)) {
    return root;
  }

  return null;
}

function parseNonNegativeNumber(raw: string | undefined): number | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const trimmed = raw.trim();
  if (!STANDALONE_NON_NEGATIVE_NUMBER_REGEX.test(trimmed)) {
    return undefined;
  }
  const num = Number(trimmed.replace(/,/g, ''));
  if (!Number.isFinite(num) || num < 0) {
    return undefined;
  }
  return num;
}

function findActivityHeadingAnchor(
  scope: Element,
  pattern: RegExp,
  otherPattern: RegExp,
  checkVisibility: boolean,
): Element | null {
  const candidates = Array.from(scope.querySelectorAll('*')).filter((el) => {
    if (!isElementVisible(el, checkVisibility)) return false;
    if (el.matches('script, style, svg, path, noscript')) return false;
    if (el.closest('nav, [role="navigation"]')) return false;
    const text = getVisibleText(el, checkVisibility);
    if (!text || text.length > 80) return false;
    if (!pattern.test(text) || otherPattern.test(text)) return false;

    const hasMatchingChild = Array.from(el.children).some((child) => {
      if (!isElementVisible(child, checkVisibility)) return false;
      return pattern.test(getVisibleText(child, checkVisibility));
    });
    return !hasMatchingChild;
  });

  // Prefer semantic headings first
  const semanticHeading = candidates.find((el) => el.matches(HEADING_SELECTOR));
  return semanticHeading ?? candidates[0] ?? null;
}

function isolateActivitySectionElements(
  scope: Element,
  anchor: Element | null,
  otherAnchor: Element | null,
  checkVisibility: boolean,
): Element[] {
  if (!anchor) {
    return [];
  }

  let candidate: Element = anchor;
  let parent = candidate.parentElement;

  while (parent && parent !== scope) {
    if (otherAnchor && parent.contains(otherAnchor)) {
      break;
    }
    // Avoid climbing into a parent that also contains the balance label unless it's the only wrapper
    const parentText = getVisibleText(parent, checkVisibility);
    const hasBalanceSibling =
      /(?:AI\s*点数余额|点数余额|AI\s+credits?\s+balance|available\s+AI\s+credits?)/i.test(
        parentText,
      ) &&
      !/(?:AI\s*点数余额|点数余额|AI\s+credits?\s+balance|available\s+AI\s+credits?)/i.test(
        getVisibleText(candidate, checkVisibility),
      );
    if (hasBalanceSibling) {
      break;
    }
    candidate = parent;
    parent = candidate.parentElement;
  }

  // If `candidate` is still just the heading element itself (flat siblings under `parent`),
  // collect visible siblings after `candidate` until the next heading or `otherAnchor`.
  const candidateText = getVisibleText(candidate, checkVisibility);
  const anchorText = getVisibleText(anchor, checkVisibility);
  if (candidateText === anchorText && parent) {
    const children = Array.from(parent.children);
    const startIdx = children.indexOf(candidate);
    if (startIdx >= 0) {
      const collected: Element[] = [candidate];
      for (let i = startIdx + 1; i < children.length; i++) {
        const sib = children[i];
        if (!sib) continue;
        if (otherAnchor && (sib === otherAnchor || sib.contains(otherAnchor))) {
          break;
        }
        if (sib.matches(HEADING_SELECTOR) && i > startIdx) {
          break;
        }
        if (isElementVisible(sib, checkVisibility)) {
          collected.push(sib);
        }
      }
      return collected;
    }
  }

  return [candidate];
}

function normalizeDeltaText(rawNumberWithSign: string, unit?: string): string {
  const normalizedSign = rawNumberWithSign
    .replace(/\u2212/g, '-')
    .replace(/^([+-])\s+/, '$1')
    .trim();
  const cleanUnit = unit ? normalizeWhitespace(unit) : '';
  return cleanUnit ? `${normalizedSign} ${cleanUnit}` : normalizedSign;
}

function matchCreditDelta(text: string): { fullMatch: string; deltaText: string } | null {
  const normalized = normalizeWhitespace(text);
  if (!normalized) {
    return null;
  }
  const match = CREDIT_DELTA_REGEX.exec(normalized);
  if (!match?.[1]) {
    return null;
  }
  return {
    fullMatch: match[0].trim(),
    deltaText: normalizeDeltaText(match[1], match[2]),
  };
}

function matchActivityTime(text: string): string | undefined {
  const normalized = normalizeWhitespace(text);
  if (!normalized) {
    return undefined;
  }
  for (const pattern of ACTIVITY_TIME_PATTERNS) {
    const match = pattern.exec(normalized);
    if (match?.[0]) {
      return normalizeWhitespace(match[0]);
    }
  }
  return undefined;
}

function cleanProductText(text: string): string | undefined {
  const cleaned = normalizeWhitespace(text)
    .replace(/^[\s·•|:：,\-—–]+/, '')
    .replace(/[\s·•|:：,\-—–]+$/, '')
    .trim();
  return cleaned || undefined;
}

function parseActivityRow(
  rowEl: Element,
  deltaLeaf: Element,
  checkVisibility: boolean,
): GoogleOneActivityItem | null {
  const leafDeltaText = getVisibleText(deltaLeaf, checkVisibility);
  const deltaMatch = matchCreditDelta(leafDeltaText);
  if (!deltaMatch) {
    return null;
  }

  const deltaText = deltaMatch.deltaText;

  // If the entire row IS a single leaf element (e.g. `<li>12月7日 Flow -20</li>`)
  if (rowEl === deltaLeaf || rowEl.children.length === 0) {
    const fullText = getVisibleText(rowEl, checkVisibility);
    const withoutDelta = fullText.replace(deltaMatch.fullMatch, ' ');
    const timeText = matchActivityTime(withoutDelta);
    const withoutTime = timeText ? withoutDelta.replace(timeText, ' ') : withoutDelta;
    const product = cleanProductText(withoutTime);

    const item: GoogleOneActivityItem = { deltaText };
    if (timeText) item.timeText = timeText;
    if (product) item.product = product;
    return item;
  }

  // Structured row with child cells/spans
  const timeEl = Array.from(rowEl.querySelectorAll('time')).find(
    (el) => isElementVisible(el, checkVisibility) && el !== deltaLeaf && !deltaLeaf.contains(el),
  );
  let timeText: string | undefined = timeEl ? getVisibleText(timeEl, checkVisibility) : undefined;
  const consumedNodes = new Set<Element>([deltaLeaf]);
  if (timeEl) {
    consumedNodes.add(timeEl);
  }

  const leafCells = Array.from(rowEl.querySelectorAll('*')).filter((el) => {
    if (!isElementVisible(el, checkVisibility)) return false;
    if (el.matches('script, style, svg, path, noscript')) return false;
    if (el === deltaLeaf || deltaLeaf.contains(el) || el.contains(deltaLeaf)) return false;
    if (timeEl && (el === timeEl || timeEl.contains(el) || el.contains(timeEl))) return false;
    // Only take visible leaf elements
    return !Array.from(el.children).some((c) => isElementVisible(c, checkVisibility));
  });

  const productParts: string[] = [];
  for (const cell of leafCells) {
    const text = getVisibleText(cell, checkVisibility);
    if (!text) continue;

    if (!timeText) {
      const matchedTime = matchActivityTime(text);
      if (matchedTime && matchedTime.length >= text.length * 0.7) {
        timeText = text;
        consumedNodes.add(cell);
        continue;
      }
    }

    const cleaned = cleanProductText(text);
    if (cleaned) {
      productParts.push(cleaned);
    }
  }

  let product = cleanProductText(productParts.join(' '));

  // Fallback if text was directly in text nodes of `rowEl` outside child elements
  if (!timeText || !product) {
    const remainder = getVisibleText(rowEl, checkVisibility, consumedNodes);
    if (remainder) {
      if (!timeText) {
        timeText = matchActivityTime(remainder);
      }
      if (!product) {
        const stripped = timeText ? remainder.replace(timeText, ' ') : remainder;
        product = cleanProductText(stripped);
      }
    }
  }

  const item: GoogleOneActivityItem = { deltaText };
  if (timeText) {
    item.timeText = timeText;
  }
  if (product) {
    item.product = product;
  }
  return item;
}

function extractActivitySectionResult(
  sectionElements: readonly Element[],
  headingAnchor: Element | null,
  checkVisibility: boolean,
): { state: GoogleOneActivityState; activities?: GoogleOneActivityItem[] } {
  if (sectionElements.length === 0 || !headingAnchor) {
    return { state: 'missing' };
  }

  const excludedHeading = new Set<Element>([headingAnchor]);

  // 1. Find all leaf-most visible delta elements inside the section (excluding heading)
  const deltaLeaves: Element[] = [];
  for (const rootEl of sectionElements) {
    const candidates = [rootEl, ...Array.from(rootEl.querySelectorAll('*'))];
    for (const el of candidates) {
      if (el === headingAnchor || headingAnchor.contains(el)) continue;
      if (!isElementVisible(el, checkVisibility)) continue;
      if (el.matches('script, style, svg, path, noscript')) continue;
      const text = getVisibleText(el, checkVisibility, excludedHeading);
      if (!text || text.length > 160) continue;
      if (!matchCreditDelta(text)) continue;

      const hasMatchingChild = Array.from(el.children).some((child) => {
        if (child === headingAnchor || headingAnchor.contains(child)) return false;
        if (!isElementVisible(child, checkVisibility)) return false;
        return matchCreditDelta(getVisibleText(child, checkVisibility, excludedHeading)) !== null;
      });
      if (hasMatchingChild) continue;

      if (!deltaLeaves.includes(el)) {
        deltaLeaves.push(el);
      }
    }
  }

  // 2. Isolate each activity row from its delta leaf
  if (deltaLeaves.length > 0) {
    const activities: GoogleOneActivityItem[] = [];
    const seenRows = new Set<Element>();

    for (const leaf of deltaLeaves) {
      const otherLeaves = deltaLeaves.filter((other) => other !== leaf);
      const owningSection = sectionElements.find((s) => s === leaf || s.contains(leaf)) ?? leaf;

      let rowEl: Element = leaf;
      const semanticRow = leaf.closest('tr, li, [role="row"], [role="listitem"], article');
      if (
        semanticRow &&
        (semanticRow === owningSection || owningSection.contains(semanticRow)) &&
        !otherLeaves.some((other) => semanticRow.contains(other)) &&
        !semanticRow.contains(headingAnchor)
      ) {
        rowEl = semanticRow;
      } else {
        let parent = rowEl.parentElement;
        while (parent && parent !== owningSection) {
          if (otherLeaves.some((other) => parent!.contains(other))) break;
          if (parent.contains(headingAnchor)) break;
          if (parent.matches('ul, ol, tbody, table, section, main, [role="list"], [role="table"]')) {
            break;
          }
          rowEl = parent;
          parent = rowEl.parentElement;
        }
      }

      if (seenRows.has(rowEl)) {
        continue;
      }
      seenRows.add(rowEl);

      const item = parseActivityRow(rowEl, leaf, checkVisibility);
      if (item) {
        activities.push(item);
      }
    }

    if (activities.length > 0) {
      return { state: 'has-activity', activities };
    }
  }

  // 3. ONLY set 'empty' when explicit "近期无活动" / "No recent activity" is visible inside this section
  const sectionText = sectionElements
    .map((el) => getVisibleText(el, checkVisibility, excludedHeading))
    .join(' ');
  if (EXPLICIT_EMPTY_ACTIVITY_REGEX.test(sectionText)) {
    return { state: 'empty' };
  }

  return { state: 'missing' };
}

function findAdjacentBalanceNumber(
  labelEl: Element,
  scope: Element,
  excludedNodes: ReadonlySet<Element>,
  checkVisibility: boolean,
  strictProximity: boolean,
): number | undefined {
  const isInsideExcluded = (el: Element): boolean => {
    for (const ex of excludedNodes) {
      if (ex === el || ex.contains(el)) return true;
    }
    return false;
  };

  // Check immediate siblings first (next then previous)
  const siblingsToCheck = [labelEl.nextElementSibling, labelEl.previousElementSibling];
  for (const sib of siblingsToCheck) {
    if (!sib || !isElementVisible(sib, checkVisibility) || isInsideExcluded(sib)) continue;
    const text = getVisibleText(sib, checkVisibility, excludedNodes);
    const num = parseNonNegativeNumber(text);
    if (num !== undefined) {
      return num;
    }
  }

  // Climb up to 2 wrapper levels (or 1 for broad labels) to find a standalone numeric leaf inside the balance card
  const maxDepth = strictProximity ? 1 : 2;
  let container: Element | null = labelEl.parentElement;
  for (let depth = 0; depth < maxDepth && container; depth++) {
    if (isInsideExcluded(container)) break;
    const leaves = Array.from(container.querySelectorAll('*')).filter((el) => {
      if (el === labelEl || labelEl.contains(el) || el.contains(labelEl)) return false;
      if (!isElementVisible(el, checkVisibility) || isInsideExcluded(el)) return false;
      return !Array.from(el.children).some((c) => isElementVisible(c, checkVisibility));
    });
    for (const leaf of leaves) {
      const num = parseNonNegativeNumber(getVisibleText(leaf, checkVisibility, excludedNodes));
      if (num !== undefined) {
        return num;
      }
    }
    if (container === scope) break;
    container = container.parentElement;
  }

  return undefined;
}

function extractGoogleOneBalance(
  scope: Element | null,
  excludedActivityElements: ReadonlySet<Element>,
  checkVisibility: boolean,
): number | undefined {
  if (!scope) {
    return undefined;
  }

  const isInsideExcluded = (el: Element): boolean => {
    for (const ex of excludedActivityElements) {
      if (ex === el || ex.contains(el)) return true;
    }
    return false;
  };

  // 0. Live-verified Google One AI Credits balance selector (`.QhKEod .lQRnGc` / `.lQRnGc` near `.Q8IWmd`)
  const liveBalanceNodes = Array.from(scope.querySelectorAll('.QhKEod .lQRnGc, .lQRnGc'));
  for (const node of liveBalanceNodes) {
    if (!isElementVisible(node, checkVisibility) || isInsideExcluded(node)) continue;
    const num = parseNonNegativeNumber(getVisibleText(node, checkVisibility, excludedActivityElements));
    if (num !== undefined) {
      return num;
    }
  }

  // 0b. Live-verified Google One card `.xeDjX .IvR3n .XKWnzd` where `.Q8IWmd` says "AI 点数"
  const liveLabelEl = scope.querySelector('.Q8IWmd');
  if (liveLabelEl && isElementVisible(liveLabelEl, checkVisibility) && !isInsideExcluded(liveLabelEl)) {
    const card = liveLabelEl.closest('.xeDjX, .IvR3n, .XKWnzd') ?? liveLabelEl.parentElement;
    if (card && !isInsideExcluded(card)) {
      const leaves = Array.from(card.querySelectorAll('*')).filter((el) => {
        if (el === liveLabelEl || liveLabelEl.contains(el) || el.contains(liveLabelEl)) return false;
        if (!isElementVisible(el, checkVisibility) || isInsideExcluded(el)) return false;
        return !Array.from(el.children).some((c) => isElementVisible(c, checkVisibility));
      });
      for (const leaf of leaves) {
        const num = parseNonNegativeNumber(getVisibleText(leaf, checkVisibility, excludedActivityElements));
        if (num !== undefined) {
          return num;
        }
      }
    }
  }

  const allElements = Array.from(scope.querySelectorAll('*')).filter((el) => {
    if (!isElementVisible(el, checkVisibility)) return false;
    if (el.matches('script, style, svg, path, noscript')) return false;
    if (el.closest('nav, aside, [role="navigation"]')) return false;
    if (isInsideExcluded(el)) return false;
    return true;
  });

  // 1. Strict balance label paired with adjacent/card standalone number (handles real 0!)
  for (const el of allElements) {
    if (Array.from(el.children).some((c) => isElementVisible(c, checkVisibility))) continue;
    const text = getVisibleText(el, checkVisibility, excludedActivityElements);
    if (BALANCE_STRICT_LABEL_REGEX.test(text)) {
      const found = findAdjacentBalanceNumber(
        el,
        scope,
        excludedActivityElements,
        checkVisibility,
        false,
      );
      if (found !== undefined) {
        return found;
      }
    }
  }

  // 2. Inline text patterns (label followed by number, or number followed by AI credits/点数)
  const navNodes = Array.from(scope.querySelectorAll('nav, aside, [role="navigation"]'));
  const excluded = new Set<Element>([...excludedActivityElements, ...navNodes]);
  const lines = getVisibleLines(scope, checkVisibility, excluded);

  const inlineAfterLabel =
    /(?:AI\s*点数余额|点数余额|剩余点数|可用点数|AI\s+credits?\s+balance|available\s+AI\s+credits?|AI\s+credits?\s+remaining)\s*[:：]?\s*(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)(?!\s*(?:%|年|月|日|:))/i;

  const inlineBeforeLabel =
    /(?<![+\-\u2212\d.,])(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(?:AI\s*点数(?:余额)?|AI\s+credits?(?:\s+balance|\s+available|\s+remaining)?)(?!\s*(?:活动|activity))/i;

  for (const line of lines) {
    const afterMatch = inlineAfterLabel.exec(line);
    if (afterMatch?.[1] !== undefined) {
      const parsed = parseNonNegativeNumber(afterMatch[1]);
      if (parsed !== undefined) {
        return parsed;
      }
    }
    const beforeMatch = inlineBeforeLabel.exec(line);
    if (beforeMatch?.[1] !== undefined) {
      const parsed = parseNonNegativeNumber(beforeMatch[1]);
      if (parsed !== undefined) {
        return parsed;
      }
    }
  }

  // 3. Broad label ("AI 点数" / "AI credits") paired tightly with an adjacent number
  for (const el of allElements) {
    if (Array.from(el.children).some((c) => isElementVisible(c, checkVisibility))) continue;
    const text = getVisibleText(el, checkVisibility, excludedActivityElements);
    if (BALANCE_BROAD_LABEL_REGEX.test(text)) {
      const found = findAdjacentBalanceNumber(
        el,
        scope,
        excludedActivityElements,
        checkVisibility,
        true,
      );
      if (found !== undefined) {
        return found;
      }
    }
  }

  return undefined;
}

/**
 * Pure, jsdom-safe DOM extractor for `https://one.google.com/ai/activity`.
 */
export function extractGoogleOneCreditsFromDocument(
  doc: Document,
  options: ExtractGeminiOptions = {},
): GoogleOneAiCreditsData {
  const rawUrl = getRawUrl(doc, options);
  const sourceUrl = GOOGLE_ONE_CREDITS_PAGE;
  const observedAt = options.now?.() ?? new Date().toISOString();
  const checkVisibility = options.checkVisibility ?? true;

  const accountHash = extractGoogleAccountHash(doc, checkVisibility);
  const creditsSection = findGoogleOneCreditsSection(doc, checkVisibility);

  if (detectGoogleSignedOut(doc, checkVisibility, rawUrl, creditsSection, accountHash)) {
    return {
      sourceUrl,
      status: 'signed-out',
      observedAt,
      personalActivityState: 'missing',
      familyActivityState: 'missing',
    };
  }

  const onActivityPath = isGoogleOneActivityPath(rawUrl);
  if (!onActivityPath && !creditsSection) {
    return {
      sourceUrl,
      status: 'waiting',
      observedAt,
      personalActivityState: 'missing',
      familyActivityState: 'missing',
      ...(accountHash ? { accountHash } : {}),
    };
  }

  const scope = creditsSection ?? doc.body ?? doc.documentElement;

  // Live-verified Google One personal (`.zlN9ue`) and family (`.Rvv0Je`) activity cards
  const livePersonalCard = scope?.querySelector('.zlN9ue') ?? null;
  const liveFamilyCard = scope?.querySelector('.Rvv0Je') ?? null;

  const personalAnchor =
    (livePersonalCard && isElementVisible(livePersonalCard, checkVisibility)
      ? livePersonalCard.querySelector('.wGu9ve, h2, h3, [role="heading"]') ?? livePersonalCard
      : null) ??
    (scope
      ? findActivityHeadingAnchor(
          scope,
          PERSONAL_ACTIVITY_HEADING_REGEX,
          FAMILY_ACTIVITY_HEADING_REGEX,
          checkVisibility,
        )
      : null);
  const familyAnchor =
    (liveFamilyCard && isElementVisible(liveFamilyCard, checkVisibility)
      ? liveFamilyCard.querySelector('.vlv5Cc, h2, h3, [role="heading"]') ?? liveFamilyCard
      : null) ??
    (scope
      ? findActivityHeadingAnchor(
          scope,
          FAMILY_ACTIVITY_HEADING_REGEX,
          PERSONAL_ACTIVITY_HEADING_REGEX,
          checkVisibility,
        )
      : null);

  const personalElements =
    livePersonalCard && isElementVisible(livePersonalCard, checkVisibility)
      ? [livePersonalCard]
      : scope
        ? isolateActivitySectionElements(scope, personalAnchor, familyAnchor, checkVisibility)
        : [];
  const familyElements =
    liveFamilyCard && isElementVisible(liveFamilyCard, checkVisibility)
      ? [liveFamilyCard]
      : scope
        ? isolateActivitySectionElements(scope, familyAnchor, personalAnchor, checkVisibility)
        : [];

  const personalResult = extractActivitySectionResult(
    personalElements,
    personalAnchor,
    checkVisibility,
  );
  const familyResult = extractActivitySectionResult(
    familyElements,
    familyAnchor,
    checkVisibility,
  );

  const excludedActivityElements = new Set<Element>([...personalElements, ...familyElements]);
  const balance = extractGoogleOneBalance(scope, excludedActivityElements, checkVisibility);

  const hasAnyRecognizedData =
    balance !== undefined ||
    personalResult.state !== 'missing' ||
    familyResult.state !== 'missing';

  if (hasAnyRecognizedData) {
    return {
      sourceUrl,
      status: 'available',
      observedAt,
      ...(balance !== undefined ? { balance } : {}),
      personalActivityState: personalResult.state,
      familyActivityState: familyResult.state,
      ...(personalResult.activities ? { personalActivities: personalResult.activities } : {}),
      ...(familyResult.activities ? { familyActivities: familyResult.activities } : {}),
      ...(accountHash ? { accountHash } : {}),
    };
  }

  if (isContainerLoading(scope, checkVisibility)) {
    return {
      sourceUrl,
      status: 'loading',
      observedAt,
      personalActivityState: 'missing',
      familyActivityState: 'missing',
      ...(accountHash ? { accountHash } : {}),
    };
  }

  return {
    sourceUrl,
    status: 'unrecognized',
    observedAt,
    personalActivityState: 'missing',
    familyActivityState: 'missing',
    ...(accountHash ? { accountHash } : {}),
  };
}

export type ExtractedGeminiProfile = {
  email?: string;
  nickname?: string;
  avatarUrl?: string;
  planBadge?: string;
  accountHash?: string;
  capturedAt: string;
};

function sanitizeHttpsAvatarUrl(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1024) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function normalizeGeminiPlanToken(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (/^(?:Google\s+AI\s+)?Ultra$/i.test(trimmed)) return 'ULTRA';
  if (/^(?:Google\s+AI\s+)?Pro$/i.test(trimmed)) return 'PRO';
  if (/^(?:Google\s+AI\s+)?Advanced$/i.test(trimmed)) return 'ADVANCED';
  return undefined;
}

/**
 * Extracts non-credential Google account display info (avatar, nickname, email, plan badge)
 * from any logged-in `gemini.google.com` or `one.google.com` page DOM.
 */
export function extractGeminiAccountProfileFromDocument(
  doc: Document,
  options?: { extraEmail?: string; now?: () => string; checkVisibility?: boolean },
): ExtractedGeminiProfile | null {
  const checkVisibility = options?.checkVisibility ?? true;
  const capturedAt = options?.now ? options.now() : new Date().toISOString();

  let email: string | undefined =
    options?.extraEmail && options.extraEmail.includes('@')
      ? options.extraEmail.trim()
      : undefined;
  let nickname: string | undefined;
  let avatarUrl: string | undefined;
  let planBadge: string | undefined;

  // 0. Live-verified Gemini sidebar footer (`sidenav-mavatar-footer`) & top-right Google Account (`a.gb_C`)
  const mavatarFooter = doc.querySelector('sidenav-mavatar-footer');
  if (mavatarFooter && isElementVisible(mavatarFooter, checkVisibility)) {
    const mImg = mavatarFooter.querySelector('img.mavatar-image, img[src^="https://"]');
    const mSrc = sanitizeHttpsAvatarUrl(mImg?.getAttribute('src'));
    if (mSrc && !avatarUrl) avatarUrl = mSrc;

    const mName = mavatarFooter.querySelector('span.mavatar-user-name')?.textContent?.trim();
    if (mName && !nickname) nickname = mName;

    const mTier = mavatarFooter.querySelector('span.mavatar-tier-label')?.textContent?.trim();
    if (mTier && !planBadge) {
      planBadge = normalizeGeminiPlanToken(mTier) ?? mTier.toUpperCase();
    }
  }

  const gbAccountBtn = doc.querySelector('a.gb_C[aria-label*="@"]');
  if (gbAccountBtn && isElementVisible(gbAccountBtn, checkVisibility)) {
    const label = gbAccountBtn.getAttribute('aria-label') ?? '';
    const emailMatch = /([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i.exec(label);
    if (emailMatch?.[1] && !email) {
      email = emailMatch[1].trim();
    }
    const nameMatch =
      /(?:Google\s*(?:账号|帳戶|Account)\s*[:：]\s*)?([^()\n:：,，]{1,60}?)\s*[（(]\s*[A-Z0-9._%+-]+@/i.exec(
        label,
      );
    const candidateName = nameMatch?.[1]?.trim();
    if (candidateName && !nickname && !/^(?:Google|账号|Account)$/i.test(candidateName)) {
      nickname = candidateName;
    }
    const gbImg = gbAccountBtn.querySelector('img.gb_4, img[src^="https://"]');
    const gbSrc = sanitizeHttpsAvatarUrl(gbImg?.getAttribute('src'));
    if (gbSrc && !avatarUrl) avatarUrl = gbSrc;
  }

  // 1. Inspect Google account trigger buttons carrying aria-label like "Google 账号：李白 (user@example.com)"
  const ariaAccountEls = Array.from(doc.querySelectorAll('[aria-label*="@"]'));
  for (const el of ariaAccountEls) {
    if (!isElementVisible(el, checkVisibility)) continue;
    const label = el.getAttribute('aria-label') ?? '';
    const emailMatch = /([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i.exec(label);
    if (emailMatch?.[1]) {
      if (!email) email = emailMatch[1].trim();
      // Extract nickname from "Google 账号：白 李 (email)" or "Google Account: Name (email)"
      const nameMatch =
        /(?:Google\s*(?:账号|帳戶|Account)\s*[:：]\s*)?([^()\n:：]{1,60}?)\s*[（(]\s*[A-Z0-9._%+-]+@/i.exec(
          label,
        );
      const candidateName = nameMatch?.[1]?.trim();
      if (candidateName && !/^(?:Google|账号|Account)$/i.test(candidateName)) {
        nickname = candidateName;
      }
      const img = el.querySelector('img[src^="https://"]');
      const src = sanitizeHttpsAvatarUrl(img?.getAttribute('src'));
      if (src) avatarUrl = src;
      break;
    }
  }

  // 2. Inspect Gemini bottom-left sidebar profile & open account popover (avatar + nickname + Pro badge)
  const avatarImgs = Array.from(
    doc.querySelectorAll(
      'img[src*="googleusercontent.com"], img[src*="ggpht.com"], img[alt*="头像" i], img[alt*="profile" i]',
    ),
  );
  for (const img of avatarImgs) {
    if (!isElementVisible(img, checkVisibility)) continue;
    const src = sanitizeHttpsAvatarUrl(img.getAttribute('src'));
    if (src && !avatarUrl) {
      avatarUrl = src;
    }

    // Walk up 1..4 levels to locate the compact account container (e.g. "李白\nPro" or "白 李\ntester@example.com\nPro")
    let container: Element | null = img.parentElement;
    for (let depth = 0; depth < 4 && container; depth++) {
      const rawText = (container.textContent ?? '').trim();
      if (rawText.length > 0 && rawText.length <= 160) {
        const lines = rawText
          .split(/\n+/)
          .map((l) => l.trim())
          .filter(Boolean);
        for (const line of lines) {
          const emailInLine = /([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i.exec(line);
          if (emailInLine?.[1] && !email) {
            email = emailInLine[1].trim();
            continue;
          }
          const detectedPlan = normalizeGeminiPlanToken(line);
          if (detectedPlan && !planBadge) {
            planBadge = detectedPlan;
            continue;
          }
          if (
            !nickname &&
            line.length >= 1 &&
            line.length <= 40 &&
            !/@/.test(line) &&
            !/^(?:添加其他账号|退出账号|管理您的|升级|Upgrade|Sign out|Add account|Manage your|Gemini|设置|Settings)$/i.test(
              line,
            )
          ) {
            nickname = line;
          }
        }
        if (nickname || planBadge || email) {
          break;
        }
      }
      container = container.parentElement;
    }
  }

  // 3. Fallback plan badge scan on header/sidebar
  if (!planBadge) {
    planBadge = extractGeminiPlanBadge(doc, null, checkVisibility);
  }

  const accountHash = email ? fnv1aHex64(email.toLowerCase()) : extractGoogleAccountHash(doc, checkVisibility);

  if (!email && !nickname && !avatarUrl && !planBadge) {
    return null;
  }

  return {
    ...(email ? { email } : {}),
    ...(nickname ? { nickname } : {}),
    ...(avatarUrl ? { avatarUrl } : {}),
    ...(planBadge ? { planBadge } : {}),
    ...(accountHash ? { accountHash } : {}),
    capturedAt,
  };
}
