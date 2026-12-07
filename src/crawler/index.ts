import {
  chromium,
  firefox,
  webkit,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
  type Route,
} from "playwright";
import type {
  KeylensConfig,
  CrawlResult,
  FocusedElement,
  FocusStyleSnapshot,
  InteractiveElement,
  InteractionResult,
  BoundingRect,
  SkipLinkResult,
  CaptureSummary,
  AuditAsset,
  AuditEvent,
  InteractionSummary,
  RovingTabindexGroupResult,
} from "../types/index.js";
import { applyPrepareCookies, preparePage } from "./prepare.js";
import {
  getRovingArrowKeys,
  getFallbackArrowKeys,
} from "../utils/aria-orientation.js";
import { classifyFocusChange } from "../utils/focus-style-diff.js";
import {
  hasLowContrastPixelDiff,
  hasVisiblePixelDiff,
} from "../utils/pixel-diff.js";
import {
  probeFocusedElementPresence,
  SETTLE_MOTION_SCRIPT,
} from "./visual-probe.js";

/** Shape returned by GET_FOCUSED_ELEMENT_INFO_SCRIPT inside the browser. */
interface FocusedElementInfo {
  selector: string;
  tagName: string;
  role: string;
  accessibleName: string;
  boundingRect: BoundingRect;
  pageRect: BoundingRect;
  tabindexAttr: number | null;
  outerHTML: string;
  ariaAttributes: Record<string, string>;
  parentContext: string | null;
}

import { logger } from "../utils/logger.js";
import {
  GET_FOCUSED_ELEMENT_INFO_SCRIPT,
  GET_INTERACTIVE_ELEMENTS_SCRIPT,
  GET_ACTIVE_ELEMENT_STYLE_SNAPSHOT_SCRIPT,
  GET_STYLE_SNAPSHOT_BY_SELECTOR_SCRIPT,
} from "../utils/selectors.js";
import {
  AuditTimeoutError,
  CrawlError,
  KeylensError,
  NavigationError,
} from "../errors.js";
import {
  createExecutionScope,
  getAbortError,
  raceWithSignal,
  throwIfAborted,
} from "../utils/execution.js";

const BROWSER_LAUNCHERS = {
  chromium,
  firefox,
  webkit,
};

/** Fallback navigation timeout in ms when not configured. */
const DEFAULT_NAVIGATION_TIMEOUT_MS = 30_000;

class CaptureBudget {
  readonly summary: CaptureSummary = {
    attempted: 0,
    captured: 0,
    skipped: 0,
    failed: 0,
    byteLength: 0,
    decodedPixels: 0,
  };

  constructor(private readonly config: KeylensConfig["capture"]) {}

  allows(width: number, height: number): boolean {
    this.summary.attempted++;
    const pixels = Math.ceil(width) * Math.ceil(height);
    const { maxDimension, maxPixels } = this.config.limits;
    if (
      width <= 0 ||
      height <= 0 ||
      (maxDimension !== undefined &&
        (width > maxDimension || height > maxDimension)) ||
      (maxPixels !== undefined &&
        this.summary.decodedPixels + pixels > maxPixels)
    ) {
      this.summary.skipped++;
      return false;
    }
    return true;
  }

  accept(buffer: Buffer, width: number, height: number): string | undefined {
    const maxBytes = this.config.limits.maxBytes;
    if (
      maxBytes !== undefined &&
      this.summary.byteLength + buffer.byteLength > maxBytes
    ) {
      this.summary.skipped++;
      return undefined;
    }
    this.summary.captured++;
    this.summary.byteLength += buffer.byteLength;
    this.summary.decodedPixels += Math.ceil(width) * Math.ceil(height);
    return buffer.toString("base64");
  }

  fail(): void {
    this.summary.failed++;
  }

  skip(count = 1): void {
    this.summary.attempted += count;
    this.summary.skipped += count;
  }
}

/**
 * Crawl a URL by tabbing through all focusable elements.
 * Records the complete focus sequence and discovers all interactive elements.
 */
export async function crawlPage(
  url: string,
  config: KeylensConfig,
  signal?: AbortSignal,
  sharedBrowser?: Browser,
  onEvent?: (event: AuditEvent) => void,
  eventStartedAt = Date.now(),
): Promise<CrawlResult> {
  const startTime = Date.now();
  throwIfAborted(signal, "crawl", url);
  logger.info(`Launching ${config.browser} browser...`);

  const ownsBrowser = sharedBrowser === undefined;
  let browser = sharedBrowser;
  let context: BrowserContext | undefined;
  let page: Page | undefined;
  let abortCleanup: Promise<void> | undefined;
  const captureBudget = new CaptureBudget(config.capture);

  const closeOnAbort = () => {
    if (ownsBrowser && browser) {
      abortCleanup = browser.close().catch(() => undefined);
    } else if (context) {
      abortCleanup = context.close().catch(() => undefined);
    }
  };
  signal?.addEventListener("abort", closeOnAbort, { once: true });

  if (!browser) {
    try {
      browser = await launchAuditBrowser(config, signal, url);
    } catch (error) {
      signal?.removeEventListener("abort", closeOnAbort);
      throw error;
    }
  }

  // Ensure browser cleanup on process termination
  const cleanup = async (signalName: NodeJS.Signals) => {
    try {
      await browser?.close();
    } catch {
      // Ignore close errors during forced shutdown
    }
    // Registering a listener disables Node's default exit-on-signal; re-raise
    // it when nobody else (e.g. the CLI) is handling the signal.
    if (process.listenerCount(signalName) === 0) {
      process.kill(process.pid, signalName);
    }
  };
  if (ownsBrowser) {
    process.once("SIGINT", cleanup);
    process.once("SIGTERM", cleanup);
  }

  try {
    context = await browser.newContext({
      viewport: config.viewport,
    });
    page = await context.newPage();
    throwIfAborted(signal, "crawl", url);

    // Apply configured cookies before navigation, so cookie-based consent
    // gates never render in the first place.
    await applyPrepareCookies(context, config, url);

    // Dismiss any dialogs (alert/confirm/prompt) that appear during crawling
    page.on("dialog", async (dialog) => {
      logger.warn(`Browser dialog dismissed: "${dialog.message()}"`);
      await dialog.dismiss();
    });

    // Log page JS errors without crashing
    page.on("pageerror", (error) => {
      logger.debug(`Page JS error: ${error.message}`);
    });

    logger.info(`Navigating to ${url}`);
    try {
      await page.goto(url, {
        waitUntil: "domcontentloaded",
        timeout: config.navigationTimeout || DEFAULT_NAVIGATION_TIMEOUT_MS,
      });
    } catch (error) {
      throwIfAborted(signal, "navigation", url);
      if (
        (error as Error).name === "TimeoutError" ||
        (error as Error).message.includes("Timeout")
      ) {
        throw new AuditTimeoutError(
          "navigation",
          config.navigationTimeout || DEFAULT_NAVIGATION_TIMEOUT_MS,
          url,
        );
      }
      throw new NavigationError(
        `Failed to navigate to ${url}: ${(error as Error).message}`,
        url,
      );
    }

    // Optional: wait for a specific selector
    if (config.waitForSelector) {
      logger.debug(`Waiting for selector: ${config.waitForSelector}`);
      await page.waitForSelector(config.waitForSelector, {
        timeout: config.tabTimeout,
      });
    }

    // Wait for page to settle
    await page.waitForTimeout(config.waitAfterLoad);
    throwIfAborted(signal, "crawl", url);

    // Dismiss cookie/consent banners and run any configured prepare steps
    // before the page is screenshotted or crawled.
    logger.info("Preparing page...");
    const prepareResult = await preparePage(
      page,
      config,
      signal,
      url,
      onEvent,
      eventStartedAt,
    );
    if (prepareResult.dismissals.length > 0) {
      logger.info(
        `Dismissed ${prepareResult.dismissals.length} overlay(s): ${prepareResult.dismissals.map((d) => d.provider).join(", ")}`,
      );
    }
    if (prepareResult.scrollContainerExpanded) {
      logger.info(
        `Expanded faux-scroll container ${prepareResult.scrollContainerExpanded.selector} (${prepareResult.scrollContainerExpanded.originalHeight}px -> ${prepareResult.scrollContainerExpanded.expandedHeight}px)`,
      );
    }
    for (const warning of prepareResult.warnings) {
      logger.warn(`Prepare: ${warning}`);
    }

    // Capture page dimensions
    const pageDimensions = (await page.evaluate(`(() => {
      return {
        width: Math.max(document.documentElement.scrollWidth, document.documentElement.clientWidth),
        height: Math.max(document.documentElement.scrollHeight, document.documentElement.clientHeight),
      };
    })()`)) as { width: number; height: number };

    const pageScreenshot = await capturePageScreenshot(
      page,
      config,
      pageDimensions,
      captureBudget,
      signal,
      url,
    );
    if (pageScreenshot) {
      emitAssetCaptured(
        onEvent,
        eventStartedAt,
        url,
        "page-screenshot",
        pageScreenshot,
      );
    }

    // Test skip link functionality (before main tab crawl)
    logger.info("Testing skip link...");
    const skipLinkResult = await testSkipLink(
      page,
      config.tabDelay,
      signal,
      url,
    );
    if (skipLinkResult.found) {
      logger.debug(
        `Skip link ${skipLinkResult.functionWorks ? "works" : "found but does not function correctly"}`,
      );
    }

    // The skip-link probe presses Tab, which moves the browser's sequential
    // focus starting point. With positive tabindex on the page that would hide
    // the element a fresh user reaches first, so crawl from a pristine page.
    const hasPositiveTabindex =
      ((await page.evaluate(
        `Array.from(document.querySelectorAll("[tabindex]")).some((el) => el.tabIndex > 0)`,
      )) as unknown) === true;
    if (skipLinkResult.found || hasPositiveTabindex) {
      // Activating the skip link (Enter press) can leave custom elements/widgets
      // in a mutated state (e.g. a focus-trapping "activated" mode) that would
      // otherwise corrupt the full tab-order crawl below. Reload to a pristine
      // page state before crawling, since only interaction happened above.
      logger.info("Reloading page after skip link test...");
      await page.reload({
        waitUntil: "domcontentloaded",
        timeout: config.navigationTimeout || DEFAULT_NAVIGATION_TIMEOUT_MS,
      });
      if (config.waitForSelector) {
        await page.waitForSelector(config.waitForSelector, {
          timeout: config.tabTimeout,
        });
      }
      await page.waitForTimeout(config.waitAfterLoad);
      throwIfAborted(signal, "crawl", url);
      await preparePage(page, config, signal, url, onEvent, eventStartedAt);
    }

    // Discover all interactive elements
    logger.info("Discovering interactive elements...");
    const interactiveElements = await discoverInteractiveElements(
      page,
      signal,
      url,
    );
    logger.debug(`Found ${interactiveElements.length} interactive elements`);

    // Crawl the tab order
    logger.info("Crawling tab order...");
    const { focusSequence, cycleCompleted, truncatedByLimit, focusStuck } =
      await crawlTabOrder(page, config, signal, url, onEvent, eventStartedAt);
    logger.debug(
      `Recorded ${focusSequence.length} focused elements, cycle completed: ${cycleCompleted}`,
    );

    // Mark interactive elements that were reached
    markReachedElements(interactiveElements, focusSequence);

    // Post-click interaction testing (if enabled)
    let interactionResults: InteractionResult[] | undefined;
    if (config.interactions.enabled) {
      onEvent?.({
        type: "phase-started",
        phase: "interactions",
        url,
        timestamp: new Date().toISOString(),
        elapsedMs: Date.now() - eventStartedAt,
      });
      logger.info("Testing post-click interactions...");
      const interactionScope = createExecutionScope({
        parentSignal: signal,
        timeout: config.timeouts.interactions,
        phase: "interactions",
        url,
      });
      try {
        interactionResults = await raceWithSignal(
          crawlInteractions(
            page,
            focusSequence,
            config,
            interactionScope.signal,
            url,
            onEvent,
            eventStartedAt,
          ),
          interactionScope.signal,
          "interactions",
          url,
        );
      } finally {
        interactionScope.dispose();
      }
      // The last case leaves the page in its post-click state (open menu,
      // modal); the passes below must see the page as Tab saw it.
      if (interactionResults.some((r) => r.status !== "skipped")) {
        try {
          await resetInteractionPage(page, config, url, signal);
        } catch (error) {
          throwIfAborted(signal, "interactions", url);
          logger.warn(
            `Could not reset the page after interactions: ${(error as Error).message}`,
          );
        }
      }
      logger.debug(
        `Processed ${interactionResults.length} interaction cases, ${interactionResults.filter((result) => result.status === "failed").length} focus issue(s)`,
      );
    }
    const interactionSummary = interactionResults
      ? summarizeInteractions(interactionResults)
      : undefined;

    // Runs last: arrow-key navigation can visibly mutate page state (e.g.
    // switching the active tab panel), so it must not run before phases that
    // depend on a stable page (tab crawl, interactions, screenshots).
    logger.info("Verifying roving-tabindex composite widgets...");
    const rovingTabindexGroups = await verifyRovingTabindexGroups(
      page,
      interactiveElements,
      signal,
      url,
    );

    // Runs after everything else (including roving-tabindex verification,
    // which can itself mutate page state) since it re-focuses individual
    // elements one at a time — nothing downstream depends on tab-order
    // timing being pristine at this point.
    logger.info("Confirming focus obscuration via pixel probe...");
    try {
      await confirmObscuration(page, focusSequence, config, signal, url);
    } catch (error) {
      throwIfAborted(signal, "crawl", url);
      logger.warn(
        `Obscuration pixel probe failed, keeping style-based results: ${(error as Error).message}`,
      );
    }

    logger.info(
      "Confirming possible missing focus indicators via pixel diff...",
    );
    try {
      await confirmMissingFocusIndicators(
        page,
        focusSequence,
        config,
        signal,
        url,
      );
    } catch (error) {
      throwIfAborted(signal, "crawl", url);
      logger.warn(
        `Focus indicator pixel confirmation pass failed, continuing without it: ${(error as Error).message}`,
      );
    }

    const duration = Date.now() - startTime;
    throwIfAborted(signal, "crawl", url);
    logger.success(`Crawl completed in ${duration}ms`);
    const extracted = extractCapturedAssets(pageScreenshot, focusSequence);
    if (interactionSummary) {
      onEvent?.({
        type: "interaction-completed",
        phase: "interactions",
        url,
        timestamp: new Date().toISOString(),
        elapsedMs: Date.now() - eventStartedAt,
        attempted: interactionSummary.attempted,
        completed: interactionSummary.attempted,
      });
      onEvent?.({
        type: "phase-completed",
        phase: "interactions",
        url,
        timestamp: new Date().toISOString(),
        elapsedMs: Date.now() - eventStartedAt,
      });
    }

    return {
      url,
      focusSequence: extracted.focusSequence,
      interactiveElements,
      cycleCompleted,
      truncatedByLimit,
      focusStuck,
      pageScreenshotAssetId: extracted.pageScreenshotAssetId,
      assets: extracted.assets,
      crawlDuration: duration,
      pageDimensions,
      skipLinkResult,
      interactionResults,
      interactionSummary,
      prepare: prepareResult,
      capture: captureBudget.summary,
      rovingTabindexGroups,
    };
  } catch (error) {
    throwIfAborted(signal, "crawl", url);
    if (error instanceof KeylensError) throw error;
    throw new CrawlError(`Crawl failed: ${(error as Error).message}`, url, {
      cause: error,
    });
  } finally {
    if (ownsBrowser) {
      process.off("SIGINT", cleanup);
      process.off("SIGTERM", cleanup);
    }
    signal?.removeEventListener("abort", closeOnAbort);
    await abortCleanup;
    page?.removeAllListeners();
    await page?.close().catch(() => undefined);
    await context?.close().catch(() => undefined);
    if (ownsBrowser) {
      await browser?.close().catch(() => undefined);
    }
  }
}

export async function launchAuditBrowser(
  config: KeylensConfig,
  signal?: AbortSignal,
  url?: string,
): Promise<Browser> {
  const launcher = BROWSER_LAUNCHERS[config.browser];
  throwIfAborted(signal, "crawl", url);
  try {
    const launch = launcher.launch({
      headless: !config.headed,
      handleSIGHUP: false,
      handleSIGINT: false,
      handleSIGTERM: false,
    });
    return await raceWithSignal(
      launch.then(async (browser) => {
        if (signal?.aborted) {
          await browser.close().catch(() => undefined);
          throw getAbortError(signal, "crawl", url);
        }
        return browser;
      }),
      signal,
      "crawl",
      url,
    );
  } catch (error) {
    throwIfAborted(signal, "crawl", url);
    const message = (error as Error).message;
    if (
      message.includes("Executable doesn't exist") ||
      message.includes("browserType.launch")
    ) {
      throw new CrawlError(
        `Playwright ${config.browser} browser is not installed. Run: npx playwright install ${config.browser}`,
        url ?? config.url ?? "",
      );
    }
    throw new CrawlError(
      `Failed to launch browser: ${message}`,
      url ?? config.url ?? "",
    );
  }
}

/**
 * Test skip link functionality by tabbing through the first few elements,
 * finding a skip link, pressing Enter, and verifying focus moves to main content.
 */
async function resetSequentialFocus(
  page: Page,
  tabDelay: number,
): Promise<void> {
  // Focusing <body> moves the sequential-focus starting point to the document
  // start, which makes the browser skip positive-tabindex elements that a fresh
  // keyboard user would reach first. With positive tabindex present, leave the
  // starting point untouched; callers then rely on a pristine (reloaded) page.
  await page.evaluate(`(() => {
    const hasPositiveTabindex = Array.from(
      document.querySelectorAll("[tabindex]"),
    ).some((el) => el.tabIndex > 0);
    if (!hasPositiveTabindex) {
      const body = document.body;
      const previousTabindex = body.getAttribute("tabindex");
      body.setAttribute("tabindex", "-1");
      body.focus({ preventScroll: true });
      if (previousTabindex === null) {
        body.removeAttribute("tabindex");
      } else {
        body.setAttribute("tabindex", previousTabindex);
      }
    }
    window.scrollTo(0, 0);
  })()`);
  await page.waitForTimeout(tabDelay);
}

/**
 * Iframes cannot be inspected from the top-level document, and tabbing into one
 * can burn many tab presses on internal content we can't see or report on. Remove
 * them from the tab order entirely rather than crawling into them blind.
 */
async function excludeIframesFromTabOrder(page: Page): Promise<void> {
  await page.evaluate(`(() => {
    document.querySelectorAll('iframe').forEach((el) => {
      el.setAttribute('tabindex', '-1');
    });
  })()`);
}

/**
 * Describes the focused element as a skip-link candidate, entirely from the
 * document structure (no wording): what it points at, whether that target is
 * where the main content starts, and how many focusable elements come before
 * the content. Leaves the link and its reference target on `window` for the
 * landing check.
 */
const SKIP_LINK_ANALYSIS_SCRIPT = `(() => {
  const link = document.activeElement;
  const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex]:not([tabindex="-1"])';
  const follows = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
  const visible = (el) => el.offsetWidth > 0 || el.offsetHeight > 0 || el.getClientRects().length > 0;
  const main = document.querySelector('main, [role="main"]');
  const h1 = document.querySelector('h1');
  const contentStart = main || h1;
  let stopsBeforeContent = null;
  if (contentStart) {
    stopsBeforeContent = Array.from(document.querySelectorAll(FOCUSABLE)).filter(
      (el) => !contentStart.contains(el) && follows(el, contentStart) && visible(el),
    ).length;
  }
  if (!link || link.tagName !== 'A') return { isLink: false, stopsBeforeContent };
  const href = link.getAttribute('href') || '';
  // '#' alone is a script-driven link; '#/route' and '#!/route' are router
  // links, not jumps to an element.
  const kind = href === '#' ? 'bare' : (href.length > 1 && href[0] === '#' && '/!?'.indexOf(href[1]) === -1) ? 'id' : 'other';
  let target = null;
  if (kind === 'id') {
    let id = href.slice(1);
    try { id = decodeURIComponent(id); } catch (e) {}
    target = document.getElementById(id) || document.getElementsByName(id)[0] || null;
  }
  const forward = !!target && !target.contains(link) && follows(link, target);
  let mainLike = false;
  if (forward) {
    // Only the main landmark itself (or a wrapper of it) counts: a link to a
    // section inside main is indistinguishable from navigation to it.
    if (main && (target === main || target.contains(main))) mainLike = true;
    else if (h1 && (target === h1 || h1.contains(target) || target.contains(h1))) mainLike = true;
    else if (contentStart && follows(target, contentStart) === true) {
      // an anchor placed right before the content, with nothing focusable between
      mainLike = !Array.from(document.querySelectorAll(FOCUSABLE)).some(
        (f) => follows(target, f) && follows(f, contentStart) && visible(f),
      );
    }
  }
  window.__keylensSkipEl = link;
  window.__keylensSkipRef = target || contentStart || null;
  return { isLink: true, kind, forward, mainLike, stopsBeforeContent };
})()`;

/**
 * Where focus is now relative to the skip link's reference target, and how
 * many focusable elements lie between the link and where focus landed.
 */
const SKIP_LINK_LANDING_SCRIPT = `(() => {
  const link = window.__keylensSkipEl;
  const ref = window.__keylensSkipRef;
  const a = document.activeElement;
  if (!a || a === document.body || a === document.documentElement || a === link) {
    return { landing: null };
  }
  const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex]:not([tabindex="-1"])';
  const visible = (el) => el.offsetWidth > 0 || el.offsetHeight > 0 || el.getClientRects().length > 0;
  const skipped = link
    ? Array.from(document.querySelectorAll(FOCUSABLE)).filter(
        (f) => f !== link && f !== a && visible(f) &&
          (link.compareDocumentPosition(f) & Node.DOCUMENT_POSITION_FOLLOWING) &&
          (a.compareDocumentPosition(f) & Node.DOCUMENT_POSITION_PRECEDING),
      ).length
    : 0;
  const label = a.id ? '#' + a.id : a.tagName.toLowerCase();
  if (!ref) return { landing: 'element', ok: true, label, skipped };
  if (ref === a || ref.contains(a)) return { landing: 'inside', ok: true, label, skipped };
  if (ref.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING) {
    return { landing: 'after', ok: true, label, skipped };
  }
  return { landing: 'before', ok: false, label, skipped };
})()`;

interface SkipLinkAnalysis {
  isLink: boolean;
  kind?: "bare" | "id" | "other";
  /** The `#id` target exists and comes after the link. */
  forward?: boolean;
  /** The target is where the main content starts. */
  mainLike?: boolean;
  stopsBeforeContent: number | null;
}

interface SkipLinkLanding {
  landing: "inside" | "after" | "before" | "element" | null;
  ok?: boolean;
  label?: string;
  skipped?: number;
}

/**
 * Skip links sit among the first stops; checking more would only find
 * ordinary navigation.
 */
const SKIP_LINK_PROBE_STOPS = 2;

/** A jump that bypasses fewer focusable elements than this is not a skip link. */
const MIN_STOPS_SKIPPED = 3;

/**
 * Finds a skip link by behaviour, not wording: a same-page `#id` link among the
 * first stops that either points at the main content or, when activated,
 * moves keyboard focus past several focusable elements. Only these links are
 * ever pressed: router links, links to other pages, script-driven `href="#"`
 * links and buttons might act on the page under test.
 */
async function testSkipLink(
  page: Page,
  tabDelay: number,
  signal?: AbortSignal,
  url?: string,
): Promise<SkipLinkResult> {
  throwIfAborted(signal, "crawl", url);
  await resetSequentialFocus(page, tabDelay);

  let stopsBeforeContent: number | undefined;
  const cleanup = async (restoreUrl?: string, refocusLink = false) => {
    // The probe moved the URL hash and the browser's focus starting point;
    // put the URL back so a later reload starts from the top of the page, and
    // optionally return focus to the link so the next Tab continues from it.
    try {
      await page.evaluate(
        ([u, refocus]: [string | null, boolean]) => {
          const w = window as unknown as Record<string, unknown>;
          const link = w.__keylensSkipEl;
          delete w.__keylensSkipEl;
          delete w.__keylensSkipRef;
          if (u) history.replaceState(history.state, "", u);
          if (refocus && link instanceof HTMLElement) {
            link.focus({ preventScroll: true });
          }
        },
        [restoreUrl ?? null, refocusLink] as [string | null, boolean],
      );
    } catch {
      // best effort: a failed cleanup must not fail the audit
    }
  };

  for (let stop = 1; stop <= SKIP_LINK_PROBE_STOPS; stop++) {
    throwIfAborted(signal, "crawl", url);
    await page.keyboard.press("Tab");
    await page.waitForTimeout(tabDelay);

    const info = (await page.evaluate(
      `(${GET_FOCUSED_ELEMENT_INFO_SCRIPT})()`,
    )) as FocusedElementInfo | null;
    if (!info) continue;

    const analysis = ((await page.evaluate(SKIP_LINK_ANALYSIS_SCRIPT)) ?? {
      isLink: false,
      stopsBeforeContent: null,
    }) as SkipLinkAnalysis;
    stopsBeforeContent = analysis.stopsBeforeContent ?? stopsBeforeContent;
    if (!(analysis.isLink && analysis.kind === "id" && analysis.forward)) {
      continue;
    }

    const element = {
      selector: info.selector,
      accessibleName: info.accessibleName,
      outerHTML: info.outerHTML,
    };
    const urlBeforeProbe = page.url();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(tabDelay * 2);

    // A handler may still navigate away; return to the audited page.
    const stripHash = (u: string) => u.split("#")[0];
    if (stripHash(page.url()) !== stripHash(urlBeforeProbe)) {
      logger.warn("Skip link probe navigated away; restoring audited page");
      await page.goto(urlBeforeProbe, { waitUntil: "domcontentloaded" });
      return { found: true, element, functionWorks: false, stopsBeforeContent };
    }

    // Focus either moved (a handler or a focusable target took it) or stayed
    // on the link, as with a native jump to a non-focusable target, which
    // still moves the browser's starting point: then the next Tab shows where
    // a keyboard user would go.
    let landing = (await page.evaluate(
      SKIP_LINK_LANDING_SCRIPT,
    )) as SkipLinkLanding;
    if (landing.landing === null) {
      await page.keyboard.press("Tab");
      await page.waitForTimeout(tabDelay);
      landing = (await page.evaluate(
        SKIP_LINK_LANDING_SCRIPT,
      )) as SkipLinkLanding;
    }

    // It is a skip link when it points at the main content, or when it really
    // bypasses a block of focusable elements.
    const bypasses =
      landing.ok === true && (landing.skipped ?? 0) >= MIN_STOPS_SKIPPED;
    const isSkipLink = analysis.mainLike === true || bypasses;
    await cleanup(urlBeforeProbe, !isSkipLink);
    if (!isSkipLink) continue;

    await resetSequentialFocus(page, tabDelay);

    // Focus must end up in the target or beyond it. Landing before the target
    // (a header search box, say) means the link does not skip anything.
    return {
      found: true,
      element,
      functionWorks: landing.ok === true,
      focusTarget:
        landing.landing === "after"
          ? `after ${landing.label}`
          : landing.landing === "inside"
            ? `${landing.label} (inside target)`
            : (landing.label ?? undefined),
      stopsBeforeContent,
    };
  }

  await cleanup();
  await resetSequentialFocus(page, tabDelay);

  return { found: false, functionWorks: false, stopsBeforeContent };
}

async function capturePageScreenshot(
  page: Page,
  config: KeylensConfig,
  pageDimensions: { width: number; height: number },
  budget: CaptureBudget,
  signal?: AbortSignal,
  url?: string,
): Promise<string | undefined> {
  if (config.capture.page === "none") return undefined;
  throwIfAborted(signal, "capture", url);

  const fullPage = config.capture.page === "full";
  const dimensions = fullPage ? pageDimensions : config.viewport;
  if (!budget.allows(dimensions.width, dimensions.height)) {
    logger.warn(
      `Skipped ${config.capture.page} page screenshot because it exceeds capture limits`,
    );
    return undefined;
  }

  try {
    logger.info(`Capturing ${config.capture.page} page screenshot...`);
    const buffer = await page.screenshot({ fullPage, type: "png" });
    const data = budget.accept(buffer, dimensions.width, dimensions.height);
    if (!data) {
      logger.warn("Skipped page screenshot because it exceeds maxBytes");
    }
    return data;
  } catch {
    throwIfAborted(signal, "capture", url);
    budget.fail();
    logger.warn("Page screenshot capture failed; continuing without it");
    return undefined;
  }
}

/**
 * Tab through the page and record each focused element.
 */
function emitAssetCaptured(
  onEvent: ((event: AuditEvent) => void) | undefined,
  eventStartedAt: number,
  url: string | undefined,
  assetType: AuditAsset["type"],
  data: string,
): void {
  onEvent?.({
    type: "asset-captured",
    phase: "capture",
    url,
    timestamp: new Date().toISOString(),
    elapsedMs: Date.now() - eventStartedAt,
    assetType,
    byteLength: Buffer.byteLength(data, "base64"),
  });
}

function emitCrawlProgress(
  onEvent: ((event: AuditEvent) => void) | undefined,
  eventStartedAt: number,
  url: string | undefined,
  tabsAttempted: number,
  maxTabs: number,
  elementsFocused: number,
): void {
  onEvent?.({
    type: "crawl-progress",
    phase: "crawl",
    url,
    timestamp: new Date().toISOString(),
    elapsedMs: Date.now() - eventStartedAt,
    tabsAttempted,
    maxTabs,
    elementsFocused,
  });
}

/** Consecutive Tab presses with no focus anywhere before concluding the page has no focusable content. */
const EMPTY_PAGE_TAB_LIMIT = 5;

/**
 * Consecutive presses landing on the same element before the crawl stops as
 * trapped. Native composite controls (date/time inputs, media controls) and
 * shadow hosts legitimately take several Tab stops while document.activeElement
 * stays the same element, so this must exceed their internal stop count.
 */
const TRAP_REPEAT_LIMIT = 16;

async function crawlTabOrder(
  page: Page,
  config: KeylensConfig,
  signal?: AbortSignal,
  url?: string,
  onEvent?: (event: AuditEvent) => void,
  eventStartedAt = Date.now(),
): Promise<{
  focusSequence: FocusedElement[];
  cycleCompleted: boolean;
  truncatedByLimit: boolean;
  focusStuck: boolean;
}> {
  const focusSequence: FocusedElement[] = [];
  let cycleCompleted = false;
  let firstSelector: string | null = null;
  let focusLeftSinceLastStop = false;
  let consecutiveNoFocus = 0;
  let consecutiveRepeats = 0;
  let focusStuck = false;
  let presses = 0;
  let lastStopWasNew = false;
  const seenSelectors = new Set<string>();
  const tabDelay = config.tabDelay;

  await resetSequentialFocus(page, tabDelay);
  await excludeIframesFromTabOrder(page);

  for (let i = 0; i < config.maxTabs; i++) {
    throwIfAborted(signal, "crawl", url);
    presses = i + 1;
    // Press Tab with timeout protection
    try {
      await Promise.race([
        (async () => {
          await page.keyboard.press("Tab");
          await page.waitForTimeout(tabDelay);
        })(),
        new Promise<never>((_, reject) =>
          setTimeout(
            () => reject(new Error("Tab press timed out")),
            config.tabTimeout,
          ),
        ),
      ]);
    } catch {
      throwIfAborted(signal, "crawl", url);
      logger.warn(`Tab press ${i + 1} timed out, skipping`);
      emitCrawlProgress(
        onEvent,
        eventStartedAt,
        url,
        i + 1,
        config.maxTabs,
        focusSequence.length,
      );
      continue;
    }

    // Get info about the currently focused element
    const elementInfo = (await page.evaluate(
      `(${GET_FOCUSED_ELEMENT_INFO_SCRIPT})()`,
    )) as FocusedElementInfo | null;

    if (!elementInfo) {
      // Focus is on body or document — may indicate end of cycle
      focusLeftSinceLastStop = true;
      consecutiveNoFocus++;
      // Nothing was ever focusable: further presses cannot find anything.
      if (
        focusSequence.length === 0 &&
        consecutiveNoFocus >= EMPTY_PAGE_TAB_LIMIT
      ) {
        cycleCompleted = true;
        break;
      }
      emitCrawlProgress(
        onEvent,
        eventStartedAt,
        url,
        i + 1,
        config.maxTabs,
        focusSequence.length,
      );
      continue;
    }

    // Check if we've cycled back to the first element. An immediate repeat of
    // the element that already holds focus is a trap, not a completed cycle.
    const previousElement = focusSequence[focusSequence.length - 1];
    const repeatsPreviousStop =
      previousElement !== undefined &&
      previousElement.selector === elementInfo.selector &&
      !focusLeftSinceLastStop;
    focusLeftSinceLastStop = false;
    consecutiveNoFocus = 0;
    consecutiveRepeats = repeatsPreviousStop ? consecutiveRepeats + 1 : 0;
    // Focus is stuck on one element; more presses only repeat the finding.
    if (consecutiveRepeats > TRAP_REPEAT_LIMIT) {
      focusStuck = true;
      break;
    }
    lastStopWasNew = !seenSelectors.has(elementInfo.selector);
    seenSelectors.add(elementInfo.selector);
    if (firstSelector === null) {
      firstSelector = elementInfo.selector;
    } else if (elementInfo.selector === firstSelector && !repeatsPreviousStop) {
      cycleCompleted = true;
      emitCrawlProgress(
        onEvent,
        eventStartedAt,
        url,
        i + 1,
        config.maxTabs,
        focusSequence.length,
      );
      break;
    }

    // Check for duplicate (same element focused twice in a row = possible trap)
    const lastElement = focusSequence[focusSequence.length - 1];
    if (lastElement && lastElement.selector === elementInfo.selector) {
      // Same element focused again — could be a trap, record it
      logger.debug(`Possible trap at: ${elementInfo.selector}`);
    }

    // Check if element is obscured by other content (WCAG 2.4.11). Also record
    // whether anything could cover it at all (sampled at 5 points), so the
    // pixel probe only runs where it can change the answer.
    let isObscured = false;
    let obscurationCandidate: boolean;
    let scrollPosition: { x: number; y: number } | undefined;
    try {
      const check = (await page.evaluate(`(() => {
        const el = document.activeElement;
        const none = { obscured: false, candidate: false, sx: window.scrollX, sy: window.scrollY };
        if (!el || el === document.body) return none;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return none;
        // pointer-events:none overlays are skipped by hit-testing but still paint
        const probe = document.createElement('style');
        probe.textContent = '*,*::before,*::after{pointer-events:auto !important}';
        document.documentElement.appendChild(probe);
        const stacks = [];
        try {
          const fx = [0.5, 0.15, 0.85, 0.15, 0.85];
          const fy = [0.5, 0.15, 0.15, 0.85, 0.85];
          for (let k = 0; k < 5; k++) {
            const x = rect.x + rect.width * fx[k];
            const y = rect.y + rect.height * fy[k];
            if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) continue;
            stacks.push(document.elementsFromPoint(x, y));
          }
        } finally {
          probe.remove();
        }
        const list = stacks[0] || [];
        const alpha = (c) => {
          const m = /rgba?\\(([^)]+)\\)/.exec(c);
          if (!m) return c && c !== 'transparent' ? 1 : 0;
          const parts = m[1].split(/[ ,\\/]+/).filter(Boolean);
          return parts.length > 3 ? parseFloat(parts[3]) : 1;
        };
        const hasPseudo = (node) =>
          ['::before', '::after'].some((p) => {
            const c = getComputedStyle(node, p).content;
            return c !== 'none' && c !== 'normal';
          });
        const paints = (node, pseudo) => {
          const cs = getComputedStyle(node, pseudo || null);
          if (pseudo && (cs.content === 'none' || cs.content === 'normal')) return false;
          if (cs.visibility === 'hidden' || cs.display === 'none') return false;
          if (parseFloat(cs.opacity) < 0.1) return false;
          if (alpha(cs.backgroundColor) > 0.1) return true;
          if (cs.backgroundImage !== 'none') return true;
          if (cs.backdropFilter && cs.backdropFilter !== 'none') return true;
          if (cs.boxShadow && cs.boxShadow !== 'none') return true;
          for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
            if (parseFloat(cs['border' + side + 'Width']) > 0 && cs['border' + side + 'Style'] !== 'none' && alpha(cs['border' + side + 'Color']) > 0.1) return true;
          }
          if (pseudo) return cs.content !== '""' && cs.content !== "''";
          if (['IMG', 'SVG', 'CANVAS', 'VIDEO', 'PICTURE', 'IFRAME', 'OBJECT', 'EMBED'].includes(node.tagName.toUpperCase())) return true;
          for (const n of node.childNodes) {
            if (n.nodeType === 3 && n.textContent.trim()) return true;
          }
          return false;
        };
        let obscured = false;
        if (list.length) {
          const reached = list.findIndex((e) => e === el || el.contains(e));
          const end = reached === -1 ? list.length : reached;
          for (let i = 0; i < end && !obscured; i++) {
            const e = list[i];
            if (e.contains(el)) {
              if (paints(e, '::before') || paints(e, '::after')) obscured = true;
              continue;
            }
            if (paints(e) || paints(e, '::before') || paints(e, '::after')) obscured = true;
          }
        }
        // Anything stacked above the element at any sample point (other than
        // an ancestor without generated content) could cover it.
        let candidate = obscured;
        for (const stack of stacks) {
          if (candidate) break;
          const reached = stack.findIndex((e) => e === el || el.contains(e));
          const end = reached === -1 ? stack.length : reached;
          for (let i = 0; i < end; i++) {
            const e = stack[i];
            if (e.contains(el) ? hasPseudo(e) : true) { candidate = true; break; }
          }
        }
        return { obscured, candidate, sx: window.scrollX, sy: window.scrollY };
      })()`)) as {
        obscured: boolean;
        candidate: boolean;
        sx: number;
        sy: number;
      };
      scrollPosition = { x: check.sx, y: check.sy };
      isObscured = check.obscured;
      obscurationCandidate = check.candidate;
    } catch {
      throwIfAborted(signal, "crawl", url);
      // If the check fails, assume not obscured; probe it to be sure
      obscurationCandidate = true;
    }

    // Capture a computed-style snapshot while the element is focused (always —
    // cheap style reads, no images). Diffed against the unfocused snapshot
    // below by the missing-focus-indicator rule.
    let focusedStyleSnapshot: FocusStyleSnapshot | undefined;
    try {
      focusedStyleSnapshot =
        (await page.evaluate(
          `(${GET_ACTIVE_ELEMENT_STYLE_SNAPSHOT_SCRIPT})()`,
        )) ?? undefined;
    } catch {
      throwIfAborted(signal, "capture", url);
      // Ignore style capture failures
    }

    // The previous element just lost focus — re-locate it by selector (it's no
    // longer document.activeElement) and snapshot its unfocused style.
    if (lastElement && !lastElement.unfocusedStyleSnapshot) {
      try {
        lastElement.unfocusedStyleSnapshot =
          (await page.evaluate(
            `(${GET_STYLE_SNAPSHOT_BY_SELECTOR_SCRIPT})(${JSON.stringify(lastElement.selector)})`,
          )) ?? undefined;
      } catch {
        throwIfAborted(signal, "capture", url);
      }
    }

    const focusedElement: FocusedElement = {
      tabIndex: focusSequence.length + 1,
      selector: elementInfo.selector,
      tagName: elementInfo.tagName,
      role: elementInfo.role,
      accessibleName: elementInfo.accessibleName,
      boundingRect: elementInfo.boundingRect,
      pageRect: elementInfo.pageRect,
      tabindexAttr: elementInfo.tabindexAttr,
      hasFocusIndicator: null, // Will be determined by focus indicator rule
      isObscured,
      obscurationCandidate,
      scrollPosition,
      focusedStyleSnapshot,
      outerHTML: elementInfo.outerHTML,
      ariaAttributes:
        Object.keys(elementInfo.ariaAttributes).length > 0
          ? elementInfo.ariaAttributes
          : undefined,
      parentContext: elementInfo.parentContext ?? undefined,
    };

    focusSequence.push(focusedElement);
    emitCrawlProgress(
      onEvent,
      eventStartedAt,
      url,
      i + 1,
      config.maxTabs,
      focusSequence.length,
    );
  }

  // Capture unfocused style snapshot of the last element (it just lost focus when cycle ends)
  if (focusSequence.length > 0) {
    const lastEl = focusSequence[focusSequence.length - 1];
    if (!lastEl.unfocusedStyleSnapshot) {
      // Blur instead of pressing Tab: when the cycle wrapped, focus sits on the
      // first element and another Tab would land on the second one, which can
      // be the last element itself.
      await page.evaluate(
        `(() => { const a = document.activeElement; if (a && a !== document.body) a.blur(); })()`,
      );
      await page.waitForTimeout(tabDelay);

      try {
        lastEl.unfocusedStyleSnapshot =
          (await page.evaluate(
            `(${GET_STYLE_SNAPSHOT_BY_SELECTOR_SCRIPT})(${JSON.stringify(lastEl.selector)})`,
          )) ?? undefined;
      } catch {
        throwIfAborted(signal, "capture", url);
      }
    }
  }

  // The limit, not a loop or a trap, ended the crawl while it was still
  // reaching new elements.
  const truncatedByLimit =
    !cycleCompleted && presses >= config.maxTabs && lastStopWasNew;
  return { focusSequence, cycleCompleted, truncatedByLimit, focusStuck };
}

function extractCapturedAssets(
  pageScreenshot: string | undefined,
  focusSequence: FocusedElement[],
): {
  assets: AuditAsset[];
  pageScreenshotAssetId?: string;
  focusSequence: FocusedElement[];
} {
  const assets: AuditAsset[] = [];
  const pageScreenshotAssetId = pageScreenshot
    ? (() => {
        const id = "page-screenshot";
        assets.push({
          id,
          type: "page-screenshot",
          mediaType: "image/png",
          byteLength: Buffer.byteLength(pageScreenshot, "base64"),
          storage: { kind: "inline", data: pageScreenshot, encoding: "base64" },
        });
        return id;
      })()
    : undefined;

  return {
    assets,
    pageScreenshotAssetId,
    focusSequence,
  };
}

/** Lets delayed page handlers (e.g. a refocus 100ms after an arrow key) finish before the pixel passes. */
const PENDING_HANDLER_SETTLE_MS = 250;

/** Padding (px) around the live bounding box when clipping confirmation screenshots. */
const PIXEL_CONFIRMATION_PADDING = 20;

/**
 * Captures a screenshot of an element's *current* bounding box, scrolled into
 * view and measured fresh at capture time (never a stale pageRect from
 * earlier in the crawl) — so it stays correct regardless of how much the
 * page has scrolled since the main tab crawl finished.
 */
async function captureLiveElementScreenshot(
  page: Page,
  selector: string,
): Promise<Buffer | undefined> {
  try {
    // Measured and scrolled inside the page in one round trip: Playwright's
    // own scrollIntoViewIfNeeded waits for a rendered frame (~35ms per call),
    // which dominated the cost of this pass.
    const clip = await page.evaluate(
      ([sel, pad]: [string, number]) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        let r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return null;
        // An element straddling the viewport edge counts as "in view" but its
        // surroundings (a ring, a sibling line) fall outside the screenshot,
        // so bring it to the centre when the padded region does not fit.
        if (
          r.top - pad < 0 ||
          r.bottom + pad > window.innerHeight ||
          r.left - pad < 0 ||
          r.right + pad > window.innerWidth
        ) {
          el.scrollIntoView({ block: "center", inline: "center" });
          r = el.getBoundingClientRect();
          if (r.width <= 0 || r.height <= 0) return null;
        }
        return {
          x: Math.max(0, r.x - pad),
          y: Math.max(0, r.y - pad),
          width: r.width + pad * 2,
          height: r.height + pad * 2,
        };
      },
      [selector, PIXEL_CONFIRMATION_PADDING] as [string, number],
    );
    if (!clip) return undefined;
    return await page.screenshot({ clip, type: "png" });
  } catch {
    return undefined;
  }
}

/** Whether the element matching `selector` is the active element (selector passed as data, never spliced into script text). */
async function holdsFocus(page: Page, selector: string): Promise<boolean> {
  return page.evaluate((sel: string) => {
    const t = document.querySelector(sel);
    return !!t && document.activeElement === t;
  }, selector);
}

/**
 * Focuses `selector` and confirms it actually holds focus. Page scripts can
 * move focus after a delay (e.g. a roving-tabindex widget that refocuses
 * 100ms after an arrow key), so a single `focus()` is not trustworthy.
 * Retries a few times, letting such handlers finish, and reports whether the
 * element held focus on a final check.
 */
async function focusAndHold(
  page: Page,
  selector: string,
  settleMs: number,
  scroll?: { x: number; y: number },
): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (scroll) {
      // Put the page back where Tab left it and focus without scrolling, so
      // the element sits where it did when it was really reached (a plain
      // focus() would scroll it to a different spot, e.g. out from under a
      // fixed footer).
      await page.evaluate(
        ([sel, x, y]: [string, number, number]) => {
          window.scrollTo(x, y);
          const target = document.querySelector(sel);
          if (target instanceof HTMLElement) {
            target.focus({ preventScroll: true });
          }
        },
        [selector, scroll.x, scroll.y] as [string, number, number],
      );
    } else {
      await page.locator(selector).first().focus({ timeout: 2000 });
    }
    // Cheap first check; wait longer only when something stole focus.
    await page.waitForTimeout(attempt === 0 ? settleMs : 150 * attempt);
    if (await holdsFocus(page, selector)) return true;
  }
  return false;
}

/**
 * Screenshot-based second opinion for missing-focus-indicator candidates:
 * elements whose computed-style diff (self/pseudo-elements/ancestors/
 * descendants) found no change at all. Some real indicators live outside
 * every DOM relationship the style diff checks — a focus ring drawn inside a
 * `<canvas>` bitmap by page JS, or styling applied via a sibling/portaled
 * element — so a screenshot pixel-diff is the only way to see them.
 *
 * Re-focuses each candidate individually (by selector) and pixel-diffs a
 * padded screenshot of its focused vs. blurred state via pixelmatch. Every
 * candidate is checked (the count is bounded by `maxTabs`, and `timeouts.crawl`
 * can stop the phase); one that cannot be checked (focus will not hold, the
 * capture fails) is marked unverified, never reported as an error on no evidence.
 */
async function confirmMissingFocusIndicators(
  page: Page,
  focusSequence: FocusedElement[],
  config: KeylensConfig,
  signal?: AbortSignal,
  url?: string,
): Promise<void> {
  const candidates = focusSequence.filter(
    (el) =>
      el.focusedStyleSnapshot &&
      el.unfocusedStyleSnapshot &&
      // An element reported as covered is already an error elsewhere; its
      // pixels say nothing about the indicator.
      el.isObscured !== true &&
      classifyFocusChange(
        el.focusedStyleSnapshot,
        el.unfocusedStyleSnapshot,
      ) !== "strong",
  );
  if (candidates.length === 0) return;

  for (const el of candidates) el.focusIndicatorUnverified = true;
  logger.debug(
    `Confirming ${candidates.length} possible missing focus indicator(s) via screenshot diff`,
  );

  await page.evaluate(SETTLE_MOTION_SCRIPT).catch(() => undefined);
  await page.waitForTimeout(PENDING_HANDLER_SETTLE_MS);

  for (const el of candidates) {
    throwIfAborted(signal, "crawl", url);
    try {
      if (!(await focusAndHold(page, el.selector, config.tabDelay))) continue;
      await page.evaluate(SETTLE_MOTION_SCRIPT);
      const focusedShot = await captureLiveElementScreenshot(page, el.selector);
      if (!focusedShot) continue;
      // Focus moved during the capture: the shot is not of the focused state.
      if (!(await holdsFocus(page, el.selector))) continue;

      await page.evaluate((sel: string) => {
        const target = document.querySelector(sel);
        if (target instanceof HTMLElement) target.blur();
      }, el.selector);
      await page.waitForTimeout(config.tabDelay);
      await page.evaluate(SETTLE_MOTION_SCRIPT);
      const unfocusedShot = await captureLiveElementScreenshot(
        page,
        el.selector,
      );
      if (!unfocusedShot) continue;

      el.focusIndicatorUnverified = false;
      el.focusIndicatorPixelConfirmed = hasVisiblePixelDiff(
        focusedShot,
        unfocusedShot,
      );
      // Nothing at the normal threshold: look once more at a strict one, so a
      // drawn-but-faint ring is reported as low contrast, not as missing.
      if (!el.focusIndicatorPixelConfirmed) {
        el.focusIndicatorLowContrast = hasLowContrastPixelDiff(
          focusedShot,
          unfocusedShot,
        );
      }
    } catch {
      throwIfAborted(signal, "crawl", url);
      logger.debug(
        `Focus indicator pixel confirmation failed for ${el.selector}`,
      );
    }
  }
}

/**
 * Pixel-based authority for focus-not-obscured. The style/hit-test check made
 * during the tab crawl is a cheap first pass; here each focused element is
 * re-focused and probed by hiding it and comparing renderings (see
 * `probeFocusedElementPresence`). A visible element is never obscured and a
 * hidden one always is, whatever the covering mechanism. When pixels cannot
 * decide (the element paints nothing of its own, or a capture failed) the
 * style-based answer stands. Suspected violations are probed first so the cap
 * never leaves a flagged element unconfirmed.
 */
async function confirmObscuration(
  page: Page,
  focusSequence: FocusedElement[],
  config: KeylensConfig,
  signal?: AbortSignal,
  url?: string,
): Promise<void> {
  // Elements nothing is stacked above cannot be covered, so they need no probe.
  const ordered = focusSequence
    .filter((el) => el.obscurationCandidate !== false)
    .sort(
      (a, b) => Number(b.isObscured === true) - Number(a.isObscured === true),
    );
  if (ordered.length === 0) return;

  await page.evaluate(SETTLE_MOTION_SCRIPT).catch(() => undefined);
  await page.waitForTimeout(PENDING_HANDLER_SETTLE_MS);

  for (const el of ordered) {
    throwIfAborted(signal, "crawl", url);
    try {
      if (
        !(await focusAndHold(
          page,
          el.selector,
          config.tabDelay,
          el.scrollPosition,
        ))
      )
        continue;
      const presence = await probeFocusedElementPresence(page);
      if (presence === "visible") el.isObscured = false;
      else if (presence === "hidden") el.isObscured = true;
    } catch {
      throwIfAborted(signal, "crawl", url);
      logger.debug(`Obscuration probe failed for ${el.selector}`);
    }
  }
}

/**
 * Discover all interactive elements on the page.
 */
async function discoverInteractiveElements(
  page: Page,
  signal?: AbortSignal,
  url?: string,
): Promise<InteractiveElement[]> {
  throwIfAborted(signal, "crawl", url);
  const result = await page.evaluate(`(${GET_INTERACTIVE_ELEMENTS_SCRIPT})()`);
  throwIfAborted(signal, "crawl", url);
  return (result ?? []) as InteractiveElement[];
}

const DESTRUCTIVE_CONTROL_PATTERN =
  /\b(delete|remove|destroy|purchase|buy|pay|checkout|submit order|sign out|log out)\b/i;

/** HTTP methods that read but never write; everything else is blocked during interaction cases. */
const SAFE_REQUEST_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function interactionElement(
  element: FocusedElement,
): InteractionResult["element"] {
  return {
    selector: element.selector,
    tagName: element.tagName,
    role: element.role,
    accessibleName: element.accessibleName,
  };
}

function isInteractionCandidate(element: FocusedElement): boolean {
  if (element.tagName === "button" || element.role === "button") return true;
  if (element.tagName !== "input") return false;
  const type = /type=["']?([^"'\s>]+)/i
    .exec(element.outerHTML)?.[1]
    ?.toLowerCase();
  return ["button", "submit", "reset", "checkbox", "radio"].includes(
    type ?? "",
  );
}

async function matchesAnySelector(
  page: Page,
  element: FocusedElement,
  filters: string[] | undefined,
): Promise<boolean> {
  if (!filters?.length) return false;
  const locator = await resolveInteractionLocator(page, element);
  if ((await locator.count()) === 0) return false;
  return locatorMatchesAnySelector(locator, filters);
}

async function locatorMatchesAnySelector(
  locator: Locator,
  filters: string[] | undefined,
): Promise<boolean> {
  if (!filters?.length) return false;
  return locator.evaluate(
    (element, selectors) =>
      selectors.some((candidate) => element.matches(candidate)),
    filters,
  );
}

async function isDestructiveControl(
  locator: Locator,
  accessibleName: string,
): Promise<boolean> {
  const currentLabel = await locator.evaluate((element) => {
    return [
      element.getAttribute("aria-label"),
      element.getAttribute("title"),
      element.getAttribute("value"),
      element.textContent,
    ]
      .filter(Boolean)
      .join(" ");
  });
  return DESTRUCTIVE_CONTROL_PATTERN.test(`${accessibleName} ${currentLabel}`);
}

/**
 * When a click is intercepted by the control's own <label>, activate the
 * control through that label. Returns false for any other failure so real
 * overlays still surface as errors.
 */
async function clickViaLabel(
  locator: Locator,
  error: unknown,
): Promise<boolean> {
  if (!/intercepts pointer events/.test((error as Error).message)) return false;
  try {
    return await locator.evaluate((el) => {
      const labels = Array.from((el as HTMLInputElement).labels ?? []);
      const label = labels.find(
        (l) =>
          (l as HTMLElement).offsetWidth > 0 &&
          (l as HTMLElement).offsetHeight > 0,
      );
      if (!label) return false;
      (label as HTMLElement).click();
      return true;
    });
  } catch {
    return false;
  }
}

async function resolveInteractionLocator(
  page: Page,
  element: FocusedElement,
): Promise<Locator> {
  const selectorMatch = page.locator(element.selector).first();
  if ((await selectorMatch.count()) > 0) return selectorMatch;
  if (element.accessibleName) {
    return page
      .getByRole(element.role as "button" | "checkbox" | "radio", {
        name: element.accessibleName,
        exact: true,
      })
      .first();
  }
  return selectorMatch;
}

async function resetInteractionPage(
  page: Page,
  config: KeylensConfig,
  url: string,
  signal?: AbortSignal,
): Promise<void> {
  await page.goto(url, {
    waitUntil: "domcontentloaded",
    timeout: config.navigationTimeout,
  });
  if (config.waitForSelector) {
    await page.waitForSelector(config.waitForSelector, {
      timeout: config.navigationTimeout,
    });
  }
  if (config.waitAfterLoad > 0) {
    await page.waitForTimeout(config.waitAfterLoad);
  }
  // Reloading brings the consent banner back — dismiss it again so
  // interaction cases run against the same clean page as the tab crawl.
  // No onEvent here: this is a background repeat within the interactions
  // phase, not a top-level prepare phase worth reporting again.
  await preparePage(page, config, signal, url);
}

function summarizeInteractions(
  results: InteractionResult[],
): InteractionSummary {
  return {
    total: results.length,
    attempted: results.filter(
      (result) =>
        result.status !== "skipped" || result.reason === "navigation-blocked",
    ).length,
    passed: results.filter((result) => result.status === "passed").length,
    failed: results.filter((result) => result.status === "failed").length,
    skipped: results.filter((result) => result.status === "skipped").length,
    errors: results.filter((result) => result.status === "error").length,
  };
}

async function crawlInteractions(
  page: Page,
  focusSequence: FocusedElement[],
  config: KeylensConfig,
  signal?: AbortSignal,
  url?: string,
  onEvent?: (event: AuditEvent) => void,
  eventStartedAt = Date.now(),
): Promise<InteractionResult[]> {
  const results: InteractionResult[] = [];
  const interactions = config.interactions;
  const targetUrl = url ?? page.url();
  let attempted = 0;
  let completed = 0;
  const record = (result: InteractionResult) => {
    results.push(result);
    const consumedBudget =
      result.status !== "skipped" || result.reason === "navigation-blocked";
    if (consumedBudget) {
      completed++;
      onEvent?.({
        type: "interaction-progress",
        phase: "interactions",
        url,
        timestamp: new Date().toISOString(),
        elapsedMs: Date.now() - eventStartedAt,
        attempted,
        completed,
        maxCases: interactions.maxCases,
      });
    }
  };
  const candidates: FocusedElement[] = [];
  for (const element of focusSequence.filter(isInteractionCandidate)) {
    if (
      interactions.include?.length &&
      !(await matchesAnySelector(page, element, interactions.include))
    ) {
      continue;
    }
    candidates.push(element);
  }

  for (const element of candidates) {
    throwIfAborted(signal, "interactions", url);

    for (const action of interactions.actions) {
      const startedAt = Date.now();
      const base = {
        element: interactionElement(element),
        action,
        focusAfter: null,
      };
      if (attempted >= interactions.maxCases) {
        record({
          ...base,
          status: "skipped",
          reason: "limit-reached",
          message: `Interaction case limit of ${interactions.maxCases} reached`,
          duration: Date.now() - startedAt,
        });
        continue;
      }
      attempted++;

      let navigationBlocked = false;
      const blockNavigation = async (route: Route) => {
        // Whatever a control is called, nothing it triggers may change state
        // on a server: scripted fetch/XHR/beacon writes are dropped.
        if (!SAFE_REQUEST_METHODS.has(route.request().method())) {
          await route.abort("blockedbyclient");
          return;
        }
        if (
          interactions.navigation === "block" &&
          route.request().isNavigationRequest() &&
          route.request().frame() === page.mainFrame()
        ) {
          navigationBlocked = true;
          await route.abort("blockedbyclient");
        } else {
          await route.continue();
        }
      };

      try {
        if (interactions.isolation === "reload") {
          await resetInteractionPage(page, config, targetUrl, signal);
        }
        const locator = await resolveInteractionLocator(page, element);
        if ((await locator.count()) === 0) {
          record({
            ...base,
            status: "error",
            reason: "element-missing",
            message: `Control no longer exists after page reset: ${element.selector}`,
            duration: Date.now() - startedAt,
          });
          continue;
        }
        if (
          interactions.include?.length &&
          !(await locatorMatchesAnySelector(locator, interactions.include))
        ) {
          attempted--;
          record({
            ...base,
            status: "skipped",
            reason: "excluded",
            message: `Control no longer matches the interaction selector policy: ${element.selector}`,
            duration: Date.now() - startedAt,
          });
          continue;
        }
        if (await locatorMatchesAnySelector(locator, interactions.exclude)) {
          attempted--;
          record({
            ...base,
            status: "skipped",
            reason: "excluded",
            message: `Excluded by interaction selector policy: ${element.selector}`,
            duration: Date.now() - startedAt,
          });
          continue;
        }
        if (
          interactions.excludeDestructive &&
          (await isDestructiveControl(locator, element.accessibleName))
        ) {
          attempted--;
          record({
            ...base,
            status: "skipped",
            reason: "destructive",
            message: `Potentially destructive control was not activated: ${element.selector}`,
            duration: Date.now() - startedAt,
          });
          continue;
        }
        await page.route("**/*", blockNavigation);

        await locator.focus({ timeout: interactions.timeout });
        if (action === "click") {
          try {
            await locator.click({
              timeout: interactions.timeout,
              noWaitAfter: true,
            });
          } catch (clickError) {
            // A visually hidden control (sr-only input) is operated by its
            // visible label; clicking that is what a user does.
            if (!(await clickViaLabel(locator, clickError))) throw clickError;
          }
        } else {
          await locator.press(action === "enter" ? "Enter" : " ", {
            timeout: interactions.timeout,
            noWaitAfter: true,
          });
        }
        await page.waitForTimeout(Math.min(config.tabDelay * 2, 500));
        throwIfAborted(signal, "interactions", url);

        if (navigationBlocked) {
          record({
            ...base,
            status: "skipped",
            reason: "navigation-blocked",
            message: `Top-level navigation was blocked after ${action} on ${element.selector}`,
            duration: Date.now() - startedAt,
          });
          continue;
        }

        const focusInfo = (await page.evaluate(
          `(${GET_FOCUSED_ELEMENT_INFO_SCRIPT})()`,
        )) as FocusedElementInfo | null;
        const focusAfter = focusInfo
          ? {
              selector: focusInfo.selector,
              tagName: focusInfo.tagName,
              role: focusInfo.role,
            }
          : null;
        const focusState = focusAfter
          ? ((await page.evaluate(`(() => {
              const element = document.activeElement;
              if (!element || element === document.body) return null;
              const rect = element.getBoundingClientRect();
              const style = window.getComputedStyle(element);
              let opacity = 1;
              for (let n = element; n; n = n.parentElement) {
                opacity *= parseFloat(window.getComputedStyle(n).opacity);
              }
              const doc = document.documentElement;
              const offscreen =
                rect.right + window.scrollX <= 0 ||
                rect.bottom + window.scrollY <= 0 ||
                rect.left + window.scrollX >= Math.max(doc.scrollWidth, window.innerWidth) ||
                rect.top + window.scrollY >= Math.max(doc.scrollHeight, window.innerHeight);
              const clipped =
                /rect\\(\\s*0(px)?[ ,]+0(px)?[ ,]+0(px)?[ ,]+0(px)?\\s*\\)/.test(style.clip) ||
                /^inset\\((50|100)%/.test(style.clipPath);
              let visible =
                rect.width > 0 &&
                rect.height > 0 &&
                style.visibility !== "hidden" &&
                style.display !== "none" &&
                opacity >= 0.1 &&
                !offscreen &&
                !clipped;
              // A visually hidden control (sr-only checkbox) is seen through
              // its visible label, which carries the focus indicator.
              let viaLabel = false;
              if (!visible && element.labels && element.labels.length) {
                viaLabel = Array.from(element.labels).some((label) => {
                  const r = label.getBoundingClientRect();
                  const ls = window.getComputedStyle(label);
                  return r.width > 0 && r.height > 0 &&
                    ls.visibility !== 'hidden' && ls.display !== 'none' &&
                    parseFloat(ls.opacity) >= 0.1;
                });
                if (viaLabel) visible = true;
              }
              const interactive = element.matches(
                'a[href],button,input,select,textarea,[tabindex]:not([tabindex="-1"]),[contenteditable="true"],[role="button"],[role="menuitem"],[role="option"],[role="tab"]'
              );
              const role = element.getAttribute('role');
              const managed =
               element.hasAttribute('tabindex') ||
               role === 'dialog' ||
               role === 'alertdialog';
              return { visible, interactive, managed, viaLabel };
            })()`)) as {
              visible: boolean;
              interactive: boolean;
              managed: boolean;
              viaLabel: boolean;
            } | null)
          : null;
        // Style checks miss visibility lost to covers or same-colour paint;
        // only a definite "hidden" overrides them (indeterminate keeps them).
        const pixelPresence =
          focusState?.visible === true && !focusState.viaLabel
            ? await probeFocusedElementPresence(page)
            : "indeterminate";
        const focusVisible =
          focusState?.visible === true && pixelPresence !== "hidden";
        const sameControl = focusAfter?.selector === element.selector;
        const sameControlVisible = sameControl && focusVisible;
        const validMovedFocus =
          focusVisible &&
          (focusState.interactive === true || focusState.managed === true);
        const status =
          sameControlVisible || (!sameControl && validMovedFocus)
            ? "passed"
            : "failed";
        const reason = sameControl
          ? sameControlVisible
            ? "focus-preserved"
            : "focus-invisible"
          : validMovedFocus
            ? "focus-moved"
            : focusAfter
              ? "unexpected-focus"
              : "focus-lost";
        record({
          ...base,
          focusAfter,
          status,
          reason,
          message:
            status === "failed"
              ? `Focus became invalid after ${action} on ${element.selector}`
              : undefined,
          duration: Date.now() - startedAt,
        });
      } catch (error) {
        throwIfAborted(signal, "interactions", url);
        record({
          ...base,
          status: "error",
          reason: "action-failed",
          message: `Interaction failed for ${element.selector}: ${(error as Error).message}`,
          duration: Date.now() - startedAt,
        });
      } finally {
        await page.unroute("**/*", blockNavigation).catch(() => undefined);
      }
    }
  }

  return results;
}

/**
 * Cross-reference the focus sequence with interactive elements
 * to mark which ones were reached.
 */
export function markReachedElements(
  interactiveElements: InteractiveElement[],
  focusSequence: FocusedElement[],
): void {
  const reachedSelectors = new Set(focusSequence.map((el) => el.selector));

  for (const element of interactiveElements) {
    element.reached = reachedSelectors.has(element.selector);
  }
}

/**
 * Floor for arrow-key presses attempted per key when verifying a single
 * roving-tabindex group. The effective cap scales up to the group's member
 * count so a single-key sweep can traverse every member from any starting
 * position, however far the active member is from either end.
 */
const ROVING_TABINDEX_MIN_PRESSES = 50;

/** Bounds the multi-step expansion so a huge partially-wired widget stays cheap. */
const ROVING_TABINDEX_MAX_EXPANSIONS = 40;

/**
 * Verifies that every member of each roving-tabindex composite widget (e.g. a
 * tablist) is actually reachable via arrow keys from the active member, not
 * just structurally declared via tabindex="-1" markup.
 *
 * Runs as the LAST crawl phase (after tab crawl and interactions) because
 * arrow-key navigation can visibly change page state (e.g. switching the
 * active tab panel in an "automatic activation" tabs widget), which would
 * otherwise corrupt subsequent phases that depend on a stable page.
 */
// A member is a real Tab stop only with an explicit non-negative tabindex.
// `tabindexAttr` is `null` when the attribute is absent entirely (common for
// container-retains-focus widgets, e.g. a Kendo Calendar's day cells) -
// treating null as "not -1" would wrongly pick such a member as focusable.
export function isRealTabStop(
  tabindexAttr: number | null,
  nativelyTabbable = false,
): boolean {
  if (tabindexAttr === null) return nativelyTabbable;
  return tabindexAttr !== -1;
}

async function verifyRovingTabindexGroups(
  page: Page,
  interactiveElements: InteractiveElement[],
  signal?: AbortSignal,
  url?: string,
): Promise<RovingTabindexGroupResult[]> {
  const groups = new Map<string, InteractiveElement[]>();
  for (const el of interactiveElements) {
    if (!el.rovingContainerSelector || el.ariaDisabled) continue;
    const members = groups.get(el.rovingContainerSelector) ?? [];
    members.push(el);
    groups.set(el.rovingContainerSelector, members);
  }

  // Some pages split ONE logical roving-tabindex widget across multiple
  // sibling ARIA containers (e.g. a `role="grid"` per visual category) that
  // share a single active/Tab-reachable member across the whole set - arrow
  // keys flow seamlessly from the last member of one container into the
  // first member of the next. A container with no active member of its own
  // can't be verified independently (no entry point to focus first); if
  // exactly one OTHER container sharing the same member role DOES have one,
  // merge them so the whole shared domain is verified together instead of
  // silently skipping the orphaned containers.
  const containersByMemberRole = new Map<
    string,
    Array<[selector: string, members: InteractiveElement[]]>
  >();
  for (const entry of groups) {
    const [, members] = entry;
    const role = members[0]?.role ?? "";
    const entries = containersByMemberRole.get(role) ?? [];
    entries.push(entry);
    containersByMemberRole.set(role, entries);
  }
  for (const entries of containersByMemberRole.values()) {
    const hosts = entries.filter(([, members]) =>
      members.some((el) => isRealTabStop(el.tabindexAttr, el.nativelyTabbable)),
    );
    const orphans = entries.filter(
      ([, members]) =>
        !members.some((el) =>
          isRealTabStop(el.tabindexAttr, el.nativelyTabbable),
        ),
    );
    if (hosts.length === 1 && orphans.length > 0) {
      const [, hostMembers] = hosts[0];
      for (const [orphanSelector, orphanMembers] of orphans) {
        hostMembers.push(...orphanMembers);
        groups.delete(orphanSelector);
      }
    }
  }

  const results: RovingTabindexGroupResult[] = [];

  for (const [containerSelector, members] of groups) {
    throwIfAborted(signal, "crawl", url);
    if (members.length < 2) continue;
    // If no member has tabindex="-1", this isn't the "one active, rest -1"
    // roving-tabindex pattern at all - it's a list where every member is
    // already its own independent Tab stop (e.g. a Kendo drawer nav or a
    // chip/tag list with tabindex="0" on every item). Arrow-key navigation
    // was never required for these to be fully keyboard-reachable.
    if (!members.some((el) => el.tabindexAttr === -1)) continue;

    try {
      const containerLocator = page.locator(containerSelector).first();
      if ((await containerLocator.count()) === 0) continue;
      const containerRole = (await containerLocator.getAttribute("role")) ?? "";
      const ariaOrientation =
        await containerLocator.getAttribute("aria-orientation");

      // The active member is the one that's a real Tab stop; that's the entry
      // point a keyboard user actually lands on. If NO member is a Tab stop,
      // this isn't the per-member roving-tabindex pattern at all (e.g. some
      // widgets keep real DOM focus on the container itself and move an
      // internal highlight via arrow keys instead) - skip rather than force-
      // focus an arbitrary member, which wouldn't reflect real keyboard use and
      // would produce a misleading "broken" result.
      const activeMember = members.find((el) =>
        isRealTabStop(el.tabindexAttr, el.nativelyTabbable),
      );
      if (!activeMember) continue;
      const activeLocator = page.locator(activeMember.selector).first();
      if ((await activeLocator.count()) === 0) continue;
      await activeLocator.focus();

      const memberSelectors = new Set(members.map((el) => el.selector));
      const maxPresses = Math.max(members.length, ROVING_TABINDEX_MIN_PRESSES);
      // Capture each reached member's live page-relative rect (not the
      // viewport-relative rect from initial discovery) so reports can plot
      // these as focus-map markers regardless of scroll position.
      const reached = new Map<string, BoundingRect>();
      const activeInfo = (await page.evaluate(
        `(${GET_FOCUSED_ELEMENT_INFO_SCRIPT})()`,
      )) as FocusedElementInfo | null;
      if (activeInfo && memberSelectors.has(activeInfo.selector)) {
        reached.set(activeInfo.selector, activeInfo.pageRect);
      }

      const primary = getRovingArrowKeys(containerRole, ariaOrientation);
      const fallback = getFallbackArrowKeys(primary);
      // Each key is tried as its own complete sweep from the active member,
      // never combined with another key in the same press: a 2D widget (e.g.
      // a grid that responds to both ArrowRight AND ArrowDown) would otherwise
      // move along both axes on every iteration, overshooting and skipping
      // members that a real user pressing just one arrow key would reach.
      const keyAttempts = [
        ...primary.forward,
        ...primary.backward,
        ...fallback.forward,
        ...fallback.backward,
      ];

      for (const key of keyAttempts) {
        if (reached.size === memberSelectors.size) break;
        await activeLocator.focus();
        for (
          let i = 0;
          i < maxPresses && reached.size < memberSelectors.size;
          i++
        ) {
          await page.keyboard.press(key);
          const info = (await page.evaluate(
            `(${GET_FOCUSED_ELEMENT_INFO_SCRIPT})()`,
          )) as FocusedElementInfo | null;
          if (info && memberSelectors.has(info.selector)) {
            reached.set(info.selector, info.pageRect);
          }
        }
      }

      // Multi-step navigation (e.g. a grid cell off the start row/column is
      // only reachable by combining axes): continue from every reached member.
      const allKeys = [
        ...new Set([
          ...keyAttempts,
          "ArrowRight",
          "ArrowLeft",
          "ArrowDown",
          "ArrowUp",
        ]),
      ];
      const expanded = new Set<string>();
      while (
        reached.size < memberSelectors.size &&
        expanded.size < ROVING_TABINDEX_MAX_EXPANSIONS
      ) {
        const next = [...reached.keys()].find((sel) => !expanded.has(sel));
        if (next === undefined) break;
        expanded.add(next);
        throwIfAborted(signal, "crawl", url);
        for (const key of allKeys) {
          if (reached.size === memberSelectors.size) break;
          await page.locator(next).first().focus({ timeout: 1000 });
          await page.keyboard.press(key);
          const info = (await page.evaluate(
            `(${GET_FOCUSED_ELEMENT_INFO_SCRIPT})()`,
          )) as FocusedElementInfo | null;
          if (info && memberSelectors.has(info.selector)) {
            reached.set(info.selector, info.pageRect);
          }
        }
      }

      const unreached = members
        .map((el) => el.selector)
        .filter((selector) => !reached.has(selector));

      results.push({
        containerSelector,
        containerRole,
        totalMembers: members.length,
        reachedViaArrowKeys: [...reached].map(([selector, pageRect]) => ({
          selector,
          pageRect,
        })),
        unreachedViaArrowKeys: unreached,
      });
    } catch {
      throwIfAborted(signal, "crawl", url);
      logger.debug(
        `Roving-tabindex verification failed for container: ${containerSelector}`,
      );
    }
  }

  return results;
}
