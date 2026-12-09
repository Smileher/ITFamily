import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { chromium } from "playwright";
import { defaultSettings } from "../src/types.ts";

let browser;
before(async () => { browser = await chromium.launch({ headless: true, channel: "msedge" }); });
after(async () => { await browser?.close(); });
async function fixture() {
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route(/^https:\/\/(img|avatar|qimg)\.ithome\.com\//, (route) => route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="960" height="640"><rect width="960" height="640" fill="#668c96"/></svg>' }));
  await page.addInitScript((defaults) => {
    window.isTauri = true;
    const state = window.__fixes = { calls: [], next: 0, callbacks: {}, deleted: false, failed: false, detailFailed: false };
    const cached = (data) => ({ data, savedAt: 1, stale: false });
    const picture = (id) => `https://img.ithome.com/desktop-fixes/${id}.png`;
    const item = (id) => ({ id, title: `测试新闻 ${id}`, date: "2026-12-09T09:00:00", orderDate: "2026-12-09T09:00:00", comments: 2, summary: "合成回归数据", image: "", forbidComment: false });
    const comment = (id) => ({ id, userInfo: { id: 1, userNick: "合成测试家友", level: 10 }, postTime: "2026-12-09T09:00:00", floorStr: `${id}楼`, elements: [{ type: 0, content: `测试评论 ${id}` }, { type: 1, src: picture(`comment-${id}-1`) }, { type: 1, src: picture(`comment-${id}-2`) }], children: [], support: 0, against: 0 });
    const post = (id) => ({ id, title: id === 77 ? "测试原帖标题" : undefined, user: { id: 1, userNick: "合成测试家友", level: 10 }, createTime: "2026-12-09T09:00:00", floorStr: `${id}楼`, contents: [{ type: 0, content: `测试回帖 ${id}` }, { type: 1, src: picture(`post-${id}-1`) }], pictures: [{ src: picture(`post-${id}-1`) }, { src: picture(`post-${id}-2`) }, { src: picture(`post-${id}-3`) }], support: 0, replyCount: 1, replyComments: [] });
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
      transformCallback(callback) { const id = ++state.next; state.callbacks[id] = callback; return id; },
      unregisterCallback(id) { delete state.callbacks[id]; }, convertFileSrc(value) { return value; },
      async invoke(command, args = {}) {
        state.calls.push({ command, ...args });
        if (command.startsWith("plugin:") || command === "report_diagnostic") return ++state.next;
        if (command === "bootstrap") return { settings: { ...defaults, backgroundNoticeSeen: true, autoOpenArticle: false, validateSessionOnStart: false }, profile: { id: 1, nick: "合成测试家友" }, version: "fixture", channel: "preview", warnings: [] };
        if (command === "notice_status") return { badges: { comments: 0, posts: 0, messages: 0 }, notificationError: "" };
        if (command === "take_notification_target") return null;
        if (command === "get_news") return cached(args.cursor ? [] : Array.from({ length: 60 }, (_, index) => item(1000 + index)));
        if (command === "get_deals" || command === "get_news_slides") return cached([]);
        if (command === "get_article") return cached({ item: item(args.id), sn: "fixture", html: `<p>合成测试正文</p><img src="${picture("article-1")}"/><img src="${picture("article-2")}"/>`, author: "测试", source: "合成数据" });
        if (command === "get_comments") return { newsId: args.id, canComment: true, comments: [comment(8000)], hotComments: [] };
        if (command === "get_children") {
          if (state.failed) throw new Error("合成接口失败");
          return { comment: { ...comment(8000), children: state.deleted ? [] : [comment(8001)] } };
        }
        if (command === "get_draft" || command === "get_circle_draft") return "";
        if (command === "save_draft" || command === "save_circle_draft") return;
        if (command === "cache_image") return args.url;
        if (command === "save_image") return true;
        if (command === "local_items") return [];
        if (command === "account_data") {
          if (args.kind === "comments") return Array.from({ length: 20 }, (_, index) => ({ news: item(1000), comment: comment(8001 + index) }));
          if (args.kind === "blacklist" || args.kind === "favorites") return [];
          return { list: [] };
        }
        if (command === "user_data") {
          if (args.kind === "profile") return { nickname: "合成测试家友", rank: 10, regtime: "2020-01-01", commentcount: 20, newquancontentcount: 0, newquancommentcount: 1 };
          if (args.kind === "replies") return { list: [{ ...post(901), contentId: 77 }] };
          return [];
        }
        if (command === "get_circle") {
          if (args.kind === "detail") {
            if (state.detailFailed) throw new Error("合成原帖读取失败");
            return cached(post(args.id));
          }
          if (args.kind === "floor") {
            if (state.failed) throw new Error("合成接口失败");
            return cached({ comment: { ...post(900), replyComments: state.deleted ? [] : [post(901)] } });
          }
          return cached({ list: [], leftCount: 0 });
        }
        if (command === "message_data") return [];
        if (command === "get_stats") return { cacheBytes: 0, historyCount: 0, favoritesCount: 0 };
        if (command === "save_settings") return args.settings;
        throw new Error(`Unexpected fixture command: ${command}`);
      },
    };
  }, defaultSettings);
  await page.goto(process.env.ITHOME_TEST_URL || "http://127.0.0.1:5173");
  await page.locator(".news-row").first().waitFor();
  return { page, errors };
}
const button = (page, name) => page.getByRole("button", { name, exact: true });
async function closeViewer(page) { await button(page, "关闭图片").click(); await page.locator(".image-dialog").waitFor({ state: "hidden" }); }
test("galleryNavigation_keepsSurfaceAndBackdropStable_withCenteredControlsAndResetZoom", async () => {
  const { page, errors } = await fixture();
  try {
    await page.locator(".news-row").first().click();
    await page.locator(".article-body img").first().click();
    await page.waitForFunction(() => document.querySelector(".image-view img")?.style.visibility === "visible");
    await page.evaluate(() => {
      window.__galleryNodes = [document.querySelector(".image-dialog"), document.querySelector(".image-backdrop")];
    });
    const verify = async () => {
      const geometry = await page.evaluate(() => {
        const view = document.querySelector(".image-view").getBoundingClientRect();
        return {
          stable: window.__galleryNodes.every((node) => node.isConnected),
          buttons: Array.from(document.querySelectorAll(".image-navigation > button"), (node) => {
            const rect = node.getBoundingClientRect();
            return { offset: Math.abs(rect.y + rect.height / 2 - view.y - view.height / 2), inside: rect.x >= view.x && rect.right <= view.right, round: Math.abs(rect.width - rect.height) < 1, contrast: node.disabled || getComputedStyle(node.querySelector("svg")).color === "rgb(255, 255, 255)" };
          }),
          fitted: document.querySelector(".image-size-controls button").getAttribute("aria-pressed"),
        };
      });
      assert.equal(geometry.stable, true, "switching retains the same surface and backdrop nodes");
      assert.equal(geometry.fitted, "true", "each selected image starts fitted");
      assert.equal(geometry.buttons.length, 2);
      assert.ok(geometry.buttons.every((value) => value.offset < 1 && value.inside), "arrows stay centered inside the image viewport");
      assert.ok(geometry.buttons.every((value) => value.round), "arrow controls keep a circular shape");
      assert.ok(geometry.buttons.every((value) => value.contrast), "enabled arrows remain white on their dark background");
    };
    await verify();
    await button(page, "原始大小").click();
    for (let index = 0; index < 4; index++) {
      await button(page, "下一张图片").click();
      await page.waitForFunction(() => document.querySelector(".image-navigation output")?.textContent === "2 / 2");
      await verify();
      await page.keyboard.press("ArrowLeft");
      await page.waitForFunction(() => document.querySelector(".image-navigation output")?.textContent === "1 / 2");
      await verify();
    }
    await page.setViewportSize({ width: 375, height: 700 });
    await verify();
    await fs.mkdir("test-results", { recursive: true });
    await page.screenshot({ path: "test-results/gallery-controls-mobile.png" });
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.screenshot({ path: "test-results/gallery-controls-desktop.png" });
    await closeViewer(page);
    assert.equal(await page.locator(".image-backdrop").count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
async function checkGallery(page, count, original) {
  await page.locator(".image-navigation output").waitFor();
  assert.equal(await page.locator(".image-navigation output").innerText(), `1 / ${count}`);
  assert.ok(await button(page, "上一张图片").isDisabled());
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction(() => document.querySelector(".image-navigation output")?.textContent.startsWith("2 /"));
  await button(page, "保存图片").click();
  assert.equal(await page.evaluate(() => window.__fixes.calls.findLast((call) => call.command === "save_image").url), original);
  if (count > 2) await button(page, "下一张图片").click();
  assert.ok(await button(page, "下一张图片").isDisabled());
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.locator(".image-navigation output").innerText(), `${count} / ${count}`);
  await page.keyboard.press("ArrowLeft");
  await page.waitForFunction((index) => document.querySelector(".image-navigation output")?.textContent.startsWith(`${index} /`), count - 1);
  if (count === 2) await button(page, "下一张图片").click();
  await button(page, "上一张图片").click();
  await page.waitForFunction(() => document.querySelector(".image-navigation output")?.textContent.startsWith("1 /"));
  assert.ok(await button(page, "上一张图片").isDisabled());
  await closeViewer(page);
}

test("galleryNavigation_newsCommentsAndCircleReplies_keepOrderBoundariesAndOriginalSave", async () => {
  const { page, errors } = await fixture();
  try {
    await page.locator(".news-row").first().click();
    await page.locator(".article-body img").first().click();
    await checkGallery(page, 2, "https://img.ithome.com/desktop-fixes/article-2.png");
    await page.locator('[data-comment-id="8000"] .comment-image').first().scrollIntoViewIfNeeded();
    await page.locator('[data-comment-id="8000"] .comment-image img').first().click();
    await checkGallery(page, 2, "https://img.ithome.com/desktop-fixes/comment-8000-2.png");
    await button(page, "我的").click();
    await page.locator(".profile-tabs").getByRole("button", { name: /^回帖/ }).click();
    await button(page, "展开回帖").click();
    await page.locator('.reply-thread [data-circle-comment-id="901"] .circle-article-image').scrollIntoViewIfNeeded();
    await page.locator('.reply-thread [data-circle-comment-id="901"] .circle-article-image img').click();
    await checkGallery(page, 3, "https://img.ithome.com/desktop-fixes/post-901-2.png");
    assert.deepEqual(errors, []);
  } catch (error) {
    console.error(await page.evaluate(() => ({ calls: window.__fixes.calls.slice(-12), body: document.querySelector(".reader")?.textContent, images: Array.from(document.querySelectorAll(".comment-image")).map((node) => node.outerHTML) })));
    throw error;
  } finally { await page.close(); }
});

test("replyDetails_parentContextSeparateOriginalAndRetry_preserveProfileState", async () => {
  const { page, errors } = await fixture();
  try {
    await button(page, "我的").click();
    const stream = page.locator(".profile-stream");
    await stream.evaluate((element) => { element.scrollTop = 300; });
    await stream.locator(".profile-entry").first().getByRole("button", { name: "展开回帖" }).click();
    await page.locator('.reply-thread [data-comment-id="8001"]').waitFor();
    assert.equal(await page.locator('.reply-thread > .comment-thread, .reply-thread > .comment-thread .comment-thread').count(), 2);
    assert.equal(await page.locator(".reply-details-dialog .all-comments").count(), 0);
    await button(page, "关闭回帖详情").click();
    assert.equal(await page.locator(".profile-entry").count(), 20);
    await page.locator(".profile-entry").first().getByRole("button", { name: "打开原文" }).click();
    await page.locator(".source-reading .reader").waitFor();
    assert.equal(await page.locator(".reply-details-dialog").count(), 0);
    await button(page, "返回我的").click();
    await page.locator(".profile-tabs").getByRole("button", { name: /^回帖/ }).click();
    await button(page, "展开回帖").click();
    await page.locator('.reply-thread [data-circle-comment-id="900"]').waitFor();
    assert.match(await page.locator(".reply-original").innerText(), /测试原帖标题/);
    assert.equal(await page.locator('.reply-thread [data-circle-comment-id="901"]').count(), 1);
    await fs.mkdir("test-results", { recursive: true });
    await page.evaluate(async () => { await Promise.all(document.getAnimations().filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity).map((animation) => animation.finished.catch(() => {}))); });
    await page.screenshot({ path: "test-results/reply-details-desktop.png" });
    for (const width of [375, 320]) {
      await page.setViewportSize({ width, height: 700 });
      const bounds = await page.locator(".reply-details-dialog").boundingBox();
      assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width + 1);
    }
    await page.setViewportSize({ width: 1280, height: 860 });
    await button(page, "关闭回帖详情").click();
    await page.evaluate(() => { window.__fixes.detailFailed = true; });
    await button(page, "展开回帖").click();
    await page.getByText("合成原帖读取失败", { exact: false }).waitFor();
    assert.equal(await page.locator(".reply-thread [data-circle-comment-id]").count(), 0);
    await page.evaluate(() => { window.__fixes.detailFailed = false; });
    await button(page, "重试定位").click();
    await page.locator('.reply-thread [data-circle-comment-id="901"]').waitFor();
    await button(page, "关闭回帖详情").click();
    for (const failure of ["deleted", "failed"]) {
      await page.evaluate((key) => { window.__fixes[key] = true; }, failure);
      await button(page, "展开回帖").click();
      await page.locator(".reply-details-dialog [role=alert]").waitFor();
      assert.equal(await page.locator(".reply-thread [data-circle-comment-id]").count(), 0);
      await page.evaluate((key) => { window.__fixes[key] = false; }, failure);
      await button(page, "重试定位").click();
      await page.locator('.reply-thread [data-circle-comment-id="901"]').waitFor();
      await button(page, "关闭回帖详情").click();
    }
    await button(page, "展开回帖").click();
    await page.locator(".reply-original").click();
    await page.locator(".source-reading .circle-reading").waitFor();
    assert.equal(await page.locator(".reply-details-dialog").count(), 0);
    await button(page, "返回我的").click();
    assert.match(await page.locator('.profile-tabs [aria-pressed="true"]').innerText(), /^回帖/);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("newsNavigation_restoresListAndScrollFromEverySection_andKeepsReturnAtTop", async () => {
  const { page, errors } = await fixture();
  try {
    const feed = page.locator(".feed-scroll");
    const initialIds = await page.locator(".news-row").count();
    for (const name of ["圈子", "消息", "我的", "好物"]) {
      await feed.evaluate((element) => { element.scrollTop = 500; });
      await button(page, name).click();
      await button(page, "资讯").click();
      await page.waitForFunction(() => document.querySelector(".feed-scroll")?.scrollTop >= 499);
      assert.equal(await page.locator(".news-row").count(), initialIds);
    }
    assert.equal(await page.evaluate(() => window.__fixes.calls.filter((call) => call.command === "get_news").length), 1);
    await page.locator(".news-row").first().click();
    const top = await page.locator(".article-return").boundingBox();
    const reader = await page.locator(".reader").boundingBox();
    assert.ok(top.y < reader.y);
    assert.ok(await button(page, "返回列表").isVisible());
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
