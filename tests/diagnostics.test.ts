import assert from "node:assert/strict";
import test from "node:test";
import { diagnosticOperation } from "../src/diagnostics.ts";

test("diagnosticOperation records bounded categories instead of command content", () => {
  for (const [command, expected] of [
    ["bootstrap", "startup"], ["get_news", "news"], ["get_article", "article"],
    ["get_comments", "comments"], ["sync_login", "account"], ["upload_circle_image", "circle"],
    ["save_settings", "settings"], ["export_diagnostics", "storage"], ["notice_status", "notification"],
    ["close_main", "window"], ["unknown?token=private", "other"],
  ]) assert.equal(diagnosticOperation(command), expected);
});
