import { useState } from "react";
import { backend } from "../bridge";
import { errorText } from "../domain";
import type { CirclePost, CircleTopic } from "../types";
import CachedImage from "./CachedImage";
import { CommentText } from "./Comments";

export default function PostContent({ post, preview, onImage, onTopic }: {
  post: CirclePost;
  preview?: boolean;
  onImage: (source: string, display?: string, gallery?: string[]) => void;
  onTopic?: (topic: CircleTopic) => void;
}) {
  const [linkError, setLinkError] = useState("");
  // Article images stay in the content stream; the picture list is a fallback,
  // not a second copy of the same image after the article.
  const inlineImages = new Set(preview ? [] : post.contents?.filter((item) => item.type === 1 && item.src)
    .flatMap((item) => [item.src, item.originSrc].filter(Boolean)));
  const pictures = (post.pictures || []).filter((item) => !inlineImages.has(item.src) && !inlineImages.has(item.originSrc));
  const gallery = [...(!preview ? post.contents?.filter((item) => item.type === 1 && item.src).map((item) => item.originSrc || item.src!) || [] : []), ...pictures.map((item) => item.originSrc || item.src)];
  return <>
    {post.title && <h2 className="circle-post-title">{post.title}</h2>}
    <div className={`comment-content circle-copy ${preview ? "preview" : ""}`}>
      {!preview && post.contents?.map((element, index) => {
        if (element.type === 0) return <CommentText key={index} value={element.content || ""} />;
        if (element.type === 1 && element.src) return <figure className="circle-article-image" key={index}>
          <CachedImage src={element.thumbSrc || element.src} alt={element.content || "圈子图片"}
            onClick={(display) => onImage(element.originSrc || element.src!, display, gallery)} />
          {element.content && <figcaption>{element.content}</figcaption>}
        </figure>;
        if (element.type === 2 && element.link && /^https?:\/\//i.test(element.link)) return <a className="circle-inline-link" key={index}
          href={element.link} target="_blank" rel="noopener noreferrer" onClick={(event) => {
            event.preventDefault(); setLinkError("");
            void backend.external(element.link!).catch((error) => setLinkError(errorText(error)));
          }}>{element.content || element.link}</a>;
        if (element.type === 3 && element.topicId && element.topicId > 0) return <button className="circle-inline-topic" key={index}
          disabled={!onTopic} onClick={() => onTopic?.({ id: element.topicId!, name: (element.content || "").replace(/^#|#$/g, "") })}>
          {element.content}
        </button>;
        return <span key={index}>{element.content || ""}</span>;
      })}
    </div>
    {!!pictures.length && <div className={`circle-pictures ${pictures.length === 1 ? "single" : ""}`}>
      {pictures.slice(0, preview ? 3 : undefined).map((picture, index) => <figure key={index}>
        <CachedImage src={picture.thumbSrc || picture.src} alt={picture.alt || "圈子图片"}
          onClick={(display) => onImage(picture.originSrc || picture.src, display, gallery)} />
        {!preview && picture.alt && <figcaption>{picture.alt}</figcaption>}
      </figure>)}
    </div>}
    {linkError && <p className="inline-error" role="alert">{linkError}</p>}
    {!!post.videos?.length && <p className="muted tiny">本帖含视频，请在官方客户端播放。</p>}
  </>;
}
