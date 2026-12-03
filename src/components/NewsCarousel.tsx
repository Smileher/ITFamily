import { useEffect, useState } from "react";
import { backend } from "../bridge";
import { articleId, errorText } from "../domain";
import type { NewsSlide } from "../types";
import CachedImage from "./CachedImage";

export default function NewsCarousel({ slides, onOpen, onError }: { slides: NewsSlide[]; onOpen: (id: number) => void; onError: (message: string) => void }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    setIndex(0);
  }, [slides]);
  useEffect(() => {
    if (paused || hovered || focused || slides.length < 2 || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setInterval(() => { if (!document.hidden) setIndex((value) => (value + 1) % slides.length); }, 5000);
    return () => clearInterval(timer);
  }, [paused, hovered, focused, slides.length]);
  const slide = slides[index] || slides[0];
  if (!slide) return null;
  function open() {
    const id = articleId(slide.link);
    if (id) onOpen(id);
    else void backend.external(slide.link).catch((error) => onError(errorText(error)));
  }
  return <section className="news-carousel" aria-label="滚动新闻" aria-roledescription="轮播" onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)} onFocus={() => setFocused(true)} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}>
    <button className="news-slide" onClick={open} aria-label={slide.title}><CachedImage src={slide.image} alt="" /><span>{slide.isad && <small>广告 · </small>}{slide.title}</span></button>
    <div className="slide-controls"><button aria-label="上一条滚动新闻" onClick={() => setIndex((index + slides.length - 1) % slides.length)}>‹</button><div>{slides.map((item, i) => <button key={`${item.link}:${i}`} aria-label={`滚动新闻 ${i + 1}`} aria-pressed={i === index} onClick={() => setIndex(i)} />)}</div><button aria-label="下一条滚动新闻" onClick={() => setIndex((index + 1) % slides.length)}>›</button><button aria-label={paused ? "播放滚动新闻" : "暂停滚动新闻"} onClick={() => setPaused((value) => !value)}>{paused ? "▶" : "Ⅱ"}</button></div>
  </section>;
}
