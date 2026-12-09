import assert from "node:assert/strict";

// Synthetic IPC data only; these checks never open or change a real account.
export async function checkReplyProfiles(page) {
  await page.evaluate(() => { window.__fixture.replyProfileFixtures = true; });
  await page.getByRole("button", { name: "资讯", exact: true }).click();
  if (await page.locator(".reader").isVisible()) {
    await page.locator(".news-row").first().click();
    await page.locator(".reader").waitFor({ state: "hidden" });
  }
  await page.locator(".news-row").first().click();
  const reply = page.locator('[data-comment-id="1"] > .comment-row .reply-user').first();
  await reply.click();
  await page.locator(".profile-dialog .profile-badges").waitFor();
  assert.match(await page.locator(".profile-dialog .profile-badges").innerText(), /ID 3\b/, "newsReplyNicknameProfile: target ID differs from comment author");
  await page.getByRole("button", { name: "关闭个人主页", exact: true }).click();
  await reply.focus();
  await page.keyboard.press("Enter");
  await page.locator(".profile-dialog .profile-badges").waitFor();
  assert.match(await page.locator(".profile-dialog .profile-badges").innerText(), /ID 3\b/, "replyNicknameKeyboardProfile: keyboard opens same target");
  await page.getByRole("button", { name: "关闭个人主页", exact: true }).click();

  const before = await page.evaluate(() => window.__fixture.calls.filter(call => call.command === "user_data" && call.id === 2).length);
  await page.locator('[data-comment-id="11"] > .comment-row .reply-user').first().click();
  await page.locator(".profile-dialog [role=status]").waitFor();
  assert.match(await page.locator(".profile-dialog [role=status]").innerText(), /屏蔽回复对象已在你的黑名单中/, "blockedReplyNicknameNotice: known blacklist is explicit");
  assert.equal(await page.evaluate(() => window.__fixture.calls.filter(call => call.command === "user_data" && call.id === 2).length), before, "blockedReplyNicknameNotice: blocked profile is not fetched");
  await page.getByRole("button", { name: "关闭个人主页", exact: true }).click();

  await page.locator('[data-comment-id="12"] .reply-user').first().click();
  await page.getByText(/该回复对象暂无可用的用户资料，可能已注销或被屏蔽。/).waitFor();
  assert.equal(await page.locator(".profile-dialog").count(), 0, "missingReplyIdentityNotice: no guessed profile is opened");
  await page.evaluate(() => { window.__fixture.unavailableProfile = true; });
  await reply.click();
  await page.locator(".profile-dialog .profile-title [role=alert]").waitFor();
  assert.match(await page.locator(".profile-dialog .profile-title [role=alert]").innerText(), /无法读取个人资料：.*该用户资料不可见/, "unavailableReplyProfileNotice: actual API error is visible");
  await page.getByRole("button", { name: "关闭个人主页", exact: true }).click();
  await page.evaluate(() => { window.__fixture.unavailableProfile = false; });

  await page.evaluate(() => { window.__fixture.navigationFixtures = true; });
  await reply.click();
  const activeProfile = page.locator('.profile-dialog[data-active="true"]');
  await activeProfile.locator(".profile-comment-link").click();
  await page.locator('.reply-thread [data-comment-id="8123"]').waitFor();
  await page.locator('.reply-thread [data-comment-id="8123"] > .comment-row .reply-user').click();
  await activeProfile.locator(".profile-badges").waitFor();
  assert.equal(await page.locator(".profile-dialog:visible").count(), 1, "replyProfileFromLocatedComment: one active dialog opens over source reading");
  assert.equal(await page.locator(".profile-dialog").count(), 2, "replyProfileFromLocatedComment: original profile stays mounted");
  assert.match(await activeProfile.locator(".profile-badges").innerText(), /ID 3\b/);
  await activeProfile.locator(".profile-comment-link").click();
  await page.locator('.reply-thread [data-comment-id="8123"]').waitFor();
  await page.getByRole("button", { name: "关闭回帖详情", exact: true }).click();
  await activeProfile.locator(".profile-badges").waitFor();
  assert.equal(await page.locator(".profile-dialog").count(), 2, "nestedReplyProfileReturn: returns to the immediate profile");
  await page.getByRole("button", { name: "关闭个人主页", exact: true }).click();
  assert.equal(await page.locator(".profile-dialog:visible").count(), 0, "nestedReplyProfileReturn: closing secondary profile exposes original article");
  await page.getByRole("button", { name: "返回个人主页", exact: true }).click();
  await activeProfile.locator(".profile-comment-link").waitFor();
  assert.equal(await page.locator(".profile-dialog").count(), 1, "nestedReplyProfileReturn: original profile is restored");
  await page.getByRole("button", { name: "关闭个人主页", exact: true }).click();

  await page.getByRole("button", { name: "圈子", exact: true }).click();
  await page.locator(".circle-open").first().click();
  await page.locator('[data-circle-comment-id="78"] > .reply-to .reply-user').click();
  await page.locator(".profile-dialog .profile-badges").waitFor();
  assert.match(await page.locator(".profile-dialog .profile-badges").innerText(), /ID 3\b/, "circleReplyNicknameProfile: floor target ID is used");
  await page.getByRole("button", { name: "关闭个人主页", exact: true }).click();
  await page.locator('[data-circle-comment-id="79"] > .reply-to .reply-user').click();
  await page.locator(".profile-dialog .profile-badges").waitFor();
  assert.match(await page.locator(".profile-dialog .profile-badges").innerText(), /ID 4\b/, "nestedCircleReplyNicknameProfile: nested target ID is used");
  await page.getByRole("button", { name: "关闭个人主页", exact: true }).click();
  assert.equal(await page.locator(".brand > div > span").innerText(), "非官方 · vtest", "titlebarRuntimeVersion: displays bootstrap version");
  await page.getByRole("button", { name: "我的", exact: true }).click();
  await page.getByRole("button", { name: "我的草稿", exact: true }).click();
  return Object.fromEntries(["newsReplyNicknameProfile", "replyNicknameKeyboardProfile", "blockedReplyNicknameNotice", "missingReplyIdentityNotice", "unavailableReplyProfileNotice", "replyProfileFromLocatedComment", "nestedReplyProfileReturn", "circleReplyNicknameProfile", "nestedCircleReplyNicknameProfile", "titlebarRuntimeVersion"].map(name => [name, "pass"]));
}
