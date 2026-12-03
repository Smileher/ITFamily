import type { NewsSlide, NewsItem } from "./types";
import { articleUrl } from "./domain.ts";

export function newsSlides(raw: unknown): NewsSlide[] {
  if (!Array.isArray(raw)) throw new Error("轮播响应格式已变化");
  return raw.filter((value) => {
    if (!value || typeof value.title !== "string" || typeof value.image !== "string" || typeof value.link !== "string") return false;
    try { return new URL(value.image).protocol === "https:" && ["http:", "https:"].includes(new URL(value.link).protocol); } catch { return false; }
  }).map(({ title, image, link, isad }) => ({ title, image, link, isad: !!isad }));
}

export function rankingNews(html: string): NewsItem[] {
  const document = new DOMParser().parseFromString(html, "text/html");
  const seen = new Set<number>();
  const values = [...document.querySelectorAll<HTMLElement>(".rank .placeholder[data-news-id]")].flatMap((row) => {
    const id = Number(row.dataset.newsId);
    const title = row.querySelector(".plc-title")?.textContent?.trim();
    if (!Number.isSafeInteger(id) || id < 1 || id > 999999999 || !title || seen.has(id)) return [];
    seen.add(id);
    return [{ id, title, date: row.querySelector(".post-time")?.textContent?.trim() || "", orderDate: "", summary: "", image: row.querySelector("img")?.getAttribute("data-original") || "", url: articleUrl(id), comments: parseInt(row.querySelector(".review-num")?.textContent || "0") || 0, forbidComment: false }];
  });
  if (!values.length) throw new Error("热榜页面格式已变化");
  return values;
}
