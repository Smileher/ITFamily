import { useEffect, useRef, useState } from "react";
import { Button, Checkbox, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, Input, Textarea } from "@fluentui/react-components";
import { backend, native } from "../bridge";
import { errorText } from "../domain";
import { circleTextElements, readCircleDraft } from "../circle-compose";
import type { CircleAttachment, CircleDraft } from "../circle-compose";
import type { CircleTopic } from "../types";
import EmojiPicker from "./EmojiPicker";
import { observeImage } from "../image-visibility";

const emptyDraft = (): CircleDraft => ({ version: 1, body: "", images: [], bigImage: false });
export default function CircleComposer({ id, reply, name, topics, initialTopic, account, readOnly, registerFlush, onClose, onSent }: {
  id: number; reply: number; name: string; topics: CircleTopic[]; initialTopic: number; account: number; readOnly: boolean;
  registerFlush: (flush: () => Promise<void>) => void; onClose: () => void; onSent: () => void;
}) {
  const [topic, setTopic] = useState(initialTopic || topics[0]?.id || 0);
  const [draft, setDraft] = useState<CircleDraft>(emptyDraft);
  const draftRef = useRef(draft);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [sending, setSending] = useState(false);
  const [importing, setImporting] = useState(false);
  const [sent, setSent] = useState(false);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<CircleAttachment | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [uploads, setUploads] = useState<Record<string, string>>({});
  const [panel, setPanel] = useState<"" | "emoji" | "link">("");
  const [linkTitle, setLinkTitle] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const imageList = useRef<HTMLDivElement>(null);
  const previewUrls = useRef(new Map<string, string>());
  const loadingPreviews = useRef(new Set<string>());
  const loadPreviews = useRef<() => void>(() => {});
  const pending = useRef<{ topic: number; draft: CircleDraft } | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const live = useRef(true);
  const inFlight = useRef(false);
  const importingRef = useRef(false);
  const disabled = !ready || sending || importing || sent || readOnly;
  async function flush() {
    if (timer.current) clearTimeout(timer.current);
    const value = pending.current;
    if (!value) { await queue.current; return; }
    pending.current = null;
    const hasContent = !!value.draft.body || !!value.draft.images.length;
    const write = queue.current.catch(() => {}).then(() => backend.saveCircleDraft(id, reply, value.topic, hasContent ? JSON.stringify(value.draft) : "", account));
    queue.current = write;
    try { await write; if (live.current) setStatus(hasContent ? "草稿已保存" : ""); }
    catch (e) { if (!pending.current) pending.current = value; throw e; }
  }
  const latestFlush = useRef(flush);
  latestFlush.current = flush;
  useEffect(() => {
    live.current = true;
    registerFlush(() => latestFlush.current());
    return () => {
      live.current = false;
      registerFlush(async () => {});
      void latestFlush.current().catch(() => {});
      for (const url of previewUrls.current.values()) URL.revokeObjectURL(url);
      previewUrls.current.clear();
    };
  }, [registerFlush]);
  useEffect(() => {
    let active = true;
    setReady(false); setDraft(emptyDraft()); setUploads({}); setError("");
    void backend.circleDraft(id, reply, id ? 0 : topic).then((value) => {
      if (active) {
        const restored = readCircleDraft(value);
        draftRef.current = restored; setDraft(restored);
        setStatus(value ? "已恢复草稿" : ""); setReady(true);
      }
    }).catch((e) => { if (active) setError(errorText(e)); });
    return () => { active = false; };
  }, [id, reply, topic, account]);
  const imageKey = draft.images.map((image) => image.id).join(":");
  useEffect(() => {
    let active = true;
    const ids = new Set(draft.images.map((image) => image.id));
    for (const [key, url] of previewUrls.current) {
      if (!ids.has(key)) { URL.revokeObjectURL(url); previewUrls.current.delete(key); }
    }
    setPreviews(Object.fromEntries(previewUrls.current));
    const wanted = new Map<string, CircleAttachment>();
    const visible = new Map<string, Set<Element>>();
    const running = loadingPreviews.current;
    function loadVisible() {
      if (!active) return;
      for (const image of wanted.values()) {
        if (running.size >= 2) break;
        if (running.has(image.id) || previewUrls.current.has(image.id)) continue;
        running.add(image.id);
        void backend.circleImageData(image.id, image.mime, account).then((url) => {
          if (!active || !live.current || !wanted.has(image.id)) { URL.revokeObjectURL(url); return; }
          previewUrls.current.set(image.id, url);
          setPreviews(Object.fromEntries(previewUrls.current));
        }).catch((e) => {
          if (active && wanted.has(image.id)) { wanted.delete(image.id); setError(errorText(e)); }
        }).finally(() => { running.delete(image.id); loadPreviews.current(); });
      }
    }
    loadPreviews.current = loadVisible;
    const images = new Map(draft.images.map((image) => [image.id, image]));
    const stops = Array.from(imageList.current?.querySelectorAll<HTMLElement>("[data-image-id]") || [], (element) => {
      const image = images.get(element.dataset.imageId!)!;
      return observeImage(element, (entry) => {
        if (entry.isIntersecting) {
          const elements = visible.get(image.id) || new Set<Element>();
          elements.add(element); visible.set(image.id, elements);
          wanted.set(image.id, image); loadVisible();
        }
        else {
          const elements = visible.get(image.id);
          elements?.delete(element);
          if (elements?.size) return;
          visible.delete(image.id);
          wanted.delete(image.id);
          const url = previewUrls.current.get(image.id);
          if (url) {
            URL.revokeObjectURL(url); previewUrls.current.delete(image.id);
            setPreviews(Object.fromEntries(previewUrls.current));
          }
        }
      }, 100);
    });
    return () => {
      active = false; wanted.clear(); for (const stop of stops) stop();
      if (loadPreviews.current === loadVisible) loadPreviews.current = () => {};
    };
  }, [imageKey, account]);
  useEffect(() => {
    setPreviewUrl("");
    if (!preview) return;
    let active = true;
    let original = "";
    void backend.circleImageData(preview.id, preview.mime, account).then((url) => {
      if (!active) { URL.revokeObjectURL(url); return; }
      original = url; setPreviewUrl(url);
    }).catch((e) => { if (active) { setError(errorText(e)); setPreview(null); } });
    return () => { active = false; if (original) URL.revokeObjectURL(original); };
  }, [preview?.id, account]);
  function edit(value: CircleDraft) {
    draftRef.current = value; setDraft(value); setError("");
    pending.current = { topic: id ? 0 : topic, draft: value };
    setStatus("正在保存…");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush().catch((e) => { if (live.current) setError(errorText(e)); }), 350);
  }
  async function addImages(files: File[] | string[]) {
    if (disabled || inFlight.current || importingRef.current) return;
    importingRef.current = true; setImporting(true); setError("");
    try {
      // Import in sequence so several full-size images do not occupy IPC memory together.
      for (const file of files) {
        const image = typeof file === "string" ? await backend.importCircleFile(file, account) : await backend.importCircleImage(file, account);
        if (!live.current) return;
        edit({ ...draftRef.current, images: [...draftRef.current.images, image] });
      }
      await flush();
    } catch (e) { if (live.current) setError(errorText(e)); }
    finally { importingRef.current = false; if (live.current) setImporting(false); }
  }
  const dropImages = useRef(addImages);
  dropImages.current = addImages;
  useEffect(() => {
    if (!native) return;
    let active = true;
    let unlisten: (() => void) | undefined;
    void import("@tauri-apps/api/webview").then(({ getCurrentWebview }) => getCurrentWebview().onDragDropEvent((event) => {
      if (active && event.payload.type === "drop") void dropImages.current(event.payload.paths);
    })).then((stop) => { if (active) unlisten = stop; else stop(); }).catch(() => {});
    return () => { active = false; unlisten?.(); };
  }, []);
  async function close() {
    if (inFlight.current || importingRef.current) return;
    try { await flush(); onClose(); } catch (e) { setError(errorText(e)); }
  }
  async function upload(image: CircleAttachment) {
    setUploads((value) => ({ ...value, [image.id]: "上传中…" }));
    try {
      await backend.uploadCircleImage(image.id, account);
      if (live.current) setUploads((value) => ({ ...value, [image.id]: "已上传" }));
    } catch (e) {
      if (live.current) setUploads((value) => ({ ...value, [image.id]: "上传失败" }));
      throw e;
    }
  }
  async function retry(image: CircleAttachment) {
    if (disabled || inFlight.current) return;
    inFlight.current = true; setSending(true);
    try { await upload(image); setError(""); } catch (e) { if (live.current) setError(errorText(e)); }
    finally { inFlight.current = false; if (live.current) setSending(false); }
  }
  async function send() {
    if (disabled || inFlight.current || importingRef.current || !draft.body.trim() || (!id && !topic)) return;
    inFlight.current = true; setSending(true); setError("");
    const value = draftRef.current;
    try {
      await flush();
      for (const image of value.images) await upload(image);
      if (!live.current) return;
      setStatus("正在提交帖子…");
      await backend.circleAction(id ? "reply" : "post", id, reply, id ? 0 : topic, value.body, true,
        { images: value.images, elements: circleTextElements(value.body, topics), bigImage: value.bigImage, account });
      if (!live.current) return;
      // A confirmed submission stays disabled even when local draft cleanup fails.
      setSent(true); setStatus("已提交，以官方审核结果为准");
      pending.current = { topic: id ? 0 : topic, draft: emptyDraft() };
      await flush();
      if (live.current) { onSent(); onClose(); }
    } catch (e) { if (live.current) setError(errorText(e)); }
    finally { inFlight.current = false; if (live.current) setSending(false); }
  }
  function insert(text: string) {
    edit({ ...draftRef.current, body: `${draftRef.current.body}${draftRef.current.body ? "\n" : ""}${text}` });
  }
  function move(index: number, offset: number) {
    const images = [...draftRef.current.images];
    [images[index], images[index + offset]] = [images[index + offset], images[index]];
    edit({ ...draftRef.current, images });
  }
  return <Dialog open onOpenChange={(_, data) => { if (!data.open) void close(); }}><DialogSurface className="compose-dialog circle-compose-dialog"><DialogBody>
    <DialogTitle>{id ? name ? `回复 ${name}` : "评论帖子" : "发布圈子动态"}</DialogTitle>
    <DialogContent><div className="composer" onPaste={(event) => {
      const files = Array.from(event.clipboardData.files).filter((file) => file.type.startsWith("image/"));
      if (files.length) { event.preventDefault(); void addImages(files); }
    }} onDragOver={(event) => event.preventDefault()} onDrop={(event) => {
      event.preventDefault(); if (event.dataTransfer.files.length) void addImages(Array.from(event.dataTransfer.files));
    }}>
      {!id && <label className="circle-topic-select">发布到<select aria-label="发帖话题" disabled={disabled} value={topic} onChange={(event) => {
        const value = Number(event.target.value);
        void flush().then(() => setTopic(value)).catch((e) => setError(errorText(e)));
      }}>{!topics.length && <option value={0}>请先刷新圈子加载话题</option>}{topics.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>}
      <Textarea aria-label="圈子草稿" placeholder={id ? "聊聊你的看法…" : "分享你的科技生活…\n支持粘贴截图，也可以把图片拖进来"} value={draft.body}
        onChange={(_, data) => edit({ ...draftRef.current, body: data.value })} disabled={disabled} resize="vertical" autoFocus
        onKeyDown={(event) => { if (event.ctrlKey && event.key === "Enter") { event.preventDefault(); void send(); } }} />
      <div className="circle-compose-tools">
        <Button size="small" disabled={disabled} onClick={() => input.current?.click()}>＋ 图片</Button>
        <Button size="small" disabled={disabled} onClick={() => setPanel(panel === "emoji" ? "" : "emoji")}>表情</Button>
        <Button size="small" disabled={disabled || !topic} onClick={() => { const value = topics.find((item) => item.id === topic); if (value) insert(`#${value.name}#`); }}>＃ 话题</Button>
        <Button size="small" disabled={disabled} onClick={() => setPanel(panel === "link" ? "" : "link")}>链接</Button>
        <span className="muted tiny">{draft.body.length} 字{draft.images.length ? ` · ${draft.images.length} 张图片` : ""}</span>
        <input ref={input} type="file" aria-label="添加圈子图片" hidden multiple accept="image/png,image/jpeg,image/gif,image/webp" disabled={disabled}
          onChange={(event) => { const files = Array.from(event.target.files || []); event.target.value = ""; void addImages(files); }} />
      </div>
      {panel === "emoji" && <EmojiPicker disabled={disabled} onSelect={(token) => {
        edit({ ...draftRef.current, body: draftRef.current.body + token }); setPanel("");
      }} />}
      {panel === "link" && <div className="circle-compose-link">
        <Input aria-label="链接文字" placeholder="链接文字（可选）" value={linkTitle} disabled={disabled} onChange={(_, data) => setLinkTitle(data.value)} />
        <Input aria-label="链接地址" placeholder="https://…" value={linkUrl} disabled={disabled} onChange={(_, data) => setLinkUrl(data.value)} />
        <Button disabled={disabled || !/^https?:\/\/\S+$/i.test(linkUrl)} onClick={() => {
          insert(linkTitle.trim() ? `[${linkTitle.trim()}](${linkUrl.trim()})` : linkUrl.trim()); setLinkTitle(""); setLinkUrl(""); setPanel("");
        }}>插入</Button>
      </div>}
      {!!draft.images.length && <div className="circle-compose-images" ref={imageList}>{draft.images.map((image, index) => <div className="circle-compose-image" data-image-id={image.id} key={`${image.id}:${index}`}>
        <button className="circle-compose-preview" disabled={!previews[image.id]} aria-label={`查看图片 ${index + 1}`} onClick={() => setPreview(image)}>
          {previews[image.id] ? <img src={previews[image.id]} alt={`待发布图片 ${index + 1}`} /> : <span className="muted tiny">正在读取图片…</span>}
          <span className="circle-image-number">{index + 1}</span>
        </button>
        <Input size="small" aria-label={`图片 ${index + 1} 说明`} placeholder="图片说明（可选）" value={image.caption} disabled={disabled} onChange={(_, data) => edit({ ...draftRef.current,
          images: draftRef.current.images.map((value, position) => position === index ? { ...value, caption: data.value } : value) })} />
        <div className="circle-image-actions">
          <Button size="small" appearance="subtle" aria-label={`前移图片 ${index + 1}`} disabled={disabled || index === 0} onClick={() => move(index, -1)}>←</Button>
          <Button size="small" appearance="subtle" aria-label={`后移图片 ${index + 1}`} disabled={disabled || index === draft.images.length - 1} onClick={() => move(index, 1)}>→</Button>
          <Button size="small" appearance="subtle" aria-label={`移除图片 ${index + 1}`} disabled={disabled} onClick={() => edit({ ...draftRef.current, images: draftRef.current.images.filter((_, position) => position !== index) })}>移除</Button>
        </div>
        <span className="tiny muted" role="status">{uploads[image.id] || "待上传"}</span>
        {uploads[image.id] === "上传失败" && <Button size="small" disabled={disabled} onClick={() => void retry(image)}>重试上传</Button>}
      </div>)}</div>}
      {!id && !!draft.images.length && <Checkbox label="大图模式" checked={draft.bigImage} disabled={disabled} onChange={(_, data) => edit({ ...draftRef.current, bigImage: data.checked === true })} />}
      {error && <p className="inline-error" role="alert">{error}</p>}
      <p role="status" className="muted tiny circle-compose-status">{importing ? "正在保存图片…" : sending ? status.startsWith("正在提交") ? status : "正在上传并提交，请稍候…" : status || "支持图文动态 · 由官方服务审核"}</p>
    </div></DialogContent><DialogActions>
      <Button disabled={sending || importing} onClick={() => void close()}>暂存并关闭</Button>
      <Button appearance="primary" disabled={disabled || !draft.body.trim() || (!id && !topic)} onClick={() => void send()}>{sending ? "处理中…" : id ? "发表回复" : "发布动态"}</Button>
    </DialogActions>
  </DialogBody>
    <Dialog open={!!preview} onOpenChange={(_, data) => { if (!data.open) setPreview(null); }}><DialogSurface className="circle-local-preview"><DialogBody>
      <DialogTitle>图片预览</DialogTitle><DialogContent>{previewUrl ? <img src={previewUrl} alt="待发布图片预览" /> : <span>正在读取图片…</span>}</DialogContent>
      <DialogActions><Button onClick={() => setPreview(null)}>关闭预览</Button></DialogActions>
    </DialogBody></DialogSurface></Dialog>
  </DialogSurface></Dialog>;
}
