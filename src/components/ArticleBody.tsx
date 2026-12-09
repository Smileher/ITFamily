import { useEffect, useMemo, useRef } from "react";
import DOMPurify from "dompurify";
import { backend, native } from "../bridge";
import { loadDisplayImage, releaseDisplayImage } from "./CachedImage";
import { imagePreview } from "../image-url";
import { articleId, errorText } from "../domain";
import { observeImage } from "../image-visibility";

export function sanitizeArticle(html: string): string {
  const template = document.createElement("template");
  template.innerHTML = html;
  // Keep the source site's playback entry without embedding a remote frame.
  template.content.querySelectorAll<HTMLIFrameElement>("iframe.ithome_video.bilibili[src]").forEach((frame) => {
    const src = frame.getAttribute("src") || "";
    const link = document.createElement("a");
    link.href = src.startsWith("//") ? `https:${src}` : src;
    if (link.origin !== "https://player.bilibili.com" || link.pathname !== "/player.html" || link.username || link.password) return;
    link.className = "ithome_super_player";
    frame.replaceWith(link);
  });
  template.innerHTML = DOMPurify.sanitize(template.innerHTML, {
    ALLOWED_TAGS: [
      "p",
      "div",
      "span",
      "strong",
      "b",
      "em",
      "i",
      "u",
      "s",
      "a",
      "img",
      "figure",
      "figcaption",
      "blockquote",
      "ul",
      "ol",
      "li",
      "br",
      "hr",
      "h1",
      "h2",
      "h3",
      "h4",
      "h5",
      "h6",
      "table",
      "thead",
      "tbody",
      "tr",
      "th",
      "td",
      "pre",
      "code",
      "video",
      "audio",
      "source",
      "picture",
      "sup",
      "sub",
    ],
    ALLOWED_ATTR: [
      "href",
      "class",
      "src",
      "alt",
      "title",
      "width",
      "height",
      "controls",
      "poster",
      "type",
      "colspan",
      "rowspan",
      "srcset",
      "media",
    ],
    ALLOW_DATA_ATTR: false,
    FORBID_ATTR: ["style", "onerror", "onclick"],
    ALLOW_UNKNOWN_PROTOCOLS: false,
  });
  template.content.querySelectorAll("[class]").forEach((element) => {
    const isPlayer = element.matches("a.ithome_super_player[href]");
    element.removeAttribute("class");
    if (!isPlayer) return;
    const link = element as HTMLAnchorElement;
    const href = link.getAttribute("href") || "";
    if (!/^(https:)?\/\//i.test(href)) return;
    const url = document.createElement("a");
    url.href = href.startsWith("//") ? `https:${href}` : href;
    if (url.protocol !== "https:" || url.username || url.password) return;
    link.href = url.href;
    link.className = "article-video-link";
    const label = document.createElement("span");
    label.className = "article-video-label";
    label.textContent = native ? "播放视频" : "在浏览器播放视频";
    link.append(label);
  });
  return template.innerHTML;
}
export default function ArticleBody({
  html,
  showImages = true,
  onArticle,
  onImage,
  onError,
}: {
  html: string;
  showImages?: boolean;
  onArticle: (id: number) => void;
  onImage: (sourceUrl: string, displayUrl?: string, gallery?: string[]) => void;
  onError: (text: string) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const retries = useRef(new Map<HTMLImageElement, () => void>());
  const clean = useMemo(() => {
    // Inert DOM prevents an original-image download before the cache observer runs.
    const template = document.createElement("template");
    template.innerHTML = sanitizeArticle(html);
    template.content.querySelectorAll("img").forEach((image) => {
      const raw = image.getAttribute("src") || "";
      const src = raw.startsWith("//") ? `https:${raw}` : raw;
      if (!src.startsWith("https://")) { image.remove(); return; }
      image.dataset.originalSrc = src;
      image.removeAttribute("src");
      image.removeAttribute("srcset");
      image.loading = "lazy";
      image.decoding = "async";
      image.style.width = "100%";
      image.style.aspectRatio = "16/9";
      const width = Number(image.getAttribute("width"));
      const height = Number(image.getAttribute("height"));
      if (width > 0 && height > 0) image.style.aspectRatio = `${width}/${height}`;
      image.removeAttribute("width");
      image.removeAttribute("height");
    });
    template.content.querySelectorAll("source").forEach((source) => source.removeAttribute("srcset"));
    template.content.querySelectorAll<HTMLMediaElement>("video,audio").forEach((media) => {
      media.controls = true;
      media.preload = "none";
    });
    return template.innerHTML;
  }, [html]);
  useEffect(() => {
    const media = Array.from(root.current?.querySelectorAll<HTMLMediaElement>("video,audio") || []);
    return () => {
      for (const item of media) {
        item.pause();
        item.removeAttribute("src");
        item.querySelectorAll("source").forEach((source) => source.removeAttribute("src"));
        item.load();
      }
    };
  }, [clean]);
  useEffect(() => {
    const element = root.current;
    if (!element || !showImages) return;
    let live = true;
    const visible = new WeakSet<Element>();
    const displayed = new Map<HTMLImageElement, string>();
    const requests = new WeakMap<HTMLImageElement, number>();
    const pending = new Map<HTMLImageElement, AbortController>();
    const originals = new WeakSet<HTMLImageElement>();
    function load(image: HTMLImageElement, original = false) {
      const src = image.dataset.originalSrc;
      if (!src || !live || !visible.has(image)) return;
      const target = original ? src : imagePreview(src, 960);
      if (original || target === src) originals.add(image);
      else originals.delete(image);
      const token = (requests.get(image) || 0) + 1;
      requests.set(image, token);
      pending.get(image)?.abort();
      const controller = new AbortController();
      pending.set(image, controller);
      image.dataset.imageState = "loading";
      image.style.height = "auto";
      void loadDisplayImage(target, controller.signal).then((value) => {
        if (live && image.isConnected && visible.has(image) && requests.get(image) === token) {
          releaseDisplayImage(displayed.get(image) || "");
          displayed.set(image, value);
          image.src = value;
        } else releaseDisplayImage(value);
      }).catch(() => {}).finally(() => {
        if (pending.get(image) === controller) pending.delete(image);
      });
    }
    const stopObserving: (() => void)[] = [];
    const visibilityChanged = (entry: IntersectionObserverEntry) => {
      const image = entry.target as HTMLImageElement;
      if (!entry.isIntersecting) {
        pending.get(image)?.abort();
        pending.delete(image);
        visible.delete(image);
        requests.set(image, (requests.get(image) || 0) + 1);
        if (image.naturalWidth && image.naturalHeight)
          image.style.aspectRatio = `${image.naturalWidth}/${image.naturalHeight}`;
        image.removeAttribute("src");
        releaseDisplayImage(displayed.get(image) || "");
        displayed.delete(image);
        return;
      }
      if (!visible.has(image)) {
        visible.add(image);
        load(image);
      }
    };
    const images = Array.from(element.querySelectorAll("img"));
    images.forEach((img) => {
      const alt = img.alt;
      img.onload = () => {
        img.alt = alt;
        img.dataset.imageState = "ready";
        if (img.naturalWidth && img.naturalHeight)
          img.style.aspectRatio = `${img.naturalWidth}/${img.naturalHeight}`;
      };
      img.onerror = () => {
        if (!live || !visible.has(img)) return;
        if (!originals.has(img)) { load(img, true); return; }
        img.dataset.imageState = "error";
        img.alt = "图片暂不可用，点击重试";
        img.style.height = "96px";
      };
      retries.current.set(img, () => load(img, true));
      stopObserving.push(observeImage(img, visibilityChanged, 500));
    });
    return () => {
      live = false;
      for (const stop of stopObserving) stop();
      for (const controller of pending.values()) controller.abort();
      pending.clear();
      images.forEach((image) => {
        image.onload = null;
        image.onerror = null;
        image.removeAttribute("src");
        releaseDisplayImage(displayed.get(image) || "");
      });
      displayed.clear();
      retries.current.clear();
      element.querySelectorAll<HTMLMediaElement>("video,audio").forEach((media) => media.pause());
    };
  }, [clean, showImages]);
  return (
    <div
      ref={root}
      className="article-body"
      dangerouslySetInnerHTML={{ __html: clean }}
      onClick={(event) => {
        const element = event.target as HTMLElement;
        const anchor = element.closest("a");
        const isPlayer = anchor?.classList.contains("article-video-link");
        const image = isPlayer ? null : element.closest("img");
        if (image) {
          event.preventDefault();
          if (image.dataset.imageState === "error") { retries.current.get(image)?.(); return; }
          const url = image.dataset.originalSrc;
          if (url) onImage(url, image.src, Array.from(root.current!.querySelectorAll<HTMLImageElement>("img[data-original-src]")).map((item) => item.dataset.originalSrc!));
          return;
        }
        if (!anchor) return;
        event.preventDefault();
        const url = anchor.getAttribute("href");
        if (!url) return;
        const id = isPlayer ? null : articleId(url);
        if (id) onArticle(id);
        else {
          try {
            const resolved = new URL(url, "https://www.ithome.com/").href;
            const opened = isPlayer ? backend.playArticleVideo(resolved) : backend.external(resolved);
            void opened.catch((error) => onError(errorText(error)));
          } catch {
            onError("链接地址无效");
          }
        }
      }}
    />
  );
}
