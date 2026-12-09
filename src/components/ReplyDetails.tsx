import { useEffect, useState } from "react";
import { Button, DialogBody, DialogContent, DialogSurface, DialogTitle, Spinner } from "@fluentui/react-components";
import { DismissRegular } from "@fluentui/react-icons";
import { backend } from "../bridge";
import { errorText } from "../domain";
import type { Article, Profile } from "../types";
import Comments from "./Comments";
import CircleView from "./CircleView";

export interface ReplyTarget { kind: "news" | "post"; id: number; comment: number }

export default function ReplyDetails({ target, profile, blockedIds, readOnly, onImage, onLogin, onError, onClose, onOriginal, registerFlush }: {
  target: ReplyTarget; profile: Profile; blockedIds: Set<number>; readOnly: boolean;
  onImage: (source: string, display?: string, gallery?: string[]) => void;
  onLogin: () => void; onError: (message: string) => void; onClose: () => void; onOriginal: () => void;
  registerFlush: (flush: () => Promise<void>) => void;
}) {
  const [article, setArticle] = useState<Article | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (target.kind !== "news") return;
    let live = true;
    setArticle(null); setError("");
    void backend.article(target.id).then((value) => { if (live) setArticle(value.data); })
      .catch((error) => { if (live) setError(errorText(error)); });
    return () => { live = false; };
  }, [target.kind, target.id, retry]);
  return <DialogSurface className="reply-details-dialog"><DialogBody>
    <DialogTitle action={<Button appearance="subtle" icon={<DismissRegular />} aria-label="关闭回帖详情" onClick={onClose} />}>回帖详情</DialogTitle>
    <DialogContent>
      {target.kind === "news" && <button className="profile-source reply-original" onClick={onOriginal}><span>查看原文：</span>{article?.item.title || "打开完整新闻"}<span>›</span></button>}
      {error && <div className="inline-error" role="alert">{error}<Button onClick={() => setRetry((value) => value + 1)}>重试</Button></div>}
      {target.kind === "news" ? article ? <Comments article={article} targetId={target.comment} threadOnly profile={profile} refreshKey={0}
        onLogin={onLogin} onError={onError} onImage={onImage} registerFlush={registerFlush} readOnly={readOnly} blockedIds={blockedIds} /> : !error && <Spinner size="small" label="正在读取新闻" />
        : <CircleView initialId={target.id} initialComment={target.comment} threadOnly profile={profile} onImage={onImage} onLogin={onLogin}
          registerFlush={registerFlush} readOnly={readOnly} blockedIds={blockedIds} onOriginal={onOriginal} />}
    </DialogContent>
  </DialogBody></DialogSurface>;
}
