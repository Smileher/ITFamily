import type { OfficialComment } from "./types";

export interface NewsReply {
  comment: OfficialComment | null;
  news?: { id: number; title: string };
  link?: string;
}
export interface NewsReplyItem extends NewsReply {
  original?: OfficialComment;
  key: string;
}

export function newsReplyPage(value: unknown, account: number) {
  const rows = Array.isArray(value) ? value : (value as { list?: unknown[] } | null)?.list;
  if (!Array.isArray(rows)) throw new Error("消息列表响应格式已变化");
  let cursor = 0;
  const items = rows.flatMap<NewsReplyItem>((row: NewsReply, index) => {
    const original = row.comment;
    const children = Array.isArray(original?.children) ? original.children : [];
    // 官方回复列表的外层是被回复的评论，children 才是本次收到的回复。
    if (children.length) {
      cursor = children.at(-1)?.id || cursor;
      return children.map((comment) => ({ ...row, comment, original: original!, key: `news:${comment.id}` }));
    }
    cursor = original?.id || cursor;
    const unavailable = !original || original.userInfo?.id === account;
    return [{ ...row, comment: unavailable ? null : original, original: unavailable ? original || undefined : undefined,
      key: unavailable ? `unavailable:${original?.id || index}:${index}` : `news:${original.id}` }];
  });
  return { items: [...new Map(items.map((item) => [item.key, item])).values()], cursor, more: rows.length >= 10 && cursor > 0 };
}
