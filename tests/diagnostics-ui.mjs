import assert from "node:assert/strict";

export async function checkDiagnostics(page) {
  await page.locator(".settings-sections").getByRole("button", { name: "诊断" }).click();
  const panel = page.locator(".settings-content");
  assert.match(await panel.innerText(), /1 MiB.*5 个/);
  assert.match(await panel.innerText(), /不含账号、Cookie/);
  await page.getByRole("button", { name: "导出诊断包", exact: true }).click();
  await panel.getByRole("status").filter({ hasText: "已导出" }).waitFor();
  await page.evaluate(() => { window.__fixture.diagnosticMode = "cancel"; });
  await page.getByRole("button", { name: "导出诊断包", exact: true }).click();
  await panel.getByRole("status").filter({ hasText: "已取消" }).waitFor();
  await page.evaluate(() => { window.__fixture.diagnosticMode = "error"; });
  await page.getByRole("button", { name: "导出诊断包", exact: true }).click();
  await panel.getByRole("status").filter({ hasText: "操作未完成" }).waitFor();
  assert.equal(await page.getByRole("button", { name: "导出诊断包", exact: true }).isEnabled(), true);
  await page.waitForFunction(() => window.__fixture.calls.some((call) => call.command === "report_diagnostic" && call.event === "invoke-failed" && call.operation === "storage"));
  const events = await page.evaluate(() => window.__fixture.calls.filter((call) => call.command === "report_diagnostic"));
  assert.equal(JSON.stringify(events).includes("private-token"), false, "diagnosticsFrontendPrivacy: error content never crosses IPC");
  await page.evaluate(() => { window.__fixture.diagnosticMode = "ok"; });
  await page.getByRole("button", { name: "打开日志目录", exact: true }).click();
  await panel.getByRole("status").filter({ hasText: "已打开" }).waitFor();
  await page.getByRole("button", { name: "清空日志", exact: true }).click();
  assert.equal(await page.evaluate(() => window.__fixture.calls.some((call) => call.command === "clear_diagnostics")), false);
  await page.getByRole("dialog").getByRole("button", { name: "确认", exact: true }).click();
  await panel.getByRole("status").filter({ hasText: "已清空" }).waitFor();
  assert.equal(await page.evaluate(() => window.__fixture.calls.filter((call) => call.command === "clear_diagnostics").length), 1);
  const runtimeEvents = await page.evaluate(async () => {
    const start = window.__fixture.calls.length;
    const originalNow = Date.now;
    let now = originalNow();
    Date.now = () => now;
    try {
      const dispatch = () => window.dispatchEvent(new ErrorEvent("error", { message: "private-token", filename: "https://private.invalid/?cookie=secret" }));
      dispatch(); dispatch(); now += 2999; dispatch(); now += 1; dispatch();
      window.dispatchEvent(new PromiseRejectionEvent("unhandledrejection", { promise: Promise.resolve(), reason: "private-token" }));
      await new Promise((resolve) => setTimeout(resolve, 0));
      return window.__fixture.calls.slice(start).filter((call) => call.command === "report_diagnostic");
    } finally { Date.now = originalNow; }
  });
  assert.deepEqual(runtimeEvents, [
    { command: "report_diagnostic", event: "runtime-error", operation: "other" },
    { command: "report_diagnostic", event: "runtime-error", operation: "other" },
    { command: "report_diagnostic", event: "unhandled-rejection", operation: "other" },
  ], "diagnosticsRuntimeThrottle: reports fixed categories once per three seconds and excludes event contents");
  return { diagnosticsUiActions: "pass", diagnosticsCancelAndFailure: "pass", diagnosticsFrontendPrivacy: "pass", diagnosticsRuntimeThrottle: "pass" };
}
