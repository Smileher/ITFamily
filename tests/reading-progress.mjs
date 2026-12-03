import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { chromium } from "playwright";
import { defaultSettings } from "../src/types.ts";

// Synthetic IPC responses only; this regression never uses a real account.
const browser = await chromium.launch({ headless: true, channel: "msedge" });
const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
try {
  await page.addInitScript((settings) => {
    window.isTauri = true;
    const callbacks = {};
    let callbackId = 0;
    const cached = (data) => ({ data, savedAt: 1, stale: false });
    const item = (id) => ({ id, title: `阅读进度回归 ${id}`, date: "2026-12-03T09:00:00", orderDate: "2026-12-03T09:00:00", summary: "合成测试内容", image: "", url: `https://www.ithome.com/0/001/${id}.htm`, comments: 40, forbidComment: false });
    const post = (id) => ({ id, title: `帖子 ${id}`, user: { id: 0, userNick: "合成测试家友" }, createTime: "2026-12-03T09:00:00", contents: [{ type: 0, content: `帖子 ${id} 的合成测试正文`.repeat(window.__readingGrowth ? 30 : 1) }], support: 0, commentCount: 40 });
    window.__readingCalls = [];
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
      transformCallback(callback) { callbacks[++callbackId] = callback; return callbackId; },
      unregisterCallback(id) { delete callbacks[id]; },
      convertFileSrc(value) { return value; },
      async invoke(command, args = {}) {
        if (command.startsWith("plugin:") || command === "report_diagnostic") return;
        if (command === "bootstrap") return { settings: { ...settings, theme: "light", autoOpenArticle: false, backgroundNoticeSeen: true }, profile: { id: 0, nick: "" }, channel: "preview", version: "fixture", warnings: [] };
        if (command === "notice_sync" || command === "notice_status") return { badges: { comments: 0, posts: 0, messages: 0 }, notificationError: "" };
        if (command === "take_notification_target") return null;
        if (command === "get_news") return cached([item(1000), item(1001), item(1002)]);
        if (command === "get_news_slides") return cached([]);
        if (command === "get_article") {
          if (args.id === 1002) await new Promise((resolve) => setTimeout(resolve, 350));
          return cached({ item: item(args.id), html: "<p>合成正文，验证阅读位置恢复。</p>".repeat(window.__readingGrowth ? 16 : 8), author: "合成测试", source: "合成测试", sn: "fixture" });
        }
        if (command === "get_draft") return "";
        if (command === "get_comments") {
          window.__readingCalls.push({ command, ...args });
          await new Promise((resolve) => setTimeout(resolve, 80));
          const start = args.cursor ? args.cursor % 1000 : 0;
          const comments = start >= 40 ? [] : Array.from({ length: 20 }, (_, i) => {
            const floor = start + i + 1;
            return { id: args.id * 1000 + floor, userInfo: { id: 0, userNick: "合成评论作者" }, postTime: "2026-12-03T09:00:00", support: 0, against: 0, floorStr: `${floor}楼`, elements: [{ type: 0, content: `新闻 ${args.id} 第 ${floor} 楼，合成评论内容。`.repeat(4) }] };
          });
          return { newsId: args.id, userId: 0, userNick: null, canComment: true, cannotCommentTip: null, ruleHint: "", comments };
        }
        if (command === "get_circle") {
          if (args.kind === "detail") return cached(post(args.id));
          if (args.kind === "comments") {
            window.__readingCalls.push({ command, ...args });
            await new Promise((resolve) => setTimeout(resolve, args.id === 79 ? 350 : 80));
            return cached({ list: Array.from({ length: 20 }, (_, i) => {
              const floor = (args.page - 1) * 20 + i + 1;
              return { ...post(args.id * 1000 + floor), floorStr: `${floor}楼`, contents: [{ type: 0, content: `帖子 ${args.id} 第 ${floor} 楼，合成评论内容。`.repeat(4) }] };
            }), total: 40 });
          }
          return cached({ list: [{ feedType: 7, feedContent: { data: Array.from({ length: 10 }, (_, i) => ({ id: i + 1, name: `测试话题 ${i + 1}` })) } }, ...[77, 78, 79].map((id) => ({ feedType: 2, feedContent: post(id) }))], leftCount: 0 });
        }
        throw new Error(`Unexpected fixture command: ${command}`);
      },
    };
  }, defaultSettings);
  await page.goto(process.env.ITHOME_TEST_URL || "http://127.0.0.1:5173");
  await page.locator(".news-row").first().waitFor();
  const settleScroll = () => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const top = (selector) => page.locator(selector).evaluate((element) => element.scrollTop);
  const openPost = async (id) => {
    await page.getByRole("button", { name: `打开帖子：帖子 ${id}`, exact: true }).click();
    await page.locator(`[data-circle-comment-id="${id * 1000 + 1}"]`).waitFor();
    await settleScroll();
  };
  const openNews = async (id) => {
    await page.locator(".news-row").filter({ hasText: `阅读进度回归 ${id}` }).click();
    await page.locator(`[data-comment-id="${id * 1000 + 1}"]`).waitFor();
    await settleScroll();
  };

  await page.getByRole("button", { name: "圈子", exact: true }).click();
  await openPost(77);
  await page.locator(".circle-reading").getByRole("button", { name: "加载更多评论", exact: true }).click();
  await page.locator('[data-circle-comment-id="77025"]').waitFor();
  await page.locator('[data-circle-comment-id="77025"]').evaluate((element) => element.scrollIntoView({ block: "start" }));
  await settleScroll();
  const circleTop = await top(".circle-reading");
  assert.ok(circleTop > 1000, "circleRevisitRestoresLoadedFloor: original position is on page two");
  await openPost(78);
  assert.equal(await top(".circle-reading"), 0, "circleNewPostStartsAtTop: a matching floor in another post never inherits the offset");
  await openPost(77);
  await page.locator('[data-circle-comment-id="77025"]').waitFor();
  assert.ok(Math.abs(await top(".circle-reading") - circleTop) < 3, "circleRevisitRestoresLoadedFloor: revisiting restores the exact page-two offset");
  await page.getByRole("button", { name: "返回圈子列表", exact: true }).click();
  await openPost(77);
  assert.ok(Math.abs(await top(".circle-reading") - circleTop) < 3, "circleReturnAndReopen: closing the reader preserves its position");
  const circleAnchorY = await page.locator('[data-circle-comment-id="77025"]').evaluate((element) => element.getBoundingClientRect().top);
  await openPost(78);
  await page.evaluate(() => { window.__readingGrowth = true; });
  await openPost(77);
  await page.locator('[data-circle-comment-id="77025"]').waitFor();
  assert.ok(Math.abs(await page.locator('[data-circle-comment-id="77025"]').evaluate((element) => element.getBoundingClientRect().top) - circleAnchorY) < 3,
    "circleChangedBodyKeepsCommentAnchor: a changed body height does not change the visible floor");
  await page.evaluate(() => { window.__readingGrowth = false; });
  await page.getByRole("button", { name: "打开帖子：帖子 79", exact: true }).click();
  await openPost(78);
  await page.waitForTimeout(400);
  assert.equal(await page.locator('[data-circle-comment-id="79001"]').count(), 0, "circleRapidSwitchIgnoresOldResponse");
  assert.equal(await top(".circle-reading"), 0, "circleRapidSwitchIgnoresOldResponse: the new post stays at the top");

  await fs.mkdir("test-results", { recursive: true });
  await page.screenshot({ path: "test-results/compact-circle.png" });
  for (const width of [1920, 1280, 850, 690, 375]) {
    await page.setViewportSize({ width, height: 860 });
    await settleScroll();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `compactCircleLayout: no window overflow at ${width}px`);
    if (width > 850) {
      assert.ok((await page.locator(".topbar").boundingBox()).height <= 50, "compactCircleLayout: global header fits in 48px");
      assert.ok((await page.locator(".circle-heading").boundingBox()).height <= 50, "compactCircleLayout: category header stays compact above the restored topic card");
    }
    if (width < 691) assert.equal(await page.locator(".circle-feed").isVisible(), false, "compactCircleLayout: phone reader retains full width");
  }
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.getByRole("button", { name: "资讯", exact: true }).click();
  await openNews(1000);
  await page.locator(".comments-more").evaluate((element) => element.scrollIntoView({ block: "end" }));
  await page.locator('[data-comment-id="1000025"]').waitFor();
  await page.locator('[data-comment-id="1000025"]').evaluate((element) => element.scrollIntoView({ block: "start" }));
  await settleScroll();
  const newsTop = await top(".detail-pane");
  assert.ok(newsTop > 1000, "newsRevisitRestoresLoadedFloor: original position is on page two");
  await openNews(1001);
  assert.equal(await top(".detail-pane"), 0, "newsNewArticleStartsAtTop");
  await openNews(1000);
  await page.locator('[data-comment-id="1000025"]').waitFor();
  assert.ok(Math.abs(await top(".detail-pane") - newsTop) < 3, "newsRevisitRestoresLoadedFloor: delayed comments do not truncate restoration");
  const newsAnchorY = await page.locator('[data-comment-id="1000025"]').evaluate((element) => element.getBoundingClientRect().top);
  await openNews(1001);
  await page.evaluate(() => { window.__readingGrowth = true; });
  await openNews(1000);
  await page.locator('[data-comment-id="1000025"]').waitFor();
  assert.ok(Math.abs(await page.locator('[data-comment-id="1000025"]').evaluate((element) => element.getBoundingClientRect().top) - newsAnchorY) < 3,
    "newsChangedBodyKeepsCommentAnchor: a changed body height does not change the visible floor");
  await page.evaluate(() => { window.__readingGrowth = false; });
  await page.locator(".news-row").filter({ hasText: "阅读进度回归 1002" }).click();
  await openNews(1001);
  await page.waitForTimeout(400);
  assert.equal(await page.locator(".reader>h1").innerText(), "阅读进度回归 1001", "newsRapidSwitchIgnoresOldResponse");
  await page.screenshot({ path: "test-results/compact-news.png" });
  assert.deepEqual(errors, [], "readingProgress: no runtime errors");
  console.log("PASS circleNewPostStartsAtTop, circleRevisitRestoresLoadedFloor, circleReturnAndReopen, circleChangedBodyKeepsCommentAnchor, circleRapidSwitchIgnoresOldResponse, compactCircleLayout, newsNewArticleStartsAtTop, newsRevisitRestoresLoadedFloor, newsChangedBodyKeepsCommentAnchor, newsRapidSwitchIgnoresOldResponse");
} finally {
  await browser.close();
}
