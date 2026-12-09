import { useEffect, useRef, useState } from "react";
import { backend, native } from "../bridge";
import { imagePreview } from "../image-url";
import { createImageLoader } from "../image-loader";
import { observeImage } from "../image-visibility";

export const loadImage = createImageLoader((url) => backend.image(url));
export async function loadDisplayImage(url: string, signal?: AbortSignal): Promise<string> {
  const source = await loadImage(url, signal);
  signal?.throwIfAborted();
  if (!native || !/^https?:\/\/asset\.localhost\//.test(source)) return source;
  try {
    // Revocable URLs let Chromium release decoded frames instead of retaining each
    // previously visited asset URL in its image cache. Originals remain on disk.
    const response = await fetch(source, { cache: "no-store", signal });
    if (!response.ok) return source;
    const blob = await response.blob();
    signal?.throwIfAborted();
    return URL.createObjectURL(blob);
  } catch {
    signal?.throwIfAborted();
    return source;
  }
}
export function releaseDisplayImage(url: string): void {
  if (url.startsWith("blob:")) URL.revokeObjectURL(url);
}
export default function CachedImage({
  src,
  alt = "",
  className = "",
  onClick,
}: {
  src: string;
  alt?: string;
  className?: string;
  onClick?: (displayUrl: string) => void;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [ready, setReady] = useState("");
  const [failed, setFailed] = useState(false);
  const retryOriginal = useRef<() => void>(() => {});
  useEffect(() => {
    setReady("");
    setFailed(false);
    let live = true;
    let visible = false;
    let request = 0;
    let displayed = "";
    let usedOriginal = false;
    let pending: AbortController | undefined;
    if (!/^https:\/\//i.test(src)) return;
    const show = (url: string, token: number) => {
      pending?.abort();
      pending = new AbortController();
      void loadDisplayImage(url, pending.signal).then((value) => {
        if (live && visible && token === request) {
          releaseDisplayImage(displayed);
          displayed = value;
          setFailed(false);
          setReady(value);
        } else releaseDisplayImage(value);
      }).catch(() => {});
    };
    retryOriginal.current = () => {
      if (!live || !visible) return;
      if (usedOriginal) { setFailed(true); return; }
      usedOriginal = true;
      show(src, ++request);
    };
    const stopObserving = ref.current ? observeImage(ref.current,
      (entry) => {
        visible = entry.isIntersecting;
        const token = ++request;
        if (visible) {
          usedOriginal = false;
          setFailed(false);
          const preview = imagePreview(src, className.includes("news-thumb") ? 320 : 720);
          usedOriginal = preview === src;
          show(preview, token);
        } else {
          pending?.abort();
          // Keep the sized wrapper, release decoded pixels outside the reading area.
          setReady("");
          releaseDisplayImage(displayed);
          displayed = "";
        }
      }) : undefined;
    return () => {
      live = false;
      pending?.abort();
      stopObserving?.();
      releaseDisplayImage(displayed);
    };
  }, [src]);
  return (
    <span className={`image-wrap ${className}`} ref={ref}>
      {ready && !failed ? (
        <img
          src={ready}
          alt={alt}
          loading="lazy"
          decoding="async"
          onError={() => retryOriginal.current()}
          onClick={() => onClick?.(ready)}
        />
      ) : (
        <span className="image-placeholder" aria-label={alt || "图片"}>
          {failed ? "图片暂不可用" : ""}
        </span>
      )}
    </span>
  );
}
