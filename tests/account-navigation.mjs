import assert from "node:assert/strict";

// Uses the synthetic native IPC fixture installed by features-smoke.mjs.
export async function checkAccountNavigation(page) {
  await page.getByRole("button", { name: "我的", exact: true }).click();
  await page.getByRole("button", { name: "返回账号首页", exact: true }).click();
  await page.evaluate(() => { window.__fixture.navigationFixtures = true; });
  await page.getByRole("button", { name: "刷新个人主页", exact: true }).click();
  await page.locator(".account-home .profile-entry").nth(19).waitFor();
  const account = page.locator(".account-page");
  const stream = page.locator(".account-home .profile-stream");
  const menu = page.locator(".account-home .account-menu");
  const profile = page.locator(".account-home .profile-cover");
  const shortcuts = page.locator(".account-home .account-shortcuts");
  const profileBox = await profile.boundingBox();
  const shortcutsBox = await shortcuts.boundingBox();
  assert.ok(profileBox.y + profileBox.height <= shortcutsBox.y, "accountHomeHierarchyAndResponsiveMenu: profile precedes shortcuts");
  assert.ok(shortcutsBox.y + shortcutsBox.height <= (await menu.boundingBox()).y, "accountHomeHierarchyAndResponsiveMenu: shortcuts precede functions");
  assert.ok((await stream.boundingBox()).height >= 380, "accountHomeHierarchyAndResponsiveMenu: desktop stream keeps usable height");
  for (const [width, height] of [[375, 860], [600, 500], [360, 500]]) {
    await page.setViewportSize({ width, height });
    await account.evaluate((element) => { element.scrollTop = 0; });
    const buttons = await menu.locator("button").all();
    const first = await buttons[0].boundingBox();
    for (const button of buttons) {
      const box = await button.boundingBox();
      assert.equal(box.x, first.x, "accountHomeHierarchyAndResponsiveMenu: each function occupies one row");
      assert.equal(box.width, first.width, "accountHomeHierarchyAndResponsiveMenu: function rows have equal width");
    }
    assert.equal(await stream.evaluate((element) => getComputedStyle(element).overflowY), "visible", "accountHomeHierarchyAndResponsiveMenu: one outer scroll owner");
    assert.equal(await account.evaluate((element) => element.scrollWidth <= element.clientWidth + 1), true);
    await page.locator(".profile-entry").last().scrollIntoViewIfNeeded();
    assert.ok(await account.evaluate((element) => element.scrollTop > 0), "accountHomeHierarchyAndResponsiveMenu: bottom content is reachable");
    await account.evaluate((element) => { element.scrollTop = 0; });
    assert.deepEqual(await page.locator(".sidebar button:visible").allTextContents(), ["资讯", "好物", "圈子", "消息", "我的"], "mainNavigationOrderAndSelection: bottom navigation order");
    if (width === 375) await page.screenshot({ path: "test-results/account-home-mobile-redesign.png" });
  }
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.locator(".account-home .load-more").click();
  await page.locator(".profile-entry").nth(39).waitFor();
  await stream.evaluate((element) => { element.scrollTop = 600; });
  await page.locator(".profile-entry").nth(4).getByRole("button", { name: "展开回帖", exact: true }).scrollIntoViewIfNeeded();
  const scrollTop = await stream.evaluate((element) => element.scrollTop);
  await page.locator(".profile-entry").nth(4).getByRole("button", { name: "展开回帖", exact: true }).click();
  await page.locator('.reply-thread [data-comment-id="8004"]').waitFor();
  const targetBox = await page.locator(".reply-thread").boundingBox();
  const readerBox = await page.locator(".reply-details-dialog").boundingBox();
  assert.ok(targetBox.y >= readerBox.y && targetBox.y < readerBox.y + readerBox.height, "personalCommentTargetAndReturn: requested nested comment is scrolled into view");
  assert.equal(await page.locator(".reply-thread .is-target-reply").getAttribute("data-comment-id"), "8004");
  assert.ok(await page.evaluate(() => window.__fixture.calls.some((call) => call.command === "get_children" && call.id === 1000 && call.comment === 8004)), "personalCommentTargetAndReturn: article and comment identities reach IPC");
  await page.screenshot({ path: "test-results/account-located-comment.png" });
  await page.getByRole("button", { name: "关闭回帖详情", exact: true }).click();
  assert.equal(await page.locator(".profile-entry").count(), 40, "personalCommentTargetAndReturn: loaded pagination survives");
  assert.ok(Math.abs(await stream.evaluate((element) => element.scrollTop) - scrollTop) <= 1, "personalCommentTargetAndReturn: source scroll survives");
  assert.equal(await page.locator('.profile-tabs [aria-pressed="true"]').innerText(), "文章评论2");
  for (const shape of ["direct", "array"]) {
    await page.evaluate((shape) => { window.__fixture.targetShape = shape; }, shape);
    await page.locator(".profile-entry").first().getByRole("button", { name: "展开回帖", exact: true }).click();
    await page.locator('.reply-thread [data-comment-id="8000"]').waitFor();
    assert.equal(await page.locator(".reply-thread .is-target-reply").getAttribute("data-comment-id"), "8000", "commentResponseShapes: preserve existing direct/array contracts alongside the verified wrapper");
    await page.getByRole("button", { name: "关闭回帖详情", exact: true }).click();
  }
  await page.evaluate(() => { window.__fixture.targetShape = "wrapped"; });

  await page.getByRole("button", { name: "黑名单", exact: true }).click();
  await page.getByRole("textbox", { name: "屏蔽用户 ID", exact: true }).fill("2");
  await page.getByRole("button", { name: "屏蔽用户", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "确认", exact: true }).click();
  await page.getByText("屏蔽测试用户", { exact: true }).waitFor();
  await page.getByRole("button", { name: "返回账号首页", exact: true }).click();
  await page.locator(".profile-entry").nth(19).waitFor();

  for (const mode of ["deleted", "error", "blocked"]) {
    await page.evaluate((mode) => { window.__fixture.targetMode = mode; }, mode);
    await page.locator(".profile-entry").first().getByRole("button", { name: "展开回帖", exact: true }).click();
    await page.locator(".reply-thread [role=alert]").waitFor();
    assert.equal(await page.locator(".reply-thread [data-comment-id]").count(), 0, "commentUnavailableAndRetry: no unrelated floor is presented as target");
    assert.match(await page.locator(".reply-thread [role=alert]").innerText(), mode === "error" ? /定位评论失败/ : /已删除、不可见或已被屏蔽/);
    await page.evaluate(() => { window.__fixture.targetMode = "ok"; });
    await page.getByRole("button", { name: "重试定位", exact: true }).click();
    await page.locator('.reply-thread [data-comment-id="8000"]').waitFor();
    await page.getByRole("button", { name: "关闭回帖详情", exact: true }).click();
  }
  await page.evaluate(() => { window.__fixture.targetMode = "ok"; });
  await page.locator(".profile-tabs").getByRole("button", { name: /^回帖/ }).click();
  await page.locator(".profile-entry .profile-comment-link").click();
  await page.locator('.reply-thread [data-circle-comment-id="901"]').waitFor();
  assert.ok(await page.evaluate(() => window.__fixture.calls.some((call) => call.command === "get_circle" && call.kind === "floor" && call.id === 901 && call.menu === 77)), "circleReplyTargetAndReturn: original post and reply identities stay distinct");
  await page.getByRole("button", { name: "关闭回帖详情", exact: true }).click();
  assert.equal(await page.locator('.profile-tabs [aria-pressed="true"]').innerText(), "回帖0", "circleReplyTargetAndReturn: replies tab survives");
  for (const mode of ["deleted", "error", "blocked"]) {
    await page.evaluate((mode) => { window.__fixture.targetMode = mode; }, mode);
    await page.locator(".profile-entry .profile-comment-link").click();
    await page.locator(".reply-thread [role=alert]").waitFor();
    assert.equal(await page.locator(".reply-thread [data-circle-comment-id]").count(), 0, "circleReplyUnavailableAndRetry: no unrelated reply replaces the target");
    assert.match(await page.locator(".reply-thread [role=alert]").innerText(), mode === "error" ? /定位回帖失败/ : /已删除、不可见或已被屏蔽/);
    await page.evaluate(() => { window.__fixture.targetMode = "ok"; });
    await page.getByRole("button", { name: "重试定位", exact: true }).click();
    await page.locator('.reply-thread [data-circle-comment-id="901"]').waitFor();
    const target = await page.locator(".reply-thread").boundingBox();
    const reading = await page.locator(".reply-details-dialog").boundingBox();
    assert.ok(target.y >= reading.y && target.y < reading.y + reading.height, "circleReplyUnavailableAndRetry: recovered reply is in view");
    await page.getByRole("button", { name: "关闭回帖详情", exact: true }).click();
  }
  await page.locator(".profile-tabs").getByRole("button", { name: /^主题帖/ }).click();
  await page.locator(".profile-entry-actions").getByRole("button", { name: "打开原帖", exact: true }).click();
  await page.locator(".source-reading .circle-reading").waitFor();
  assert.equal(await page.locator(".reply-thread").count(), 0, "circleReplyTargetAndReturn: a post without a comment target opens normally");
  await page.getByRole("button", { name: "返回我的", exact: true }).click();
  assert.equal(await page.locator('.profile-tabs [aria-pressed="true"]').innerText(), "主题帖0");

  await page.locator(".account-shortcuts").getByRole("button", { name: "评论", exact: true }).click();
  await page.locator(".account-row").nth(19).waitFor();
  await page.locator(".account-row").first().getByRole("button", { name: "展开回帖", exact: true }).click();
  await page.locator('.reply-thread [data-comment-id="8000"]').waitFor();
  await page.getByRole("button", { name: "关闭回帖详情", exact: true }).click();
  assert.equal(await page.locator(".account-content-heading h2").innerText(), "我的评论", "accountShortcutReturn: account subpage survives");

  await page.getByRole("button", { name: "消息", exact: true }).click();
  await page.getByRole("tab", { name: "评论回复", exact: true }).click();
  await page.locator(".message-reply").nth(2).locator(".message-expand").scrollIntoViewIfNeeded();
  const messageScroll = await page.locator(".message-list").evaluate((element) => element.scrollTop);
  await page.locator(".message-reply").nth(2).locator(".message-expand").click();
  await page.locator('.reply-thread [data-comment-id="5"]').waitFor();
  await page.getByRole("button", { name: "关闭回帖详情", exact: true }).click();
  assert.equal(await page.getByRole("tab", { name: "评论回复", exact: true }).getAttribute("aria-selected"), "true", "messageCommentTargetsAndReturn: news-reply tab survives");
  assert.ok(Math.abs(await page.locator(".message-list").evaluate((element) => element.scrollTop) - messageScroll) <= 1, "messageCommentTargetsAndReturn: source message scroll survives");
  await page.getByRole("tab", { name: "帖子回复", exact: true }).click();
  await page.locator(".message-reply").first().locator(".message-expand").click();
  await page.locator('.reply-thread [data-circle-comment-id="9"]').waitFor();
  await page.getByRole("button", { name: "关闭回帖详情", exact: true }).click();
  assert.equal(await page.getByRole("tab", { name: "帖子回复", exact: true }).getAttribute("aria-selected"), "true");

  await page.evaluate(() => window.dispatchEvent(new CustomEvent("ithome-user", { detail: { id: 3, name: "公开主页测试账号" } })));
  await page.locator(".profile-dialog .profile-comment-link").click();
  await page.locator('.reply-thread [data-comment-id="8123"]').waitFor();
  assert.equal(await page.locator(".reply-details-dialog").isVisible(), true);
  await page.getByRole("button", { name: "关闭回帖详情", exact: true }).click();
  assert.equal(await page.locator(".profile-dialog").isVisible(), true, "publicProfileReturn: public profile dialog survives following a comment");
  assert.equal(await page.locator('.profile-dialog .profile-tabs [aria-pressed="true"]').innerText(), "文章评论2");
  await page.getByRole("button", { name: "关闭个人主页", exact: true }).click();
  await page.getByRole("button", { name: "我的", exact: true }).click();
  await page.getByRole("button", { name: "返回账号首页", exact: true }).click();
  await page.screenshot({ path: "test-results/account-home-desktop-redesign.png" });
  for (const width of [320, 375, 600]) {
    await page.setViewportSize({ width, height: 700 });
    await page.locator(".profile-entry").first().getByRole("button", { name: "展开回帖", exact: true }).scrollIntoViewIfNeeded();
    const top = await account.evaluate((element) => element.scrollTop);
    await page.locator(".profile-entry").first().getByRole("button", { name: "展开回帖", exact: true }).click();
    await page.locator('.reply-thread [data-comment-id="8000"]').waitFor();
    assert.equal(await page.locator(".reply-details-dialog").isVisible(), true, "mobileCommentTargetAndReturn: details open above the retained source page");
    for (const button of await page.locator(".reply-details-dialog button:visible").all()) {
      const box = await button.boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= width, "mobileCommentTargetAndReturn: return and reader actions fit narrow windows");
    }
    await page.getByRole("button", { name: "关闭回帖详情", exact: true }).click();
    assert.ok(Math.abs(await account.evaluate((element) => element.scrollTop) - top) <= 1, "mobileCommentTargetAndReturn: narrow source position survives");
    assert.equal(await page.locator(".sidebar").isVisible(), true);
  }
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.getByRole("button", { name: "我的草稿", exact: true }).click();
  return Object.fromEntries(["accountHomeHierarchyAndResponsiveMenu", "mainNavigationOrderAndSelection", "personalCommentTargetAndReturn", "commentResponseShapes", "commentUnavailableAndRetry", "circleReplyTargetAndReturn", "circleReplyUnavailableAndRetry", "accountShortcutReturn", "messageCommentTargetsAndReturn", "publicProfileReturn", "mobileCommentTargetAndReturn"].map((name) => [name, "pass"]));
}
