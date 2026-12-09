import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { chromium } from "playwright";
import { defaultSettings } from "../src/types.ts";

// All images, accounts and IPC responses are synthetic. No real user data is read.
const browser = await chromium.launch({ headless: true, channel: "msedge" });
const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
const report = {};
try {
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";
  await page.route("https://**/*", (route) => route.fulfill({ contentType: "image/png", body: Buffer.from(png, "base64") }));
  await page.addInitScript(({ defaults, png }) => {
    window.isTauri = true;
    const state = window.__memory = { downloads: [], old: [], attachmentReads: [], attachmentRunning: 0, attachmentPeak: 0, blobs: new Set(), saves: [], observers: [] };
    const OriginalObserver = window.IntersectionObserver;
    window.IntersectionObserver = class extends OriginalObserver {
      constructor(callback, options) {
        super(callback, options);
        this.record = { margin: options?.rootMargin, active: true }; state.observers.push(this.record);
      }
      disconnect() { this.record.active = false; super.disconnect(); }
    };
    const create = URL.createObjectURL.bind(URL); const revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (blob) => { const url = create(blob); state.blobs.add(url); return url; };
    URL.revokeObjectURL = (url) => { state.blobs.delete(url); revoke(url); };
    const imageBytes = Uint8Array.from(atob(png), (char) => char.charCodeAt(0)).buffer;
    const cached = (data) => ({ data, savedAt: 1, stale: false });
    const item = (id) => ({ id, title: `内存回归 ${id}`, date: "2026-12-09T09:00:00", orderDate: "2026-12-09T09:00:00", summary: "合成测试", image: "", url: `https://m.ithome.com/html/${id}.htm`, comments: 0 });
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
      transformCallback() { return 1; }, unregisterCallback() {}, convertFileSrc(value) { return value; },
      async invoke(command, args = {}) {
        if (command.startsWith("plugin:") || command === "report_diagnostic") return;
        if (command === "bootstrap") return { settings: { ...defaults, theme: "light", autoOpenArticle: false, validateSessionOnStart: false, readOnly: false, backgroundNoticeSeen: true }, profile: { id: 7, nick: "合成家友" }, channel: "preview", version: "fixture", warnings: [] };
        if (command === "notice_status" || command === "notice_sync") return { badges: { comments: 0, posts: 0, messages: 0 }, notificationError: "" };
        if (command === "take_notification_target") return null;
        if (command === "account_data" || command === "local_items") return [];
        if (command === "get_news") return cached([item(1000), item(1001)]);
        if (command === "get_news_slides") return cached([]);
        if (command === "get_article") return cached({ item: item(args.id), html: '<video src="https://img.ithome.com/memory-fixture/media.mp4"><source src="https://img.ithome.com/memory-fixture/media.mp4" /></video>' + Array.from({ length: 40 }, (_, i) => `<img src="https://img.ithome.com/memory-fixture/${args.id}-${i}.png" width="1000" height="40" alt="合成图片" />`).join(""), source: "合成测试", author: "合成测试", sn: "fixture" });
        if (command === "get_comments") return { newsId: args.id, comments: [], hotComments: [], canComment: false };
        if (command === "get_draft") return "";
        if (command === "cache_image") {
          state.downloads.push(args.url);
          if (args.url.includes("/1000-")) await new Promise((resolve) => state.old.push(resolve));
          return args.url;
        }
        if (command === "get_circle") return cached({ list: [{ feedType: 7, feedContent: { data: [{ id: 4030, name: "合成话题" }] } }], leftCount: 0 });
        if (command === "get_circle_draft") return JSON.stringify({ version: 1, body: "合成多图草稿", images: Array.from({ length: 40 }, (_, i) => ({ id: `image-${i}.png`, mime: "image/png", caption: `说明 ${i}` })), bigImage: false });
        if (command === "circle_image_data") {
          state.attachmentReads.push(args.id); state.attachmentRunning += 1;
          state.attachmentPeak = Math.max(state.attachmentPeak, state.attachmentRunning);
          try { await new Promise((resolve) => setTimeout(resolve, 30)); return imageBytes; }
          finally { state.attachmentRunning -= 1; }
        }
        if (command === "save_circle_draft") { state.saves.push(args); return; }
        throw new Error(`Unexpected memory fixture command: ${command}`);
      },
    };
  }, { defaults: defaultSettings, png });
  await page.goto(process.env.ITHOME_TEST_URL || "http://127.0.0.1:5173");
  await page.locator(".news-row").first().waitFor();
  await page.locator(".news-row").first().click();
  await page.waitForFunction(() => window.__memory.downloads.length === 4);
  await page.evaluate(() => { window.__memory.media = document.querySelector(".article-body video"); });
  await page.locator(".news-row").nth(1).click();
  await page.getByRole("heading", { name: "内存回归 1001", exact: true }).waitFor();
  await page.evaluate(() => { for (const resolve of window.__memory.old.splice(0)) resolve(); });
  await page.waitForFunction(() => window.__memory.downloads.some((url) => url.includes("/1001-")));
  await page.waitForFunction(() => document.querySelector('.article-body img')?.dataset.imageState === "ready");
  const switched = await page.evaluate(() => ({
    obsoleteDownloads: window.__memory.downloads.filter((url) => url.includes("/1000-")).length,
    activeArticleObservers: window.__memory.observers.filter((value) => value.active && value.margin === "500px").length,
  }));
  assert.equal(switched.obsoleteDownloads, 4, "articleSwitchCancelsQueuedImages: only the four already running old downloads complete");
  assert.equal(switched.activeArticleObservers, 1, "articleImagesShareOneObserver: forty images use one article pool");
  assert.deepEqual(await page.evaluate(() => {
    const media = window.__memory.media;
    delete window.__memory.media;
    return { paused: media.paused, source: media.getAttribute("src"), childSource: media.querySelector("source").getAttribute("src") };
  }), { paused: true, source: null, childSource: null }, "articleUnmountReleasesMediaSources");
  report.articleSwitchCancelsQueuedImages = switched;

  await page.getByRole("button", { name: "圈子", exact: true }).click();
  await page.getByRole("button", { name: "发帖", exact: true }).click();
  await page.locator(".circle-compose-image").first().waitFor();
  await page.waitForFunction(() => window.__memory.attachmentReads.length > 0 && window.__memory.attachmentRunning === 0);
  const initialReads = await page.evaluate(() => window.__memory.attachmentReads.length);
  assert.ok(initialReads < 40, "draftPreviewsLoadOnlyNearbyImages: offscreen attachments are not read");
  assert.equal(await page.evaluate(() => window.__memory.attachmentPeak), 2, "draftPreviewsLimitConcurrency: no more than two attachment reads run together");
  await page.getByRole("button", { name: "查看图片 1", exact: true }).click();
  await page.locator(".circle-local-preview img").waitFor();
  const originalUrl = await page.locator(".circle-local-preview img").getAttribute("src");
  const thumbnailUrl = await page.locator(".circle-compose-image img").first().getAttribute("src");
  assert.notEqual(originalUrl, thumbnailUrl, "draftOriginalPreviewOwnsItsBlob: viewing the original is independent of the list image");
  await page.getByRole("button", { name: "关闭预览", exact: true }).click();
  assert.equal(await page.evaluate((url) => window.__memory.blobs.has(url), originalUrl), false, "draftOriginalPreviewReleasesItsBlob");
  await page.locator(".circle-compose-dialog .fui-DialogContent").first().evaluate((element) => { element.scrollTop = element.scrollHeight; });
  await page.waitForFunction(() => window.__memory.attachmentReads.includes("image-39.png") && window.__memory.attachmentRunning === 0);
  assert.equal(await page.evaluate((url) => window.__memory.blobs.has(url), thumbnailUrl), false, "draftOffscreenPreviewReleasesItsBlob");
  assert.equal(await page.locator(".circle-compose-image").count(), 40, "draftAttachmentsRemainIntact");
  await page.getByRole("button", { name: "暂存并关闭", exact: true }).click();
  await page.waitForFunction(() => window.__memory.blobs.size === 0);
  assert.equal(await page.evaluate(() => window.__memory.saves.length), 0, "opening and viewing a draft does not rewrite it");
  report.draftPreviewsLoadOnlyNearbyImages = { totalAttachments: 40, initialReads, peakConcurrentReads: await page.evaluate(() => window.__memory.attachmentPeak), remainingBlobs: 0 };
  assert.deepEqual(errors, []);
  await fs.mkdir("test-results", { recursive: true });
  await fs.writeFile("test-results/memory-ui.json", JSON.stringify(report, null, 2), "utf8");
  console.log(JSON.stringify(report, null, 2));
} finally { await browser.close(); }
