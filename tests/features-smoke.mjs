import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { chromium } from "playwright";
import { defaultSettings } from "../src/types.ts";
import { checkAccountNavigation } from "./account-navigation.mjs";
import { checkReplyProfiles } from "./reply-profiles.mjs";
import { checkCommentFixes } from "./comment-fixes.mjs";
import { checkCommentSubmission } from "./comment-submission.mjs";
import { checkAboutUpdates } from "./about-updates.mjs";
import { checkThemeUI } from "./theme-ui.mjs";
import { checkDiagnostics } from "./diagnostics-ui.mjs";
import { checkMessageCenter } from "./message-center.mjs";

const base = process.env.ITHOME_TEST_URL || "http://127.0.0.1:5173";
const browser = await chromium.launch({ headless: true, channel: "msedge" });
const report = { publicCircle: {}, fixtures: {}, qr: {} };
try {
  if (process.env.ITHOME_FIXTURES_ONLY !== "1") {
  const live = await browser.newPage({
    viewport: { width: 1280, height: 860 },
  });
  await live.goto(base);
  await live.getByRole("button", { name: "圈子", exact: true }).click();
  await live.locator(".circle-card").first().waitFor({ timeout: 40000 });
  report.publicCircle.posts = await live.locator(".circle-card").count();
  assert.ok(report.publicCircle.posts > 0);
  for (const label of ["最新主帖", "最新评价", "最新回复"]) {
    await live
      .locator(".circle-sort")
      .getByRole("button", { name: label, exact: true })
      .click();
    await live.locator(".circle-card").first().waitFor({ timeout: 30000 });
  }
  await live.locator(".circle-open").first().click();
  await live.locator(".circle-detail.is-open").waitFor();
  await live.waitForFunction(
    () => !document.querySelector('.circle-reading [role="progressbar"]'),
    { timeout: 30000 },
  );
  assert.equal(await live.locator(".circle-reading .inline-error").count(), 0);
  await live.setViewportSize({ width: 375, height: 860 });
  assert.equal(await live.locator(".circle-feed").isVisible(), false);
  await live.getByRole("button", { name: "返回圈子列表" }).click();
  assert.equal(await live.locator(".circle-feed").isVisible(), true);
  await live.locator(".circle-topics button").first().click();
  await live.locator(".circle-card").first().waitFor({ timeout: 30000 });
  report.publicCircle.topicAndMobileDetail = "pass";
  await live.close();
  }

  // A native IPC test double exercises account writes without touching the user's account.
  const fixture = await browser.newPage({
    viewport: { width: 1280, height: 860 },
  });
  const errors = [];
  fixture.on("pageerror", (error) => errors.push(error.message));
  const imageBytes = await fs.readFile("src-tauri/icons/32x32.png");
  await fixture.route("https://avatar.ithome.com/**", (route) => route.fulfill({ body: imageBytes, contentType: "image/png" }));
  await fixture.route("https://img.ithome.com/app/emotion/imgs/**", (route) => route.fulfill({ body: imageBytes, contentType: "image/png" }));
  await fixture.route("https://qimg.ithome.com/newfiles/circle-render.png*", (route) => route.fulfill({ body: imageBytes, contentType: "image/png" }));
  await fixture.addInitScript(
    ({ defaults, imageBase64 }) => {
      window.isTauri = true;
      const state = {
        settings: defaults,
        calls: [],
        callbacks: {},
        listeners: {},
        favorites: Array.from({ length: 21 }, (_, i) => ({
          newsId: 1000 + i,
          title: `界面测试收藏 ${i + 1}`,
          newsPostDate: "2026-11-24T09:30:00",
          isNewsDeleted: false,
        })),
        blocks: [
          {
            UserID: 2,
            UserNick: "屏蔽测试用户",
            AddTime: "2026-11-24T09:00:00",
          },
        ],
        next: 0,
        circleDrafts: {},
        failCircleWrite: false,
        failCircleImage: false,
        imageCount: 0,
        badges: { comments: 4, posts: 2, messages: 3 },
        newsDrafts: JSON.parse(sessionStorage.getItem("fixture-news-drafts") || "{}"),
        navigationFixtures: false,
        targetMode: "ok",
        targetShape: "wrapped",
        replyProfileFixtures: false,
        unavailableProfile: false,
      };
      window.__fixture = state;
      const item = {
        id: 1000,
        title: "界面回归测试文章",
        date: "2026-11-24T09:30:00",
        orderDate: "2026-11-24T09:30:00",
        summary: "",
        image: "",
        url: "https://www.ithome.com/0/001/000.htm",
        comments: 2,
        forbidComment: false,
      };
      const comment = (id, userId) => ({
        id,
        userInfo: {
          id: userId,
          userNick: userId === 2 ? "屏蔽测试用户" : "界面测试家友",
          level: 57,
        },
        elements: [{ type: 0, content: "评论排版和表情测试[微笑]" }],
        postTime: "2026-11-24T09:30:00",
        support: 2,
        against: 0,
        floorStr: `${id}楼`,
        deviceTailModel: {
          name: "官方设备来源示例",
          color: "#4669b2",
          extraTails: [],
        },
        children: id === 1 ? [comment(11, 1)] : id === 11 ? [comment(12, 1)] : [],
        parentCommentId: 0,
        replyCommentId: 0,
        ...(state.replyProfileFixtures ? { replyUserInfo: { id: id === 12 ? undefined : id === 11 ? 2 : 3, userNick: id === 12 ? "不可用回复对象" : id === 11 ? "屏蔽回复对象" : "回复对象" } } : {}),
      });
      window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
      window.__TAURI_INTERNALS__ = {
        metadata: {
          currentWindow: { label: "main" },
          currentWebview: { label: "main" },
        },
        transformCallback(callback) {
          const id = ++state.next;
          state.callbacks[id] = callback;
          return id;
        },
        unregisterCallback(id) {
          delete state.callbacks[id];
        },
        convertFileSrc(value) {
          return value;
        },
        async invoke(command, args = {}) {
          if (["open_diagnostics", "clear_diagnostics", "report_diagnostic"].includes(command)) { state.calls.push({ command, ...args }); return; }
          if (command === "export_diagnostics") {
            state.calls.push({ command });
            if (state.diagnosticMode === "error") throw new Error("private-token export error fixture");
            return state.diagnosticMode !== "cancel";
          }
          if (command === "embedded_official" || command === "share_article") { state.calls.push({ command, ...args }); return; }
          if (command === "notice_sync" || command === "notice_status") return { badges: { ...state.badges }, notificationError: "" };
          if (command === "take_notification_target") return null;
          if (command === "badge_counts") return { ...state.badges };
          if (command === "message_read") {
            state.calls.push({ command, ...args });
            if (args.kind === "news-replies") state.badges.comments = 0;
            if (args.kind === "circle-replies") state.badges.posts = 0;
            return;
          }
          if (command === "device_tail") return { official: { deviceName: "Windows客户端" }, detectedModel: "测试电脑型号" };
          if (command === "test_notification") { state.calls.push({ command }); return; }
          if (command === "vote_comment") { state.calls.push({ command, ...args }); return { success: true, message: args.cancel ? "0" : "1" }; }
          if (command === "submit_comment") {
            state.calls.push({ command, ...args });
            if (state.submitCase === "pending") await new Promise((resolve) => { state.releaseSubmit = resolve; });
            if (state.submitCase === "uncertain") throw { message: "发送结果待确认，请先刷新评论核对；草稿已保留，不会自动重发" };
            state.commentRefreshActive = true;
            return { success: true, message: "合成提交成功", content: state.submitCase === "without-content" ? null : comment(9000, 1) };
          }
          if (command === "save_draft") { state.newsDrafts[`${args.id}:${args.reply}`] = args.body; sessionStorage.setItem("fixture-news-drafts", JSON.stringify(state.newsDrafts)); return; }
          if (command === "plugin:event|listen") {
            state.listeners[args.event] = args.handler;
            return ++state.next;
          }
          if (command.startsWith("plugin:")) return;
          if (command === "bootstrap")
            return {
              settings: state.settings,
              profile: { id: 1, nick: "界面测试账号" },
              channel: sessionStorage.getItem("fixture-channel") || "preview",
              version: "test",
              warnings: [],
            };
          if (command === "validate_session" || command === "sync_login")
            return { id: 1, nick: "界面测试账号" };
          if (command === "user_data") {
            state.calls.push({ command, ...args });
            if (state.unavailableProfile && args.kind === "profile" && args.id === 3) throw new Error("该用户资料不可见");
            if (args.kind === "profile") return { nickname: "界面测试账号", rank: 57, regtime: "2020-01-01T00:00:00", iplocation: "测试区域", commentcount: 2, newquancontentcount: 0, newquancommentcount: 0 };
            if (state.navigationFixtures && args.kind === "replies") return { list: [{ id: state.commentFixRoot ? 900 : 901, contentId: 77, contents: [{ type: 0, content: "精确回帖定位测试" }] }] };
            if (state.navigationFixtures && args.kind === "posts") return { list: [{ id: 77, contents: [{ type: 0, content: "主题帖返回测试" }] }] };
            if (state.navigationFixtures && args.kind === "comments") return [{ news: { id: 1000, title: "公开主页原文" }, comment: comment(8123, 1) }];
            return { list: [], current: 1, pageSize: 20, total: 0 };
          }
          if (command === "get_news" || command === "get_deals")
            return { data: [item], savedAt: Date.now() / 1000, stale: false };
          if (command === "get_news_slides") return { data: [], savedAt: 1, stale: false };
          if (command === "get_article")
            return {
              data: {
                item,
                html: "<p>本文用于界面回归验证，正文滚动与评论入口单独检查。</p>".repeat(18),
                author: "测试",
                source: "测试",
                sn: "fixture",
              },
              stale: false,
              savedAt: Date.now() / 1000,
            };
          if (command === "get_comments" && state.commentRefreshActive) {
            if (state.commentRefreshCase === "pending") await new Promise((resolve) => { state.releaseCommentRefresh = resolve; });
            if (state.commentRefreshCase === "error") throw new Error("合成评论刷新失败");
          }
          if (command === "get_comments" && state.commentFixFixtures) {
            const root = { ...comment(8000, 1), children: [comment(8001, 1)] };
            return { newsId: 1000, canComment: true, comments: [root, { ...root, id: 8002, children: [] }], hotComments: [root] };
          }
          if (command === "get_comments")
            return {
              newsId: 1000,
              hotCount: 10,
              userId: 1,
              canComment: true,
              ruleHint: "测试",
              comments: [comment(1, 1), comment(2, 2)],
              hotComments: [comment(1, 1), comment(2, 2)],
            };
          if (command === "get_children") {
            state.calls.push({ command, ...args });
            if (state.commentFixFixtures) return { comment: { ...comment(8000, 1), children: [comment(8001, 1)] } };
            if (state.targetMode === "error") throw new Error("模拟评论接口失败");
            if (state.targetMode === "deleted") return [];
            const target = comment(args.comment, state.targetMode === "blocked" ? 2 : 1);
            target.children = [];
            const root = { ...comment(999, 1), children: [comment(31, 1), comment(32, 1), comment(33, 1), { ...comment(34, 1), children: [target] }] };
            return state.targetShape === "direct" ? root : state.targetShape === "array" ? [root] : { newsId: args.id, comment: root };
          }
          if (command === "local_items") return [];
          if (command === "get_draft") return state.newsDrafts[`${args.id}:${args.reply}`] || "";
          if (command === "get_circle_draft") return state.circleDrafts[`${args.id}:${args.reply}:${args.topic}`] || "";
          if (command === "save_circle_draft") {
            state.circleDrafts[`${args.id}:${args.reply}:${args.topic}`] = args.body;
            return;
          }
          if (command === "import_circle_image" || command === "import_circle_file") {
            const id = String(++state.imageCount).padStart(64, "0") + ".png";
            return { id, mime: "image/png", caption: "" };
          }
          if (command === "circle_image_data") {
            return Uint8Array.from(atob(imageBase64), (ch) => ch.charCodeAt(0)).buffer;
          }
          if (command === "upload_circle_image") {
            state.calls.push({ command, ...args });
            if (state.failCircleImage) throw { message: "模拟图片上传失败，草稿已保留" };
            return { url: "https://qimg.ithome.com/newfiles/circle-render.png", width: 32, height: 32 };
          }
          if (command === "open_external") { state.calls.push({ command, ...args }); return; }
          if (command === "check_for_updates") { state.calls.push({ command, ...args }); return { mode: sessionStorage.getItem("fixture-channel") === "store" ? "store" : "portable", available: false, version: "test", url: "", canInstall: false }; }
          if (command === "message_data") {
            state.calls.push({ command, ...args });
            if (args.kind === "unread") return { totalCount: 3 };
            if (args.kind === "conversations") return [{ id: 1, anotherUserId: -1, summary: "系统消息测试摘要", lastTime: "2026-11-24T12:00:00", notReadMessageCount: 1, anotherUserBaseInfoModel: { id: -1, userNick: "通知测试" } }];
            if (args.kind === "conversation") return Array.from({length:21},(_,i)=>({ messageId: i+2, fromUserId: -1, contentType: 2, systemNotifyElements: [{ type: 0, content: i ? `通知测试正文 ${i}` : "通知测试正文" }], createTime: "2026-11-24T12:00:00" }));
            if (args.kind === "news-replies") {
              if (state.messageCase === "error") throw new Error("模拟回复读取失败");
              if (state.messageCase === "pending") await new Promise((resolve) => { state.releaseMessage = resolve; });
              const row = (id) => ({ comment: { ...comment(8000, 1), elements: [{ type: 0, content: "合成原评论" }], children: [{ ...comment(id, 3), elements: [{ type: 0, content: `合成收到回复${id}` }] }] }, news: { id: 1000, title: "界面回归测试文章" } });
              if (state.messageCase === "missing") return [{ ...row(100), comment: { ...comment(8000, 1), children: [] } }, { comment: null, news: { id: 1000 } }];
              if (state.messageCase) return args.cursor ? [row(91), row(90), row(89)] : Array.from({ length: 10 }, (_, i) => row(100 - i));
              return Array.from({length:21},(_,i)=> i === 1 ? { comment: null, news: { id: 1000 } } : row(i===0 ? 0 : i+3));
            }
            return { current: 1, total: 1, pageSize: 20, list: [{ id: 9, contentId: 77, user: { id: 1, userNick: "测试圈子回复" }, contents: [{ type: 0, content: "圈子回复测试" }], createTime: "2026-11-24T12:00:00" }] };
          }
          if (command === "get_circle") {
            const post = { id: 77, user: { id: 1, userNick: "圈子测试家友" }, contents: [
              { type: 0, content: "圈子互动测试正文" },
              { type: 2, content: "微软商店地址", link: "https://apps.microsoft.com/detail/fixture" },
              { type: 1, src: "https://qimg.ithome.com/newfiles/circle-render.png", content: "账号 小尾巴设置" },
              { type: 0, content: "图片后面的正文" },
              { type: 3, content: "#真实协议测试话题#", topicId: 4030 },
            ], pictures: [{ src: "https://qimg.ithome.com/newfiles/circle-render.png", alt: "账号 小尾巴设置" }], support: 2, voteStatus: 0, starStatus: 0, commentCount: 1, createTime: "2026-11-24T12:00:00" };
            if (args.kind === "floor") {
              state.calls.push({ command, ...args });
              if (state.commentFixFixtures) return { data: { comment: { ...post, id: 900, contents: [{ type: 0, content: "同文不同 ID[微笑]" }], replyComments: [{ ...post, id: 901 }] } } };
              if (state.targetMode === "error") throw new Error("模拟回帖接口失败");
              return { data: { comment: { ...post, id: 78, replyComments: state.targetMode === "deleted" ? [] : [{ ...post, id: args.id, user: { id: state.targetMode === "blocked" ? 2 : 1, userNick: "定位的回帖作者" }, contents: [{ type: 0, content: "精确回帖定位测试" }] }] } }, stale: false, savedAt: Date.now() / 1000 };
            }
            const replyFixture = state.replyProfileFixtures ? { replyUser: { id: 3, userNick: "圈子回复对象" }, replyComments: [{ ...post, id: 79, replyUser: { id: 4, userNick: "楼中楼回复对象" } }] } : {};
            if (args.kind === "comments" && state.commentFixFixtures) {
              const root = { ...post, id: 900, replyCount: 1, contents: [{ type: 0, content: "同文不同 ID[微笑]" }], replyComments: [{ ...post, id: 901 }] };
              return { data: { list: [root, root, { ...root, id: 902, replyCount: 0, replyComments: [] }], total: 3 } };
            }
            const data = args.kind === "detail" ? post : args.kind === "comments" ? { list: [{ ...post, ...replyFixture, id: 78, floorStr: "1楼", contents: [{ type: 0, content: "圈子评论测试" }] }], total: 1 } : { list: [{ feedType: 7, feedContent: { data: Array.from({ length: 10 }, (_, index) => ({ id: 4030 + index, name: index ? `布局测试话题 ${index + 1}` : "真实协议测试话题", logo: "https://qimg.ithome.com/newfiles/circle-render.png" })) } }, { feedType: 2, feedContent: post }], leftCount: 0 };
            return { data, stale: false, savedAt: Date.now() / 1000 };
          }
          if (command === "circle_action") {
            if (state.settings.readOnly) throw { message: "只读模式已开启" };
            state.calls.push({ command, ...args });
            if (state.failCircleWrite) throw { message: "操作结果待确认，请先刷新核对；草稿已保留，不会自动重发" };
            return { success: true, data: {} };
          }
          if (command === "get_drafts")
            return [
              {
                newsId: 1000,
                replyId: 0,
                body: "测试草稿",
                updated: 1795480000,
              },
            ];
          if (command === "cache_image") return args.url;
          if (command === "get_stats")
            return { cacheBytes: 0, historyCount: 0, favoritesCount: 0 };
          if (command === "save_settings") {
            state.settings = args.settings;
            return state.settings;
          }
          if (command === "reset_settings") return defaults;
          if (command === "account_data") {
            if (state.navigationFixtures && args.kind === "comments") return Array.from({ length: 20 }, (_, index) => ({ news: { id: 1000, title: `定位原文 ${index + 1}` }, comment: comment(8000 + (args.page - 1) * 20 + index, 1) }));
            if (state.navigationFixtures && args.kind === "posts") return { list: [{ id: 77, contents: [{ type: 0, content: "主题帖返回测试" }] }] };
            if (args.kind === "favorites")
              return state.favorites.slice(
                (args.page - 1) * 20,
                args.page * 20,
              );
            if (args.kind === "blacklist") return state.blocks;
            if (args.kind === "comments")
              return [
                {
                  news: { id: 1000, title: "界面回归测试文章" },
                  comment: comment(1, 1),
                },
              ];
            if (args.kind === "posts" || args.kind === "starred-posts")
              return { current: 1, total: 0, pageSize: 20, list: [] };
            if (args.kind === "following")
              return { current: 1, total: 0, pageSize: 20, list: [] };
          }
          if (command === "account_action") {
            if (state.settings.readOnly) throw { message: "只读模式已开启" };
            state.calls.push({ command, ...args });
            if (args.kind === "favorite-remove")
              state.favorites = state.favorites.filter(
                (v) => v.newsId !== args.id,
              );
            if (args.kind === "unblock")
              state.blocks = state.blocks.filter((v) => v.UserID !== args.id);
            if (args.kind === "block") state.blocks.push({ UserID: args.id, UserNick: "屏蔽测试用户" });
            return;
          }
          if (command === "open_official") {
            state.calls.push({ command, ...args });
            return;
          }
          if (["save_draft", "toggle_favorite", "logout"].includes(command))
            return;
          throw new Error(`Unexpected test command: ${command}`);
        },
      };
    },
    { defaults: { ...defaultSettings, validateSessionOnStart: false, backgroundNoticeSeen: true }, imageBase64: imageBytes.toString("base64") },
  );
  await fixture.goto(base);
  await fixture.locator(".comment-thread").first().waitFor();
  // Resizing through the rail/mobile breakpoints must keep controls in their own area.
  for (const width of [601, 690, 785, 850, 851, 1000]) {
    await fixture.setViewportSize({ width, height: 860 });
    const rail = await fixture.locator(".sidebar").boundingBox();
    for (const button of await fixture.locator(".sidebar button:visible").all()) {
      const box = await button.boundingBox();
      assert.ok(box.x >= rail.x && box.x + box.width <= rail.x + rail.width + 1,
        `responsiveRailContainment: navigation button must fit the rail at ${width}px`);
    }
    const reader = await fixture.locator(".detail-pane").boundingBox();
    assert.ok(reader.x >= rail.x + rail.width - 1,
      `responsiveRailContainment: reader must not overlap navigation at ${width}px`);
    if (width === 785) await fixture.screenshot({ path: "test-results/responsive-rail-fixture.png" });
  }
  for (const width of [320, 375, 600]) {
    await fixture.setViewportSize({ width, height: 860 });
    assert.equal(await fixture.locator(".sidebar").isVisible(), false,
      "mobileReadingSingleToolbar: reading shows one bottom bar");
    const toolbar = await fixture.locator(".article-toolbar").boundingBox();
    assert.ok(Math.abs(toolbar.y + toolbar.height - 860) <= 1,
      "mobileReadingSingleToolbar: toolbar sits at the viewport bottom");
    for (const button of await fixture.locator(".article-toolbar button").all()) {
      const box = await button.boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= width,
        `mobileReadingSingleToolbar: every action fits at ${width}px`);
    }
    if (width === 375) await fixture.screenshot({ path: "test-results/mobile-reading-toolbar-fixture.png" });
  }
  await fixture.getByRole("button", { name: "返回列表", exact: true }).click();
  assert.equal(await fixture.locator(".sidebar").isVisible(), true,
    "mobileReadingSingleToolbar: returning to the list restores navigation");
  await fixture.locator(".news-row").first().click();
  await fixture.locator(".comment-thread").first().waitFor();
  await fixture.setViewportSize({ width: 1280, height: 860 });
  assert.equal(
    await fixture.locator(".comment-thread:not(.nested)").count(),
    2,
    "Official blacklist must hide the blocked author",
  );
  assert.equal(await fixture.getByRole("textbox", { name: "评论草稿" }).count(), 0);
  await fixture.locator(".toolbar-comment").click();
  assert.equal(await fixture.getByRole("textbox", { name: "评论草稿" }).count(), 0);
  await fixture.waitForFunction(() => document.querySelector(".comments")?.getBoundingClientRect().top < 180);
  await fixture.waitForFunction(() => document.querySelector(".toolbar-comment")?.getAttribute("aria-label") === "写评论");
  assert.equal(await fixture.locator(".toolbar-comment .comment-count").innerText(), "2", "hotCount is a limit, not the comment total");
  await fixture.locator(".toolbar-comment").click();
  await fixture.getByRole("textbox", { name: "评论草稿" }).waitFor();
  await fixture.getByRole("textbox", { name: "评论草稿" }).fill("新闻评论草稿恢复测试");
  await fixture.getByRole("button", { name: "取消评论", exact: true }).click();
  const support = fixture.getByRole("button", { name: "支持评论 1", exact: true }).first();
  await support.click();
  await fixture.waitForFunction(() => document.querySelector('[aria-label="支持评论 1"]')?.getAttribute("aria-pressed") === "true");
  assert.ok((await support.innerText()).includes("取消"));
  assert.equal(await support.locator(".vote-feedback").innerText(), "🌸");
  const color = await support.evaluate((button) => getComputedStyle(button).color.match(/\d+/g).map(Number));
  assert.ok(color[1] > color[0], "Supporting must stay green after activation");
  await support.click();
  const against = fixture.getByRole("button", { name: "反对评论 1", exact: true }).first();
  await against.click();
  await fixture.waitForFunction(() => document.querySelector('[aria-label="反对评论 1"]')?.getAttribute("aria-pressed") === "true");
  assert.equal(await against.locator(".vote-feedback").innerText(), "💩");
  await against.click();
  await fixture.locator(".toolbar-comment").click();
  await fixture.waitForFunction(() => document.querySelector('[aria-label="评论草稿"]')?.value === "新闻评论草稿恢复测试");
  await fixture.getByRole("button", { name: "关闭评论", exact: true }).click();
  await fixture.reload();
  await fixture.locator(".comments").getByRole("button", { name: "写评论", exact: true }).click();
  await fixture.waitForFunction(() => document.querySelector('[aria-label="评论草稿"]')?.value === "新闻评论草稿恢复测试");
  await fixture.getByRole("button", { name: "取消评论", exact: true }).click();
  const commentSubmission = await checkCommentSubmission(fixture);
  const feedWidth = (await fixture.locator(".feed-pane").boundingBox()).width;
  const handle = await fixture.locator(".splitter").boundingBox();
  await fixture.mouse.move(handle.x + handle.width / 2, 200);
  await fixture.mouse.down(); await fixture.mouse.move(handle.x + 72, 200); await fixture.mouse.up();
  assert.ok((await fixture.locator(".feed-pane").boundingBox()).width > feedWidth + 50);
  await fixture.setViewportSize({ width: 900, height: 860 });
  assert.ok((await fixture.locator(".detail-pane").boundingBox()).width >= 390, "Resizing after dragging must keep a usable reader");
  await fixture.setViewportSize({ width: 1280, height: 860 });
  await fixture.locator(".news-row.selected").click();
  await fixture.locator(".welcome").waitFor();
  await fixture.locator(".news-row").first().click();
  await fixture.locator(".reader").waitFor();
  assert.equal(await fixture.getByRole("textbox", { name: "评论草稿" }).count(), 0, "Reopening the same article must not repeat an old compose request");
  assert.equal(await fixture.evaluate(() => !window.dispatchEvent(new MouseEvent("contextmenu", { cancelable: true }))), true);
  for (const key of ["F12", "I", "J", "C", "U"]) assert.equal(await fixture.evaluate((key) => !window.dispatchEvent(new KeyboardEvent("keydown", { key, ctrlKey: key !== "F12", shiftKey: ["I", "J", "C"].includes(key), cancelable: true })), key), true);
  await fs.mkdir("test-results", { recursive: true });
  await fixture.locator(".detail-pane").evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await fixture.locator(".official-emoji img").first().waitFor();
  await fixture.waitForFunction(() =>
    [...document.querySelectorAll(".official-emoji img")].some(
      (image) => image.complete && image.naturalWidth > 0,
    ),
  );
  await fixture.screenshot({ path: "test-results/comments-desktop.png" });
  await fixture.getByRole("button", { name: "切换深色", exact: true }).click();
  await fixture.locator(".app.dark").waitFor();
  await fixture.waitForFunction(() => !document.documentElement.classList.contains("appearance-changing"));
  await fixture.setViewportSize({ width: 375, height: 860 });
  await fixture.locator(".detail-pane").evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await fixture.screenshot({ path: "test-results/comments-mobile-dark.png" });
  await fixture.setViewportSize({ width: 1280, height: 860 });
  await fixture.getByRole("button", { name: "切换浅色", exact: true }).click();
  await fixture.locator(".app.light").waitFor();
  await fixture.waitForFunction(() => !document.documentElement.classList.contains("appearance-changing"));
  await fixture.getByRole("button", { name: "资讯", exact: true }).click();
  await fixture.locator(".welcome").waitFor();
  assert.equal(await fixture.locator(".reader").count(), 0);
  await fixture.getByRole("button", { name: "我的", exact: true }).click();
  await fixture
    .locator(".account-shortcuts")
    .getByRole("button", { name: "收藏", exact: true })
    .click();
  await fixture.locator(".account-row").nth(19).waitFor();
  await fixture.getByRole("button", { name: "加载更多", exact: true }).click();
  await fixture.locator(".account-row").nth(20).waitFor();
  const topbar = await fixture.locator(".topbar").boundingBox();
  assert.ok(topbar.x + topbar.width >= 1278, "Account header must cover the content width");
  const beforeShortcuts = await fixture.locator(".account-shortcuts").boundingBox();
  const beforeMenu = await fixture.locator(".account-menu").boundingBox();
  await fixture.locator(".account-content").evaluate((element) => { element.scrollTop = 600; });
  const fixed = await fixture.locator(".account-shortcuts").boundingBox();
  assert.ok(Math.abs(fixed.y - beforeShortcuts.y) <= 1, "Four account shortcuts must remain fixed");
  assert.equal((await fixture.locator(".account-menu").boundingBox()).y, beforeMenu.y, "Side menu must not scroll with account content");
  assert.equal(await fixture.locator(".detail-pane").evaluate((element) => element.scrollTop), 0);
  await fixture.locator(".account-content").evaluate((element) => { element.scrollTop = 0; });
  await fixture
    .getByRole("button", { name: "取消收藏", exact: true })
    .first()
    .click();
  await fixture
    .getByRole("dialog")
    .getByRole("button", { name: "确认", exact: true })
    .click();
  await fixture.waitForFunction(() =>
    window.__fixture.calls.some((call) => call.kind === "favorite-remove"),
  );
  await fixture.getByRole("button", { name: "黑名单", exact: true }).click();
  await fixture.getByText("屏蔽测试用户", { exact: true }).waitFor();
  await fixture.getByRole("button", { name: "解除屏蔽", exact: true }).click();
  await fixture
    .getByRole("dialog")
    .getByRole("button", { name: "确认", exact: true })
    .click();
  await fixture.waitForFunction(() => window.__fixture.blocks.length === 0);
  await fixture.getByRole("button", { name: "我的草稿", exact: true }).click();
  await fixture.getByText("测试草稿", { exact: true }).waitFor();
  await fixture.getByRole("button", { name: "消息", exact: true }).click();
  await fixture.getByText("会话未读 3", { exact: true }).waitFor();
  await fixture.locator(".message-summary").click();
  await fixture.getByText("通知测试正文", { exact: true }).waitFor();
  const detailHeader = await fixture.locator(".message-detail-heading").boundingBox();
  const tabsBefore = await fixture.locator(".message-tabs").boundingBox();
  await fixture.locator(".message-list").evaluate((element) => { element.scrollTop = 900; });
  assert.equal((await fixture.locator(".message-detail-heading").boundingBox()).y, detailHeader.y);
  assert.equal((await fixture.locator(".message-tabs").boundingBox()).y, tabsBefore.y);
  await fixture.getByRole("tab", { name: "评论回复", exact: true }).click();
  await fixture.locator(".message-reply").first().waitFor();
  await fixture.getByRole("tab", { name: "帖子回复", exact: true }).click();
  await fixture.getByText("圈子回复测试", { exact: true }).waitFor();
  await fixture.screenshot({ path: "test-results/messages-fixture.png" });
  await fixture.setViewportSize({ width: 375, height: 860 });
  assert.equal(await fixture.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
  await fixture.screenshot({ path: "test-results/messages-mobile-fixture.png" });
  await fixture.setViewportSize({ width: 1280, height: 860 });
  const messageChecks = await checkMessageCenter(fixture);
  await fixture.getByRole("button", { name: "圈子", exact: true }).click();
  await fixture.locator(".circle-topics").waitFor();
  assert.equal(await fixture.locator(".circle-topics button").count(), 10,
    "circleTopicsLargeIcons: all topics remain available in the horizontal strip");
  await fixture.locator(".circle-open").first().click();
  await fixture.getByRole("button", { name: "写评论", exact: true }).waitFor();
  const topicsAfterOpen = await fixture.locator(".circle-topics").boundingBox();
  const circleFeed = await fixture.locator(".circle-feed").boundingBox();
  assert.ok(topicsAfterOpen.width > circleFeed.width && topicsAfterOpen.height > 100,
    "circleTopicsLargeIcons: restores the full-width topic card");
  assert.equal((await fixture.locator(".circle-topics .image-wrap").first().boundingBox()).width, 48, "circleTopicsLargeIcons: restores 48px topic icons");
  const circleDetail = await fixture.locator(".circle-detail").boundingBox();
  assert.ok(circleDetail.y >= topicsAfterOpen.y + topicsAfterOpen.height,
    "circleTopicsLargeIcons: restored topic card sits above both panes");
  const commentActions = fixture.locator(".circle-comment > .circle-counts").first();
  await commentActions.waitFor();
  const likeBox = await commentActions.locator("button").nth(0).boundingBox();
  const replyBox = await commentActions.locator("button").nth(1).boundingBox();
  assert.ok(replyBox.x - likeBox.x - likeBox.width <= 12 && likeBox.width < 64,
    "circleCommentActionsCompact: like and reply use compact adjacent buttons");
  await fixture.screenshot({ path: "test-results/circle-layout-fixture.png" });
  await fixture.setViewportSize({ width: 375, height: 860 });
  assert.equal(await fixture.locator(".circle-topics").isVisible(), false,
    "circleTopicsLargeIcons: narrow detail retains its reading space");
  await fixture.setViewportSize({ width: 1280, height: 860 });
  const articleImage = fixture.locator(".circle-reading .circle-article-image");
  assert.equal(await articleImage.count(), 1, "Inline images must not repeat in the picture grid");
  assert.equal(await articleImage.locator("figcaption").innerText(), "账号 小尾巴设置");
  assert.ok((await articleImage.boundingBox()).width > 400, "Article screenshots should use reading width");
  await fixture.locator(".circle-reading .circle-inline-link").click();
  assert.ok(await fixture.evaluate(() => window.__fixture.calls.some((call) => call.command === "open_external" && call.url === "https://apps.microsoft.com/detail/fixture")));
  assert.equal(await fixture.locator(".circle-reading .circle-inline-topic").innerText(), "#真实协议测试话题#");
  assert.ok(await fixture.locator(".circle-reading .circle-copy").first().evaluate((element) => {
    const children = Array.from(element.children);
    return children.findIndex((item) => item.tagName === "FIGURE") < children.findIndex((item) => item.textContent === "图片后面的正文");
  }));
  await fixture.locator(".circle-reading .circle-inline-topic").click();
  await fixture.getByRole("heading", { name: "真实协议测试话题", exact: true }).waitFor();
  await fixture.locator(".circle-open").first().click();
  await fixture.getByRole("button", { name: "写评论", exact: true }).waitFor();
  await fixture.getByRole("button", { name: "点赞 2", exact: true }).click();
  await fixture.getByRole("button", { name: "已赞 3", exact: true }).waitFor();
  await fixture.locator(".circle-post-actions").getByRole("button", { name: "收藏", exact: true }).click();
  await fixture.getByRole("button", { name: "已收藏", exact: true }).waitFor();
  await fixture.locator(".circle-comment").getByRole("button", { name: "回复", exact: true }).click();
  await fixture.getByRole("textbox", { name: "圈子草稿" }).fill("测试圈子评论草稿");
  await fixture.getByRole("button", { name: "暂存并关闭", exact: true }).click();
  await fixture.locator(".circle-comment").getByRole("button", { name: "回复", exact: true }).click();
  await fixture.waitForFunction(() => document.querySelector('[aria-label="圈子草稿"]')?.value === "测试圈子评论草稿");
  await fixture.getByRole("button", { name: "发表回复", exact: true }).click();
  await fixture.getByRole("dialog").waitFor({ state: "hidden" });
  assert.ok(await fixture.evaluate(() => window.__fixture.calls.some((call) => call.kind === "reply" && call.id === 77 && call.reply === 78 && call.body === "测试圈子评论草稿")));
  await fixture.getByRole("button", { name: "发帖", exact: true }).click();
  await fixture.getByRole("textbox", { name: "圈子草稿" }).fill("测试圈子动态草稿");
  await fixture.evaluate(() => { window.__fixture.failCircleWrite = true; });
  await fixture.getByRole("button", { name: "发布动态", exact: true }).click();
  await fixture.getByRole("alert").getByText(/操作结果待确认/).waitFor();
  assert.equal(await fixture.getByRole("textbox", { name: "圈子草稿" }).inputValue(), "测试圈子动态草稿");
  await fixture.waitForTimeout(700);
  assert.equal(await fixture.evaluate(() => window.__fixture.calls.filter((call) => call.kind === "post").length), 1, "Uncertain submissions must never auto retry");
  await fixture.getByRole("button", { name: "暂存并关闭", exact: true }).click();
  await fixture.getByRole("button", { name: "发帖", exact: true }).click();
  await fixture.waitForFunction(() => document.querySelector('[aria-label="圈子草稿"]')?.value === "测试圈子动态草稿");
  await fixture.setViewportSize({ width: 375, height: 860 });
  assert.equal(await fixture.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
  await fixture.waitForTimeout(350);
  await fixture.screenshot({ path: "test-results/circle-compose-mobile-fixture.png" });
  await fixture.setViewportSize({ width: 1280, height: 860 });
  await fixture.evaluate(() => { window.__fixture.failCircleWrite = false; });
  await fixture.waitForTimeout(350);
  await fixture.screenshot({ path: "test-results/circle-compose-fixture.png" });
  await fixture.getByRole("button", { name: "发布动态", exact: true }).click();
  await fixture.getByRole("dialog").waitFor({ state: "hidden" });
  assert.ok(await fixture.evaluate(() => window.__fixture.calls.some((call) => call.kind === "post" && call.id === 0 && call.topic === 4030)));
  await fixture.getByRole("button", { name: "发帖", exact: true }).click();
  await fixture.getByRole("textbox", { name: "圈子草稿" }).fill("图文动态恢复测试");
  await fixture.locator('input[aria-label="添加圈子图片"]').setInputFiles(["src-tauri/icons/32x32.png", "src-tauri/icons/128x128.png"]);
  await fixture.waitForFunction(() => document.querySelectorAll(".circle-compose-image").length === 2 && !document.querySelector('[aria-label="圈子草稿"]')?.disabled);
  await fixture.getByRole("textbox", { name: "图片 1 说明", exact: true }).fill("首页截图");
  await fixture.getByRole("textbox", { name: "图片 2 说明", exact: true }).fill("设置截图");
  await fixture.getByRole("button", { name: "前移图片 2", exact: true }).click();
  assert.equal(await fixture.getByRole("textbox", { name: "图片 1 说明", exact: true }).inputValue(), "设置截图");
  await fixture.getByRole("button", { name: "查看图片 1", exact: true }).click();
  await fixture.getByRole("button", { name: "关闭预览", exact: true }).click();
  await fixture.getByRole("textbox", { name: "圈子草稿" }).evaluate((element) => {
    const transfer = new DataTransfer(); transfer.items.add(new File([new Uint8Array([1, 2, 3])], "paste.png", { type: "image/png" }));
    element.dispatchEvent(new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }));
  });
  await fixture.waitForFunction(() => document.querySelectorAll(".circle-compose-image").length === 3 && !document.querySelector('[aria-label="圈子草稿"]')?.disabled);
  await fixture.getByRole("button", { name: "移除图片 3", exact: true }).click();
  assert.equal(await fixture.locator(".circle-compose-image").count(), 2);
  await fixture.getByRole("checkbox", { name: "大图模式", exact: true }).check();
  await fixture.getByRole("button", { name: "＃ 话题", exact: true }).click();
  await fixture.getByRole("button", { name: "链接", exact: true }).click();
  await fixture.getByRole("textbox", { name: "链接文字", exact: true }).fill("微软商店");
  await fixture.getByRole("textbox", { name: "链接地址", exact: true }).fill("https://apps.microsoft.com/detail/fixture");
  await fixture.getByRole("button", { name: "插入", exact: true }).click();
  await fixture.getByRole("button", { name: "暂存并关闭", exact: true }).click();
  await fixture.getByRole("button", { name: "发帖", exact: true }).click();
  await fixture.getByRole("textbox", { name: "图片 1 说明", exact: true }).waitFor();
  await fixture.waitForFunction(() => Array.from(document.querySelectorAll(".circle-compose-preview img")).length === 2 &&
    Array.from(document.querySelectorAll(".circle-compose-preview img")).every((image) => image.naturalWidth === 32));
  assert.equal(await fixture.getByRole("textbox", { name: "图片 1 说明", exact: true }).inputValue(), "设置截图");
  assert.equal(await fixture.getByRole("textbox", { name: "图片 2 说明", exact: true }).inputValue(), "首页截图");
  assert.equal(await fixture.getByRole("checkbox", { name: "大图模式", exact: true }).isChecked(), true);
  const postsBeforeUploadFailure = await fixture.evaluate(() => window.__fixture.calls.filter((call) => call.command === "circle_action" && call.kind === "post").length);
  await fixture.evaluate(() => { window.__fixture.failCircleImage = true; });
  await fixture.getByRole("button", { name: "发布动态", exact: true }).click();
  await fixture.getByRole("alert").getByText(/模拟图片上传失败/).waitFor();
  assert.equal(await fixture.evaluate(() => window.__fixture.calls.filter((call) => call.command === "circle_action" && call.kind === "post").length), postsBeforeUploadFailure);
  assert.equal(await fixture.locator(".circle-compose-image").count(), 2);
  await fixture.evaluate(() => { window.__fixture.failCircleImage = false; });
  await fixture.getByRole("button", { name: "重试上传", exact: true }).click();
  await fixture.waitForFunction(() => !document.querySelector('[aria-label="圈子草稿"]')?.disabled);
  await fixture.screenshot({ path: "test-results/circle-compose-images-fixture.png" });
  await fixture.setViewportSize({ width: 375, height: 860 });
  assert.equal(await fixture.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
  await fixture.screenshot({ path: "test-results/circle-compose-images-mobile-fixture.png" });
  await fixture.setViewportSize({ width: 1280, height: 860 });
  await fixture.getByRole("button", { name: "发布动态", exact: true }).click();
  await fixture.getByRole("dialog").waitFor({ state: "hidden" });
  const imagePost = await fixture.evaluate(() => window.__fixture.calls.filter((call) => call.command === "circle_action" && call.kind === "post").at(-1));
  assert.deepEqual(imagePost.compose.images.map((image) => image.caption), ["设置截图", "首页截图"]);
  assert.equal(imagePost.compose.bigImage, true);
  assert.ok(imagePost.compose.elements.some((element) => element.type === 3 && element.topicId === 4030));
  assert.ok(imagePost.compose.elements.some((element) => element.type === 2 && element.content === "微软商店" && element.link === "https://apps.microsoft.com/detail/fixture"));
  assert.equal(await fixture.evaluate(() => Object.values(window.__fixture.circleDrafts).filter(Boolean).length), 0);
  const accountNavigation = await checkAccountNavigation(fixture);
  const replyProfiles = await checkReplyProfiles(fixture);
  const commentFixes = await checkCommentFixes(fixture);
  await fixture
    .getByRole("button", { name: "设置", exact: true })
    .last()
    .click();
  await fixture.locator(".settings-sections").getByRole("button", { name: "账号", exact: false }).click();
  assert.equal(await fixture.locator(".sidebar .nav-active, .sidebar .profile-nav-active").count(), 1,
    "sidebarSingleSelection: settings highlights only its own entry");
  assert.equal(await fixture.locator(".sidebar-bottom > button:last-child.nav-active").count(), 1);
  await fixture.setViewportSize({ width: 375, height: 860 });
  assert.equal(await fixture.locator(".sidebar .profile-nav-mobile-active").isVisible(), true,
    "sidebarSingleSelection: mobile settings keeps the visible My entry active");
  await fixture.setViewportSize({ width: 1280, height: 860 });
  await fixture.getByRole("combobox", { name: "尾巴模式", exact: true }).selectOption("windows");
  await fixture.waitForFunction(() => window.__fixture.settings.deviceTailMode === "windows");
  await fixture.getByText("Windows客户端", { exact: true }).waitFor();
  await fixture.locator(".settings-sections").getByRole("button", { name: "通知", exact: false }).click();
  await fixture.getByRole("switch", { name: "通知总开关", exact: true }).click();
  await fixture.getByRole("button", { name: "发送测试通知", exact: true }).click();
  assert.ok(await fixture.evaluate(() => window.__fixture.calls.some((call) => call.command === "test_notification")));
  await fixture.locator(".settings-sections").getByRole("button", { name: "账号", exact: false }).click();
  await fixture.getByRole("switch", { name: "只读模式", exact: true }).click();
  assert.equal(
    await fixture.evaluate(() => window.__fixture.settings.readOnly),
    true,
  );
  await fs.mkdir("test-results", { recursive: true });
  await fixture.screenshot({ path: "test-results/settings-desktop.png" });
  for (const name of ["外观", "阅读", "存储", "关于"]) {
    await fixture.locator(".settings-sections").getByRole("button", { name, exact: false }).click();
    await fixture.screenshot({ path: 'test-results/settings-' + name + '.png' });
  }
  assert.deepEqual(await fixture.locator(".about-links button").allTextContents(), ["IT之家官网", "产品网站", "检查更新"], "aboutWebsiteAndUpdate: official site, product website and update action");
  await fixture.getByRole("button", { name: "产品网站", exact: true }).click();
  assert.ok(await fixture.evaluate(() => window.__fixture.calls.some(call => call.command === "open_external" && call.url === "https://smileher.github.io/ITFamily/")), "aboutWebsiteAndUpdate: opens GitHub Pages");
  await fixture.getByRole("button", { name: "检查更新", exact: true }).click();
  assert.ok(await fixture.evaluate(() => window.__fixture.calls.some(call => call.command === "check_for_updates")), "aboutWebsiteAndUpdate: uses the channel-aware native action");
  const writesBeforeReadonly = await fixture.evaluate(() => window.__fixture.calls.filter((call) => call.command === "circle_action").length);
  await fixture.getByRole("button", { name: "圈子", exact: true }).click();
  assert.equal(await fixture.getByRole("button", { name: "发帖", exact: true }).isDisabled(), true);
  await fixture.locator(".circle-open").first().click();
  assert.equal(await fixture.getByRole("button", { name: "写评论", exact: true }).isDisabled(), true);
  assert.equal(await fixture.evaluate(() => window.__fixture.calls.filter((call) => call.command === "circle_action").length), writesBeforeReadonly);
  await fixture.getByRole("button", { name: "我的", exact: true }).click();
  await fixture.getByRole("button", { name: "返回账号首页" }).click();
  const stream = await fixture.locator(".account-home .profile-stream").boundingBox();
  assert.ok(stream.height >= 380, `Profile content needs usable height, got ${stream.height}`);
  await fixture.screenshot({ path: "test-results/account-desktop.png" });
  for (const [name, kind] of [["之家商城", "mall"], ["我的资产", "assets"], ["金币任务", "tasks"], ["我的投稿", "contributions"], ["帮助与反馈", "feedback"]]) {
    await fixture.getByRole("button", { name, exact: true }).click();
    await fixture.locator(".official-webview-slot").waitFor();
    await fixture.waitForFunction((kind) => window.__fixture.calls.some((c) => c.command === "embedded_official" && c.action === "open" && c.kind === kind), kind);
    await fixture.getByRole("button", { name: "返回我的", exact: true }).click();
  }
  await fixture.getByRole("button", { name: "重新授权", exact: true }).click();
  await fixture.getByRole("button", { name: "微信扫码", exact: true }).click();
  assert.ok(
    await fixture.evaluate(() =>
      window.__fixture.calls.some((call) => call.kind === "login-wechat"),
    ),
  );
  await fixture.evaluate(() => {
    const state = window.__fixture;
    state.callbacks[state.listeners["official-login-ready"]]({
      event: "official-login-ready",
      payload: null,
    });
  });
  await fixture.getByRole("dialog").waitFor({ state: "hidden" });
  await fixture.setViewportSize({ width: 375, height: 860 });
  await fixture.screenshot({ path: "test-results/account-mobile.png" });
  const nav = await fixture.locator(".sidebar").boundingBox();
  assert.ok(
    nav.height <= 62 && nav.height >= 54,
    "Mobile navigation must remain compact",
  );
  assert.deepEqual(errors, []);
  const themeChecks = await checkThemeUI(fixture);
  const aboutUpdates = await checkAboutUpdates(fixture);
  const diagnosticsChecks = await checkDiagnostics(fixture);
  report.fixtures = {
    ...messageChecks,
    ...diagnosticsChecks,
    ...aboutUpdates,
    ...themeChecks,
    ...accountNavigation,
    ...replyProfiles,
    ...commentFixes,
    ...commentSubmission,
    aboutWebsiteAndUpdate: "pass",
    cloudFavoritePagination: "pass",
    cloudFavoriteRemoval: "pass",
    blacklistFilterAndUnblock: "pass",
    drafts: "pass",
    readOnly: "pass",
    clearReader: "pass",
    qrAutoSync: "pass",
    mobileNavigationHeight: nav.height,
    stickyAccountShortcuts: "pass",
    messagesAndSystemConversations: "pass",
    circleWriteIdentityAndDraftRecovery: "pass",
    uncertainCircleSubmissionNoAutoRetry: "pass",
    commentCountExcludesHotListLimit: "pass",
    voteFeedbackAndColor: "pass",
    embeddedAccountPages: "pass",
    profileStreamHeight: stream.height,
    circleOrderedImagesCaptionsLinksAndTopics: "pass",
    circleImageImportPasteReorderAndDraftRestore: "pass",
    circleImageUploadFailureBlocksPublishAndRetainsDraft: "pass",
    circleRichPublishPayloadAndDraftCleanup: "pass",
    circleCommentActionsCompact: "pass",
    circleTopicsLargeIcons: "pass",
    sidebarSingleSelection: "pass",
    responsiveRailContainment: "pass",
    mobileReadingSingleToolbar: "pass",
  };
  await fixture.close();

  if (process.env.ITHOME_FIXTURES_ONLY !== "1") {
  const qr = await browser.newPage({ viewport: { width: 460, height: 600 } });
  await qr.addInitScript({ path: "src-tauri/src/official-login.js" });
  for (const mode of ["wechat", "app"]) {
    await qr.goto(
      `https://my.ruanmei.com/user-login/index.htm?forsid=https%3A%2F%2Fwww.ithome.com%2F&cliextra=ithome&desktopMode=${mode}`,
    );
    await qr.locator(".qr-panel .panel-title").waitFor({ timeout: 30000 });
    await qr.waitForFunction(
      (mode) =>
        document
          .querySelector(".qr-panel .panel-title")
          ?.textContent?.includes(mode === "app" ? "IT之家" : "微信"),
      mode,
    );
    assert.equal(await qr.locator(".form-panel").isVisible(), false);
    await qr.waitForFunction(
      () =>
        !!document.querySelector(".qr-code img, .qr-code svg, .qr-code canvas"),
    );
    report.qr[mode] = "official QR displayed; phone confirmation not performed";
  }
  await qr.close();
  }
  await fs.writeFile(
    "test-results/features-report.json",
    JSON.stringify(report, null, 2),
    "utf8",
  );
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser.close();
}
