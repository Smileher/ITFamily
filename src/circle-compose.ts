import type { CircleTopic, CommentElement } from "./types";

export interface CircleAttachment {
  id: string;
  mime: string;
  caption: string;
}
export interface CircleDraft {
  version: 1;
  body: string;
  images: CircleAttachment[];
  bigImage: boolean;
}
export function readCircleDraft(value: string): CircleDraft {
  try {
    const draft = JSON.parse(value);
    if (draft?.version === 1 && typeof draft.body === "string" && Array.isArray(draft.images)) {
      return { version: 1, body: draft.body, bigImage: draft.bigImage === true,
        images: draft.images.filter((image: CircleAttachment) => image && typeof image.id === "string" && typeof image.mime === "string" && typeof image.caption === "string") };
    }
  } catch { /* Existing drafts are plain text. */ }
  return { version: 1, body: value, images: [], bigImage: false };
}

// Only server-provided topics become topic elements. Other #text# stays text.
export function circleTextElements(body: string, topics: CircleTopic[]): CommentElement[] {
  const elements: CommentElement[] = [];
  const pattern = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|https?:\/\/[^\s<>]+|#[^#\n]+#/g;
  let cursor = 0;
  for (const match of body.matchAll(pattern)) {
    const offset = match.index!;
    if (offset > cursor) elements.push({ type: 0, content: body.slice(cursor, offset) });
    const text = match[0];
    const topic = text.startsWith("#") ? topics.find((item) => item.name === text.slice(1, -1)) : undefined;
    elements.push(topic ? { type: 3, content: text, topicId: topic.id } : text.startsWith("#")
      ? { type: 0, content: text } : { type: 2, content: match[1] || text, link: match[2] || text });
    cursor = offset + text.length;
  }
  if (cursor < body.length) elements.push({ type: 0, content: body.slice(cursor) });
  return elements;
}
