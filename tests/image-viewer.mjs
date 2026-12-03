import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { chromium } from "playwright";
import { defaultSettings } from "../src/types.ts";

const browser = await chromium.launch({ headless: true, channel: "msedge" });
const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
const report = {};
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
const sources = ["landscape", "portrait", "small"];
try {
  // All images and IPC responses below are fixtures; no account or network writes.
  await page.route("https://img.ithome.com/viewer-fixture/**", (route) => {
    const kind = new URL(route.request().url()).pathname.split("/").at(-1).split(".")[0];
    if (kind === "broken") return route.fulfill({ status: 404, body: "fixture" });
    const [width, height] = kind === "portrait" ? [800, 12000] : kind === "small" ? [64, 48] : [2400, 1600];
    return route.fulfill({ contentType: "image/svg+xml", body: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#d4e9f3"/><stop offset="1" stop-color="#f5e7d8"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#sky)"/><circle cx="${width * 0.74}" cy="${height * 0.3}" r="${width * 0.08}" fill="#ffe3ab"/><path d="M0 ${height * 0.85} L${width * 0.35} ${height * 0.4} L${width * 0.64} ${height * 0.78} L${width * 0.8} ${height * 0.52} L${width} ${height * 0.85} V${height} H0Z" fill="#6d8f8d"/><rect x="8" y="8" width="${width - 16}" height="${height - 16}" fill="none" stroke="#406463" stroke-width="4"/><text x="${width / 2}" y="${height * 0.92}" text-anchor="middle" font-family="sans-serif" font-size="${width * 0.025}" fill="#fff">IMAGE VIEWER · ${width} × ${height} · TEST FIXTURE</text></svg>` });
  });
  await page.addInitScript(({ defaults, sources }) => {
    window.isTauri = true;
    const state = window.__viewer = { calls: [], callbacks: {}, next: 0, broken: false, delayed: false, pending: [] };
    const cached = (data) => ({ data, savedAt: Date.now() / 1000, stale: false });
    const item = (id) => ({ id, title: `图片查看回归 ${sources[id - 1000]}`, date: "2026-12-03T12:00:00", orderDate: "2026-12-03T12:00:00", comments: 0, image: "", summary: "" });
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
      transformCallback(callback) { const id = ++state.next; state.callbacks[id] = callback; return id; },
      unregisterCallback(id) { delete state.callbacks[id]; },
      convertFileSrc(value) { return value; },
      async invoke(command, args = {}) {
        state.calls.push({ command, ...args });
        if (command.startsWith("plugin:")) return ++state.next;
        if (command === "bootstrap") return { settings: { ...defaults, autoOpenArticle: false, readOnly: true, backgroundNoticeSeen: true }, profile: { id: 0, nick: "" }, channel: "preview", version: "fixture", warnings: [] };
        if (command === "notice_status") return { badges: { comments: 0, posts: 0, messages: 0 }, notificationError: "" };
        if (command === "take_notification_target") return null;
        if (command === "get_news") return cached(sources.map((_, index) => item(1000 + index)));
        if (command === "get_article") return cached({ item: item(args.id), html: `<p>图片查看器定向回归，以下为合成测试图片。</p><img src="https://img.ithome.com/viewer-fixture/${sources[args.id - 1000]}.png" alt="查看器测试图片" />`, author: "测试", source: "测试", sn: "fixture" });
        if (command === "get_comments") return { newsId: args.id, comments: [], hotComments: [], canComment: false };
        if (command === "get_draft") return "";
        if (command === "local_items") return [];
        if (command === "cache_image") {
          if (state.delayed) await new Promise((resolve) => state.pending.push(resolve));
          return state.broken ? "https://img.ithome.com/viewer-fixture/broken.png" : args.url;
        }
        if (command === "save_image") return true;
        if (command === "save_settings") return args.settings;
        if (command === "report_diagnostic") return;
        throw new Error(`Unexpected fixture command: ${command}`);
      },
    };
  }, { defaults: defaultSettings, sources });

  await page.goto(process.env.ITHOME_TEST_URL || "http://127.0.0.1:5173");
  await page.locator(".news-row").first().waitFor();
  const button = (name) => page.getByRole("button", { name, exact: true });
  const viewer = page.locator(".image-view");
  const image = viewer.locator("img");
  const settle = () => page.evaluate(async () => {
    await Promise.all(document.getAnimations().filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity).map((animation) => animation.finished.catch(() => {})));
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  async function openArticle(index) {
    await page.locator(".news-row").nth(index).click();
    await page.waitForFunction(() => document.querySelector(".article-body img")?.dataset.imageState === "ready");
  }
  async function openImage() {
    await page.locator(".article-body img").click({ position: { x: 30, y: 30 } });
    await page.getByRole("heading", { name: "查看图片", exact: true }).waitFor();
    await page.waitForFunction(() => document.querySelector(".image-view img")?.style.visibility === "visible");
    await settle();
  }
  const geometry = () => page.evaluate(() => {
    const viewport = document.querySelector(".image-view");
    const image = viewport.querySelector("img");
    const v = viewport.getBoundingClientRect();
    const i = image.getBoundingClientRect();
    return { viewport: { x: v.x, y: v.y, width: v.width, height: v.height }, image: { x: i.x, y: i.y, width: i.width, height: i.height }, scale: i.width / image.naturalWidth, fit: document.querySelector('.image-size-controls button').getAttribute("aria-pressed") === "true" };
  });
  async function wheel(deltaY, options = {}) {
    await viewer.evaluate((element, args) => {
      const rect = element.getBoundingClientRect();
      const event = new WheelEvent("wheel", { bubbles: true, cancelable: true, clientX: rect.x + rect.width / 2 + (args.x || 0), clientY: rect.y + rect.height / 2 + (args.y || 0), ...args });
      element.dispatchEvent(event);
      if (!event.defaultPrevented) throw new Error("viewer wheel must prevent scrolling and browser zoom");
    }, { deltaY, ...options });
    await settle();
  }

  await openArticle(0);
  await openImage();
  let fitted = await geometry();
  assert.ok(fitted.fit && fitted.scale < 1 && fitted.image.width < fitted.viewport.width && fitted.image.height < fitted.viewport.height, "fitAndOriginal: large images initially fit both dimensions");
  assert.ok(Math.abs(fitted.image.x + fitted.image.width / 2 - fitted.viewport.x - fitted.viewport.width / 2) < 1, "fitAndOriginal: fitted images are centered");
  await button("原始大小").click();
  assert.equal((await geometry()).scale, 1, "fitAndOriginal: original size is 100%");
  await button("适合窗口").click();
  assert.equal((await geometry()).scale, fitted.scale, "fitAndOriginal: fit restores the initial scale");
  report.fitAndOriginal = "pass";

  await button("原始大小").click();
  const before = await geometry();
  const anchor = { x: before.viewport.x + before.viewport.width / 2 + 90, y: before.viewport.y + before.viewport.height / 2 - 60 };
  const point = { x: (anchor.x - before.image.x) / before.scale, y: (anchor.y - before.image.y) / before.scale };
  // A physical mouse wheel verifies the actual listener, in addition to delta-mode fixtures.
  await page.mouse.move(anchor.x, anchor.y);
  await page.mouse.wheel(0, -100);
  await page.waitForFunction(() => Number(document.querySelector(".image-view img").style.width.replace("px", "")) > 2400);
  let after = await geometry();
  assert.ok(after.scale > before.scale, "wheelAnchorsAndLimits: wheel up zooms in");
  assert.ok(Math.abs((anchor.x - after.image.x) / after.scale - point.x) < 1 && Math.abs((anchor.y - after.image.y) / after.scale - point.y) < 1, "wheelAnchorsAndLimits: the point under the mouse stays fixed");
  await wheel(100);
  assert.ok((await geometry()).scale < after.scale, "wheelAnchorsAndLimits: wheel down zooms out");
  await button("原始大小").click();
  await wheel(-3, { deltaMode: 1 });
  assert.ok((await geometry()).scale > 1, "wheelAnchorsAndLimits: line deltas zoom in");
  await wheel(1, { deltaMode: 2, ctrlKey: true });
  assert.ok((await geometry()).scale < 1.1, "wheelAnchorsAndLimits: page and Ctrl wheel remain image zoom");
  for (let count = 0; count < 25; count++) await wheel(-1000);
  assert.equal((await geometry()).scale, 8, "wheelAnchorsAndLimits: upper boundary is 800%");
  assert.ok(await button("放大图片").isDisabled());
  for (let count = 0; count < 30; count++) await wheel(1000);
  assert.ok(Math.abs((await geometry()).scale - 0.1) < 0.0001, "wheelAnchorsAndLimits: normal lower boundary is 10%");
  assert.ok(await button("缩小图片").isDisabled());
  const stopped = await geometry();
  await wheel(0);
  assert.equal((await geometry()).scale, stopped.scale, "wheelAnchorsAndLimits: zero delta does not zoom");
  report.wheelAnchorsAndLimits = "pass";

  await button("原始大小").click();
  const dragBefore = await geometry();
  const center = { x: dragBefore.viewport.x + dragBefore.viewport.width / 2, y: dragBefore.viewport.y + dragBefore.viewport.height / 2 };
  await page.mouse.move(center.x, center.y);
  await page.mouse.down();
  await page.mouse.move(center.x + 120, center.y + 90, { steps: 5 });
  await page.mouse.up();
  after = await geometry();
  assert.equal(after.scale, 1, "dragAndKeyboard: releasing a drag must not toggle scale");
  assert.ok(Math.abs(after.image.x - dragBefore.image.x - 120) < 1 && Math.abs(after.image.y - dragBefore.image.y - 90) < 1, "dragAndKeyboard: dragging pans both axes");
  // Reach both opposite corners; clamping must never hide an image edge forever.
  for (const sign of [-1, 1]) {
    await page.mouse.move(center.x, center.y);
    await page.mouse.down();
    await page.mouse.move(center.x + sign * 5000, center.y + sign * 5000, { steps: 4 });
    await page.mouse.up();
    after = await geometry();
    const edgeX = sign > 0 ? after.image.x - after.viewport.x : after.image.x + after.image.width - after.viewport.x - after.viewport.width;
    const edgeY = sign > 0 ? after.image.y - after.viewport.y : after.image.y + after.image.height - after.viewport.y - after.viewport.height;
    assert.ok(Math.abs(edgeX) <= 2 && Math.abs(edgeY) <= 2, "dragAndKeyboard: panning reaches each edge without empty margins");
  }
  await viewer.focus();
  await page.keyboard.press("0");
  assert.equal((await geometry()).fit, true, "dragAndKeyboard: keyboard reset fits the image");
  await page.keyboard.press("+");
  assert.ok((await geometry()).scale > fitted.scale, "dragAndKeyboard: keyboard plus zooms in");
  await page.keyboard.press("-");
  assert.ok(Math.abs((await geometry()).scale - fitted.scale) < 0.0001, "dragAndKeyboard: keyboard minus zooms out");
  await button("放大图片").click();
  assert.ok((await geometry()).scale > fitted.scale, "dragAndKeyboard: zoom-in button enlarges the image");
  await button("缩小图片").click();
  assert.ok(Math.abs((await geometry()).scale - fitted.scale) < 0.0001, "dragAndKeyboard: zoom-out button reduces the image");
  await image.click();
  assert.equal((await geometry()).fit, true, "dragAndKeyboard: clicking a custom scale returns to fit");
  await image.click();
  assert.equal((await geometry()).scale, 1, "dragAndKeyboard: clicking a fitted image keeps original-size toggle");
  await viewer.focus();
  const keyboardBefore = await geometry();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowDown");
  const keyboardAfter = await geometry();
  assert.equal(keyboardAfter.image.x - keyboardBefore.image.x, -40, "dragAndKeyboard: arrow keys pan horizontally");
  assert.equal(keyboardAfter.image.y - keyboardBefore.image.y, -40, "dragAndKeyboard: arrow keys pan vertically");
  await button("保存图片").click();
  assert.equal(await page.evaluate(() => window.__viewer.calls.findLast((call) => call.command === "save_image").url), "https://img.ithome.com/viewer-fixture/landscape.png", "dragAndKeyboard: save receives the original URL");
  await page.keyboard.press("Escape");
  await page.locator(".image-dialog").waitFor({ state: "hidden" });
  await openImage();
  assert.equal((await geometry()).fit, true, "dragAndKeyboard: reopening resets zoom and pan");
  report.dragAndKeyboard = "pass";

  for (const [width, height] of [[1920, 1080], [1024, 600], [800, 400], [375, 700], [320, 568]]) {
    await page.setViewportSize({ width, height });
    await settle();
    const dialog = await page.locator(".image-dialog").boundingBox();
    const view = await geometry();
    assert.ok(dialog.x >= 0 && dialog.y >= 0 && dialog.x + dialog.width <= width + 1 && dialog.y + dialog.height <= height + 1, "responsiveAndTheme: dialog stays inside the window");
    assert.ok(view.viewport.height >= 100 && view.image.width <= view.viewport.width && view.image.height <= view.viewport.height, "responsiveAndTheme: image fits the remaining viewport");
    for (const name of ["适合窗口", "原始大小", "保存图片", "关闭图片"]) {
      const bounds = await button(name).boundingBox();
      assert.ok(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= width + 1 && bounds.y + bounds.height <= height + 1, `responsiveAndTheme: ${name} remains visible`);
    }
    assert.equal(await viewer.evaluate((element) => element.scrollWidth > element.clientWidth || element.scrollHeight > element.clientHeight), false, "responsiveAndTheme: viewport does not create nested scrollbars");
  }
  await fs.mkdir("test-results", { recursive: true });
  await page.screenshot({ path: "test-results/image-viewer-mobile.png" });
  await page.setViewportSize({ width: 1280, height: 860 });
  await settle();
  await fs.mkdir("test-results", { recursive: true });
  await page.screenshot({ path: "test-results/image-viewer-light.png" });
  await button("关闭图片").click();
  await page.locator('.top-actions button[aria-label^="切换"]').click();
  await page.waitForFunction(() => document.querySelector(".app")?.classList.contains("dark"));
  await openImage();
  assert.ok(await page.locator(".image-dialog").evaluate((element) => element.closest(".theme-dark") !== null), "responsiveAndTheme: the image viewer inherits dark theme");
  await page.screenshot({ path: "test-results/image-viewer-dark.png" });
  report.responsiveAndTheme = "pass";

  await button("关闭图片").click();
  await openArticle(1);
  await openImage();
  let portrait = await geometry();
  assert.ok(portrait.scale < 0.1 && portrait.image.height < portrait.viewport.height, "longAndSmallImages: very long images fit below 10%");
  await wheel(1000);
  assert.ok(Math.abs((await geometry()).scale - portrait.scale) < 0.0001, "longAndSmallImages: the fitted scale is the lower boundary for long images");
  await button("原始大小").click();
  assert.equal((await geometry()).image.height, 12000, "longAndSmallImages: long images can still use original size");
  await button("关闭图片").click();
  await openArticle(2);
  await openImage();
  assert.equal((await geometry()).scale, 1, "longAndSmallImages: fitting never enlarges a small image automatically");
  await wheel(-120);
  assert.ok((await geometry()).scale > 1, "longAndSmallImages: small images can be enlarged manually");
  report.longAndSmallImages = "pass";

  await button("关闭图片").click();
  await page.evaluate(() => { window.__viewer.broken = true; });
  await page.locator(".article-body img").click();
  await page.locator(".image-load-error").waitFor();
  assert.ok(await button("放大图片").isDisabled() && await button("原始大小").isDisabled(), "errorAndLateLoad: broken images disable size controls");
  await button("关闭图片").click();
  await page.evaluate(() => { window.__viewer.broken = false; window.__viewer.delayed = true; });
  await page.locator(".article-body img").click();
  await page.waitForFunction(() => window.__viewer.pending.length > 0);
  await button("关闭图片").click();
  await page.evaluate(() => { window.__viewer.delayed = false; window.__viewer.pending.splice(0).forEach((resolve) => resolve()); });
  await settle();
  assert.equal(await page.locator(".image-dialog").count(), 0, "errorAndLateLoad: a late image result cannot reopen the viewer");
  report.errorAndLateLoad = "pass";
  assert.deepEqual(errors, [], "imageViewerRuntime: no unhandled browser errors");
  report.imageViewerRuntime = "pass";
  await fs.writeFile("test-results/image-viewer.json", JSON.stringify(report, null, 2), "utf8");
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  await fs.mkdir("test-results", { recursive: true });
  await page.screenshot({ path: "test-results/image-viewer-failure.png" });
  console.error(await page.evaluate(() => ({ viewport: document.querySelector(".image-view")?.getBoundingClientRect().toJSON(), image: document.querySelector(".image-view img")?.outerHTML, errors: document.querySelector(".error-bar")?.textContent, calls: window.__viewer.calls.slice(-10) })));
  throw error;
} finally { await browser.close(); }
