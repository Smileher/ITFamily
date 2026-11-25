import { useEffect, useRef, useState } from "react";
import { Button } from "@fluentui/react-components";
import { ArrowLeftRegular, ArrowSyncRegular } from "@fluentui/react-icons";
import { backend, native } from "../bridge";
import { errorText } from "../domain";

export type OfficialPageKind = "mall" | "assets" | "tasks" | "contributions" | "feedback";
const titles: Record<OfficialPageKind, string> = { mall: "之家商城", assets: "我的资产", tasks: "金币任务", contributions: "我的投稿", feedback: "帮助与反馈" };
// Serialize open/close across page unmounts so a late open cannot cover a new page.
let operations: Promise<unknown> = Promise.resolve();
function enqueue(action: () => Promise<void>) { const next = operations.catch(() => {}).then(action); operations = next; return next; }

export default function OfficialPage({ kind, onBack }: { kind: OfficialPageKind; onBack: () => void }) {
  const slot = useRef<HTMLDivElement>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const element = slot.current;
    if (!element || !native) return;
    let live = true, opened = false, frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const rect = element.getBoundingClientRect();
        if (!live || rect.width < 1 || rect.height < 1) return;
        const action = opened ? "resize" : "open";
        opened = true;
        void enqueue(() => backend.embeddedOfficial(action, kind, { x: rect.x, y: rect.y, width: rect.width, height: rect.height })).catch((e) => { if (live) setError(errorText(e)); });
      });
    };
    const observer = new ResizeObserver(update);
    observer.observe(element);
    window.addEventListener("resize", update);
    update();
    return () => { live = false; cancelAnimationFrame(frame); observer.disconnect(); window.removeEventListener("resize", update); void enqueue(() => backend.embeddedOfficial("close", kind)).catch(() => {}); };
  }, [kind]);
  return <section className="embedded-page official-page" aria-label={titles[kind]}>
    <header className="embedded-heading"><Button appearance="subtle" icon={<ArrowLeftRegular />} onClick={onBack}>返回我的</Button><h1>{titles[kind]}</h1>
      <Button appearance="subtle" icon={<ArrowSyncRegular />} aria-label="刷新官方页面" onClick={() => { setError(""); void enqueue(() => backend.embeddedOfficial("reload", kind)).catch((e) => setError(errorText(e))); }} /></header>
    {error && <p className="inline-error" role="alert">{error}</p>}
    <div className="official-webview-slot" ref={slot}>{!native && <p className="empty-inline">请在桌面客户端查看内置官方页面。</p>}</div>
  </section>;
}
