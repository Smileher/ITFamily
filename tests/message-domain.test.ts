import { test } from "node:test";
import assert from "node:assert/strict";
import { newsReplyPage } from "../src/message-domain.ts";
import type { OfficialComment } from "../src/types.ts";

const comment = (id: number, user: number, children?: OfficialComment[]): OfficialComment => ({
  id, userInfo: { id: user, userNick: `合成家友${user}` }, elements: [{ type: 0, content: `合成评论${id}` }],
  postTime: "2026-12-09T12:00:00", support: 0, against: 0, parentCommentId: 0, replyCommentId: 0, floorStr: "1楼", children,
});
test("newsReplyPage_displays_received_children_and_keeps_original_context", () => {
  const original = comment(100, 1, [comment(300, 2), comment(299, 3)]);
  const page = newsReplyPage([{ comment: original, news: { id: 7, title: "合成原文" } }], 1);
  assert.deepEqual(page.items.map((item) => [item.comment?.id, item.comment?.userInfo.id, item.news?.id]), [[300, 2, 7], [299, 3, 7]]);
  assert.equal(page.items[0].original?.elements[0].content, "合成评论100");
  assert.equal(page.cursor, 299);
});
test("newsReplyPage_repeated_parent_keeps_distinct_replies_and_deduplicates_reply_ids", () => {
  const page = newsReplyPage([300, 299, 300].map((id) => ({ comment: comment(100, 1, [comment(id, 2)]) })), 1);
  assert.deepEqual(page.items.map((item) => item.comment?.id), [300, 299]);
  assert.equal(page.items[0].key, "news:300");
});
test("newsReplyPage_uses_ten_row_page_and_received_reply_cursor", () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({ comment: comment(100, 1, [comment(300 - i, 2)]) }));
  assert.equal(newsReplyPage(rows, 1).more, true);
  assert.equal(newsReplyPage(rows, 1).cursor, 291);
  assert.equal(newsReplyPage(rows.slice(0, 9), 1).more, false);
  assert.deepEqual(newsReplyPage([], 1), { items: [], cursor: 0, more: false });
});
test("newsReplyPage_missing_reply_never_presents_own_comment_as_incoming", () => {
  const page = newsReplyPage([{ comment: comment(100, 1) }, { comment: null }], 1);
  assert.deepEqual(page.items.map((item) => item.comment), [null, null]);
  assert.equal(page.items[0].original?.id, 100);
  assert.notEqual(page.items[0].key, page.items[1].key);
});
test("newsReplyPage_preserves_direct_reply_contract_and_rejects_invalid_lists", () => {
  const page = newsReplyPage({ list: [{ comment: comment(300, 2) }] }, 1);
  assert.equal(page.items[0].comment?.id, 300);
  assert.equal(page.items[0].original, undefined);
  assert.throws(() => newsReplyPage({ list: null }, 1), /响应格式/);
  assert.throws(() => newsReplyPage(null, 1), /响应格式/);
});
