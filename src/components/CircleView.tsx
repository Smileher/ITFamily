import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button, Spinner } from "@fluentui/react-components";
import {
  ArrowLeftRegular,
  ArrowSyncRegular,
  CommentRegular,
  ThumbLikeRegular,
  EditRegular,
  StarRegular,
} from "@fluentui/react-icons";
import { backend } from "../bridge";
import { displayDate, errorText } from "../domain";
import type {
  CircleComments,
  CircleKind,
  CirclePage,
  CirclePost,
  CircleTopic,
  Profile,
} from "../types";
import CachedImage from "./CachedImage";
import { CommentText, DeviceSource } from "./Comments";
import UserAvatar from "./UserAvatar";
import CircleComposer from "./CircleComposer";
import PostContent from "./CirclePostContent";

// Keep reading progress in this process, scoped to both the account and post.
const readingPositions = new Map<string, { top: number; page: number; sort: number; comment?: string; offset?: number }>();
function Identity({ post }: { post: CirclePost }) {
  return (
    <div className="circle-identity">
      <UserAvatar
        id={post.user?.id || 0}
        name={post.user?.userNick || "家友"}
        src={post.user?.userAvatar}
        size={40}
      />
      <div className="circle-person">
        <div>
          <strong>{post.user?.userNick || "家友"}</strong>
          {post.user?.level !== undefined && (
            <span className="comment-level">Lv.{post.user.level}</span>
          )}
          {post.contentFlagTitle && (
            <span className="news-badge pinned">{post.contentFlagTitle}</span>
          )}
        </div>
        <div className="comment-meta">
          <time>{displayDate(post.createTime)}</time>
          {post.location && <span>{post.location}</span>}
          {post.deviceTailModel && (
            <DeviceSource value={post.deviceTailModel} />
          )}
        </div>
      </div>
      {post.floorStr && (
        <span className="circle-floor muted tiny">{post.floorStr}</span>
      )}
    </div>
  );
}
function CircleReply({
  post,
  contentId,
  onImage,
  blockedIds,
  onReply,
  onVote,
  actionBusy,
  readOnly,
  onTopic,
  excludedId,
  focusedId,
}: {
  post: CirclePost;
  contentId: number;
  onImage: (source: string, display?: string) => void;
  blockedIds: Set<number>;
  onReply: (post: CirclePost) => void;
  onVote: (post: CirclePost) => void;
  actionBusy: boolean;
  readOnly: boolean;
  onTopic?: (topic: CircleTopic) => void;
  excludedId?: number;
  focusedId?: number;
}) {
  const [replies, setReplies] = useState(post.replyComments || []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function expand() {
    setBusy(true);
    setError("");
    try {
      const value = await backend.circle<{ comment?: CirclePost } & CirclePost>(
        "floor",
        post.id,
        1,
        contentId,
      );
      setReplies(
        value.data.comment?.replyComments || value.data.replyComments || [],
      );
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={`circle-comment${focusedId === post.id ? " is-target-reply" : ""}`} data-circle-comment-id={post.id}>
      <Identity post={post} />
      {post.replyUser && (
        <div className="reply-to">回复 <button type="button" className="reply-user" aria-label={`查看${post.replyUser.userNick}的个人主页`}
          onClick={() => {
            const { id, userNick: name } = post.replyUser!;
            if (!Number.isSafeInteger(id) || id <= 0) { setError("该回复对象暂无可用的用户资料，可能已注销或被屏蔽。"); return; }
            window.dispatchEvent(new CustomEvent("ithome-user", { detail: { id, name } }));
          }}>{post.replyUser.userNick}</button></div>
      )}
      <PostContent post={post} onImage={onImage} onTopic={onTopic} />
      <div className="circle-counts muted tiny">
        <Button size="small" appearance="subtle" icon={<ThumbLikeRegular />} aria-label={`点赞评论 ${post.id}`} aria-pressed={post.voteStatus === 1} disabled={actionBusy || readOnly} onClick={() => onVote(post)}>{post.support || 0}</Button>
        <Button size="small" appearance="subtle" disabled={actionBusy || readOnly} onClick={() => onReply(post)}>回复</Button>
      </div>
      {replies
        .filter((reply) => reply.id !== excludedId && !blockedIds.has(reply.user?.id))
        .map((reply) => (
          <div className={`circle-reply${focusedId === reply.id ? " is-target-reply" : ""}`} key={reply.id} data-circle-comment-id={reply.id}>
            <Identity post={reply} />
            {reply.replyUser && <div className="reply-to">回复 <button type="button" className="reply-user" aria-label={`查看${reply.replyUser.userNick}的个人主页`}
              onClick={() => {
                const { id, userNick: name } = reply.replyUser!;
                if (!Number.isSafeInteger(id) || id <= 0) { setError("该回复对象暂无可用的用户资料，可能已注销或被屏蔽。"); return; }
                window.dispatchEvent(new CustomEvent("ithome-user", { detail: { id, name } }));
              }}>{reply.replyUser.userNick}</button></div>}
            <PostContent post={reply} onImage={onImage} onTopic={onTopic} />
            <div className="circle-counts"><Button appearance="subtle" size="small" disabled={actionBusy || readOnly} onClick={() => onReply(reply)}>回复 {reply.user?.userNick}</Button></div>
          </div>
        ))}
      {(post.replyCount || 0) > replies.length && (
        <Button
          appearance="subtle"
          disabled={busy}
          onClick={() => void expand()}
        >
          {busy ? "加载中…" : `查看回复（${post.replyCount}）`}
        </Button>
      )}
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
export default function CircleView({
  onImage,
  initialId = 0,
  blockedIds,
  profile,
  readOnly,
  onLogin,
  registerFlush,
  initialComment,
  threadOnly = false,
  onOriginal,
}: {
  onImage: (source: string, display?: string) => void;
  initialId?: number;
  blockedIds: Set<number>;
  profile: Profile;
  readOnly: boolean;
  onLogin: () => void;
  registerFlush: (flush: () => Promise<void>) => void;
  initialComment?: number;
  threadOnly?: boolean;
  onOriginal?: () => void;
}) {
  const [target, setTarget] = useState<CirclePost | null>(null);
  const [targetError, setTargetError] = useState("");
  const [targetLoading, setTargetLoading] = useState(false);
  const [targetRetry, setTargetRetry] = useState(0);
  const targetSection = useRef<HTMLDivElement>(null);
  const [columnCount, setColumnCount] = useState(1);
  const [tab, setTab] = useState<"latest" | "recommend">("latest");
  const [menu, setMenu] = useState(2000000002);
  const [topic, setTopic] = useState<CircleTopic | null>(null);
  const [topics, setTopics] = useState<CircleTopic[]>([]);
  const [posts, setPosts] = useState<CirclePost[]>([]);
  const [page, setPage] = useState(1);
  const [stamp, setStamp] = useState("");
  const [more, setMore] = useState(false);
  const [selected, setSelected] = useState<CirclePost | null>(null);
  const [comments, setComments] = useState<CirclePost[]>([]);
  const [commentPage, setCommentPage] = useState(1);
  const [commentMore, setCommentMore] = useState(false);
  const [sort, setSort] = useState(0);
  const [loading, setLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailRetry, setDetailRetry] = useState(0);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [error, setError] = useState("");
  const [commentError, setCommentError] = useState("");
  const [offline, setOffline] = useState(false);
  const [compose, setCompose] = useState<{ id: number; reply: number; name: string } | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const actionPending = useRef(false);
  const generation = useRef(0);
  const feedPending = useRef(false);
  const detailGeneration = useRef(0);
  const commentGeneration = useRef(0);
  const scroll = useRef<HTMLDivElement>(null);
  const restoring = useRef(false);
  const loadedComments = useRef("");
  const readingKey = `${profile.id}:${selected?.id || 0}`;
  useLayoutEffect(() => {
    restoring.current = true;
    loadedComments.current = "";
    scroll.current?.scrollTo(0, 0);
  }, [readingKey]);
  useEffect(() => {
    const root = scroll.current;
    if (!selected || !root || !restoring.current) return;
    if (initialComment && selected.id === initialId) { restoring.current = false; return; }
    if (detailLoading || commentsLoading || loadedComments.current !== readingKey) return;
    const saved = readingPositions.get(readingKey);
    const stop = () => {
      restoring.current = false;
      observer.disconnect();
    };
    const restore = () => {
      const anchor = saved?.comment ? root.querySelector<HTMLElement>(`[data-circle-comment-id="${saved.comment}"]`) : null;
      const wanted = anchor ? root.scrollTop + anchor.getBoundingClientRect().top - root.getBoundingClientRect().top - (saved?.offset || 0) : saved?.top || 0;
      const top = Math.max(0, Math.min(wanted, root.scrollHeight - root.clientHeight));
      root.scrollTop = top;
      const pendingImages = top > 0 && Array.from(root.querySelectorAll("img, .image-placeholder")).some((element) =>
        element.getBoundingClientRect().top < (anchor?.getBoundingClientRect().bottom || root.getBoundingClientRect().bottom) &&
        (!(element instanceof HTMLImageElement) || !element.complete));
      if (Math.abs(root.scrollTop - top) < 2 && !pendingImages) stop();
    };
    // Keep the saved floor aligned while images above it settle.
    const observer = new ResizeObserver(restore);
    for (const child of root.children) observer.observe(child);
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
  }, [readingKey, detailLoading, commentsLoading, initialId, initialComment]);
  function startCompose(post?: CirclePost) {
    if (readOnly) { setError("只读模式已开启，请在设置中关闭后操作"); return; }
    if (!profile.id) { onLogin(); return; }
    setCompose({ id: selected?.id || 0, reply: post?.id || 0, name: post?.user?.userNick || "" });
  }
  async function interact(kind: "vote-post" | "vote-comment" | "favorite", post: CirclePost) {
    if (readOnly || actionPending.current) return;
    if (!profile.id) { onLogin(); return; }
    actionPending.current = true; setActionBusy(true); setError("");
    const token = detailGeneration.current;
    const enabled = kind === "favorite" ? post.starStatus !== 1 : post.voteStatus !== 1;
    try {
      await backend.circleAction(kind, post.id, 0, 0, "", enabled);
      if (token !== detailGeneration.current) return;
      // Apply only confirmed writes. Reloads read the account's official state.
      const update = (value: CirclePost) => value.id !== post.id ? value : {
        ...value,
        ...(kind === "favorite" ? { starStatus: enabled ? 1 : 0 } : { voteStatus: enabled ? 1 : 0, support: Math.max(0, (value.support || 0) + (enabled ? 1 : -1)) }),
      };
      if (kind === "vote-comment") { setComments((old) => old.map(update)); setTarget((old) => old ? update(old) : old); }
      else { setSelected((old) => old ? update(old) : old); setPosts((old) => old.map(update)); }
    } catch (e) { if (token === detailGeneration.current) setError(errorText(e)); }
    finally { actionPending.current = false; setActionBusy(false); }
  }
  async function load(append = false, refresh = false) {
    if (append && feedPending.current) return;
    const token = ++generation.current;
    feedPending.current = true;
    setLoading(true);
    setError("");
    try {
      const next = append ? page + 1 : 1;
      const kind: CircleKind = topic ? "topic" : tab;
      const result = await backend.circle<CirclePage>(
        kind,
        topic?.id || 0,
        next,
        menu,
        append ? stamp : "",
        refresh,
      );
      if (token !== generation.current) return;
      const list = result.data.list;
      if (!Array.isArray(list)) throw new Error("圈子列表响应格式已变化");
      const incoming = list
        .filter((item) => item.feedType === 2 && item.feedContent?.id)
        .map((item) => item.feedContent);
      setPosts((current) =>
        append
          ? [
              ...new Map(
                [...current, ...incoming].map((post) => [post.id, post]),
              ).values(),
            ]
          : incoming,
      );
      const hot = list.find((item) => item.feedType === 7)?.feedContent.data;
      if (hot) setTopics(hot);
      setPage(next);
      setStamp(result.data.pageStamp || "");
      setMore(incoming.length > 0 && result.data.leftCount !== 0);
      setOffline(result.stale);
    } catch (e) {
      if (token === generation.current) setError(errorText(e));
    } finally {
      if (token === generation.current) {
        feedPending.current = false;
        setLoading(false);
      }
    }
  }
  useEffect(() => {
    const medium = matchMedia("(min-width: 691px)");
    const wide = matchMedia("(min-width: 1100px)");
    const update = () => setColumnCount(wide.matches ? 3 : medium.matches ? 2 : 1);
    update();
    medium.addEventListener("change", update);
    wide.addEventListener("change", update);
    return () => {
      medium.removeEventListener("change", update);
      wide.removeEventListener("change", update);
    };
  }, []);
  useEffect(() => {
    if (threadOnly) return;
    setPosts([]);
    setSelected(null);
    setComments([]);
    detailGeneration.current += 1;
    void load();
    return () => {
      generation.current += 1;
    };
  }, [tab, menu, topic?.id]);
  useEffect(
    () => () => {
      detailGeneration.current += 1;
      commentGeneration.current += 1;
    },
    [],
  );
  useEffect(() => {
    if (!initialId) return;
    const token = ++detailGeneration.current;
    setDetailLoading(true);
    setError("");
    void backend
      .circle<CirclePost>("detail", initialId)
      .then((value) => {
        if (token === detailGeneration.current) {
          setSort(readingPositions.get(`${profile.id}:${initialId}`)?.sort || 0);
          setSelected(value.data);
        }
      })
      .catch((e) => {
        if (token === detailGeneration.current) setError(errorText(e));
      })
      .finally(() => {
        if (token === detailGeneration.current) setDetailLoading(false);
      });
  }, [initialId, detailRetry]);
  async function open(post: CirclePost) {
    const token = ++detailGeneration.current;
    setSort(readingPositions.get(`${profile.id}:${post.id}`)?.sort ?? sort);
    setSelected(post);
    setDetailLoading(true);
    setError("");
    try {
      const value = await backend.circle<CirclePost>("detail", post.id);
      if (token === detailGeneration.current) setSelected(value.data);
    } catch (e) {
      if (token === detailGeneration.current) setError(errorText(e));
    } finally {
      if (token === detailGeneration.current) setDetailLoading(false);
    }
  }
  async function loadComments(append = false) {
    if (!selected) return;
    const token = ++commentGeneration.current;
    setCommentsLoading(true);
    setCommentError("");
    try {
      let next = append ? commentPage + 1 : 1;
      const saved = readingPositions.get(readingKey);
      const lastPage = !append && saved?.sort === sort ? saved.page : next;
      const incoming: CirclePost[] = [];
      let hasMore = false;
      do {
        const value = await backend.circle<CircleComments & { total?: number }>("comments", selected.id, next, sort);
        if (token !== commentGeneration.current) return;
        if (!Array.isArray(value.data.list)) throw new Error("圈子评论响应格式已变化");
        incoming.push(...value.data.list);
        hasMore = value.data.list.length > 0 && (value.data.total === undefined ? value.data.list.length >= 20 : next * 20 < value.data.total);
        if (!hasMore || next >= lastPage) break;
        next += 1;
      } while (true);
      setComments((current) =>
        [...new Map([...(append ? current : []), ...incoming].map((comment) => [comment.id, comment])).values()],
      );
      setCommentPage(next);
      setCommentMore(hasMore);
    } catch (e) {
      if (token === commentGeneration.current) setCommentError(errorText(e));
    } finally {
      if (token === commentGeneration.current) {
        loadedComments.current = readingKey;
        setCommentsLoading(false);
      }
    }
  }
  useEffect(() => {
    setComments([]);
    if (selected && !threadOnly) void loadComments();
    return () => {
      commentGeneration.current += 1;
    };
  }, [selected?.id, sort]);
  useEffect(() => {
    let live = true;
    setTarget(null); setTargetError(""); setTargetLoading(!!initialComment);
    if (initialComment && selected?.id === initialId) void backend.circle<{ comment?: CirclePost } & CirclePost>("floor", initialComment, 1, initialId).then((value) => {
      if (!live) return;
      const pending = [value.data.comment || value.data];
      let found: CirclePost | undefined;
      while (pending.length) {
        const comment = pending.shift()!;
        if (blockedIds.has(comment.user?.id)) continue;
        if (comment.id === initialComment) { found = comment; break; }
        pending.push(...(comment.replyComments || []));
      }
      if (found) setTarget(threadOnly ? value.data.comment || value.data : found);
      else setTargetError("这条回帖已删除、不可见或已被屏蔽。");
    }).catch((e) => { if (live) setTargetError(`定位回帖失败：${errorText(e)}`); })
      .finally(() => { if (live) setTargetLoading(false); });
    return () => { live = false; };
  }, [selected?.id, initialId, initialComment, blockedIds, targetRetry, threadOnly]);
  useEffect(() => {
    if (threadOnly || !initialComment || selected?.id !== initialId || targetLoading) return;
    const frame = requestAnimationFrame(() => targetSection.current?.scrollIntoView({ block: "start" }));
    return () => cancelAnimationFrame(frame);
  }, [initialComment, initialId, selected?.id, targetLoading, target, targetError]);
  const menus =
    tab === "latest"
      ? ([
          [2000000002, "最新回复"],
          [2000000001, "最新主帖"],
          [2000000011, "最新评价"],
        ] as const)
      : ([
          [2000000012, "推荐"],
          [2000000003, "热门"],
          [2000000004, "精华"],
        ] as const);
  // Appending posts keeps the existing cards in their columns and avoids rebalancing.
  const columns: CirclePost[][] = Array.from({ length: selected ? 1 : columnCount }, () => []);
  for (const [index, post] of posts.entries()) {
    if (!blockedIds.has(post.user?.id)) columns[index % columns.length].push(post);
  }

  if (threadOnly) return <section className="reply-thread" aria-label="回帖内容">
    {onOriginal && <button className="profile-source reply-original" onClick={onOriginal}><span>查看原帖：</span>{selected?.title || "打开完整帖子"}<span>›</span></button>}
    {(detailLoading || targetLoading) && <Spinner size="small" label="正在读取回帖" />}
    {(error || targetError) && <div className="inline-error" role="alert">{error || targetError}<Button size="small" onClick={() => { if (!selected) setDetailRetry((value) => value + 1); else setTargetRetry((value) => value + 1); }}>重试定位</Button></div>}
    {selected && target && <CircleReply key={target.id} post={target} contentId={selected.id} onImage={onImage} blockedIds={blockedIds}
      focusedId={initialComment} onReply={startCompose} onVote={(post) => void interact("vote-comment", post)} actionBusy={actionBusy} readOnly={readOnly} />}
    {compose && <CircleComposer key={`${profile.id}:${compose.id}:${compose.reply}`} {...compose} account={profile.id} readOnly={readOnly} topics={[]} initialTopic={0}
      registerFlush={registerFlush} onClose={() => setCompose(null)} onSent={() => setTargetRetry((value) => value + 1)} />}
  </section>;

  return (
    <section className="circle-page" aria-label="圈子">
      <header className="circle-heading">
        <h1>{topic?.name || "圈子"}</h1>
        <span className="muted tiny">{offline ? "离线缓存" : "公开圈子"}</span>
        <Button icon={<EditRegular />} appearance="primary" disabled={readOnly || actionBusy} onClick={() => {
          if (!profile.id) { onLogin(); return; }
          setCompose({ id: 0, reply: 0, name: "" });
        }}>发帖</Button>
        <Button
          appearance="subtle"
          icon={<ArrowSyncRegular />}
          aria-label="刷新圈子"
          disabled={loading}
          onClick={() => void load(false, true)}
        />
        <div className={`circle-overview ${selected ? "has-selection" : ""}`}>
          <div className="channel-tabs" role="tablist" aria-label="圈子分类">
            {(["latest", "recommend"] as const).map((id) => (
              <button
                key={id}
                role="tab"
                aria-selected={!topic && tab === id}
                onClick={() => {
                  setTopic(null);
                  setTab(id);
                  setMenu(id === "latest" ? 2000000002 : 2000000012);
                }}
              >
                {id === "latest" ? "最新" : "推荐"}
              </button>
            ))}
            {topic && (
              <button role="tab" aria-selected onClick={() => setTopic(null)}>
                {topic.name} ×
              </button>
            )}
          </div>
        </div>
      </header>
      <div className={`circle-topic-overview ${selected ? "has-selection" : ""}`}>
        {!topic && !!topics.length && (
          <section className="circle-topics" aria-label="热门话题">
            <h2>热门话题</h2>
            <div>
              {topics.map((item) => (
                <button key={item.id} onClick={() => setTopic(item)}>
                  {item.logo && <CachedImage src={item.logo} alt="" />}
                  <span>{item.name}</span>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
      <div className="circle-layout">
        <div className={`circle-feed ${selected ? "has-selection" : ""}`}>
          <div className="circle-feed-scroll" onScroll={({ currentTarget }) => {
            if (!more || loading || error) return;
            const { scrollHeight, clientHeight, scrollTop } = currentTarget;
            if (scrollHeight - clientHeight - scrollTop <= 2) void load(true);
          }}>
            {!topic && (
              <div className="circle-sort">
                {menus.map(([id, name]) => (
                  <button
                    key={id}
                    aria-pressed={menu === id}
                    onClick={() => setMenu(id)}
                  >
                    {name}
                  </button>
                ))}
              </div>
            )}
            {error && (
              <div className="inline-error" role="alert">
                {error}
                <Button size="small" onClick={() => void load(false, true)}>
                  重试
                </Button>
              </div>
            )}
            {loading && !posts.length && (
              <Spinner size="small" label="正在读取圈子" />
            )}
            <div className="circle-columns">
              {columns.map((column, index) => (
                <div className="circle-column" key={index}>
                  {column.map((post) => (
                    <article
                      className={`circle-card ${selected?.id === post.id ? "selected" : ""}`}
                      key={post.id}
                    >
                      <Identity post={post} />
                      <button
                        className="circle-open"
                        aria-current={selected?.id === post.id || undefined}
                        onClick={() => void open(post)}
                        aria-label={`打开帖子：${post.title || post.user?.userNick}`}
                      >
                        <span>
                          <CommentText
                            value={
                              [
                                post.title,
                                post.contents
                                  ?.filter((item) => item.type === 0)
                                  .map((item) => item.content)
                                  .join(""),
                              ]
                                .filter(Boolean)
                                .join("\n") || "图片帖子"
                            }
                          />
                        </span>
                      </button>
                      <PostContent
                        post={{ ...post, contents: [], title: undefined }}
                        preview
                        onImage={onImage}
                      />
                      <div className="circle-tags">
                        {post.topics?.map((item) => (
                          <button key={item.id} onClick={() => setTopic(item)}>
                            # {item.name}
                          </button>
                        ))}
                      </div>
                      <div className="circle-counts">
                        <span>
                          <ThumbLikeRegular /> {post.support || 0}
                        </span>
                        <button onClick={() => void open(post)}>
                          <CommentRegular /> {post.commentCount || 0}
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              ))}
            </div>
            {!loading && !posts.length && !error && (
              <p className="empty-inline">暂时没有可显示的帖子。</p>
            )}
            {more && (
              <Button
                className="load-more"
                appearance="subtle"
                disabled={loading}
                onClick={() => void load(true)}
              >
                {loading ? "加载中…" : "加载更多帖子"}
              </Button>
            )}
          </div>
        </div>
        <div
          className={`circle-detail ${selected ? "is-open" : ""}`}
        >
          {selected ? (
            <>
              <header className="circle-detail-heading">
                <Button
                  appearance="subtle"
                  icon={<ArrowLeftRegular />}
                  aria-label="返回圈子列表"
                  onClick={() => {
                    detailGeneration.current += 1;
                    setSelected(null);
                  }}
                >
                  返回列表
                </Button>
                <span className="muted tiny">帖子详情</span>
              </header>
              <div className="circle-reading" ref={scroll} onScroll={({ currentTarget }) => {
                if (restoring.current) return;
                const bounds = currentTarget.getBoundingClientRect();
                const anchor = document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + 24)?.closest<HTMLElement>("[data-circle-comment-id]");
                readingPositions.set(readingKey, {
                  top: currentTarget.scrollTop, page: commentPage, sort,
                  comment: anchor?.dataset.circleCommentId,
                  offset: anchor ? anchor.getBoundingClientRect().top - bounds.top : undefined,
                });
              }}>
                {error && <p className="inline-error" role="alert">{error}</p>}
                <Identity post={selected} />
                <PostContent post={selected} onImage={onImage} onTopic={(value) => { setSelected(null); setTopic(value); }} />
                <div className="circle-post-actions">
                  <Button appearance="subtle" icon={<ThumbLikeRegular />} aria-pressed={selected.voteStatus === 1} disabled={actionBusy || readOnly || detailLoading} onClick={() => void interact("vote-post", selected)}>{selected.voteStatus === 1 ? "已赞" : "点赞"} {selected.support || 0}</Button>
                  <Button appearance="subtle" icon={<StarRegular />} aria-pressed={selected.starStatus === 1} disabled={actionBusy || readOnly || detailLoading} onClick={() => void interact("favorite", selected)}>{selected.starStatus === 1 ? "已收藏" : "收藏"}</Button>
                  <Button appearance="subtle" icon={<CommentRegular />} disabled={actionBusy || readOnly || detailLoading} onClick={() => startCompose()}>写评论</Button>
                </div>
                {detailLoading && (
                  <Spinner size="tiny" label="正在读取完整帖子" />
                )}
                <div className="comments-header">
                  <h2>全部评论</h2>
                  <span className="muted tiny">
                    {selected.commentCount || 0}
                  </span>
                  <div className="circle-sort push-right">
                    {[
                      [0, "最新"],
                      [1, "最早"],
                      [2, "热门"],
                    ].map(([id, name]) => (
                      <button
                        key={id}
                        aria-pressed={sort === id}
                        onClick={() => {
                          readingPositions.delete(readingKey);
                          setSort(Number(id));
                        }}
                      >
                        {name}
                      </button>
                    ))}
                  </div>
                </div>
                {commentError && (
                  <div className="inline-error" role="alert">
                    {commentError}
                    <Button onClick={() => void loadComments()}>重试</Button>
                  </div>
                )}
                {initialComment && selected.id === initialId && <div className="located-comment" ref={targetSection} aria-label="定位的回帖">
                  <h3 className="comment-section-title">正在查看的回帖</h3>
                  {targetLoading && <Spinner size="tiny" label="正在定位回帖" />}
                  {targetError && <div className="inline-error" role="alert">{targetError}<Button size="small" onClick={() => setTargetRetry((value) => value + 1)}>重试定位</Button></div>}
                  {target && <CircleReply key={target.id} post={target} contentId={selected.id} onImage={onImage} blockedIds={blockedIds} onReply={startCompose} onVote={(post) => void interact("vote-comment", post)} actionBusy={actionBusy} readOnly={readOnly} onTopic={(value) => { setSelected(null); setTopic(value); }} />}
                </div>}
                {comments
                  // The located reply is already shown above; keep distinct IDs even when their text matches.
                  .filter((post) => post.id !== target?.id && !blockedIds.has(post.user?.id))
                  .map((post) => (
                    <CircleReply
                      key={post.id}
                      post={post}
                      excludedId={target?.id}
                      contentId={selected.id}
                      onImage={onImage}
                      blockedIds={blockedIds}
                      onReply={startCompose}
                      onVote={(post) => void interact("vote-comment", post)}
                      actionBusy={actionBusy}
                      readOnly={readOnly}
                      onTopic={(value) => { setSelected(null); setTopic(value); }}
                    />
                  ))}
                {commentsLoading && (
                  <Spinner size="tiny" label="正在读取评论" />
                )}
                {commentMore && (
                  <Button
                    appearance="subtle"
                    disabled={commentsLoading}
                    onClick={() => void loadComments(true)}
                  >
                    加载更多评论
                  </Button>
                )}
                {!commentsLoading && !comments.length && !commentError && (
                  <p className="empty-inline">还没有公开评论。</p>
                )}
                <p className="muted tiny circle-readonly">
                  {readOnly ? "只读模式已开启" : "发帖与互动同步至官方服务，以官方审核结果为准。"}
                </p>
              </div>
            </>
          ) : (
            <div className="circle-welcome">
              <CommentRegular />
              <h2>与家友聊聊科技生活</h2>
              <p>从左侧选择一篇帖子</p>
            </div>
          )}
        </div>
      </div>
      {compose && <CircleComposer key={`${profile.id}:${compose.id}:${compose.reply}`} {...compose} account={profile.id} readOnly={readOnly} topics={topic ? [topic, ...topics.filter((item) => item.id !== topic.id)] : topics} initialTopic={topic?.id || 0}
        registerFlush={registerFlush} onClose={() => setCompose(null)} onSent={() => { if (compose.id) void loadComments(); else void load(false, true); }} />}
    </section>
  );
}
