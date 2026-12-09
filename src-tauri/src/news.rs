use crate::{api::{canonical_url, Api}, error::{AppError, Result}, models::{Cached, NewsItem}, store::now};
use scraper::{Html, Selector};
use serde_json::Value;

impl Api {
    pub async fn news_slides(&self, refresh: bool) -> Result<Cached<Value>> {
        let key = "news:slides";
        let cached = self.store.cache::<Value>(key)?;
        let cached = match cached {
            Some(value) if !refresh && now().saturating_sub(value.saved_at) < 300 => return Ok(value),
            other => other,
        };
        let result = async {
            let value: Value = self.get("https://api.ithome.com/json/slide/index").await?.json().await.map_err(crate::api::network)?;
            if !value.is_array() { return Err(AppError::new("protocol", "轮播响应格式已变化")); }
            self.store.put_cache(key, &value)?;
            self.trim()?;
            Ok(Cached { data: value, saved_at: now(), stale: false })
        }.await;
        crate::api::cache_fallback(result, cached)
    }
}

pub fn parse_ranking(html: &str) -> Result<Vec<NewsItem>> {
    let document = Html::parse_document(html);
    let row = Selector::parse(".rank .placeholder[data-news-id]").unwrap();
    let title = Selector::parse(".plc-title").unwrap();
    let image = Selector::parse("img").unwrap();
    let comments = Selector::parse(".review-num").unwrap();
    let date = Selector::parse(".post-time").unwrap();
    let mut seen = std::collections::HashSet::new();
    let values: Vec<_> = document.select(&row).filter_map(|row| {
        let id = row.value().attr("data-news-id")?.parse::<u64>().ok()?;
        if id == 0 || id > 999_999_999 || !seen.insert(id) { return None; }
        let title = row.select(&title).next()?.text().collect::<String>();
        Some(NewsItem { id, title, date: row.select(&date).next().map(|v| v.text().collect()).unwrap_or_default(), order_date: String::new(), summary: String::new(), image: row.select(&image).next().and_then(|v| v.value().attr("data-original")).unwrap_or_default().into(), url: canonical_url(id), comments: row.select(&comments).next().map(|v| v.text().collect::<String>().trim_end_matches('评').parse().unwrap_or(0)).unwrap_or(0), forbid_comment: false, pinned: false, advertisement: false, video: false })
    }).collect();
    if values.is_empty() { return Err(AppError::new("protocol", "热榜页面格式已变化")); }
    Ok(values)
}

#[cfg(test)]
mod tests {
    #[test]
    fn ranking_preserves_official_order_deduplicates_groups_and_rejects_missing_structure() {
        let row = "<div class='placeholder' data-news-id='1000'><p class='plc-title'>测试标题</p><img data-original='https://img.ithome.com/test.jpg'><span class='review-num'>42评</span><span class='post-time'>昨日 10:00</span></div>";
        let html = format!("<div class='rank'>{row}{row}<div class='placeholder' data-news-id='1001'><p class='plc-title'>另一个排名</p></div></div>");
        let values = super::parse_ranking(&html).unwrap();
        assert_eq!(values.iter().map(|v| v.id).collect::<Vec<_>>(), [1000, 1001]);
        assert_eq!(values[0].comments, 42);
        assert_eq!(values[0].image, "https://img.ithome.com/test.jpg");
        assert_eq!(values[0].url, "https://www.ithome.com/0/001/000.htm");
        assert_eq!(values[1].comments, 0);
        assert!(values[0].order_date.is_empty());
        assert!(super::parse_ranking("<p>服务异常</p>").is_err());
    }
}
