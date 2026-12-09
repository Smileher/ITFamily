import assert from "node:assert/strict";

// All writes use the synthetic native IPC installed by features-smoke.mjs.
export async function checkCommentSubmission(page) {
  const draft = page.getByRole("textbox", { name: "评论草稿", exact: true });
  const dialog = page.locator(".compose-dialog");
  const countSubmits = () => page.evaluate(() => window.__fixture.calls.filter((call) => call.command === "submit_comment").length);
  const open = async (mode, refresh = "ok") => {
    await page.evaluate(({ mode, refresh }) => {
      Object.assign(window.__fixture, { submitCase: mode, commentRefreshCase: refresh, commentRefreshActive: false });
      delete window.__fixture.releaseSubmit;
      delete window.__fixture.releaseCommentRefresh;
    }, { mode, refresh });
    await page.locator(".comments").getByRole("button", { name: "写评论", exact: true }).click();
    await draft.fill(`合成评论：${mode}/${refresh}`);
  };

  await open("pending", "pending");
  const before = await countSubmits();
  await page.getByRole("button", { name: "发表评论", exact: true }).click();
  await page.waitForFunction(() => !!window.__fixture.releaseSubmit);
  assert.equal(await page.getByRole("button", { name: "提交中…", exact: true }).isDisabled(), true,
    "commentSubmitPendingPreventsDuplicate: waiting for submission disables the button");
  await draft.evaluate((element) => element.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true })));
  assert.equal(await countSubmits(), before + 1, "commentSubmitPendingPreventsDuplicate: Ctrl+Enter does not send twice");
  await page.evaluate(() => window.__fixture.releaseSubmit());
  await page.waitForFunction(() => !!window.__fixture.releaseCommentRefresh);
  await dialog.waitFor({ state: "hidden", timeout: 3000 });
  assert.equal(await page.evaluate(() => window.__fixture.newsDrafts["1000:0"]), "",
    "commentSuccessDoesNotWaitForRefresh: confirmed content clears the draft while refresh is pending");
  assert.equal(await countSubmits(), before + 1, "commentSuccessDoesNotWaitForRefresh: refresh does not resubmit");
  await page.evaluate(() => {
    window.__fixture.commentRefreshCase = "ok";
    window.__fixture.releaseCommentRefresh();
  });
  await page.waitForFunction(() => !document.querySelector('.comments [role="progressbar"]'));

  await open("success", "error");
  await page.getByRole("button", { name: "发表评论", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  await page.locator(".comments .inline-error").filter({ hasText: "合成评论刷新失败" }).waitFor();
  assert.equal(await page.evaluate(() => window.__fixture.newsDrafts["1000:0"]), "",
    "commentRefreshFailureKeepsSubmissionSuccess: read failure does not retain a submitted draft");

  await open("without-content", "pending");
  await page.getByRole("button", { name: "发表评论", exact: true }).click();
  await page.waitForFunction(() => !!window.__fixture.releaseCommentRefresh && document.querySelector('.composer-footer button')?.textContent === "已提交");
  assert.equal(await page.getByRole("button", { name: "已提交", exact: true }).isDisabled(), true,
    "commentAcceptedWithoutContentIsVisible: submitted label prevents another send");
  assert.ok((await dialog.getByRole("status").innerText()).includes("草稿保留"),
    "commentAcceptedWithoutContentIsVisible: existing draft preservation remains visible");
  assert.equal(await draft.inputValue(), "合成评论：without-content/pending");
  await page.getByRole("button", { name: "取消评论", exact: true }).click();
  await page.evaluate(() => {
    window.__fixture.commentRefreshCase = "ok";
    window.__fixture.releaseCommentRefresh();
  });
  await page.waitForFunction(() => !document.querySelector('.comments [role="progressbar"]'));

  await open("uncertain");
  const beforeUncertain = await countSubmits();
  await page.getByRole("button", { name: "发表评论", exact: true }).click();
  await page.locator(".error-bar").filter({ hasText: "发送结果待确认" }).waitFor();
  await page.waitForFunction(() => !document.querySelector('.composer-footer button')?.disabled);
  assert.equal(await draft.inputValue(), "合成评论：uncertain/ok", "commentUncertainRetainsDraft: failed request retains the input");
  assert.equal(await page.evaluate(() => window.__fixture.newsDrafts["1000:0"]), "合成评论：uncertain/ok");
  assert.equal(await countSubmits(), beforeUncertain + 1, "commentUncertainRetainsDraft: no automatic resend");
  await page.getByRole("button", { name: "取消评论", exact: true }).click();
  await page.getByRole("button", { name: "关闭错误提示", exact: true }).click();
  await page.evaluate(() => { window.__fixture.commentRefreshActive = false; });

  return Object.fromEntries([
    "commentSubmitPendingPreventsDuplicate", "commentSuccessDoesNotWaitForRefresh",
    "commentRefreshFailureKeepsSubmissionSuccess", "commentAcceptedWithoutContentIsVisible",
    "commentUncertainRetainsDraft",
  ].map((name) => [name, "pass"]));
}
