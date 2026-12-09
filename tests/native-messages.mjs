import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import net from "node:net";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium } from "playwright";

// 真实账号只读核验：不截屏、不输出身份或正文，已读写入在 IPC 边界拦截。
const session = path.join(process.env.LOCALAPPDATA, "com.smileher.ithomedesktop");
const hashes = () => Promise.all(["session.bin", "settings.json"].map(async name => {
  try { return createHash("sha256").update(await fs.readFile(path.join(session, name))).digest("hex"); }
  catch (error) { if (error.code === "ENOENT") return null; throw error; }
}));
const before = await hashes();
const port = await new Promise(resolve => {
  const server = net.createServer();
  server.listen(0, "127.0.0.1", () => { const port = server.address().port; server.close(() => resolve(port)); });
});
const child = spawn(path.resolve(process.env.ITHOME_NATIVE_EXE || "src-tauri/target/x86_64-pc-windows-msvc/release/ITFamily.exe"), [], {
  windowsHide: true, stdio: "ignore", env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --remote-allow-origins=*` },
});
let browser;
try {
  let endpoint;
  for (let i = 0; i < 100; i++) {
    assert.equal(child.exitCode, null, "nativeMessages: dedicated process must remain available");
    try { endpoint = (await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl; } catch {}
    if (endpoint) break;
    await new Promise(resolve => setTimeout(resolve, 300));
  }
  assert.ok(endpoint, "nativeMessages: WebView2 debugging endpoint is available");
  browser = await chromium.connectOverCDP(endpoint);
  let app;
  for (let i = 0; i < 50; i++) {
    app = browser.contexts()[0].pages().find(page => /localhost|tauri\.localhost/.test(page.url()));
    if (app) break;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  assert.ok(app);
  await app.waitForFunction(() => !!window.__TAURI_INTERNALS__);
  const errors = [];
  app.on("pageerror", () => errors.push("runtime-error"));
  await app.evaluate(() => {
    const invoke = window.__TAURI_INTERNALS__.invoke.bind(window.__TAURI_INTERNALS__);
    const fetchNative = window.fetch.bind(window);
    const state = window.__nativeMessages = { news: [], circle: null, cursorValid: true, readWritesSuppressed: 0 };
    // Tauri 2 的 invoke 是不可写属性；按实际 ipc-protocol.js 在 fetch 层拦截。
    const response = value => new Response(JSON.stringify(value), { headers: { "Content-Type": "application/json", "Tauri-Response": "ok" } });
    window.fetch = async (input, options) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      if (url.hostname !== "ipc.localhost") return fetchNative(input, options);
      const command = decodeURIComponent(url.pathname.slice(1));
      const args = ["message_data", "message_read"].includes(command) ? JSON.parse(options.body) : {};
      if (command === "message_read") { state.readWritesSuppressed++; return response(null); }
      if (command === "notice_sync") return response({ badges: await invoke("badge_counts"), notificationError: "只读核验不发送通知" });
      if (command === "message_data" && args.kind === "news-replies") {
        const previous = state.news.at(-1);
        if (args.cursor && previous) state.cursorValid &&= args.cursor === previous.at(-1)?.comment?.children?.at(-1)?.id;
        const result = await fetchNative(input, options);
        state.news.push(await result.clone().json());
        return result;
      }
      const result = await fetchNative(input, options);
      if (command === "message_data" && args.kind === "circle-replies") state.circle = await result.clone().json();
      return result;
    };
  });
  // 无效分类即使穿透拦截也会被原生参数校验拒绝，不触达官方已读接口。
  assert.equal(await app.evaluate(async () => {
    try { await window.__TAURI_INTERNALS__.invoke("message_read", { kind: "test-intercept", id: 0 }); return window.__nativeMessages.readWritesSuppressed === 1; }
    catch { return false; }
  }), true, "nativeMessages: read-write interception must work before opening any category");
  const loggedIn = await app.evaluate(async () => !!(await window.__TAURI_INTERNALS__.invoke("bootstrap")).profile.id);
  assert.equal(loggedIn, true, "nativeMessages: a local authenticated session is required");
  await app.getByRole("button", { name: "消息", exact: true }).click();
  await app.getByRole("tab", { name: "评论回复", exact: true }).click();
  await app.locator(".message-reply[data-reply-id]").first().waitFor({ timeout: 30000 });
  const received = await app.evaluate(() => {
    const data = window.__nativeMessages.news[0];
    const row = data.find(item => item.comment?.children?.length);
    const reply = row?.comment.children[0];
    const rendered = Array.from(document.querySelectorAll(".message-reply")).find(item => item.dataset.replyId === String(reply?.id));
    const content = rendered?.querySelector(":scope > div > .comment-content")?.cloneNode(true);
    content?.querySelectorAll(".official-emoji").forEach(image => image.replaceWith(image.querySelector("img")?.alt || image.querySelector("[aria-label]")?.getAttribute("aria-label") || ""));
    const text = reply?.elements.map(item => item.content || "").join("");
    return { receivedIdentity: !!reply && !!rendered, receivedText: text === content?.textContent, originalContext: !!rendered?.querySelector(".message-original") };
  });
  assert.equal(received.receivedIdentity, true, "nativeReceivedReplyIdentity");
  assert.equal(received.receivedText, true, "nativeReceivedReplyContent");
  assert.equal(received.originalContext, true, "nativeReceivedReplyContext");
  await app.locator(".message-list > .load-more").click();
  await app.waitForFunction(() => window.__nativeMessages.news.length >= 2 && !document.querySelector('.message-content [role="progressbar"]'));
  assert.equal(await app.evaluate(() => window.__nativeMessages.cursorValid), true, "nativeReplyPaginationCursor");
  assert.equal(await app.evaluate(() => {
    const ids = Array.from(document.querySelectorAll(".message-reply[data-reply-id]"), item => item.dataset.replyId);
    return ids.length === new Set(ids).size && ids.length > 10;
  }), true, "nativeReplyPaginationDistinctIncoming");
  await app.getByRole("tab", { name: "帖子回复", exact: true }).click();
  await app.waitForFunction(() => window.__nativeMessages.circle && !document.querySelector('.message-content [role="progressbar"]'));
  await app.locator(".message-reply[data-reply-id]").first().waitFor();
  assert.equal(await app.evaluate(() => {
    const incoming = window.__nativeMessages.circle?.list || [];
    return incoming.length > 0 && Array.from(document.querySelectorAll(".message-reply[data-reply-id]"), item => Number(item.dataset.replyId)).every(id => incoming.some(row => row.id === id));
  }), true, "nativeCircleReplyIdentity");
  assert.ok(await app.evaluate(() => window.__nativeMessages.readWritesSuppressed) >= 2, "nativeMessages: category read markers were intercepted");
  assert.deepEqual(errors, [], "nativeMessages: no runtime errors");
  assert.deepEqual(await hashes(), before, "nativeMessages: session and settings are unchanged");
  const report = Object.fromEntries(["nativeReceivedReplyIdentity", "nativeReceivedReplyContent", "nativeReceivedReplyContext", "nativeReplyPaginationCursor", "nativeReplyPaginationDistinctIncoming", "nativeCircleReplyIdentity", "readWritesSuppressed", "sessionAndSettingsUnchanged"].map(name => [name, "pass"]));
  await fs.mkdir("test-results", { recursive: true });
  await fs.writeFile("test-results/native-messages-report.json", JSON.stringify(report, null, 2), "utf8");
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser?.close().catch(() => {});
  if (child.exitCode === null) child.kill();
}
