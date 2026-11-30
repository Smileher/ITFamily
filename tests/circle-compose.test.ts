import { test } from "node:test";
import assert from "node:assert/strict";
import { circleTextElements, readCircleDraft } from "../src/circle-compose.ts";

test("circle drafts restore legacy text and ordered image captions", () => {
  assert.deepEqual(readCircleDraft("旧草稿\n[微笑]"), { version: 1, body: "旧草稿\n[微笑]", images: [], bigImage: false });
  const draft = { version: 1, body: "正文", images: [{ id: "second.png", mime: "image/png", caption: "第二张先显示" }, { id: "first.jpg", mime: "image/jpeg", caption: "第一张后显示" }], bigImage: true };
  assert.deepEqual(readCircleDraft(JSON.stringify(draft)), draft);
  assert.equal(readCircleDraft("{bad json").body, "{bad json");
  assert.equal(readCircleDraft('{"body":"不能误认成新格式"}').body, '{"body":"不能误认成新格式"}');
});

test("circle text preserves ordering and only resolves known topics", () => {
  assert.deepEqual(circleTextElements("开头 #闲聊#\n[商店](https://apps.microsoft.com/detail/test) #普通文字# https://www.ithome.com/ 结尾", [{ id: 4030, name: "闲聊" }]), [
    { type: 0, content: "开头 " }, { type: 3, content: "#闲聊#", topicId: 4030 },
    { type: 0, content: "\n" }, { type: 2, content: "商店", link: "https://apps.microsoft.com/detail/test" },
    { type: 0, content: " " }, { type: 0, content: "#普通文字#" }, { type: 0, content: " " },
    { type: 2, content: "https://www.ithome.com/", link: "https://www.ithome.com/" }, { type: 0, content: " 结尾" },
  ]);
  assert.deepEqual(circleTextElements("[微笑] javascript:alert(1)", []), [{ type: 0, content: "[微笑] javascript:alert(1)" }]);
  assert.deepEqual(circleTextElements("", []), []);
});
