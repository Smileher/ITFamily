import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { flushSync } from "react-dom";
import { themeOrigin, transitionTheme } from "./theme-transition";
import {
  Avatar,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  FluentProvider,
  Input,
  MessageBar,
  MessageBarBody,
  MessageBarTitle,
  Tooltip,
  webDarkTheme,
  webLightTheme,
} from "@fluentui/react-components";
import {
  ArrowLeftRegular,
  ArrowSyncRegular,
  ArrowUpRightRegular,
  StarRegular,
  StarFilled,
  CheckmarkRegular,
  DismissRegular,
  HistoryRegular,
  NewsRegular,
  PersonRegular,
  SearchRegular,
  SettingsRegular,
  ShoppingBagRegular,
  ChatMultipleRegular,
  AlertRegular,
  WeatherMoonRegular,
  WeatherSunnyRegular,
  PanelLeftContractRegular,
  PanelLeftExpandRegular,
  CommentRegular,
  ShareRegular,
  NavigationRegular,
} from "@fluentui/react-icons";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { listen } from "@tauri-apps/api/event";
import { backend, native } from "./bridge";
import {
  articleId,
  bytesLabel,
  cursorFor,
  displayDate,
  errorText,
  mergeNews,
} from "./domain";
import { channels, defaultSettings } from "./types";
import type { Article, Cached, NewsItem, NewsSlide, Profile, Settings } from "./types";
import ChannelEditor from "./components/ChannelEditor";
import NewsCarousel from "./components/NewsCarousel";
import CachedImage from "./components/CachedImage";
import ImageViewer from "./components/ImageViewer";
import { loadDisplayImage, releaseDisplayImage } from "./components/CachedImage";
import ArticleBody from "./components/ArticleBody";
import Comments from "./components/Comments";
import SettingsView from "./components/SettingsView";
import CircleView from "./components/CircleView";
import AccountCenter from "./components/AccountCenter";
import MessageCenter from "./components/MessageCenter";
import UserProfile from "./components/UserProfile";
import ReplyDetails from "./components/ReplyDetails";
import type { ReplyTarget } from "./components/ReplyDetails";
import { avatarUrl } from "./account-domain";
import type { AccountTab } from "./account-domain";
import appLogo from "./assets/app.svg";

type View =
  | "news"
  | "history"
  | "settings"
  | "circle"
  | "deals"
  | "messages"
  | "profile";
const names: Record<View, string> = {
  news: "资讯",
  history: "浏览记录",
  settings: "设置",
  circle: "圈子",
  deals: "好物",
  messages: "消息",
  profile: "账号中心",
};

export default function App() {
  const [settings, setSettings] = useState<Settings>(defaultSettings);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const [systemDark, setSystemDark] = useState(
    matchMedia("(prefers-color-scheme: dark)").matches,
  );
  const [profile, setProfile] = useState<Profile>({ id: 0, nick: "" });
  const [channel, setChannel] = useState("news");
  const [channelEditor, setChannelEditor] = useState(false);
  const [slides, setSlides] = useState<NewsSlide[]>([]);
  const [slidesError, setSlidesError] = useState("");
  const channelIds = settings.newsChannels || defaultSettings.newsChannels;
  const [buildChannel, setBuildChannel] = useState("standalone");
  const [version, setVersion] = useState("0.1.9");
  const [view, setView] = useState<View>("news");
  const [accountTab, setAccountTab] = useState<AccountTab>("home");
  const [userTargets, setUserTargets] = useState<({ id: number; name: string } | null)[]>([null]);
  const [sourceDepth, setSourceDepth] = useState(0);
  const userTarget = userTargets[sourceDepth] || null;
  function setUserTarget(target: { id: number; name: string } | null) {
    setUserTargets((current) => { const next = [...current]; next[sourceDepth] = target; return next; });
  }
  const [circleTarget, setCircleTarget] = useState(0);
  const [sourceReading, setSourceReading] = useState<{ kind: "news" | "post"; id: number; comment?: number; label: string } | null>(null);
  const [targetComment, setTargetComment] = useState<number>();
  const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null);
  const replyFlush = useRef<() => Promise<void>>(async () => {});
  const registerReplyFlush = useCallback((value: () => Promise<void>) => { replyFlush.current = value; }, []);
  const closeReply = useCallback(async () => {
    try { await replyFlush.current(); setReplyTarget(null); return true; } catch (error) { setError(errorText(error)); return false; }
  }, []);
  const readingOrigins = useRef<{ article: Cached<Article> | null; selected: number | null; scrolls: [WeakRef<Element>, number][]; flush: () => Promise<void>; source: typeof sourceReading; comment?: number }[]>([]);
  const sourceGeneration = useRef(0);
  const [blockedIds, setBlockedIds] = useState(new Set<number>());
  const [blacklistKey, setBlacklistKey] = useState(0);
  const [items, setItems] = useState<NewsItem[]>([]);
  const [article, setArticle] = useState<Cached<Article> | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [officialFavoriteIds, setOfficialFavoriteIds] = useState(new Set<number>());
  const [favoritesReady, setFavoritesReady] = useState(false);
  const [favoritesRefresh, setFavoritesRefresh] = useState(0);
  const [unreadBadges, setUnreadBadges] = useState({ comments: 0, posts: 0, messages: 0 });
  const [notificationStatus, setNotificationStatus] = useState("");
  const [settingsStartPage, setSettingsStartPage] = useState<"notifications">();
  const [savingBackgroundNotice, setSavingBackgroundNotice] = useState(false);
  const [messageTab, setMessageTab] = useState<"conversations" | "news-replies" | "circle-replies">("conversations");
  const markViewed = useCallback((kind: "news-replies" | "circle-replies" | "conversation") => {
    setUnreadBadges((value) => ({ ...value, ...(kind === "news-replies" ? { comments: 0 } : kind === "circle-replies" ? { posts: 0 } : {}) }));
  }, []);
  const [loading, setLoading] = useState(true);
  const [articleLoading, setArticleLoading] = useState(false);
  const [cloudSaving, setCloudSaving] = useState(false);
  const [more, setMore] = useState(true);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("正在连接 IT之家…");
  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const [ready, setReady] = useState(false);
  const [settingsStatus, setSettingsStatus] = useState("");
  const [login, setLogin] = useState(false);
  const [loginOpened, setLoginOpened] = useState(false);
  const [remember, setRemember] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const syncInFlight = useRef(false);
  const [loginError, setLoginError] = useState("");
  const [commentsKey, setCommentsKey] = useState(0);
  const [commentComposeRequest, setCommentComposeRequest] = useState({ id: 0, sequence: 0 });
  const [inComments, setInComments] = useState(false);
  const [liveCommentCount, setLiveCommentCount] = useState({ id: 0, count: 0 });
  const updateCommentCount = useCallback((id: number, count: number) => setLiveCommentCount((old) => old.id === id && old.count === count ? old : { id, count }), []);
  const [image, setImage] = useState<{
    source: string;
    display: string;
    sources: string[];
  } | null>(null);
  const [imageLoading, setImageLoading] = useState(false);
  const [imageError, setImageError] = useState(false);
  const imageGeneration = useRef(0);
  const viewerImage = useRef("");
  const viewerRequest = useRef<AbortController | null>(null);
  useEffect(() => () => {
    viewerRequest.current?.abort();
    releaseDisplayImage(viewerImage.current);
  }, []);
  const [listWidth, setListWidth] = useState(360);
  const draggingSplit = useRef(false);
  const [confirm, setConfirm] = useState<{
    title: string;
    action: () => Promise<void>;
  } | null>(null);
  const feedGeneration = useRef(0);
  const feedPending = useRef(false);
  const articleGeneration = useRef(0);
  const selectedRef = useRef(selected);
  const readerCleared = useRef(false);
  selectedRef.current = selected;
  const flush = useRef<() => Promise<void>>(async () => {});
  const settingsQueue = useRef<Promise<unknown>>(Promise.resolve());
  const settingsGeneration = useRef(0);
  const articleScroll = useRef<HTMLDivElement>(null);
  const feedScroll = useRef<HTMLDivElement>(null);
  const savedNewsFeed = useRef<{ channel: string; items: NewsItem[]; query: string; more: boolean; top: number } | null>(null);
  const feedRestore = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (view === "news" && feedScroll.current && items.length && feedRestore.current !== null) {
      feedScroll.current.scrollTop = feedRestore.current;
      feedRestore.current = null;
    }
  }, [view, items]);
  const positions = useRef(new Map<string, { top: number; comment?: string; offset?: number }>());
  const restoringArticle = useRef(false);
  const [readingReady, setReadingReady] = useState(0);
  useLayoutEffect(() => {
    const root = articleScroll.current;
    if (targetComment) { restoringArticle.current = false; return; }
    if (!article || articleLoading || !root || sourceReading?.kind === "post") return;
    const saved = positions.current.get(`${profile.id}:${article.data.item.id}`);
    root.scrollTop = 0;
    if (readingReady !== article.data.item.id) return;
    const stop = () => {
      restoringArticle.current = false;
      observer.disconnect();
    };
    const restore = () => {
      const anchor = saved?.comment ? root.querySelector<HTMLElement>(`[data-comment-id="${saved.comment}"]`) : null;
      const wanted = anchor ? root.scrollTop + anchor.getBoundingClientRect().top - root.getBoundingClientRect().top - (saved?.offset || 0) : saved?.top || 0;
      const top = Math.max(0, Math.min(wanted, root.scrollHeight - root.clientHeight));
      root.scrollTop = top;
      const pendingImages = top > 0 && Array.from(root.querySelectorAll("img, .image-placeholder")).some((element) =>
        element.getBoundingClientRect().top < (anchor?.getBoundingClientRect().bottom || root.getBoundingClientRect().bottom) &&
        (!(element instanceof HTMLImageElement) || !element.complete));
      if (Math.abs(root.scrollTop - top) < 2 && !pendingImages) stop();
    };
    // Wait for comment pages and delayed images before finishing restoration.
    const observer = new ResizeObserver(restore);
    const content = root.querySelector(".reader");
    if (content) observer.observe(content);
    root.addEventListener("wheel", stop, { passive: true });
    root.addEventListener("pointerdown", stop);
    root.addEventListener("keydown", stop);
    restore();
    return () => {
      observer.disconnect();
      root.removeEventListener("wheel", stop);
      root.removeEventListener("pointerdown", stop);
      root.removeEventListener("keydown", stop);
    };
  }, [article?.data.item.id, articleLoading, readingReady, profile.id, targetComment, sourceReading?.kind]);
  const searchInput = useRef<HTMLInputElement>(null);
  const closing = useRef(false);
  const registerFlush = useCallback((value: () => Promise<void>) => {
    flush.current = value;
  }, []);
  const notificationOpen = useRef<(target: string) => void>(() => {});
  notificationOpen.current = (target) => {
    if (target === "settings:notifications") { void navigate("settings").then(() => setSettingsStartPage("notifications")); }
    else if (/^news:\d+$/.test(target)) { void navigate("news").then(() => openArticle(Number(target.slice(5)))); }
    else {
      const tab = target.slice(9);
      if (["conversations", "news-replies", "circle-replies"].includes(tab)) setMessageTab(tab as typeof messageTab);
      void navigate("messages");
    }
  };
  const dark =
    settings.theme === "dark" || (settings.theme === "system" && systemDark);
  const showError = useCallback((text: string) => setError(text), []);
  const openLogin = useCallback(() => {
    setLogin(true);
    setLoginOpened(false);
    setLoginError("");
  }, []);
  const loginSync = useRef<() => Promise<void>>(async () => {});
  loginSync.current = syncLogin;
  useEffect(() => {
    if (!native || !loginOpened) return;
    const subscription = listen("official-login-ready", () => { void loginSync.current(); });
    return () => { void subscription.then((unlisten) => unlisten()); };
  }, [loginOpened]);
  const closeImage = useCallback(() => {
    viewerRequest.current?.abort();
    viewerRequest.current = null;
    imageGeneration.current += 1;
    releaseDisplayImage(viewerImage.current);
    viewerImage.current = "";
    setImage(null);
    setImageLoading(false);
    setImageError(false);
  }, []);
  const showImage = useCallback((source: string, display = source, gallery: string[] = [source]) => {
    viewerRequest.current?.abort();
    const controller = new AbortController();
    viewerRequest.current = controller;
    const token = ++imageGeneration.current;
    releaseDisplayImage(viewerImage.current);
    viewerImage.current = "";
    const normalized = source.startsWith("//") ? `https:${source}` : source;
    const sources = [...new Set(gallery.map((url) => url.startsWith("//") ? `https:${url}` : url))];
    setImage({ source: normalized, display, sources: sources.includes(normalized) ? sources : [normalized] });
    setImageLoading(display === normalized);
    setImageError(false);
    {
      void loadDisplayImage(normalized, controller.signal)
        .then((value) => {
          if (token !== imageGeneration.current) {
            releaseDisplayImage(value);
            return;
          }
          viewerImage.current = value;
          setImage((current) =>
            token === imageGeneration.current && current?.source === normalized
              ? { ...current, display: value }
              : current,
          );
        })
        .catch(() => {})
        .finally(() => {
          if (token === imageGeneration.current) setImageLoading(false);
        });
    }
  }, []);

  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    const update = () => {
      const apply = () => flushSync(() => setSystemDark(media.matches));
      if (settingsRef.current.theme === "system") void transitionTheme(apply, themeOrigin()).catch((error) => setError(errorText(error)));
      else apply();
    };
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ id: number; name: string }>).detail;
      if (Number.isSafeInteger(detail.id) && detail.id > 0) {
        void (async () => {
          if (!await closeReply()) return;
          if (replyTarget) {
            // Keep the originating profile and reply available when visiting another family member.
            await openSource(replyTarget.kind, replyTarget.id, replyTarget.comment, false);
            setUserTargets((current) => { const next = [...current]; next[sourceDepth + 1] = detail; return next; });
          } else setUserTarget(detail);
        })();
      }
    };
    window.addEventListener("ithome-user", handler);
    return () => window.removeEventListener("ithome-user", handler);
  }, [sourceDepth, replyTarget]);
  useEffect(() => {
    let live = true;
    setOfficialFavoriteIds(new Set());
    setFavoritesReady(false);
    if (profile.id) void (async () => {
      const ids = new Set<number>();
      // Retain only IDs, not account payloads/thumbnails. Do not infer absence from page one.
      for (let page = 1; live && page <= 500; page += 1) {
        const rows = await backend.account<{ newsId: number }[]>("favorites", page);
        if (!live) return;
        const before = ids.size;
        rows.forEach((row) => ids.add(row.newsId));
        if (rows.length < 20 || ids.size === before) {
          setOfficialFavoriteIds(ids);
          setFavoritesReady(true);
          return;
        }
      }
      if (live) setStatus("收藏数量较多，请在收藏页面核对状态");
    })().catch(() => { if (live) setStatus("收藏状态暂未同步，可在账号中心刷新收藏列表"); });
    return () => { live = false; };
  }, [profile.id, favoritesRefresh]);
  useEffect(() => {
    document.documentElement.style.colorScheme = dark ? "dark" : "light";
  }, [dark]);
  useLayoutEffect(() => {
    const splash = document.getElementById("startup-splash");
    if (splash) splash.dataset.theme = dark ? "dark" : "light";
    // Finish after the first feed attempt, including offline/error responses.
    if (ready && !loading) {
      splash?.remove();
      document.getElementById("root")?.removeAttribute("inert");
      document.getElementById("root")?.removeAttribute("aria-busy");
    }
  }, [ready, loading, dark]);
  useEffect(() => {
    let live = true;
    setBlockedIds(new Set());
    if (profile.id) void backend.account<{ UserID: number }[]>("blacklist").then((rows) => {
      if (live) setBlockedIds(new Set(rows.map((row) => row.UserID)));
    }).catch(() => { if (live) setStatus("黑名单暂未同步，可在账号中心重试"); });
    return () => { live = false; };
  }, [profile.id, blacklistKey]);
  useEffect(() => {
    if (!ready) return;
    setUnreadBadges({ comments: 0, posts: 0, messages: 0 });
    let live = true;
    let unlisten: (() => void) | undefined;
    const apply = (value: Awaited<ReturnType<typeof backend.noticeStatus>>) => {
      if (!live || value.account !== undefined && value.account !== profile.id) return;
      setUnreadBadges(value.badges);
      setNotificationStatus(value.notificationError || (settingsRef.current.notificationsEnabled ? "后台约每两分钟检查；首次开启不补发历史通知" : "系统通知已关闭，窗口打开时仍同步未读数"));
    };
    const sync = async () => {
      try { apply(await backend.noticeStatus()); }
      catch (e) { if (live) setNotificationStatus(errorText(e)); }
    };
    void sync();
    if (native) void listen<Awaited<ReturnType<typeof backend.noticeStatus>>>("notice-update", (event) => apply(event.payload))
      .then((dispose) => { if (live) unlisten = dispose; else dispose(); })
      .catch((e) => { if (live) setNotificationStatus(errorText(e)); });
    window.addEventListener("focus", sync);
    return () => { live = false; unlisten?.(); window.removeEventListener("focus", sync); };
  }, [ready, profile.id, settings.notificationsEnabled, settings.notifyNews, settings.notifyReplies, settings.notifyMessages]);
  useEffect(() => {
    if (!native || !ready) return;
    let live = true;
    let unlisten: (() => void) | undefined;
    const open = async () => {
      const target = await backend.takeNotificationTarget();
      if (live && target) notificationOpen.current(target);
    };
    void listen("notification-open", () => { void open().catch((e) => { if (live) setError(errorText(e)); }); })
      .then(async (dispose) => { if (!live) { dispose(); return; } unlisten = dispose; await open(); })
      .catch((e) => { if (live) setError(errorText(e)); });
    return () => { live = false; unlisten?.(); };
  }, [ready]);
  useEffect(() => {
    const preventShortcuts = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (
        key === "f12" ||
        (event.ctrlKey && ["u", "s"].includes(key)) ||
        (event.ctrlKey && event.shiftKey && ["i", "j", "c"].includes(key))
      ) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    const preventContext = (event: MouseEvent) => event.preventDefault();
    window.addEventListener("keydown", preventShortcuts, true);
    window.addEventListener("contextmenu", preventContext, true);
    return () => {
      window.removeEventListener("keydown", preventShortcuts, true);
      window.removeEventListener("contextmenu", preventContext, true);
    };
  }, []);
  useEffect(() => {
    let live = true;
    void backend
      .bootstrap()
      .then((value) => {
        if (!live) return;
        setSettings(value.settings);
        settingsRef.current = value.settings;
        setRemember(value.settings.rememberLogin);
        setProfile(value.profile);
        setBuildChannel(value.channel);
        setVersion(value.version);
        if (value.warnings.length) setError(value.warnings.join("；"));
        setReady(true);
        if (value.profile.id && value.settings.validateSessionOnStart) {
          void backend.validate().then((profile) => { if (live) setProfile(profile); })
            .catch((e) => { if (live) setStatus(`登录验证暂未完成 · ${errorText(e)}`); });
        }
      })
      .catch((e) => {
        if (live) {
          setError(errorText(e));
          setReady(true);
        }
      });
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.ctrlKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchInput.current?.focus();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);
  useEffect(() => {
    if (!native) return;
    let dispose: (() => void) | undefined;
    let live = true;
    void getCurrentWindow()
      .onCloseRequested(async (event) => {
        event.preventDefault();
        if (closing.current) return;
        closing.current = true;
        try {
          await replyFlush.current();
          await flush.current();
          await settingsQueue.current;
          await backend.closeMain();
        } catch (e) {
          setError("关闭前保存失败：" + errorText(e));
          closing.current = false;
        }
      })
      .then((fn) => {
        if (live) dispose = fn;
        else fn();
      });
    return () => {
      live = false;
      dispose?.();
    };
  }, []);

  async function openArticle(id: number, fromSource = false) {
    try {
      await flush.current();
    } catch (e) {
      setError(errorText(e));
      return;
    }
    setCommentComposeRequest({ id: 0, sequence: 0 });
    setTargetComment(undefined);
    if (selectedRef.current && articleScroll.current && !restoringArticle.current) {
      const key = `${profile.id}:${selectedRef.current}`;
      positions.current.set(key, { ...positions.current.get(key), top: articleScroll.current.scrollTop });
    }
    if (!fromSource && selectedRef.current === id && article) {
      articleGeneration.current += 1;
      setSelected(null);
      selectedRef.current = null;
      setArticle(null);
      setArticleLoading(false);
      return;
    }
    const token = ++articleGeneration.current;
    restoringArticle.current = true;
    setReadingReady(0);
    setSelected(id);
    selectedRef.current = id;
    setArticleLoading(true);
    setError("");
    try {
      const value = await backend.article(id);
      if (token !== articleGeneration.current) return;
      setArticle(value);
      setStatus(
        value.stale
          ? "离线缓存 · " +
              new Date(value.savedAt * 1000).toLocaleString("zh-CN")
          : "文章已缓存",
      );
    } catch (e) {
      if (token === articleGeneration.current) {
        setError(errorText(e));
        setArticle(null);
      }
    } finally {
      if (token === articleGeneration.current) setArticleLoading(false);
    }
  }
  async function openSource(kind: "news" | "post", id: number, comment?: number, expandReply = true) {
    const token = ++sourceGeneration.current;
    try {
      await flush.current();
      if (comment && expandReply) {
        await replyFlush.current();
        setReplyTarget({ kind, id, comment });
        return;
      }
      const roots = [articleScroll.current, document.querySelector('.profile-dialog[data-active="true"]')].filter((root): root is HTMLElement => !!root);
      const elements = roots.flatMap((root) => [root, ...Array.from(root.querySelectorAll(".account-page, .account-content, .profile-stream, .message-list, .circle-reading, .fui-DialogContent"))]).filter((element) => element.scrollTop > 0);
      // Each profile-to-source visit retains its own dialog, list and reading position.
      readingOrigins.current.push({ article, selected, scrolls: elements.map((element) => [new WeakRef(element), element.scrollTop]), flush: flush.current, source: sourceReading, comment: targetComment });
      setSourceDepth((depth) => depth + 1);
      setSourceReading({ kind, id, comment, label: userTarget ? "个人主页" : view === "messages" ? "消息" : "我的" });
      setFocused(false);
      if (kind === "news") {
        // Source links always open the reader, including a second visit to the same article.
        await openArticle(id, true);
        if (token === sourceGeneration.current) setTargetComment(comment);
      }
    } catch (e) { setError(errorText(e)); }
  }
  async function returnToSource() {
    try {
      await flush.current();
      sourceGeneration.current += 1;
      articleGeneration.current += 1;
      const origin = readingOrigins.current.pop();
      setUserTargets((current) => current.slice(0, sourceDepth));
      setSourceDepth((depth) => Math.max(0, depth - 1));
      setSourceReading(origin?.source || null);
      setTargetComment(origin?.comment);
      setArticle(origin?.article || null);
      setSelected(origin?.selected || null);
      selectedRef.current = origin?.selected || null;
      setArticleLoading(false);
      setFocused(false);
      setError("");
      requestAnimationFrame(() => {
        if (!origin?.article) flush.current = origin?.flush || (async () => {});
        origin?.scrolls.forEach(([reference, top]) => { const element = reference.deref(); if (element) element.scrollTop = top; });
      });
    } catch (e) { setError(errorText(e)); }
  }
  const canLoadMore = view === "news" && channel !== "rankm" && more && !query && items.length > 0 && items.length < 500;

  useEffect(() => {
    if (!ready || view !== "news" || channel !== "news") return;
    let live = true;
    void backend.newsSlides().then((value) => { if (live) { setSlides(value.data); setSlidesError(""); } }).catch((error) => { if (live) setSlidesError(errorText(error)); });
    return () => { live = false; };
  }, [ready, view, channel]);

  async function loadFeed(append = false, refresh = false) {
    if (!append && refresh && view === "news" && channel === "news") void backend.newsSlides(true).then((value) => { setSlides(value.data); setSlidesError(""); }).catch((error) => setSlidesError(errorText(error)));
    if (append && feedPending.current) return;
    const token = ++feedGeneration.current;
    feedPending.current = true;
    setLoading(true);
    setError("");
    try {
      let values: NewsItem[];
      let offline = false;
      let hasMore = false;
      if (view === "history") {
        values = await backend.items(view);
      } else if (view === "deals") {
        const response = await backend.deals(refresh);
        values = response.data;
        offline = response.stale;
      } else {
        const cursor = append ? cursorFor(items) : null;
        const response = await backend.news(channel, cursor, refresh);
        values = response.data;
        offline = response.stale;
        const existingIds = new Set(append ? items.map((item) => item.id) : []);
        hasMore = values.some((item) => !existingIds.has(item.id));
      }
      if (token !== feedGeneration.current) return;
      setMore(hasMore);
      setItems((current) => (append ? mergeNews(current, values) : values));
      setStatus(
        offline
          ? "离线资讯 · 已显示上次缓存"
          : `已更新 · ${values.length} 条资讯`,
      );
      if (
        !append &&
        !selectedRef.current &&
        !readerCleared.current &&
        settingsRef.current.autoOpenArticle &&
        values.length &&
        window.innerWidth >= 900
      )
        void openArticle((values.find((item) => !item.pinned && !item.advertisement) || values[0]).id);
    } catch (e) {
      if (token === feedGeneration.current) setError(errorText(e));
    } finally {
      if (token === feedGeneration.current) {
        feedPending.current = false;
        setLoading(false);
      }
    }
  }
  useEffect(() => {
    if (!ready) return;
    if (["news", "history", "deals"].includes(view)) {
      const saved = view === "news" && savedNewsFeed.current?.channel === channel ? savedNewsFeed.current : null;
      if (saved) {
        feedRestore.current = saved.top;
        setItems([...saved.items]); setQuery(saved.query); setMore(saved.more); setLoading(false);
      } else {
        setItems([]);
        setQuery("");
        void loadFeed();
      }
    } else {
      feedGeneration.current += 1;
      feedPending.current = false;
      setLoading(false);
    }
    return () => {
      feedGeneration.current += 1;
    };
  }, [ready, view, channel]);
  async function navigate(next: View) {
    if (next === "settings") setSettingsStartPage(undefined);
    try {
      await flush.current();
      if (view === "news" && next !== "news" && items.length) {
        savedNewsFeed.current = { channel, items, query, more, top: feedScroll.current?.scrollTop || 0 };
      }
      setSourceReading(null);
      setTargetComment(undefined);
      readingOrigins.current = [];
      sourceGeneration.current += 1;
      setUserTargets([null]);
      setSourceDepth(0);
      if (next === "news" && view === "news") {
        readerCleared.current = true;
        articleGeneration.current += 1;
        setSelected(null);
        selectedRef.current = null;
        setArticle(null);
        setArticleLoading(false);
      }
      setView(next);
      setFocused(false);
      setError("");
      if (
        window.innerWidth <= 600 &&
        ["news", "history", "deals"].includes(next)
      ) {
        setSelected(null);
        selectedRef.current = null;
      }
      if (!["news", "history", "deals"].includes(next))
        setQuery("");
      if (!["news", "history", "deals"].includes(next)) {
        articleGeneration.current += 1;
        setSelected(null);
        selectedRef.current = null;
        setArticle(null);
        setArticleLoading(false);
      }
    } catch (e) {
      setError(errorText(e));
    }
  }
  function changeTheme(value: Settings["theme"], event?: ReactMouseEvent<HTMLButtonElement>) {
    const targetDark = value === "dark" || (value === "system" && systemDark);
    const origin = themeOrigin(event);
    void transitionTheme(() => flushSync(() => patchSettings({ theme: value })), origin, targetDark !== dark).catch((error) => setError(errorText(error)));
  }
  function patchSettings(patch: Partial<Settings>) {
    const generation = ++settingsGeneration.current;
    const candidate = { ...settingsRef.current, ...patch };
    settingsRef.current = candidate;
    setSettings(candidate);
    setSettingsStatus("正在保存…");
    const task = settingsQueue.current
      .catch(() => {})
      .then(async () => {
        const saved = await backend.settings(candidate);
        settingsRef.current = saved;
        setSettings(saved);
        if (generation === settingsGeneration.current)
          setSettingsStatus("设置已保存");
      });
    settingsQueue.current = task;
    void task.catch((e) => {
      setSettingsStatus("保存失败");
      setError(errorText(e));
    });
  }
  async function acknowledgeBackground(keep: boolean) {
    setSavingBackgroundNotice(true);
    try {
      patchSettings({ backgroundNoticeSeen: true, backgroundNotifications: keep });
      await settingsQueue.current;
    } catch { /* The settings queue already reports the save failure. */ }
    finally { setSavingBackgroundNotice(false); }
  }
  async function resetSettings() {
    const task = settingsQueue.current
      .catch(() => {})
      .then(async () => {
        const value = await backend.resetSettings();
        settingsRef.current = value;
        setSettings(value);
        setSettingsStatus("已恢复默认设置，原配置已备份");
      });
    settingsQueue.current = task;
    await task;
  }
  async function toggleOfficialFavorite() {
    if (!article) return;
    const id = article.data.item.id;
    const enabled = !officialFavoriteIds.has(id);
    if (!profile.id) {
      openLogin();
      return;
    }
    try {
      setCloudSaving(true);
      await backend.accountAction(enabled ? "favorite-add" : "favorite-remove", id);
      setOfficialFavoriteIds((current) => {
        const next = new Set(current);
        if (enabled) next.add(id); else next.delete(id);
        return next;
      });
      setStatus(enabled ? "已加入收藏" : "已取消收藏");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setCloudSaving(false);
    }
  }
  async function search() {
    const keyword = query.trim();
    if (!keyword) return;
    const id = articleId(keyword);
    if (id) {
      await openArticle(id);
      return;
    }
    const token = ++feedGeneration.current;
    feedPending.current = true;
    setLoading(true);
    try {
      const values = await backend.search(keyword);
      if (token !== feedGeneration.current) return;
      setItems(values);
      setMore(false);
      setStatus(`搜索“${keyword}” · ${values.length} 条结果`);
    } catch (e) {
      if (token === feedGeneration.current) setError(errorText(e));
    } finally {
      if (token === feedGeneration.current) {
        feedPending.current = false;
        setLoading(false);
      }
    }
  }
  async function syncLogin() {
    if (syncInFlight.current) return;
    syncInFlight.current = true;
    setSyncing(true);
    setLoginError("");
    try {
      await flush.current();
      const id =
        article?.data.item.id ||
        items[0]?.id ||
        (await backend.news("news", null)).data[0]?.id;
      if (!id) throw new Error("暂时无法读取资讯，请恢复网络后同步登录");
      const value = await backend.sync(remember, id);
      setProfile(value);
      setLogin(false);
      setLoginOpened(false);
      setCommentsKey((v) => v + 1);
      setSettings((current) => ({ ...current, rememberLogin: remember }));
      setStatus("已登录 " + value.nick);
    } catch (e) {
      setLoginError(errorText(e));
    } finally {
      setSyncing(false);
      syncInFlight.current = false;
    }
  }
  async function logout() {
    await flush.current();
    await backend.logout();
    setProfile({ id: 0, nick: "" });
    setCommentsKey((v) => v + 1);
    setStatus("已退出登录");
  }
  const filtered = useMemo(() => {
    if (!query.trim()) return items;
    const keyword = query.toLocaleLowerCase();
    return items.filter((item) =>
      item.title.toLocaleLowerCase().includes(keyword),
    );
  }, [items, query]);
  const officialView = ["messages", "profile"].includes(
    view,
  );
  const selectedFavorite = article && officialFavoriteIds.has(article.data.item.id);
  const articleForComments = useMemo(() => {
    if (!article) return null;
    const feedCount = items.find((item) => item.id === article.data.item.id)?.comments || 0;
    return { ...article.data, item: { ...article.data.item, comments: liveCommentCount.id === article.data.item.id ? liveCommentCount.count : Math.max(article.data.item.comments, feedCount) } };
  }, [article, items, liveCommentCount]);
  const theme = useMemo(
    () => ({
      ...(dark ? webDarkTheme : webLightTheme),
      fontFamilyBase: settings.uiFont === "system" ? webLightTheme.fontFamilyBase : `"${settings.uiFont}", sans-serif`,
      colorBrandBackground: dark ? "#d6535b" : "#bd2530",
      colorBrandBackgroundHover: dark ? "#df6971" : "#a71f29",
      colorBrandBackgroundPressed: "#8e1923",
      colorBrandForeground1: dark ? "#ff949b" : "#b3222d",
      colorBrandForegroundLink: dark ? "#ff949b" : "#b3222d",
      colorBrandStroke1: dark ? "#ff949b" : "#bd2530",
      colorNeutralForeground2BrandHover: dark ? "#ff7890" : "#f42548",
      colorNeutralForeground2BrandPressed: dark ? "#ff7890" : "#f42548",
      colorNeutralForeground2BrandSelected: dark ? "#ff7890" : "#f42548",
    }),
    [dark, settings.uiFont],
  );

  return (
    <FluentProvider
      theme={theme}
      className={`theme-root ${dark ? "theme-dark" : ""}`}
    >
      <div
      className={`app ${dark ? "dark" : "light"} ${settings.compact ? "compact" : ""} ${selected ? "has-article" : ""} ${focused ? "focus-reading" : ""} ${settings.articleImages ? "" : "hide-article-images"} ${settings.showCommentComposer ? "" : "hide-composer"} ${settings.pinnedCard ? "pinned-cards" : ""} ${settings.circleGrid ? "" : "circle-large-images"}`}
        style={
        { "--reader-font": `${settings.fontSize}px`, "--reader-line-height": settings.lineHeight,
          "--feed-width": `${listWidth}px`,
          "--ui-font": settings.uiFont === "system" ? '"Segoe UI Variable", "Segoe UI", "Microsoft YaHei UI", system-ui, sans-serif' : `"${settings.uiFont}", sans-serif`,
          "--body-font": settings.bodyFont === "system" ? "inherit" : `"${settings.bodyFont}", serif`,
        } as React.CSSProperties
      }
    >
      <header className="topbar">
        <div className="brand">
          <img src={appLogo} alt="" />
          <div>
            <strong>ITFamily</strong>
            <span>非官方 · v{version}</span>
          </div>
        </div>
        <form
          className="global-search"
          onSubmit={(event) => {
            event.preventDefault();
            void search();
          }}
        >
          <Input
            ref={searchInput}
            contentBefore={<SearchRegular />}
            contentAfter={<kbd>Ctrl K</kbd>}
            value={query}
            onChange={(_, data) => setQuery(data.value)}
            placeholder="搜索资讯，或粘贴文章链接"
            aria-label="搜索资讯"
          />
          <Button type="submit" appearance="subtle">
            搜索
          </Button>
        </form>
        <div className="top-actions">
          <Tooltip
            content={dark ? "切换浅色" : "切换深色"}
            relationship="label"
          >
            <Button
              appearance="subtle"
              icon={dark ? <WeatherSunnyRegular /> : <WeatherMoonRegular />}
              onClick={(event) => changeTheme(dark ? "light" : "dark", event)}
            />
          </Tooltip>
          <Button
            className="account-button"
            appearance="subtle"
            icon={<PersonRegular />}
            onClick={() =>
              profile.id ? void navigate("profile") : openLogin()
            }
          >
            {profile.nick || "登录"}
          </Button>
        </div>
      </header>
      {error && (
        <MessageBar intent="error" className="error-bar">
          <MessageBarBody>
            <MessageBarTitle>操作未完成</MessageBarTitle>
            {error}
          </MessageBarBody>
          <Button
            appearance="subtle"
            icon={<DismissRegular />}
            aria-label="关闭错误提示"
            onClick={() => setError("")}
          />
        </MessageBar>
      )}
      <div className="workspace">
        <aside className="sidebar">
          <nav aria-label="主导航">
            {(
              [
                { id: "news", icon: <NewsRegular /> },
                { id: "deals", icon: <ShoppingBagRegular /> },
                { id: "circle", icon: <ChatMultipleRegular /> },
                { id: "messages", icon: <AlertRegular /> },
              ] as const
            ).map((item) => (
              <Button
                key={item.id}
                appearance="subtle"
                className={view === item.id ? "nav-active" : ""}
                icon={item.icon}
                onClick={() => { if (item.id === "circle") setCircleTarget(0); void navigate(item.id); }}
              >
                {names[item.id]}{item.id === "messages" && unreadBadges.messages > 0 && <i className="nav-unread-dot" aria-hidden="true" title={`${unreadBadges.messages} 条未读消息`} />}
              </Button>
            ))}
            <span className="nav-label">我的内容</span>
            <Button
              appearance="subtle"
              className={view === "history" ? "nav-active" : ""}
              icon={<HistoryRegular />}
              onClick={() => void navigate("history")}
            >
              浏览记录
            </Button>
          </nav>
          <div className="sidebar-bottom">
            <Button
              appearance="subtle"
              aria-label="我的"
              className={
                view === "profile"
                  ? "profile-nav-active"
                  : ["history", "settings"].includes(view) ? "profile-nav-mobile-active" : ""
              }
              onClick={() => void navigate("profile")}
            >
              <span className="mobile-my-icon">
                <PersonRegular />
              </span>
              <Avatar name={profile.nick || "家友"} image={profile.id ? { src: avatarUrl(profile.id) } : undefined} size={28} />
              <span>我的</span>
            </Button>
            <Button
              appearance="subtle"
              className={view === "settings" ? "nav-active" : ""}
              icon={<SettingsRegular />}
              onClick={() => void navigate("settings")}
            >
              设置
            </Button>
          </div>
        </aside>
        {!officialView && view !== "settings" && view !== "circle" && (
          <section className="feed-pane" aria-label={names[view]}>
            <div className="feed-heading">
              <h1>{view === "news" ? "今日资讯" : names[view]}</h1>
              <Tooltip content="刷新列表" relationship="label">
                <Button
                  appearance="subtle"
                  icon={<ArrowSyncRegular />}
                  onClick={() => void loadFeed(false, true)}
                  disabled={loading}
                />
              </Tooltip>
            </div>
            {view === "news" && (
              <div className="channel-navigation"><div
                className="channel-tabs"
                role="tablist"
                aria-label="资讯频道"
              >
                {channelIds.map((id) => channels.find((c) => c.id === id)).filter((c) => c !== undefined).map((c) => (
                  <button
                    key={c.id}
                    role="tab"
                    aria-selected={channel === c.id}
                    onClick={() => setChannel(c.id)}
                  >
                    {c.name}
                  </button>
                ))}
              </div><Button appearance="subtle" icon={<NavigationRegular />} aria-label="编辑栏目" onClick={() => setChannelEditor(true)} /></div>
            )}
            <div className="feed-caption">
              <CheckmarkRegular />
              {view === "history"
                  ? "继续上次的阅读"
                  : view === "deals"
                    ? "IT之家首页公开推荐的好物与优惠"
                    : "与你一起，发现科技新鲜事"}
            </div>
            <div className="feed-scroll" ref={feedScroll} onScroll={({ currentTarget }) => {
              if (!canLoadMore || loading || error) return;
              const { scrollHeight, clientHeight, scrollTop } = currentTarget;
              if (scrollHeight - clientHeight - scrollTop <= 2) void loadFeed(true);
            }}>
              {view === "news" && channel === "news" && !query && <>
                <NewsCarousel slides={slides} onOpen={(id) => void openArticle(id)} onError={setError} />
                {slidesError && <p className="muted carousel-error" role="status">滚动新闻加载失败，刷新可重试。</p>}
              </>}
              {loading && !items.length ? (
                <div className="loading-center">
                  <div className="official-loading" role="status"><span className="official-loading-icon" aria-hidden="true" /><span>正在获取资讯</span></div>
                </div>
              ) : (
                <>
                  {filtered
                    .map((item) => (
                  <button
                    key={item.id}
                    data-news-id={item.id}
                    className={`news-row ${item.id === selected ? "selected" : ""} ${item.pinned ? "pinned" : ""}`}
                    onClick={() => void openArticle(item.id)}
                    aria-pressed={item.id === selected}
                  >
                    {settings.showImages && item.image && (
                      <CachedImage
                        src={item.image}
                        alt=""
                        className="news-thumb"
                      />
                    )}
                    <span className="news-row-title">{item.title}</span>
                    <span className="news-row-meta">
                      {item.pinned && <span className="news-badge pinned">置顶</span>}
                      {item.advertisement && <span className="news-badge advertisement">广告</span>}
                      {item.video && <span className="news-badge video">视频</span>}
                      <span>{displayDate(item.date)}</span>
                      <span className="push-right">
                        {item.comments > 0 ? `${item.comments} 评` : ""}
                      </span>
                    </span>
                  </button>
                    ))}
                </>
              )}
              {!loading && !filtered.length && (
                <div className="empty-state small">
                  <SearchRegular />
                  <p>
                    {query
                      ? "当前列表没有匹配项，可按回车全站搜索。"
                      : view === "history"
                          ? "读过的文章会出现在这里。"
                          : "暂时没有可显示的资讯。"}
                  </p>
                  <Button onClick={() => void loadFeed(false, true)}>
                    重新加载
                  </Button>
                </div>
              )}
              {canLoadMore && (
                  <Button
                    className="load-more"
                    appearance="subtle"
                    onClick={() => void loadFeed(true)}
                    disabled={loading}
                  >
                    {loading ? "正在加载…" : "加载更多"}
                  </Button>
                )}
            </div>
          </section>
        )}
          <button
            className="splitter"
            type="button"
            aria-label="拖动调整资讯列表宽度"
            onPointerDown={(event) => {
              draggingSplit.current = true;
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              if (!draggingSplit.current) return;
              setListWidth(Math.max(280, Math.min(560, window.innerWidth - 480, event.clientX - (document.querySelector(".sidebar")?.getBoundingClientRect().width || 80))));
            }}
            onPointerUp={() => { draggingSplit.current = false; }}
            onPointerCancel={() => { draggingSplit.current = false; }}
          />
        <main className={`detail-pane${sourceReading ? " source-reading" : ""}`} ref={articleScroll} onScroll={({ currentTarget }) => {
          if (article && !articleLoading && !restoringArticle.current && (sourceReading?.kind === "news" || ["news", "history", "deals"].includes(view))) {
            const bounds = currentTarget.getBoundingClientRect();
            const anchor = document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + 24)?.closest<HTMLElement>("[data-comment-id]");
            positions.current.set(`${profile.id}:${article.data.item.id}`, {
              top: currentTarget.scrollTop,
              comment: anchor?.dataset.commentId,
              offset: anchor ? anchor.getBoundingClientRect().top - bounds.top : undefined,
            });
          }
        }}>

          <div className="source-page" hidden={!!sourceReading}>

          {view === "circle" ? <CircleView key={profile.id} onImage={showImage} initialId={circleTarget} blockedIds={blockedIds} profile={profile} readOnly={settings.readOnly} onLogin={openLogin} registerFlush={registerFlush} /> : view === "profile" ? (
            <AccountCenter profile={profile} tab={accountTab} onTab={setAccountTab} onLogin={openLogin}
              onLogout={() => setConfirm({ title: "退出当前账号？已保存的草稿会按账号保留。", action: logout })}
              onSettings={() => void navigate("settings")}
              readOnly={settings.readOnly}
              onConfirm={(title, action) => setConfirm({ title, action })}
              onBlacklistChanged={() => setBlacklistKey((value) => value + 1)}
              onFavoritesChanged={() => setFavoritesRefresh((value) => value + 1)}
              unreadBadges={unreadBadges}
              onRead={markViewed}
              onArticle={(id, comment) => void openSource("news", id, comment)}
              onPost={(id, comment) => void openSource("post", id, comment)} />
          ) : view === "settings" ? (
            <SettingsView
              settings={settings}
              channel={buildChannel}
              version={version}
              onChange={patchSettings}
              onReset={resetSettings}
              onThemeChange={changeTheme}
              onError={showError}
              onConfirm={(title, action) => setConfirm({ title, action })}
              profile={profile}
              onLogin={openLogin}
              onBlacklist={() => { setAccountTab("blacklist"); void navigate("profile"); }}
              notificationStatus={notificationStatus}
              initialCategory={settingsStartPage}
            />
          ) : officialView ? (
            <MessageCenter key={profile.id} profile={profile} onLogin={openLogin} onImage={showImage} initialTab={messageTab} onRead={markViewed} readOnly={settings.readOnly}
              onArticle={(id, comment) => void openSource("news", id, comment)}
              onPost={(id, comment) => void openSource("post", id, comment)} />
          ) : null}
          </div>
          {sourceReading?.kind === "news" && (!article || articleLoading) && <Button className="source-back" appearance="subtle" icon={<ArrowLeftRegular />} onClick={() => void returnToSource()}>返回{sourceReading.label}</Button>}
          {sourceReading?.kind === "post" ? <>
            <Button className="source-back" appearance="subtle" icon={<ArrowLeftRegular />} onClick={() => void returnToSource()}>返回{sourceReading.label}</Button>
            <CircleView key={`${sourceReading.id}:${sourceReading.comment || 0}`} onImage={showImage} initialId={sourceReading.id} initialComment={sourceReading.comment} blockedIds={blockedIds} profile={profile} readOnly={settings.readOnly} onLogin={openLogin} registerFlush={registerFlush} />
          </> : (sourceReading || !["circle", "profile", "settings", "messages"].includes(view)) && (articleLoading ? (
            <div className="loading-center">
              <div className="official-loading" role="status"><span className="official-loading-icon" aria-hidden="true" /><span>正在打开文章</span></div>
            </div>
          ) : article ? (
            <>
              <div className="article-return"><Button className="back-to-list" appearance="subtle" icon={<ArrowLeftRegular />}
                onClick={() => sourceReading ? void returnToSource() : void flush.current().then(() => { setSelected(null); selectedRef.current = null; setArticle(null); setFocused(false); }).catch((e) => setError(errorText(e)))}>{sourceReading ? `返回${sourceReading.label}` : "返回列表"}</Button></div>
              <article className="reader">
                <div className="article-kicker">
                  {article.data.source || "IT之家"} · 科技资讯
                </div>
                <h1>{article.data.item.title}</h1>
                <div className="article-meta">
                  {displayDate(article.data.item.date, true)}
                  <span>作者：{article.data.author || "IT之家"}</span>
                </div>
                {article.stale && (
                  <div className="offline-note">
                    正在阅读缓存内容，连接恢复后可刷新核对最新版本。
                  </div>
                )}
                <ArticleBody
                  html={article.data.html}
                  showImages={settings.articleImages}
                  onArticle={(id) => void openArticle(id)}
                  onImage={showImage}
                  onError={showError}
                />
                <div className="reading-end"><span></span>读到这里，也来聊聊你的看法<span></span></div>
                <Comments key={article.data.item.id} article={articleForComments!} profile={profile}
                  refreshKey={commentsKey} onLogin={openLogin} onError={showError} onImage={showImage}
                  registerFlush={registerFlush} readOnly={settings.readOnly} blockedIds={blockedIds} showComposer={settings.showCommentComposer}
                  targetId={targetComment} composeRequest={commentComposeRequest.id === article.data.item.id ? commentComposeRequest.sequence : 0} onInCommentsChange={setInComments} onCountChange={updateCommentCount} onReadingReady={setReadingReady} />
              </article>
              <div className="article-toolbar">
                <Tooltip content={focused ? "恢复列表" : "专注阅读"} relationship="label">
                  <Button appearance="subtle" icon={focused ? <PanelLeftExpandRegular /> : <PanelLeftContractRegular />}
                    aria-pressed={focused} onClick={() => setFocused(!focused)} />
                </Tooltip>
                <span className="toolbar-spacer" />
                <Tooltip content={selectedFavorite ? "取消收藏" : "收藏"} relationship="label">
                  <Button appearance="subtle" icon={selectedFavorite ? <StarFilled /> : <StarRegular />}
                    disabled={settings.readOnly || cloudSaving || (!!profile.id && !favoritesReady)} aria-pressed={!!selectedFavorite}
                    onClick={() => void toggleOfficialFavorite()} />
                </Tooltip>
                <Tooltip content="在官方页面查看" relationship="label">
                  <Button appearance="subtle" icon={<ArrowUpRightRegular />} onClick={() => void backend.official("article", article.data.item.id).catch((e) => setError(errorText(e)))} />
                </Tooltip>
                <Tooltip content="Windows 分享" relationship="label"><Button appearance="subtle" icon={<ShareRegular />} onClick={() => void backend.share(article.data.item.id, article.data.item.title).catch((e) => setError(errorText(e)))} /></Tooltip>
                <span className="toolbar-spacer" />
                <Tooltip content={inComments ? "写评论" : "查看评论"} relationship="label">
                  <Button className="toolbar-comment" appearance="subtle" icon={<CommentRegular />} aria-label={inComments ? "写评论" : "查看评论"}
                    onClick={() => inComments ? setCommentComposeRequest((value) => ({ id: article.data.item.id, sequence: value.sequence + 1 })) : document.querySelector(".comments")?.scrollIntoView({ behavior: "smooth", block: "start" })}>
                    <span className="comment-count">{articleForComments?.item.comments || 0}</span>
                  </Button>
                </Tooltip>
              </div>
            </>
          ) : (
            <section className="welcome">
              <img src={appLogo} alt="" />
              <h1>爱科技，爱这里。</h1>
              <p>挑一篇感兴趣的资讯，开始今天的阅读。</p>
              <span>ITFamily · IT之家第三方客户端 · 非官方</span>
            </section>
          ))}
        </main>
      </div>
      <footer className="statusbar">
        <span role="status">
          {view === "settings" && settingsStatus ? settingsStatus : status}
        </span>
        <span>
          {buildChannel === "preview"
            ? "浏览器预览 · 登录请使用桌面客户端"
            : "第三方 · 非官方"}
          　v{version}
        </span>
      </footer>
      <Dialog open={native && ready && settings.notificationsEnabled && settings.backgroundNotifications && !settings.backgroundNoticeSeen}
        onOpenChange={(_, data) => { if (!data.open && !savingBackgroundNotice) void acknowledgeBackground(true); }}>
        <DialogSurface className="background-notice-dialog"><DialogBody>
          <DialogTitle><span className="background-notice-symbol"><AlertRegular /></span>关掉窗口，也能收到消息</DialogTitle>
          <DialogContent>
            <p className="background-notice-lead">后台通知已默认开启，阅读窗口不必一直开着。</p>
            <div className="background-notice-details">
              <div><CheckmarkRegular /><p><strong>网页关闭，轻量后台继续</strong><span>关闭窗口后释放网页资源，仅保留占用少量内存的后台进程，检查新闻、回复和消息。</span></p></div>
              <div><AlertRegular /><p><strong>官方选定的新闻，账号里的新消息</strong><span>约每两分钟检查；账号消息需要登录，首次开启不补发历史通知。</span></p></div>
              <div><DismissRegular /><p><strong>随时可以完全退出</strong><span>在托盘或菜单栏选择“退出客户端”即可停止通知，也可在设置中关闭后台运行。</span></p></div>
            </div>
            <p className="background-notice-note">不随系统自动启动。系统权限与专注模式会影响通知展示，实际内存占用随运行状态变化。</p>
          </DialogContent>
          <DialogActions><Button disabled={savingBackgroundNotice} onClick={() => void acknowledgeBackground(false)}>关闭窗口时退出</Button><Button appearance="primary" disabled={savingBackgroundNotice} onClick={() => void acknowledgeBackground(true)}>知道了，保持开启</Button></DialogActions>
        </DialogBody></DialogSurface>
      </Dialog>
        {channelEditor && <ChannelEditor selected={channelIds} onClose={() => setChannelEditor(false)} onSave={(ids) => { patchSettings({ newsChannels: ids }); if (!ids.includes(channel)) setChannel("news"); setChannelEditor(false); }} onSelect={setChannel} />}
        <Dialog
        open={login}
        onOpenChange={(_, data) => {
          if (!syncing) setLogin(data.open);
        }}
      >
        <DialogSurface>
          <DialogBody>
            <DialogTitle>
              登录 IT之家账号
              {profile.id > 0 && remember && (
                <span className="login-cached-badge">已缓存授权</span>
              )}
            </DialogTitle>
            <DialogContent>
              <p className="dialog-intro">
                选择扫码方式，直接在应用内的官方授权窗口完成登录。成功后自动同步，也可使用原有账号登录。
              </p>
              <div className="login-methods">
                {[["login-wechat", "微信扫码"], ["login-app", "IT之家客户端扫码"]].map(([kind, label]) =>
                  <Button key={kind} size="large" onClick={() => void backend.official(kind).then(() => setLoginOpened(true)).catch((e) => setLoginError(errorText(e)))}>{label}</Button>)}
              </div>
              <Checkbox
                checked={remember}
                onChange={(_, data) => setRemember(!!data.checked)}
                label="在这台电脑上保持登录"
              />
              <p className="muted tiny">
                勾选后，会话 Cookie 使用当前 Windows 用户的 DPAPI 加密保存到本机；不会保存密码。
              </p>
              {loginError && (
                <div className="inline-error" role="alert">
                  {loginError}
                </div>
              )}
              {loginOpened && <p>正在等待官方授权；若未自动完成，可点击“同步登录”重试。</p>}
            </DialogContent>
            <DialogActions>
              <Button onClick={() => setLogin(false)} disabled={syncing}>
                取消
              </Button>
              <Button
                icon={<ArrowUpRightRegular />}
                onClick={() =>
                  void backend
                    .official("login")
                    .then(() => setLoginOpened(true))
                    .catch((e) => setLoginError(errorText(e)))
                }
              >
                账号 / 短信登录
              </Button>
              <Button
                appearance="primary"
                disabled={!loginOpened || syncing}
                onClick={() => void syncLogin()}
              >
                {syncing ? "正在核验…" : "同步登录"}
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
      <Dialog
        open={!!confirm}
        onOpenChange={(_, data) => {
          if (!data.open) setConfirm(null);
        }}
      >
        <DialogSurface>
          <DialogBody>
            <DialogTitle>确认操作</DialogTitle>
            <DialogContent>{confirm?.title}</DialogContent>
            <DialogActions>
              <Button onClick={() => setConfirm(null)}>取消</Button>
              <Button
                appearance="primary"
                onClick={() => {
                  const action = confirm?.action;
                  setConfirm(null);
                  if (action)
                    void action().catch((e) => setError(errorText(e)));
                }}
              >
                确认
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
      {userTargets.map((target, depth) => target && <Dialog key={depth} open modalType={depth === sourceDepth && !replyTarget ? "modal" : "non-modal"} onOpenChange={(_, data) => { if (!data.open && depth === sourceDepth) setUserTarget(null); }}>
        <DialogSurface className="profile-dialog" data-active={depth === sourceDepth} style={depth !== sourceDepth ? { display: "none" } : undefined}><DialogBody>
          <DialogTitle action={<Button appearance="subtle" icon={<DismissRegular />} aria-label="关闭个人主页" onClick={() => setUserTarget(null)} />}>个人主页</DialogTitle>
          <DialogContent>{blockedIds.has(target.id) ? <p role="status">{target.name}已在你的黑名单中，可在“我的 → 黑名单”中管理。</p> : <UserProfile key={target.id} id={target.id} name={target.name} own={target.id === profile.id}
            onArticle={(id, comment) => void openSource("news", id, comment)}
            onPost={(id, comment) => void openSource("post", id, comment)} />}</DialogContent>
        </DialogBody></DialogSurface>
      </Dialog>)}
      {replyTarget && <Dialog open onOpenChange={(_, data) => { if (!data.open) void closeReply(); }}>
        <ReplyDetails key={`${replyTarget.kind}:${replyTarget.id}:${replyTarget.comment}`} target={replyTarget} profile={profile} blockedIds={blockedIds} readOnly={settings.readOnly}
          onImage={showImage} onLogin={openLogin} onError={showError} registerFlush={registerReplyFlush} onClose={() => void closeReply()}
          onOriginal={() => { void replyFlush.current().then(() => { setReplyTarget(null); void openSource(replyTarget.kind, replyTarget.id); }).catch((error) => setError(errorText(error))); }} />
      </Dialog>}
      {image && <Dialog
        open
        onOpenChange={(_, data) => {
          if (!data.open) closeImage();
        }}
      >
        <ImageViewer source={image.source} src={image.display} loading={imageLoading} error={imageError}
          index={image.sources.indexOf(image.source)} count={image.sources.length}
          onNavigate={(index) => showImage(image.sources[index], undefined, image.sources)}
          onLoad={() => setImageError(false)} onError={() => setImageError(true)} onClose={closeImage}
          onSave={() => {
            void backend.saveImage(image.source).then((saved) => {
              if (saved) setStatus("图片已保存");
            }).catch((e) => setError(errorText(e)));
          }} />
      </Dialog>}
      </div>
    </FluentProvider>
  );
}
