import { useEffect, useRef, useState } from "react";
import { Button, Spinner } from "@fluentui/react-components";
import { AlertRegular, ArrowLeftRegular, ArrowSyncRegular, CommentRegular, DocumentRegular, EditRegular } from "@fluentui/react-icons";
import { backend } from "../bridge";
import { articleId, displayDate, errorText } from "../domain";
import type { CirclePost, CommentElement, Profile } from "../types";
import { newsReplyPage } from "../message-domain";
import type { NewsReplyItem } from "../message-domain";
import UserAvatar from "./UserAvatar";
import CachedImage from "./CachedImage";
import { CommentText, DeviceSource } from "./Comments";

interface Conversation {
  id: number; anotherUserId: number; summary: string; lastTime: string;
  notReadMessageCount: number; anotherUserBaseInfoModel?: { id: number; userNick: string; userAvatar?: string; link?: string };
}
interface Message {
  messageId?: number | string; id?: number | string; contentType: number; createTime: string;
  contentElements?: CommentElement[]; systemNotifyElements?: CommentElement[];
  image?: { url: string }; fromUserId: number; link?: string;
}
type Tab = "conversations" | "news-replies" | "circle-replies";
export default function MessageCenter({ profile, onLogin, onArticle, onPost, onImage, initialTab = "conversations", onRead, readOnly, unreadBadges }: {
  profile: Profile; onLogin: () => void; onArticle: (id: number, comment?: number) => void; onPost: (id: number, comment?: number) => void;
  onImage: (source: string, display?: string) => void;
  initialTab?: Tab; readOnly: boolean; onRead: (kind: "news-replies" | "circle-replies" | "conversation") => void;
  unreadBadges?: { comments: number; posts: number };
}) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [rows, setRows] = useState<(NewsReplyItem | CirclePost)[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [conversationError, setConversationError] = useState("");
  const [conversationBusy, setConversationBusy] = useState(false);
  const [selected, setSelected] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [unread, setUnread] = useState<number | null>(null);
  const [page, setPage] = useState(1);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loadedFor, setLoadedFor] = useState("");
  const [cursor, setCursor] = useState(0);
  const contextKey = selected ? `conversation:${selected.anotherUserId}` : tab;
  const generation = useRef(0);
  async function load(append = false) {
    if (!profile.id) return;
    const token = ++generation.current;
    setBusy(true); setError("");
    try {
      const next = append ? page + 1 : 1;
      if (selected) {
        const value = await backend.messages<Message[]>("conversation", selected.anotherUserId, next, 0, append ? messages.at(-1)?.createTime || "" : "");
        if (!Array.isArray(value)) throw new Error("会话响应格式已变化");
        if (token !== generation.current) return;
        const incoming = value.filter((item) => item.messageId !== undefined || item.id !== undefined);
        setMessages((old) => append ? [...new Map([...old, ...incoming].map((item) => [String(item.messageId ?? item.id), item])).values()] : incoming);
        setLoadedFor(`conversation:${selected.anotherUserId}`);
        setMore(incoming.length >= 20 && (!append || incoming.some((item) => !messages.some((old) => String(old.messageId ?? old.id) === String(item.messageId ?? item.id)))));
      } else if (tab !== "conversations") {
        const value = await backend.messages<unknown>(tab, 0, next, append && tab === "news-replies" ? cursor : 0);
        const incoming = Array.isArray(value) ? value : (value as { list?: unknown[] })?.list;
        if (!Array.isArray(incoming)) throw new Error("消息列表响应格式已变化");
        if (token !== generation.current) return;
        const news = tab === "news-replies" ? newsReplyPage(value, profile.id) : null;
        const items: (NewsReplyItem | CirclePost)[] = news ? news.items : incoming;
        const identity = (item: NewsReplyItem | CirclePost) => "key" in item ? item.key : item.id;
        setRows((old) => append ? [...new Map([...old, ...items].map((item) => [identity(item), item])).values()] : items);
        setLoadedFor(tab);
        setMore((news ? news.more && (!append || news.cursor !== cursor) : incoming.length >= 20) && (!append || items.some((item) => !rows.some((old) => identity(old) === identity(item)))));
        setCursor(news?.cursor || 0);
      }
      setPage(next);
      if (!append && !readOnly && (selected || tab !== "conversations")) {
        const kind = selected ? "conversation" : tab as "news-replies" | "circle-replies";
        void backend.messageRead(kind, selected?.anotherUserId || 0).then(async () => {
          if (token === generation.current) onRead(kind);
          if (selected) setConversations((old) => old.map((item) => item.anotherUserId === selected.anotherUserId ? { ...item, notReadMessageCount: 0 } : item));
          const value = await backend.messages<{ totalCount: number }>("unread");
          if (token === generation.current) setUnread(value.totalCount);
        }).catch((e) => { if (token === generation.current) setError(`内容已读取，${errorText(e)}`); });
      }
    } catch (e) { if (token === generation.current) setError(errorText(e)); }
    finally { if (token === generation.current) setBusy(false); }
  }
  const conversationGeneration = useRef(0);
  async function loadConversations() {
    if (!profile.id) return;
    const token = ++conversationGeneration.current;
    setConversationBusy(true); setConversationError("");
    try {
      const value = await backend.messages<Conversation[] | { list: Conversation[] }>("conversations");
      const incoming = Array.isArray(value) ? value : value?.list;
      if (!Array.isArray(incoming)) throw new Error("会话列表响应格式已变化");
      if (token === conversationGeneration.current) setConversations(incoming);
    } catch (e) { if (token === conversationGeneration.current) setConversationError(errorText(e)); }
    finally { if (token === conversationGeneration.current) setConversationBusy(false); }
  }
  useEffect(() => {
    setConversations([]); void loadConversations();
    return () => { conversationGeneration.current += 1; };
  }, [profile.id]);
  useEffect(() => {
    let live = true;
    if (profile.id) void backend.messages<{ totalCount: number }>("unread").then((value) => { if (live) setUnread(value.totalCount); }).catch(() => { if (live) setUnread(null); });
    return () => { live = false; };
  }, [profile.id]);
  useEffect(() => {
    setRows([]); setMessages([]); setMore(false); setError(""); setCursor(0);
    void load();
    return () => { generation.current += 1; };
  }, [profile.id, tab, selected?.anotherUserId]);
  useEffect(() => { setSelected(null); setTab(initialTab); }, [initialTab]);
  function refresh() {
    void load();
    void loadConversations();
    if (!profile.id) return;
    const token = generation.current;
    void backend.messages<{ totalCount: number }>("unread").then((value) => {
      if (token === generation.current) setUnread(value.totalCount);
    }).catch(() => {});
  }
  async function openLink(raw: string) {
    try {
      const id = articleId(raw);
      if (id) { onArticle(id); return; }
      const url = new URL(raw);
      const post = url.hostname === "quan.ithome.com" && url.pathname.match(/^\/(?:0\/)?(\d+)$/);
      if (post) { onPost(Number(post[1])); return; }
      await backend.external(raw);
    } catch (e) { setError(errorText(e)); }
  }
  return <section className={`message-page official-page ${selected ? "has-conversation" : ""}`} data-tab={tab} aria-label="消息中心">
    <header className="message-heading"><h1>消息</h1><span className="muted tiny">{unread === null ? "" : `会话未读 ${unread}`}</span>
      <Button appearance="subtle" icon={<ArrowSyncRegular />} aria-label="刷新消息" disabled={busy || conversationBusy} onClick={refresh} /></header>
    <div className="message-layout">
    <aside className="message-sidebar" aria-label="消息导航">
    <div className="message-tabs" role="tablist" aria-label="消息分类">{([["news-replies", "评论回复", <CommentRegular />, unreadBadges?.comments], ["circle-replies", "帖子回复", <DocumentRegular />, unreadBadges?.posts], ["conversations", "私信与通知", <AlertRegular />, unread]] as const).map(([id, name, icon, count]) =>
      <button key={id} role="tab" aria-label={name} aria-selected={tab === id} onClick={() => { setSelected(null); setTab(id); }}>{icon}<span>{name}</span>{!!count && <b className="message-tab-count" title={`${count} 条未读`}>{count > 99 ? "99+" : count}</b>}</button>)}</div>
    <Button className="message-contributions" appearance="subtle" icon={<EditRegular />} onClick={() => profile.id ? void backend.official("contributions").catch((e) => setConversationError(errorText(e))) : onLogin()}>投稿回复 · 官方页面</Button>
    {profile.id > 0 && <div className="message-conversations">
      <h2>私信与通知</h2>
      {conversationBusy && <Spinner size="tiny" label="正在读取会话" />}
      {conversationError && <p className="inline-error" role="alert">{conversationError}<Button size="small" onClick={() => void loadConversations()}>重试</Button></p>}
      {!conversationBusy && !conversationError && !conversations.length && <p className="muted tiny">暂无会话</p>}
      {conversations.map((item) => <article className={`message-conversation ${selected?.anotherUserId === item.anotherUserId ? "is-selected" : ""}`} key={item.id}>
        <UserAvatar id={item.anotherUserId > 0 ? item.anotherUserId : 0} name={item.anotherUserBaseInfoModel?.userNick || "系统通知"} src={item.anotherUserBaseInfoModel?.userAvatar} size={40} />
        <button className="message-summary" aria-pressed={selected?.anotherUserId === item.anotherUserId} onClick={() => {
          if (item.anotherUserId) { setTab("conversations"); setSelected(item); }
          else if (item.anotherUserBaseInfoModel?.link) void openLink(item.anotherUserBaseInfoModel.link);
        }}><strong>{item.anotherUserBaseInfoModel?.userNick || "系统通知"}</strong><span>{item.summary || "暂无消息摘要"}</span></button>
        <span className="message-date"><time>{displayDate(item.lastTime)}</time>{item.notReadMessageCount > 0 && <b>{item.notReadMessageCount}</b>}</span>
      </article>)}
    </div>}
    </aside>
    <div className="message-content">
    {!profile.id ? <div className="empty-state"><AlertRegular /><p>登录后查看消息和回复</p><Button appearance="primary" onClick={onLogin}>登录账号</Button></div> : <>
      <div className="message-detail-heading">{selected ? <><Button icon={<ArrowLeftRegular />} appearance="subtle" onClick={() => setSelected(null)}>返回消息列表</Button><strong>{selected.anotherUserBaseInfoModel?.userNick || "系统通知"}</strong></> : <h2>{tab === "news-replies" ? "评论回复" : tab === "circle-replies" ? "帖子回复" : "私信与通知"}</h2>}{tab !== "conversations" && <span className="message-kind-label">回复我的</span>}</div>
      {error && <p className="inline-error" role="alert">{error}<Button size="small" onClick={() => void load()}>重试</Button></p>}
      {busy && <Spinner size="tiny" label="正在读取消息" />}
      <div className="message-list">
        {selected ? (loadedFor === contextKey ? [...messages] : []).sort((a, b) => (a.createTime || "").localeCompare(b.createTime || "")).map((item) => <article className={`message-item ${item.fromUserId === profile.id ? "self" : ""}`} key={String(item.messageId ?? item.id)}>
          <time className="muted tiny">{displayDate(item.createTime)}</time><div className="message-copy">
          {(item.contentType === 2 ? item.systemNotifyElements : item.contentElements)?.map((element, index) => element.link ? <button className="message-link" key={index} onClick={() => void openLink(element.link!)}><CommentText value={element.content || "查看详情"} /></button> : <CommentText key={index} value={element.content || ""} />)}
          {item.contentType === 1 && item.image?.url && <CachedImage src={item.image.url} className="message-image" alt="消息图片" onClick={(display) => onImage(item.image!.url, display)} />}
          {![0, 1, 2].includes(item.contentType) && <span>请使用官方客户端查看此类消息。</span>}
          {item.link && <Button appearance="subtle" size="small" onClick={() => void openLink(item.link!)}>查看详情</Button>}</div>
        </article>) : (loadedFor === contextKey ? rows : []).map((row, rowIndex) => {
          const news = tab === "news-replies" ? row as NewsReplyItem : null;
          const circle = tab === "circle-replies" ? row as CirclePost : null;
          const user = news?.comment?.userInfo || circle?.user;
          const comment = news?.comment;
          return <article className="message-reply" data-reply-id={comment?.id || circle?.id} key={news ? news.key : `circle:${circle?.id ?? rowIndex}`}>
            <UserAvatar id={user?.id || 0} name={user?.userNick || "家友"} src={user?.userAvatar} size={40} />
            <div><div className="message-reply-heading"><strong>{user?.userNick || (news && !comment ? "回复不可见" : "家友")}</strong><span className="muted tiny">{comment?.floorStr || circle?.floorStr}</span></div><div className="comment-meta"><time>{displayDate(comment?.postTime || circle?.createTime || "")}</time>{(comment?.city || circle?.location) && <span>{comment?.city || circle?.location}</span>}{(comment?.deviceTailModel || circle?.deviceTailModel) && <DeviceSource value={(comment?.deviceTailModel || circle?.deviceTailModel)!} />}</div>
              <div className="comment-content">{(Array.isArray(news?.comment?.elements) ? news.comment.elements : Array.isArray(circle?.contents) ? circle.contents : []).map((element, index) => <CommentText key={index} value={element.content || ""} />)}</div>
              {news && !comment && <p className="muted">回复已删除或不可见，可打开原文核对。</p>}
              {news?.original && <blockquote className="message-original"><span className="muted tiny">回复的评论</span><div className="message-reply-heading"><strong>{news.original.userInfo?.userNick || "家友"}</strong><span className="muted tiny">{news.original.floorStr}</span></div><div className="comment-meta"><time>{displayDate(news.original.postTime)}</time>{news.original.deviceTailModel && <DeviceSource value={news.original.deviceTailModel} />}</div><div className="comment-content">{news.original.elements?.map((element, index) => <CommentText key={index} value={element.content || ""} />)}</div></blockquote>}
              {comment?.id || circle?.id ? <Button className="message-expand" appearance="subtle" size="small" onClick={() => news ? onArticle(news.news!.id, comment!.id) : onPost(circle!.contentId!, circle!.id)} disabled={news ? !news.news?.id : !circle?.contentId}>展开回复</Button> : null}
              <Button className="message-source" appearance="subtle" size="small" onClick={() => news ? onArticle(news.news!.id) : onPost(circle!.contentId!)} disabled={news ? !news.news?.id : !circle?.contentId}>{news?.news?.title ? `原文：${news.news.title}` : "打开原帖"}</Button>
            </div></article>;
        })}
      {!busy && !(selected ? messages : rows).length && !error && <div className="empty-state"><AlertRegular /><p>{selected ? "这条会话暂无可读取的消息" : tab === "conversations" ? "选择一条会话查看消息" : "暂时没有收到回复"}</p>{selected && <p className="muted tiny">{selected.summary}</p>}</div>}
      {more && <Button className="load-more" appearance="subtle" disabled={busy} onClick={() => void load(true)}>{selected ? "更早的消息" : "加载更多"}</Button>}
      </div>
      <p className="muted tiny message-note">{readOnly ? "只读模式：保留官方未读状态" : "打开分类后同步已读状态"} · 通知可在设置中开启</p>
    </>}
    </div></div>
  </section>;
}
