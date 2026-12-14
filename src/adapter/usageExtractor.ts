// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

/**
 * Treat one visible quota card as the unit of extraction. A date or a count in
 * the adjacent card must never complete a partial reading. Keep ambiguous values
 * absent and retain the original reset label if the time zone is unknown.
 */
import type {
  UsageMetric,
  UsageMetricId,
  UsageMetricPeriod,
  UsageMetricUnit,
  UsageReadState,
  UsageSnapshotV1,
} from '../shared/types';
import {
  AUTHENTICATED_WORKSPACE_SELECTORS,
  detectPeriod,
  hasResetKeyword,
  isUsageContainerHeading,
  LOADING_SELECTORS,
  LOADING_TEXT_PATTERNS,
  matchMetricId,
  METRIC_BLOCK_SELECTORS,
  normalizeWhitespace,
  parseResetTime,
  SIGNED_OUT_BUTTON_PATTERNS,
  SIGNED_OUT_HEADING_PATTERNS,
  SIGNED_OUT_PATHS,
  stripResetPrefix,
  USAGE_HEADING_SELECTORS,
} from './localeAliases';

export type ExtractUsageOptions = {
  now?: () => string;
  checkVisibility?: boolean;
};

export type ExtractionResult = {
  state: UsageReadState;
  snapshot?: UsageSnapshotV1;
  container?: Element | null;
  accountHash?: string;
  note?: string;
};

const INTERACTIVE_NAV_SELECTOR = 'button, a, input, select, textarea, [role="tab"], [role="menuitem"], [role="option"]';
const NUM_PATTERN = '(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?';
const COUNT_UNITS_PATTERN = '(?:次|times?|requests?|messages?|queries?|images?|generations?)';
const CREDIT_UNITS_PATTERN = '(?:credits?|积分)';

const EMPTY_ELEMENT_SET = new Set<Element>();

function getSpacedVisibleText(el: Element, checkVisibility: boolean): string {
  return normalizeWhitespace(collectVisibleTextExcluding(el, EMPTY_ELEMENT_SET, checkVisibility));
}

type ScaledDecimal = {
  value: bigint;
  scale: number;
};

function parseScaledDecimal(raw: string | undefined): ScaledDecimal | null {
  if (raw === undefined) {
    return null;
  }
  const cleaned = raw.replace(/,/g, '').trim();
  const match = /^(\d+)(?:\.(\d+))?$/.exec(cleaned);
  if (!match || match[1] === undefined) {
    return null;
  }
  const intPart = match[1].replace(/^0+(?=\d)/, '');
  const fracPart = (match[2] ?? '').replace(/0+$/, '');
  return {
    value: BigInt(intPart + fracPart),
    scale: fracPart.length,
  };
}

function formatScaledDecimal(scaled: ScaledDecimal): string {
  if (scaled.value <= 0n) {
    return '0';
  }
  if (scaled.scale === 0) {
    return scaled.value.toString();
  }
  const raw = scaled.value.toString().padStart(scaled.scale + 1, '0');
  const intPart = raw.slice(0, raw.length - scaled.scale);
  const fracPart = raw.slice(raw.length - scaled.scale).replace(/0+$/, '');
  return fracPart ? `${intPart}.${fracPart}` : intPart;
}

/**
 * Normalizes a numeric string (stripping commas and redundant leading/trailing zeros)
 * without converting through IEEE-754 Number, preserving arbitrary precision.
 */
export function normalizeNumericString(raw: string | undefined): string | null {
  const parsed = parseScaledDecimal(raw);
  if (!parsed) {
    return null;
  }
  return formatScaledDecimal(parsed);
}

function compareScaled(a: ScaledDecimal, b: ScaledDecimal): number {
  const maxScale = Math.max(a.scale, b.scale);
  const av = a.value * 10n ** BigInt(maxScale - a.scale);
  const bv = b.value * 10n ** BigInt(maxScale - b.scale);
  if (av < bv) return -1;
  if (av > bv) return 1;
  return 0;
}

function subtractClampZero(aRaw: string, bRaw: string): string | null {
  const a = parseScaledDecimal(aRaw);
  const b = parseScaledDecimal(bRaw);
  if (!a || !b) {
    return null;
  }
  const maxScale = Math.max(a.scale, b.scale);
  const av = a.value * 10n ** BigInt(maxScale - a.scale);
  const bv = b.value * 10n ** BigInt(maxScale - b.scale);
  const diff = av > bv ? av - bv : 0n;
  return formatScaledDecimal({ value: diff, scale: maxScale });
}

function parseTokenIntegerString(numRaw: string | undefined, compactSuffix?: string): string | null {
  const parsed = parseScaledDecimal(numRaw);
  if (!parsed) {
    return null;
  }

  let powerOfTen = 0;
  if (compactSuffix) {
    const suffix = compactSuffix.trim().toLowerCase();
    if (suffix === '万' || suffix === '萬') {
      powerOfTen = 4;
    } else if (suffix === '亿' || suffix === '億') {
      powerOfTen = 8;
    } else if (suffix === 'k') {
      powerOfTen = 3;
    } else if (suffix === 'm') {
      powerOfTen = 6;
    } else if (suffix === 'b') {
      powerOfTen = 9;
    } else {
      return null;
    }
  }

  if (parsed.scale === 0) {
    const result = parsed.value * 10n ** BigInt(powerOfTen);
    return result.toString();
  }

  if (powerOfTen >= parsed.scale) {
    const result = parsed.value * 10n ** BigInt(powerOfTen - parsed.scale);
    return result.toString();
  }

  // Fractional token count after applying suffix: round half-up to nearest integer
  const divisor = 10n ** BigInt(parsed.scale - powerOfTen);
  const rounded = (parsed.value + divisor / 2n) / divisor;
  return rounded.toString();
}

/**
 * Checks whether an element is visible without relying on `getBoundingClientRect()`,
 * ensuring reliable behavior in both real browsers and jsdom.
 */
export function isElementVisible(el: Element | null, checkVisibility = true): boolean {
  if (!el) {
    return false;
  }
  if (!checkVisibility) {
    return true;
  }

  const view = el.ownerDocument?.defaultView;
  let current: Element | null = el;

  while (current) {
    if (current.hasAttribute('hidden')) {
      return false;
    }
    if (current.getAttribute('aria-hidden') === 'true') {
      return false;
    }

    const htmlEl = current as HTMLElement;
    if (htmlEl.style) {
      if (
        htmlEl.style.display === 'none' ||
        htmlEl.style.visibility === 'hidden' ||
        htmlEl.style.visibility === 'collapse' ||
        htmlEl.style.opacity === '0'
      ) {
        return false;
      }
    }

    if (view && typeof view.getComputedStyle === 'function') {
      try {
        const computed = view.getComputedStyle(current);
        if (
          computed.display === 'none' ||
          computed.visibility === 'hidden' ||
          computed.visibility === 'collapse' ||
          computed.opacity === '0'
        ) {
          return false;
        }
      } catch {
        // Ignore computed style errors on detached nodes
      }
    }

    current = current.parentElement;
  }

  return true;
}

function isInteractiveNavElement(el: Element): boolean {
  return el.matches(INTERACTIVE_NAV_SELECTOR);
}

function getAriaLabelText(el: Element, doc: Document): string {
  const direct = el.getAttribute('aria-label');
  if (direct && direct.trim()) {
    return normalizeWhitespace(direct);
  }
  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy && labelledBy.trim()) {
    const parts: string[] = [];
    for (const id of labelledBy.trim().split(/\s+/)) {
      const target = doc.getElementById(id);
      if (target?.textContent) {
        parts.push(normalizeWhitespace(target.textContent));
      }
    }
    return normalizeWhitespace(parts.join(' '));
  }
  return '';
}

function climbFromHeadingToContainer(heading: Element, doc: Document): Element {
  const headingText = normalizeWhitespace(heading.textContent ?? '');
  let current: Element | null = heading.parentElement;
  let best: Element | null = null;

  while (current && current !== doc.body && current !== doc.documentElement) {
    if (
      current.matches(
        '[data-usage-container], [role="tabpanel"], [role="dialog"], main, section, article',
      )
    ) {
      // Avoid picking a tiny header-only wrapper that lacks metric content if parent is a panel
      const currentText = normalizeWhitespace(current.textContent ?? '');
      if (currentText !== headingText || !current.parentElement || current.parentElement === doc.body) {
        return current;
      }
    }

    const currentText = normalizeWhitespace(current.textContent ?? '');
    if (!best && currentText.length > headingText.length) {
      best = current;
    }

    current = current.parentElement;
  }

  return best ?? heading.parentElement ?? heading;
}

/**
 * Searches the visible DOM for the ChatGPT Usage / 用量 container element.
 */
export function findUsageContainer(doc: Document, checkVisibility = true): Element | null {
  const root = doc.body ?? doc.documentElement;
  if (!root) {
    return null;
  }

  // 1. Explicit container attributes (excluding single metric cards and nav buttons)
  const explicitCandidates = Array.from(
    root.querySelectorAll('[data-usage-container], [data-testid*="usage" i]'),
  ).filter((el) => {
    if (!isElementVisible(el, checkVisibility)) return false;
    if (isInteractiveNavElement(el)) return false;
    if (el.hasAttribute('data-usage-metric') || el.hasAttribute('data-metric-id')) return false;
    const testId = (el.getAttribute('data-testid') ?? '').toLowerCase();
    if (
      testId.includes('tab') ||
      testId.includes('nav') ||
      testId.includes('button') ||
      testId.includes('card') ||
      testId.includes('item') ||
      testId.includes('metric')
    ) {
      return false;
    }
    return true;
  });

  if (explicitCandidates.length > 0) {
    // Prefer a candidate inside a visible dialog, otherwise outermost explicit container
    const inDialog = explicitCandidates.find((el) => el.closest('[role="dialog"]') !== null);
    if (inDialog) {
      return inDialog;
    }
    const outermost = explicitCandidates.find(
      (el) => !explicitCandidates.some((other) => other !== el && other.contains(el)),
    );
    if (outermost) {
      return outermost;
    }
  }

  // 2. Prioritize visible settings dialogs, tabpanels, main, and sections with matching headings or ARIA labels
  const scopeSelectors = ['[role="dialog"]', '[role="tabpanel"]', 'main', 'section', 'article'];
  const scopes: Element[] = [];
  for (const sel of scopeSelectors) {
    for (const el of Array.from(root.querySelectorAll(sel))) {
      if (isElementVisible(el, checkVisibility)) {
        scopes.push(el);
      }
    }
  }

  // Check aria-label / aria-labelledby on scopes first (prefer narrowest matching tabpanel/section over whole dialog)
  const ariaMatches = scopes.filter((scope) => {
    const label = getAriaLabelText(scope, doc);
    return label !== '' && isUsageContainerHeading(label);
  });
  if (ariaMatches.length > 0) {
    const narrowest = ariaMatches.find(
      (el) => !ariaMatches.some((other) => other !== el && el.contains(other)),
    );
    if (narrowest) {
      return narrowest;
    }
  }

  // Check visible headings inside dialogs first, then anywhere in the document
  const headingSelector = USAGE_HEADING_SELECTORS.join(', ');
  const dialogHeadings: Element[] = [];
  const otherHeadings: Element[] = [];

  for (const heading of Array.from(root.querySelectorAll(headingSelector))) {
    if (!isElementVisible(heading, checkVisibility)) continue;
    if (isInteractiveNavElement(heading)) continue;
    const text = normalizeWhitespace(heading.textContent ?? '');
    if (!isUsageContainerHeading(text)) continue;

    if (heading.closest('[role="dialog"]')) {
      dialogHeadings.push(heading);
    } else {
      otherHeadings.push(heading);
    }
  }

  const chosenHeading = dialogHeadings[0] ?? otherHeadings[0];
  if (chosenHeading) {
    return climbFromHeadingToContainer(chosenHeading, doc);
  }

  return null;
}

function hasExplicitSignedOutPrompt(scope: Element, checkVisibility: boolean): boolean {
  const buttons = Array.from(
    scope.querySelectorAll('button, a, [role="button"], [data-testid="login-button"]'),
  );
  const hasLoginButton = buttons.some((el) => {
    if (!isElementVisible(el, checkVisibility)) return false;
    if (el.getAttribute('data-testid') === 'login-button') return true;
    const text = normalizeWhitespace(el.textContent ?? '');
    return SIGNED_OUT_BUTTON_PATTERNS.some((pattern) => pattern.test(text));
  });

  if (!hasLoginButton) {
    return false;
  }

  const headings = Array.from(
    scope.querySelectorAll('h1, h2, h3, h4, [role="heading"], p, [data-testid*="title" i]'),
  );
  const hasLoginHeading = headings.some((el) => {
    if (!isElementVisible(el, checkVisibility)) return false;
    const text = normalizeWhitespace(el.textContent ?? '');
    return SIGNED_OUT_HEADING_PATTERNS.some((pattern) => pattern.test(text));
  });

  return hasLoginHeading;
}

function detectSignedOut(
  doc: Document,
  checkVisibility: boolean,
  usageContainer: Element | null,
): boolean {
  // Check explicit auth/login pathnames
  const pathname = (doc.location?.pathname ?? '').toLowerCase();
  if (SIGNED_OUT_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return true;
  }

  // If usage container is visible, never false-positive unless the container itself explicitly asks to log in
  if (usageContainer) {
    return hasExplicitSignedOutPrompt(usageContainer, checkVisibility);
  }

  const root = doc.body ?? doc.documentElement;
  if (!root) {
    return false;
  }

  // Check for an explicit blocking login modal dialog
  const dialogs = Array.from(root.querySelectorAll('[role="dialog"]')).filter((el) =>
    isElementVisible(el, checkVisibility),
  );
  if (dialogs.some((dialog) => hasExplicitSignedOutPrompt(dialog, checkVisibility))) {
    return true;
  }

  // Check for visible authenticated workspace chrome; if present, user is signed in
  const hasAuthenticatedChrome = AUTHENTICATED_WORKSPACE_SELECTORS.some((selector) =>
    Array.from(root.querySelectorAll(selector)).some((el) => isElementVisible(el, checkVisibility)),
  );
  if (hasAuthenticatedChrome) {
    return false;
  }

  // Check for explicit login CTA (e.g. login button + absence of authenticated workspace)
  const loginButtons = Array.from(
    root.querySelectorAll('[data-testid="login-button"], button, a, [role="button"]'),
  ).filter((el) => {
    if (!isElementVisible(el, checkVisibility)) return false;
    if (el.getAttribute('data-testid') === 'login-button') return true;
    const text = normalizeWhitespace(el.textContent ?? '');
    return SIGNED_OUT_BUTTON_PATTERNS.some((pattern) => pattern.test(text));
  });

  return loginButtons.length > 0;
}

function isContainerLoading(container: Element, checkVisibility: boolean): boolean {
  if (
    container.getAttribute('aria-busy') === 'true' &&
    isElementVisible(container, checkVisibility)
  ) {
    return true;
  }

  const loadingSelector = LOADING_SELECTORS.join(', ');
  const loadingNodes = Array.from(container.querySelectorAll(loadingSelector));
  if (loadingNodes.some((el) => isElementVisible(el, checkVisibility))) {
    return true;
  }

  // Indeterminate progressbar (without aria-valuenow) indicates loading
  const indeterminateProgress = Array.from(
    container.querySelectorAll('[role="progressbar"]:not([aria-valuenow])'),
  );
  if (indeterminateProgress.some((el) => isElementVisible(el, checkVisibility))) {
    return true;
  }

  // Check short visible leaf text nodes for explicit "Loading" / "加载中"
  const candidates = Array.from(container.querySelectorAll('p, span, div, h2, h3, h4, [role="status"]'));
  for (const el of candidates) {
    if (el.children.length > 0) continue;
    if (!isElementVisible(el, checkVisibility)) continue;
    const text = normalizeWhitespace(el.textContent ?? '');
    if (text && LOADING_TEXT_PATTERNS.some((pattern) => pattern.test(text))) {
      return true;
    }
  }

  const ownText = normalizeWhitespace(container.textContent ?? '');
  return LOADING_TEXT_PATTERNS.some((pattern) => pattern.test(ownText));
}

function getMetricAnchorKey(el: Element): string | null {
  const explicitAttr = el.getAttribute('data-usage-metric') ?? el.getAttribute('data-metric-id');
  const text = normalizeWhitespace(el.textContent ?? '');
  const matched = matchMetricId(text, explicitAttr);
  if (!matched) {
    return null;
  }
  const periodInfo = detectPeriod(text);
  return `${matched.id}::${periodInfo.period}`;
}

function isHeadingOrLabelElement(el: Element): boolean {
  return el.matches(
    'h1, h2, h3, h4, h5, h6, [role="heading"], dt, th, strong, label, [data-testid*="title" i], [data-testid*="label" i], [data-metric-label]',
  );
}

function findMetricLabelAnchors(root: Element, checkVisibility: boolean): Element[] {
  const allElements = Array.from(root.querySelectorAll('*')).filter((el) =>
    isElementVisible(el, checkVisibility),
  );

  const candidates: Element[] = [];

  for (const el of allElements) {
    if (el.matches('time, [data-testid*="reset" i], [data-reset-time], svg, path, script, style')) {
      continue;
    }
    if (el.closest('time, [data-testid*="reset" i], [data-reset-time]')) {
      continue;
    }

    const explicitAttr = el.getAttribute('data-usage-metric') ?? el.getAttribute('data-metric-id');
    const text = normalizeWhitespace(el.textContent ?? '');
    if (!text && !explicitAttr) continue;

    // Ignore container-level title headings like "Usage" / "用量" unless also a metric
    if (!explicitAttr && isUsageContainerHeading(text) && !matchMetricId(text)) {
      continue;
    }

    // Ignore reset-time lines so "Resets weekly" isn't treated as a metric anchor
    if (!explicitAttr && hasResetKeyword(text) && !isHeadingOrLabelElement(el)) {
      continue;
    }

    const matched = matchMetricId(text, explicitAttr);
    if (!matched) continue;

    // Only consider leaf-most matching elements (no visible descendant matches a metric)
    const hasMatchingChild = Array.from(el.children).some((child) => {
      if (!isElementVisible(child, checkVisibility)) return false;
      const childAttr =
        child.getAttribute('data-usage-metric') ?? child.getAttribute('data-metric-id');
      const childText = normalizeWhitespace(child.textContent ?? '');
      return matchMetricId(childText, childAttr) !== null;
    });
    if (hasMatchingChild) continue;

    // Reject long descriptive prose unless it's an explicit heading or short label
    if (!explicitAttr && !isHeadingOrLabelElement(el) && text.length > 48) {
      continue;
    }

    candidates.push(el);
  }

  // Filter out secondary prose mentions inside the same tight parent when a heading anchor already exists
  return candidates.filter((el) => {
    if (isHeadingOrLabelElement(el)) return true;
    const parent = el.parentElement;
    if (!parent) return true;
    const elKey = getMetricAnchorKey(el);
    const hasSiblingHeadingSameMetric = candidates.some(
      (other) =>
        other !== el &&
        other.parentElement === parent &&
        isHeadingOrLabelElement(other) &&
        getMetricAnchorKey(other) === elKey,
    );
    return !hasSiblingHeadingSameMetric;
  });
}

function canSplitBlockIntoDistinctSubBlocks(block: Element, checkVisibility: boolean): Element[] | null {
  const anchors = findMetricLabelAnchors(block, checkVisibility);
  if (anchors.length < 2) {
    return null;
  }

  const distinctKeys = new Set(anchors.map((a) => getMetricAnchorKey(a)).filter(Boolean));
  if (distinctKeys.size < 2) {
    return null;
  }

  const subBlocks: Element[] = [];
  for (const anchor of anchors) {
    let candidate: Element = anchor;
    let parent = candidate.parentElement;
    while (parent && parent !== block) {
      const containsOtherAnchor = anchors.some((other) => other !== anchor && parent!.contains(other));
      if (containsOtherAnchor) {
        break;
      }
      candidate = parent;
      parent = candidate.parentElement;
    }
    if (!subBlocks.includes(candidate)) {
      subBlocks.push(candidate);
    }
  }

  return subBlocks.length >= 2 ? subBlocks : null;
}

/**
 * Partitions a Usage container into strictly isolated per-metric DOM blocks so values,
 * units, periods, and reset times can never leak across sibling cards.
 */
export function partitionMetricBlocks(container: Element, checkVisibility = true): Element[] {
  // 1. Collect explicit [data-usage-metric] / [data-metric-id] elements
  const claimedBlocks: Element[] = [];
  const explicitBlocks = Array.from(
    container.querySelectorAll('[data-usage-metric], [data-metric-id]'),
  ).filter((el) => isElementVisible(el, checkVisibility));

  if (explicitBlocks.length > 0) {
    const leafExplicit = explicitBlocks.filter(
      (el) => !explicitBlocks.some((other) => other !== el && el.contains(other)),
    );
    for (const block of leafExplicit) {
      const split = canSplitBlockIntoDistinctSubBlocks(block, checkVisibility);
      if (split) {
        claimedBlocks.push(...split);
      } else {
        claimedBlocks.push(block);
      }
    }
  }

  // 2. Collect semantic card containers (article, section, [role="region"], li, tr, card testids) not overlapping explicit blocks
  const semanticSelector = METRIC_BLOCK_SELECTORS.join(', ');
  const semanticCandidates = Array.from(container.querySelectorAll(semanticSelector)).filter(
    (el) =>
      el !== container &&
      isElementVisible(el, checkVisibility) &&
      !claimedBlocks.some((b) => b === el || b.contains(el) || el.contains(b)),
  );

  const leafSemanticWithMetrics = semanticCandidates.filter((el) => {
    const hasChildSemanticWithMetric = semanticCandidates.some((other) => {
      if (other === el || !el.contains(other)) return false;
      const otherText = getSpacedVisibleText(other, checkVisibility);
      return matchMetricId(otherText) !== null;
    });
    if (hasChildSemanticWithMetric) return false;
    const text = getSpacedVisibleText(el, checkVisibility);
    return matchMetricId(text) !== null;
  });

  for (const block of leafSemanticWithMetrics) {
    const split = canSplitBlockIntoDistinctSubBlocks(block, checkVisibility);
    if (split) {
      claimedBlocks.push(...split);
    } else {
      claimedBlocks.push(block);
    }
  }

  // 3. Also isolate any remaining unclaimed metric anchors in generic <div> layouts alongside semantic blocks
  const allAnchors = findMetricLabelAnchors(container, checkVisibility);
  const unclaimedAnchors = allAnchors.filter(
    (anchor) => !claimedBlocks.some((b) => b === anchor || b.contains(anchor)),
  );

  if (unclaimedAnchors.length === 1 && claimedBlocks.length === 0) {
    let candidate = unclaimedAnchors[0];
    if (candidate) {
      while (candidate.parentElement && candidate.parentElement !== container) {
        candidate = candidate.parentElement;
      }
      claimedBlocks.push(candidate.parentElement === container ? container : candidate);
    }
  } else if (unclaimedAnchors.length > 0) {
    const extraBlocks: Element[] = [];
    for (const anchor of unclaimedAnchors) {
      let candidate: Element = anchor;
      let parent = candidate.parentElement;
      while (parent && parent !== container) {
        const containsOtherAnchor = allAnchors.some(
          (other) => other !== anchor && parent!.contains(other),
        );
        const overlapsClaimed = claimedBlocks.some(
          (b) => b === parent || parent!.contains(b) || b.contains(parent!),
        );
        if (containsOtherAnchor || overlapsClaimed) {
          break;
        }
        candidate = parent;
        parent = candidate.parentElement;
      }
      if (!extraBlocks.includes(candidate)) {
        extraBlocks.push(candidate);
      }
    }
    const filteredExtra = extraBlocks.filter(
      (b) => !extraBlocks.some((other) => other !== b && b.contains(other)),
    );
    claimedBlocks.push(...filteredExtra);
  }

  return claimedBlocks.filter(
    (b) => !claimedBlocks.some((other) => other !== b && b.contains(other)),
  );
}

function extractResetFromBlock(
  block: Element,
  checkVisibility: boolean,
): { resetAt?: string; resetLabel?: string; resetNodes: Set<Element> } {
  const resetNodes = new Set<Element>();

  // 1. Look for explicit <time> inside this block
  const timeEl = Array.from(block.querySelectorAll('time')).find((el) =>
    isElementVisible(el, checkVisibility),
  );
  if (timeEl) {
    const dateTimeAttr = timeEl.getAttribute('datetime');
    // Include parent reset container if it only holds the reset label + <time>
    const parent = timeEl.parentElement;
    let rawText = getSpacedVisibleText(timeEl, checkVisibility);
    if (parent && parent !== block) {
      const parentText = getSpacedVisibleText(parent, checkVisibility);
      if (hasResetKeyword(parentText) && parentText.length <= 120) {
        rawText = parentText;
        resetNodes.add(parent);
      }
    }
    resetNodes.add(timeEl);

    const cleaned = stripResetPrefix(rawText) || getSpacedVisibleText(timeEl, checkVisibility);
    const parsed = parseResetTime(cleaned, dateTimeAttr);
    return {
      resetAt: parsed.resetAt,
      resetLabel: parsed.resetLabel || undefined,
      resetNodes,
    };
  }

  // 2. Look for explicit reset-time attribute/testid or leaf elements containing reset keywords
  const explicitResetEls = Array.from(
    block.querySelectorAll('[data-reset-time], [data-testid*="reset" i]'),
  ).filter((el) => isElementVisible(el, checkVisibility));

  const target = explicitResetEls[0];
  if (target) {
    resetNodes.add(target);
    const cleaned = stripResetPrefix(target.textContent ?? '');
    if (cleaned) {
      const parsed = parseResetTime(cleaned);
      return {
        resetAt: parsed.resetAt,
        resetLabel: parsed.resetLabel || undefined,
        resetNodes,
      };
    }
  }

  // 3. Scan visible elements inside block for a dedicated reset-time element
  const descendants = Array.from(block.querySelectorAll('*')).filter((el) =>
    isElementVisible(el, checkVisibility),
  );
  const resetMatches: Element[] = [];
  for (const el of descendants) {
    const text = getSpacedVisibleText(el, checkVisibility);
    if (!text || !hasResetKeyword(text)) continue;
    // Skip elements that wrap the whole metric value too
    const hasChildReset = Array.from(el.children).some(
      (c) =>
        isElementVisible(c, checkVisibility) &&
        hasResetKeyword(getSpacedVisibleText(c, checkVisibility)),
    );
    if (hasChildReset) continue;
    resetMatches.push(el);
  }

  const resetEl = resetMatches[0];
  if (resetEl) {
    const ownText = getSpacedVisibleText(resetEl, checkVisibility);
    let cleaned = stripResetPrefix(ownText);

    // Handle split layout: <span>重置时间</span><span>2026年5月12日 08:00 北京时间</span>
    if (!cleaned && resetEl.nextElementSibling && isElementVisible(resetEl.nextElementSibling, checkVisibility)) {
      const sibling = resetEl.nextElementSibling;
      cleaned = stripResetPrefix(getSpacedVisibleText(sibling, checkVisibility));
      resetNodes.add(sibling);
    }

    resetNodes.add(resetEl);
    if (cleaned) {
      const parsed = parseResetTime(cleaned);
      return {
        resetAt: parsed.resetAt,
        resetLabel: parsed.resetLabel || undefined,
        resetNodes,
      };
    }
  }

  return { resetNodes };
}

function collectVisibleTextExcluding(
  node: Node,
  excludedNodes: Set<Element>,
  checkVisibility: boolean,
): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent ?? '';
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return '';
  }
  const el = node as Element;
  if (excludedNodes.has(el)) {
    return '';
  }
  if (!isElementVisible(el, checkVisibility)) {
    return '';
  }
  if (el.matches('script, style, svg, noscript')) {
    return '';
  }

  const parts: string[] = [];
  for (const child of Array.from(el.childNodes)) {
    const piece = collectVisibleTextExcluding(child, excludedNodes, checkVisibility);
    if (piece.trim()) {
      parts.push(piece);
    }
  }
  return parts.join(' ');
}

function splitInlineResetClause(text: string): {
  metricText: string;
  inlineResetText?: string;
} {
  const match =
    /(?:[·•|；;\n]\s*)?((?:重置时间|下次重置|重置于|刷新时间|恢复时间|reset\s+time|resets?\s+(?:at|on|in)|refreshes?\s+(?:at|on|in)|renews?\s+(?:at|on|in))\s*[:：]?.*)$/i.exec(
      text,
    );
  if (!match || match.index === undefined || match[1] === undefined) {
    return { metricText: text };
  }
  return {
    metricText: normalizeWhitespace(text.slice(0, match.index)),
    inlineResetText: normalizeWhitespace(match[1]),
  };
}

type ProgressbarInfo = {
  valueNow?: string;
  valueMax?: string;
  valueText?: string;
};

function extractProgressbarFromBlock(
  block: Element,
  checkVisibility: boolean,
): ProgressbarInfo | null {
  const bar = Array.from(block.querySelectorAll('[role="progressbar"]')).find((el) =>
    isElementVisible(el, checkVisibility),
  );
  if (!bar) {
    return null;
  }

  const rawNow = bar.getAttribute('aria-valuenow');
  const rawMax = bar.getAttribute('aria-valuemax');
  const rawText = bar.getAttribute('aria-valuetext');

  const valueNow = rawNow !== null ? (normalizeNumericString(rawNow) ?? undefined) : undefined;
  const valueMax = rawMax !== null ? (normalizeNumericString(rawMax) ?? undefined) : undefined;
  const valueText = rawText ? normalizeWhitespace(rawText) : undefined;

  if (valueNow === undefined && valueMax === undefined && valueText === undefined) {
    return null;
  }
  return { valueNow, valueMax, valueText };
}

type ExtractedNumeric = {
  unit: UsageMetricUnit;
  used?: string;
  limit?: string;
  remaining?: string;
};

function canAdoptProgressbarLimit(
  value: string,
  progressbar: ProgressbarInfo | null,
): string | undefined {
  if (!progressbar?.valueMax) {
    return undefined;
  }
  const maxScaled = parseScaledDecimal(progressbar.valueMax);
  const valScaled = parseScaledDecimal(value);
  if (!maxScaled || !valScaled || maxScaled.value <= 0n) {
    return undefined;
  }
  // If aria-valuenow matches our extracted value, the progressbar uses the exact same unit/scale
  if (progressbar.valueNow !== undefined) {
    const nowScaled = parseScaledDecimal(progressbar.valueNow);
    if (nowScaled && compareScaled(nowScaled, valScaled) === 0 && compareScaled(maxScaled, valScaled) >= 0) {
      return progressbar.valueMax;
    }
    return undefined;
  }
  // Without aria-valuenow, avoid mistaking a default 0..100 percentage bar for a count limit
  if (compareScaled(maxScaled, valScaled) < 0) {
    return undefined;
  }
  if (progressbar.valueMax === '100' && value !== '100') {
    return undefined;
  }
  return progressbar.valueMax;
}

function extractNumericFromText(
  text: string,
  metricId: UsageMetricId,
  progressbar: ProgressbarInfo | null,
): ExtractedNumeric | null {
  const normalized = normalizeWhitespace(text);
  if (!normalized) {
    return null;
  }

  const hasExplicitTokenUnit = /\btokens?\b/i.test(normalized);
  const hasExplicitCreditUnit = new RegExp(CREDIT_UNITS_PATTERN, 'i').test(normalized);

  // 1. Token usage extraction (requires confirmed "Token"/"Tokens" unit in block!)
  if (metricId === 'token-usage' || hasExplicitTokenUnit) {
    if (!hasExplicitTokenUnit) {
      // Unit cannot be confirmed -> skip numeric inference!
      return null;
    }

    // Ratio token usage: "1,250,000 / 5,000,000 tokens used" or remaining
    const tokenRatioUsed = new RegExp(
      `(?:(?:已用|已使用|used)\\s*[:：]?\\s*)?(${NUM_PATTERN})\\s*([万萬亿億kmb])?\\s*(?:/|of)\\s*(${NUM_PATTERN})\\s*([万萬亿億kmb])?\\s*tokens?\\s*(?:已用|已使用|used)?`,
      'i',
    ).exec(normalized);
    if (tokenRatioUsed && /(?:已用|已使用|\bused\b)/i.test(normalized)) {
      const used = parseTokenIntegerString(tokenRatioUsed[1], tokenRatioUsed[2]);
      const limit = parseTokenIntegerString(tokenRatioUsed[3], tokenRatioUsed[4]);
      if (used !== null && limit !== null) {
        return {
          unit: 'tokens',
          used,
          limit,
          remaining: subtractClampZero(limit, used) ?? undefined,
        };
      }
    }

    const tokenRatioRem = new RegExp(
      `(?:(?:剩余|可用|remaining|left)\\s*[:：]?\\s*)?(${NUM_PATTERN})\\s*([万萬亿億kmb])?\\s*(?:/|of)\\s*(${NUM_PATTERN})\\s*([万萬亿億kmb])?\\s*tokens?`,
      'i',
    ).exec(normalized);
    if (tokenRatioRem && /(?:剩余|可用|\bremaining\b|\bleft\b)/i.test(normalized)) {
      const remaining = parseTokenIntegerString(tokenRatioRem[1], tokenRatioRem[2]);
      const limit = parseTokenIntegerString(tokenRatioRem[3], tokenRatioRem[4]);
      if (remaining !== null && limit !== null) {
        return { unit: 'tokens', remaining, limit };
      }
    }

    // Remaining tokens only: "剩余 50,000 Token" / "50,000 tokens remaining"
    const tokenRemRegex = new RegExp(
      `(?:(?:剩余|可用|remaining)\\s*[:：]?\\s*(${NUM_PATTERN})\\s*([万萬亿億kmb])?\\s*(?:tokens?)?|(${NUM_PATTERN})\\s*([万萬亿億kmb])?\\s*tokens?\\s*(?:剩余|可用|remaining|left))`,
      'i',
    );
    const tokenRemMatch = tokenRemRegex.exec(normalized);
    if (tokenRemMatch && /(?:剩余|可用|\bremaining\b|\bleft\b)/i.test(normalized)) {
      const rawNum = tokenRemMatch[1] ?? tokenRemMatch[3];
      const suffix = tokenRemMatch[2] ?? tokenRemMatch[4];
      const remaining = parseTokenIntegerString(rawNum, suffix);
      if (remaining !== null) {
        return { unit: 'tokens', remaining };
      }
    }

    // Used tokens: "本周已用 1,250,000 Token", "125 万 Token", "Monthly tokens used: 6,800,000", "Weekly tokens: 0"
    const tokenUsedAfterNum = new RegExp(
      `(${NUM_PATTERN})\\s*([万萬亿億kmb])?\\s*tokens?\\b`,
      'i',
    ).exec(normalized);
    if (tokenUsedAfterNum) {
      const used = parseTokenIntegerString(tokenUsedAfterNum[1], tokenUsedAfterNum[2]);
      if (used !== null) {
        return { unit: 'tokens', used };
      }
    }

    const tokenUsedAfterLabel = new RegExp(
      `tokens?(?:\\s*(?:used|usage|用量|已用))?\\s*[:：]?\\s*(${NUM_PATTERN})\\s*([万萬亿億kmb])?(?!\\s*[-–]?\\s*(?:days?|hours?|hrs?|minutes?|mins?|天|小时|分钟))`,
      'i',
    ).exec(normalized);
    if (tokenUsedAfterLabel) {
      const used = parseTokenIntegerString(tokenUsedAfterLabel[1], tokenUsedAfterLabel[2]);
      if (used !== null) {
        return { unit: 'tokens', used };
      }
    }

    const tokenUsedByUsedKeyword = new RegExp(
      `(?:本周已用|本月已用|已用|已使用|\\bused\\b)\\s*[:：]?\\s*(${NUM_PATTERN})\\s*([万萬亿億kmb])?(?!\\s*[-–]?\\s*(?:days?|hours?|hrs?|minutes?|mins?|天|小时|分钟|%))`,
      'i',
    ).exec(normalized);
    if (tokenUsedByUsedKeyword) {
      const used = parseTokenIntegerString(tokenUsedByUsedKeyword[1], tokenUsedByUsedKeyword[2]);
      if (used !== null) {
        return { unit: 'tokens', used };
      }
    }

    return null;
  }

  // 2. Credits extraction
  if (hasExplicitCreditUnit) {
    const creditUsedRatio = new RegExp(
      `(?:(?:已用|已使用|used)\\s*[:：]?\\s*(${NUM_PATTERN})\\s*(?:/|of)\\s*(${NUM_PATTERN})\\s*${CREDIT_UNITS_PATTERN}?|(${NUM_PATTERN})\\s*(?:/|of)\\s*(${NUM_PATTERN})\\s*${CREDIT_UNITS_PATTERN}\\s*(?:已用|已使用|used))`,
      'i',
    ).exec(normalized);
    if (creditUsedRatio) {
      const used = normalizeNumericString(creditUsedRatio[1] ?? creditUsedRatio[3]);
      const limit = normalizeNumericString(creditUsedRatio[2] ?? creditUsedRatio[4]);
      if (used !== null && limit !== null) {
        return {
          unit: 'credits',
          used,
          limit,
          remaining: subtractClampZero(limit, used) ?? undefined,
        };
      }
    }

    const creditRemRatio = new RegExp(
      `(?:(?:剩余|可用|remaining|left)\\s*[:：]?\\s*(${NUM_PATTERN})\\s*(?:/|of)\\s*(${NUM_PATTERN})\\s*${CREDIT_UNITS_PATTERN}?|(${NUM_PATTERN})\\s*(?:/|of)\\s*(${NUM_PATTERN})\\s*${CREDIT_UNITS_PATTERN}\\s*(?:剩余|可用|remaining|left)?)`,
      'i',
    ).exec(normalized);
    if (creditRemRatio) {
      const remaining = normalizeNumericString(creditRemRatio[1] ?? creditRemRatio[3]);
      const limit = normalizeNumericString(creditRemRatio[2] ?? creditRemRatio[4]);
      if (remaining !== null && limit !== null) {
        return { unit: 'credits', remaining, limit };
      }
    }

    const creditUsedOnly = new RegExp(
      `(?:(?:已用|已使用|used)\\s*[:：]?\\s*(${NUM_PATTERN})\\s*${CREDIT_UNITS_PATTERN}|(${NUM_PATTERN})\\s*${CREDIT_UNITS_PATTERN}\\s*(?:已用|已使用|used))`,
      'i',
    ).exec(normalized);
    if (creditUsedOnly) {
      const used = normalizeNumericString(creditUsedOnly[1] ?? creditUsedOnly[2]);
      if (used !== null) {
        const limit = canAdoptProgressbarLimit(used, progressbar);
        return {
          unit: 'credits',
          used,
          ...(limit !== undefined ? { limit, remaining: subtractClampZero(limit, used) ?? undefined } : {}),
        };
      }
    }

    const creditRemOnly = new RegExp(
      `(?:(?:剩余|可用|remaining)\\s*[:：]?\\s*(${NUM_PATTERN})\\s*${CREDIT_UNITS_PATTERN}|(${NUM_PATTERN})\\s*${CREDIT_UNITS_PATTERN}\\s*(?:剩余|可用|remaining|left))`,
      'i',
    ).exec(normalized);
    if (creditRemOnly) {
      const remaining = normalizeNumericString(creditRemOnly[1] ?? creditRemOnly[2]);
      if (remaining !== null) {
        const limit = canAdoptProgressbarLimit(remaining, progressbar);
        return {
          unit: 'credits',
          remaining,
          ...(limit !== undefined ? { limit } : {}),
        };
      }
    }

    // Bare credit amount (e.g. "150 credits" / "150 积分")
    const bareCredit = new RegExp(`(${NUM_PATTERN})\\s*${CREDIT_UNITS_PATTERN}`, 'i').exec(
      normalized,
    );
    if (bareCredit) {
      const remaining = normalizeNumericString(bareCredit[1]);
      if (remaining !== null) {
        const limit = canAdoptProgressbarLimit(remaining, progressbar);
        return {
          unit: 'credits',
          remaining,
          ...(limit !== undefined ? { limit } : {}),
        };
      }
    }
  }

  // 3. Count ratio (used / limit OR remaining / limit) — checked before bare percent so count cards with secondary % badge stay count
  const countUsedRatio = new RegExp(
    `(?:(?:已用|已使用|used)\\s*[:：]?\\s*(${NUM_PATTERN})\\s*(?:/|of)\\s*(${NUM_PATTERN})(?:\\s*${COUNT_UNITS_PATTERN})?|(${NUM_PATTERN})\\s*(?:/|of)\\s*(${NUM_PATTERN})(?:\\s*${COUNT_UNITS_PATTERN})?\\s*(?:已用|已使用|used))`,
    'i',
  ).exec(normalized);
  if (countUsedRatio) {
    const used = normalizeNumericString(countUsedRatio[1] ?? countUsedRatio[3]);
    const limit = normalizeNumericString(countUsedRatio[2] ?? countUsedRatio[4]);
    if (used !== null && limit !== null) {
      return {
        unit: 'count',
        used,
        limit,
        remaining: subtractClampZero(limit, used) ?? undefined,
      };
    }
  }

  const countRemRatio = new RegExp(
    `(?:(?:剩余|可用|remaining|left)\\s*[:：]?\\s*(${NUM_PATTERN})\\s*(?:/|of)\\s*(${NUM_PATTERN})(?:\\s*${COUNT_UNITS_PATTERN})?|(${NUM_PATTERN})\\s*(?:/|of)\\s*(${NUM_PATTERN})(?:\\s*${COUNT_UNITS_PATTERN})?\\s*(?:剩余|可用|remaining|left))`,
    'i',
  ).exec(normalized);
  if (countRemRatio) {
    const remaining = normalizeNumericString(countRemRatio[1] ?? countRemRatio[3]);
    const limit = normalizeNumericString(countRemRatio[2] ?? countRemRatio[4]);
    if (remaining !== null && limit !== null) {
      return { unit: 'count', remaining, limit };
    }
  }

  // 4. Count remaining / used without explicit ratio
  const countRemExplicitUnit = new RegExp(
    `(?:(?:剩余|可用|remaining)\\s*[:：]?\\s*(${NUM_PATTERN})\\s*${COUNT_UNITS_PATTERN}|(${NUM_PATTERN})\\s*${COUNT_UNITS_PATTERN}\\s*(?:剩余|可用|remaining|left))`,
    'i',
  ).exec(normalized);
  if (countRemExplicitUnit) {
    const remaining = normalizeNumericString(countRemExplicitUnit[1] ?? countRemExplicitUnit[2]);
    if (remaining !== null) {
      const limit = canAdoptProgressbarLimit(remaining, progressbar);
      return {
        unit: 'count',
        remaining,
        ...(limit !== undefined ? { limit } : {}),
      };
    }
  }

  const countUsedExplicitUnit = new RegExp(
    `(?:(?:已用|已使用|used)\\s*[:：]?\\s*(${NUM_PATTERN})\\s*${COUNT_UNITS_PATTERN}|(${NUM_PATTERN})\\s*${COUNT_UNITS_PATTERN}\\s*(?:已用|已使用|used))`,
    'i',
  ).exec(normalized);
  if (countUsedExplicitUnit) {
    const used = normalizeNumericString(countUsedExplicitUnit[1] ?? countUsedExplicitUnit[2]);
    if (used !== null) {
      const limit = canAdoptProgressbarLimit(used, progressbar);
      return {
        unit: 'count',
        used,
        ...(limit !== undefined ? { limit, remaining: subtractClampZero(limit, used) ?? undefined } : {}),
      };
    }
  }

  // 5. Percent (remaining / used)
  const pctRemMatch = new RegExp(
    `(?:(?:剩余|可用|remaining|left)\\s*[:：]?\\s*(${NUM_PATTERN})\\s*%|(${NUM_PATTERN})\\s*%\\s*(?:剩余|可用|remaining|left))`,
    'i',
  ).exec(normalized);
  const pctUsedMatch = new RegExp(
    `(?:(?:已用|已使用|used)\\s*[:：]?\\s*(${NUM_PATTERN})\\s*%|(${NUM_PATTERN})\\s*%\\s*(?:已用|已使用|used))`,
    'i',
  ).exec(normalized);

  if (pctRemMatch || pctUsedMatch) {
    const remStr = pctRemMatch ? normalizeNumericString(pctRemMatch[1] ?? pctRemMatch[2]) : null;
    const usedStr = pctUsedMatch ? normalizeNumericString(pctUsedMatch[1] ?? pctUsedMatch[2]) : null;

    const hundred = parseScaledDecimal('100')!;
    const validRem =
      remStr !== null && compareScaled(parseScaledDecimal(remStr)!, hundred) <= 0 ? remStr : null;
    const validUsed =
      usedStr !== null && compareScaled(parseScaledDecimal(usedStr)!, hundred) <= 0 ? usedStr : null;

    if (validUsed !== null) {
      return {
        unit: 'percent',
        used: validUsed,
        limit: '100',
        remaining: validRem ?? subtractClampZero('100', validUsed) ?? undefined,
      };
    }
    if (validRem !== null) {
      // Percent remaining only: do NOT invent `used` or `limit`
      return {
        unit: 'percent',
        remaining: validRem,
      };
    }
  }

  // 6. Count remaining without explicit "次" unit (e.g. "120 remaining", "0 remaining", "剩余 120")
  const countRemNoPercent = new RegExp(
    `(?:(?:剩余|可用|remaining)\\s*[:：]?\\s*(${NUM_PATTERN})(?!\\s*(?:%|万|萬|亿|億|tokens?|credits?|积分))|(?<![%\\d])(${NUM_PATTERN})\\s+(?:remaining|left)\\b)`,
    'i',
  ).exec(normalized);
  if (countRemNoPercent) {
    const remaining = normalizeNumericString(countRemNoPercent[1] ?? countRemNoPercent[2]);
    if (remaining !== null) {
      const limit = canAdoptProgressbarLimit(remaining, progressbar);
      return {
        unit: 'count',
        remaining,
        ...(limit !== undefined ? { limit } : {}),
      };
    }
  }

  return null;
}

function resolveBlockLabel(
  block: Element,
  metricId: UsageMetricId,
  matchedAlias: string,
  checkVisibility: boolean,
): string {
  const headings = Array.from(
    block.querySelectorAll(
      'h1, h2, h3, h4, h5, h6, [role="heading"], dt, th, [data-metric-label], [data-testid*="title" i], [data-testid*="label" i], strong, label',
    ),
  ).filter((el) => isElementVisible(el, checkVisibility));

  for (const h of headings) {
    const text = normalizeWhitespace(h.textContent ?? '');
    if (!text) continue;
    const match = matchMetricId(text);
    if (match && match.id === metricId) {
      return text;
    }
  }

  // Fallback: shortest visible leaf text in block matching metricId
  const leaves = Array.from(block.querySelectorAll('*'))
    .filter((el) => el.children.length === 0 && isElementVisible(el, checkVisibility))
    .map((el) => normalizeWhitespace(el.textContent ?? ''))
    .filter((text) => {
      const m = matchMetricId(text);
      return m !== null && m.id === metricId;
    })
    .sort((a, b) => a.length - b.length);

  const firstLeaf = leaves[0];
  if (firstLeaf !== undefined && firstLeaf.length <= 40) {
    return firstLeaf;
  }

  return matchedAlias;
}

function extractMetricFromBlock(block: Element, checkVisibility: boolean): UsageMetric | null {
  const explicitAttr =
    block.getAttribute('data-usage-metric') ?? block.getAttribute('data-metric-id');

  // Step 1: Isolate reset time inside THIS block only
  const resetInfo = extractResetFromBlock(block, checkVisibility);

  // Step 2: Gather visible text excluding reset elements
  const rawBlockText = normalizeWhitespace(
    collectVisibleTextExcluding(block, resetInfo.resetNodes, checkVisibility),
  );
  const { metricText, inlineResetText } = splitInlineResetClause(rawBlockText);

  let resetAt = resetInfo.resetAt;
  let resetLabel = resetInfo.resetLabel;
  if (!resetAt && !resetLabel && inlineResetText) {
    const cleanedInline = stripResetPrefix(inlineResetText);
    if (cleanedInline) {
      const parsedInline = parseResetTime(cleanedInline);
      resetAt = parsedInline.resetAt;
      resetLabel = parsedInline.resetLabel || undefined;
    }
  }

  // Step 3: Match metric ID strictly within this block
  const idMatch = matchMetricId(metricText, explicitAttr);
  if (!idMatch) {
    return null;
  }

  // Step 4: Inspect progressbar inside THIS block only
  const progressbar = extractProgressbarFromBlock(block, checkVisibility);

  // Step 5: Extract numeric values & unit
  let numeric = extractNumericFromText(metricText, idMatch.id, progressbar);
  if (!numeric && progressbar?.valueText) {
    numeric = extractNumericFromText(progressbar.valueText, idMatch.id, progressbar);
  }
  if (!numeric) {
    return null;
  }

  // Step 6: Detect period strictly from non-reset metric text
  const detectedPeriod = detectPeriod(metricText);
  let period: UsageMetricPeriod = detectedPeriod.period;
  let periodLabel = detectedPeriod.periodLabel;
  if (idMatch.id === 'weekly-quota' && period === 'other' && !periodLabel) {
    period = 'weekly';
  }

  const label = resolveBlockLabel(block, idMatch.id, idMatch.matchedAlias, checkVisibility);

  const metric: UsageMetric = {
    id: idMatch.id,
    label,
    period,
    unit: numeric.unit,
  };

  if (periodLabel) {
    metric.periodLabel = periodLabel;
  }
  if (numeric.used !== undefined) {
    metric.used = numeric.used;
  }
  if (numeric.limit !== undefined) {
    metric.limit = numeric.limit;
  }
  if (numeric.remaining !== undefined) {
    metric.remaining = numeric.remaining;
  }
  if (resetAt !== undefined) {
    metric.resetAt = resetAt;
  }
  if (resetLabel !== undefined && resetLabel.trim() !== '') {
    metric.resetLabel = resetLabel.trim();
  }

  return metric;
}

function metricCompletenessScore(metric: UsageMetric): number {
  let score = 0;
  if (metric.remaining !== undefined) score += 2;
  if (metric.limit !== undefined) score += 2;
  if (metric.used !== undefined) score += 2;
  if (metric.resetAt !== undefined) score += 2;
  if (metric.resetLabel !== undefined) score += 1;
  if (metric.periodLabel !== undefined) score += 1;
  return score;
}

function deduplicateMetrics(metrics: UsageMetric[]): UsageMetric[] {
  const byKey = new Map<string, UsageMetric>();
  for (const metric of metrics) {
    const key = `${metric.id}::${metric.period}::${metric.unit}`;
    const existing = byKey.get(key);
    if (!existing || metricCompletenessScore(metric) > metricCompletenessScore(existing)) {
      byKey.set(key, metric);
    }
  }
  return Array.from(byKey.values());
}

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

/**
 * Optionally derives a pseudonymous continuity hash if a visible account handle/email appears
 * in Settings header/footer or profile trigger. Never reads cookies, tokens, or conversations.
 */
function extractVisibleAccountHash(doc: Document, checkVisibility: boolean): string | undefined {
  const root = doc.body ?? doc.documentElement;
  if (!root) {
    return undefined;
  }

  const candidateSelectors = [
    '[data-account-handle]',
    '[role="dialog"] header',
    '[role="dialog"] footer',
    '[data-testid="profile-button"]',
    '[data-testid="accounts-profile-button"]',
    '[data-testid*="account" i]',
  ];

  const emailRegex = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;

  for (const selector of candidateSelectors) {
    for (const el of Array.from(root.querySelectorAll(selector))) {
      if (!isElementVisible(el, checkVisibility)) continue;

      const explicitHandle = el.getAttribute('data-account-handle');
      if (explicitHandle && explicitHandle.trim()) {
        return fnv1aHex64(explicitHandle.trim().toLowerCase());
      }

      const text = normalizeWhitespace(el.textContent ?? '');
      const emailMatch = emailRegex.exec(text);
      if (emailMatch) {
        return fnv1aHex64(emailMatch[0].toLowerCase());
      }
    }
  }

  return undefined;
}

/**
 * Pure DOM extraction entry point for ChatGPT Usage pages and local test fixtures.
 */
export function extractUsageFromDocument(
  doc: Document,
  options: ExtractUsageOptions = {},
): ExtractionResult {
  const now = options.now ?? (() => new Date().toISOString());
  const checkVisibility = options.checkVisibility ?? true;

  const container = findUsageContainer(doc, checkVisibility);
  const accountHash = extractVisibleAccountHash(doc, checkVisibility);

  if (detectSignedOut(doc, checkVisibility, container)) {
    return {
      state: 'signed-out',
      container: null,
      note: 'Explicit signed-out prompt detected',
    };
  }

  if (!container) {
    return {
      state: 'waiting-for-usage',
      container: null,
      ...(accountHash ? { accountHash } : {}),
    };
  }

  const blocks = partitionMetricBlocks(container, checkVisibility);
  const extractedMetrics: UsageMetric[] = [];
  for (const block of blocks) {
    const metric = extractMetricFromBlock(block, checkVisibility);
    if (metric) {
      extractedMetrics.push(metric);
    }
  }

  const metrics = deduplicateMetrics(extractedMetrics);

  if (metrics.length > 0) {
    const snapshot: UsageSnapshotV1 = {
      schemaVersion: 1,
      source: 'chatgpt-usage-page',
      capturedAt: now(),
      metrics,
    };
    return {
      state: 'ready',
      snapshot,
      container,
      ...(accountHash ? { accountHash } : {}),
    };
  }

  if (isContainerLoading(container, checkVisibility)) {
    return {
      state: 'reading',
      container,
      ...(accountHash ? { accountHash } : {}),
      note: 'Usage container is loading',
    };
  }

  return {
    state: 'unrecognized',
    container,
    ...(accountHash ? { accountHash } : {}),
    note: 'Usage container found but no supported metrics recognized',
  };
}
