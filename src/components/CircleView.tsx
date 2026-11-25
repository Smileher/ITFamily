import { useEffect, useRef, useState } from "react";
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

function PostContent({
  post,
  preview,
  onImage,
}: {
  post: CirclePost;
  preview?: boolean;
  onImage: (source: string, display?: string) => void;
}) {
  const pictures = post.pictures || [];
  return (
    <>
      {post.title && <h2 className="circle-post-title">{post.title}</h2>}
      <div
        className={`comment-content circle-copy ${preview ? "preview" : ""}`}
      >
        {post.contents?.map((element, index) =>
          element.type === 0 ? (
            <CommentText key={index} value={element.content || ""} />
          ) : element.src &&
            !pictures.some((picture) => picture.src === element.src) ? (
            <CachedImage
              key={index}
              src={element.src}
              alt="圈子图片"
              className="comment-image"
              onClick={(display) => onImage(element.src!, display)}
            />
          ) : (
            <span key={index}>{element.content || ""}</span>
          ),
        )}
      </div>
      {!!pictures.length && (
        <div
          className={`circle-pictures ${pictures.length === 1 ? "single" : ""}`}
        >
          {pictures.slice(0, preview ? 3 : undefined).map((picture, index) => (
            <CachedImage
              key={index}
              src={picture.thumbSrc || picture.src}
              alt="圈子图片"
              onClick={(display) =>
                onImage(picture.originSrc || picture.src, display)
              }
            />
          ))}
        </div>
      )}
      {!!post.videos?.length && (
        <p className="muted tiny">本帖含视频，请在官方客户端播放。</p>
      )}
    </>
  );
}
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
}: {
  post: CirclePost;
  contentId: number;
  onImage: (source: string, display?: string) => void;
  blockedIds: Set<number>;
  onReply: (post: CirclePost) => void;
  onVote: (post: CirclePost) => void;
  actionBusy: boolean;
  readOnly: boolean;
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
    <div className="circle-comment">
      <Identity post={post} />
      {post.replyUser && (
        <div className="reply-to">回复 {post.replyUser.userNick}</div>
      )}
      <PostContent post={post} onImage={onImage} />
      <div className="circle-counts muted tiny">
        <Button size="small" appearance="subtle" icon={<ThumbLikeRegular />} aria-label={`点赞评论 ${post.id}`} aria-pressed={post.voteStatus === 1} disabled={actionBusy || readOnly} onClick={() => onVote(post)}>{post.support || 0}</Button>
        <Button size="small" appearance="subtle" disabled={actionBusy || readOnly} onClick={() => onReply(post)}>回复</Button>
      </div>
      {replies
        .filter((reply) => !blockedIds.has(reply.user?.id))
        .map((reply) => (
          <div className="circle-reply" key={reply.id}>
            <Identity post={reply} />
            <PostContent post={reply} onImage={onImage} />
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
}: {
  onImage: (source: string, display?: string) => void;
  initialId?: number;
  blockedIds: Set<number>;
  profile: Profile;
  readOnly: boolean;
  onLogin: () => void;
  registerFlush: (flush: () => Promise<void>) => void;
}) {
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
      if (kind === "vote-comment") setComments((old) => old.map(update));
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
    void backend
      .circle<CirclePost>("detail", initialId)
      .then((value) => {
        if (token === detailGeneration.current) setSelected(value.data);
      })
      .catch((e) => {
        if (token === detailGeneration.current) setError(errorText(e));
      })
      .finally(() => {
        if (token === detailGeneration.current) setDetailLoading(false);
      });
  }, [initialId]);
  async function open(post: CirclePost) {
    const token = ++detailGeneration.current;
    setSelected(post);
    setDetailLoading(true);
    setError("");
    scroll.current?.scrollTo(0, 0);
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
      const next = append ? commentPage + 1 : 1;
      const value = await backend.circle<CircleComments & { total?: number }>(
        "comments",
        selected.id,
        next,
        sort,
      );
      if (token !== commentGeneration.current) return;
      if (!Array.isArray(value.data.list))
        throw new Error("圈子评论响应格式已变化");
      setComments((current) =>
        append
          ? [
              ...new Map(
                [...current, ...value.data.list].map((comment) => [
                  comment.id,
                  comment,
                ]),
              ).values(),
            ]
          : value.data.list,
      );
      setCommentPage(next);
      setCommentMore(
        value.data.list.length > 0 &&
          (value.data.total === undefined
            ? value.data.list.length >= 20
            : next * 20 < value.data.total),
      );
    } catch (e) {
      if (token === commentGeneration.current) setCommentError(errorText(e));
    } finally {
      if (token === commentGeneration.current) setCommentsLoading(false);
    }
  }
  useEffect(() => {
    setComments([]);
    if (selected) void loadComments();
    return () => {
      commentGeneration.current += 1;
    };
  }, [selected?.id, sort]);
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
      </header>
      <div className="circle-layout">
        <div className={`circle-feed ${selected ? "has-selection" : ""}`}>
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
          <div className="circle-feed-scroll" onScroll={({ currentTarget }) => {
            if (!more || loading || error) return;
            const { scrollHeight, clientHeight, scrollTop } = currentTarget;
            if (scrollHeight - clientHeight - scrollTop <= 2) void load(true);
          }}>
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
          ref={scroll}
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
              <div className="circle-reading">
                {error && <p className="inline-error" role="alert">{error}</p>}
                <Identity post={selected} />
                <PostContent post={selected} onImage={onImage} />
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
                        onClick={() => setSort(Number(id))}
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
                {comments
                  .filter((post) => !blockedIds.has(post.user?.id))
                  .map((post) => (
                    <CircleReply
                      key={post.id}
                      post={post}
                      contentId={selected.id}
                      onImage={onImage}
                      blockedIds={blockedIds}
                      onReply={startCompose}
                      onVote={(post) => void interact("vote-comment", post)}
                      actionBusy={actionBusy}
                      readOnly={readOnly}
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
