import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { Button, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, Spinner, Tooltip } from "@fluentui/react-components";
import { ArrowDownloadRegular, ChevronLeftRegular, ChevronRightRegular, DismissRegular, ZoomInRegular, ZoomOutRegular } from "@fluentui/react-icons";

type Transform = { scale: number; x: number; y: number; fit: boolean };
const fitted: Transform = { scale: 1, x: 0, y: 0, fit: true };

export default function ImageViewer({ source, src, loading, error, onLoad, onError, onClose, onSave, index, count, onNavigate }: {
  source: string;
  src: string;
  loading: boolean;
  error: boolean;
  onLoad: () => void;
  onError: () => void;
  onClose: () => void;
  onSave: () => void;
  index: number;
  count: number;
  onNavigate: (index: number) => void;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const [bounds, setBounds] = useState({ width: 0, height: 0 });
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [transform, setTransform] = useState(fitted);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ id: number; x: number; y: number; origin: Transform } | null>(null);
  const suppressClick = useRef(false);
  const helpId = useId();
  const ready = size.width > 0 && bounds.width > 0 && bounds.height > 0 && !error;
  const fitScale = ready ? Math.min(1, Math.max(1, bounds.width - 48) / size.width, Math.max(1, bounds.height - 48) / size.height) : 1;
  // Very long images may need less than 10% to fit; always keep that scale reachable.
  const minScale = Math.min(0.1, fitScale);
  const maxScale = 8;
  const constrain = useCallback((value: Transform): Transform => {
    if (value.fit) return { ...fitted, scale: fitScale };
    const maxX = Math.max(0, (size.width * value.scale - bounds.width) / 2);
    const maxY = Math.max(0, (size.height * value.scale - bounds.height) / 2);
    return { ...value, x: Math.max(-maxX, Math.min(maxX, value.x)), y: Math.max(-maxY, Math.min(maxY, value.y)) };
  }, [size, bounds, fitScale]);
  const current = constrain(transform);
  const canPan = ready && (size.width * current.scale > bounds.width || size.height * current.scale > bounds.height);

  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    element.focus({ preventScroll: true });
    const observer = new ResizeObserver(() => setBounds({ width: element.clientWidth, height: element.clientHeight }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Reset only image state; keeping the surface mounted avoids backdrop/focus flashes.
  useLayoutEffect(() => {
    setSize({ width: 0, height: 0 });
    setTransform(fitted);
    setDragging(false);
    drag.current = null;
    suppressClick.current = false;
    viewport.current?.focus({ preventScroll: true });
  }, [source]);

  const zoom = useCallback((value: number, relative: boolean, clientX?: number, clientY?: number) => {
    if (!ready) return;
    const rect = viewport.current!.getBoundingClientRect();
    const anchorX = clientX === undefined ? 0 : clientX - rect.left - rect.width / 2;
    const anchorY = clientY === undefined ? 0 : clientY - rect.top - rect.height / 2;
    setTransform((previous) => {
      const start = constrain(previous);
      const scale = Math.max(minScale, Math.min(maxScale, relative ? start.scale * value : value));
      // Preserve the image point under the mouse, then stop at the image edges.
      return constrain({ scale, x: anchorX - (anchorX - start.x) * scale / start.scale, y: anchorY - (anchorY - start.y) * scale / start.scale, fit: false });
    });
  }, [ready, constrain, minScale]);

  useEffect(() => {
    const element = viewport.current!;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      if (!event.deltaY) return;
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element.clientHeight : 1;
      const delta = Math.max(-120, Math.min(120, event.deltaY * unit));
      zoom(Math.exp(-delta * 0.002), true, event.clientX, event.clientY);
    };
    // React's delegated wheel listener is passive; this listener also prevents page zoom/scroll.
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, [zoom]);

  function endDrag(event: ReactPointerEvent<HTMLImageElement>) {
    if (drag.current?.id !== event.pointerId) return;
    drag.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }

  return <DialogSurface className="image-dialog" backdrop={{ className: "image-backdrop" }} onKeyDownCapture={(event) => {
    if (count <= 1 || !["ArrowLeft", "ArrowRight"].includes(event.key) || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault(); event.stopPropagation();
    const next = index + (event.key === "ArrowLeft" ? -1 : 1);
    if (next >= 0 && next < count) onNavigate(next);
  }}>
    <DialogBody className="image-dialog-body">
      <DialogTitle action={<Button appearance="subtle" icon={<DismissRegular />} aria-label="关闭图片" onClick={onClose} />}>查看图片</DialogTitle>
      <DialogContent className="image-dialog-content">
        <div ref={viewport} className={`image-view${canPan ? " can-pan" : ""}${dragging ? " is-dragging" : ""}`} tabIndex={0} role="region" aria-label="图片查看区域" aria-describedby={helpId} aria-busy={loading}
          onKeyDown={(event) => {
            if (["+", "=", "-", "0"].includes(event.key)) {
              event.preventDefault();
              if (event.key === "0") setTransform(fitted);
              else zoom(event.key === "-" ? 1 / 1.2 : 1.2, true);
            } else if (canPan && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) {
              event.preventDefault();
              const x = event.key === "ArrowLeft" ? 40 : event.key === "ArrowRight" ? -40 : 0;
              const y = event.key === "ArrowUp" ? 40 : event.key === "ArrowDown" ? -40 : 0;
              setTransform((value) => {
                const start = constrain(value);
                return constrain({ ...start, x: start.x + x, y: start.y + y, fit: false });
              });
            }
          }}>
          <img key={source} src={src} alt="文章或评论中的图片" draggable={false} title="单击切换原始大小与适合窗口"
            style={{ width: size.width ? size.width * current.scale : undefined, height: size.height ? size.height * current.scale : undefined, visibility: ready ? "visible" : "hidden", transform: `translate(-50%, -50%) translate(${current.x}px, ${current.y}px)` }}
            onLoad={(event) => { setSize({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight }); onLoad(); }}
            onError={onError}
            onClick={() => { if (!suppressClick.current && ready) setTransform(current.fit ? { scale: 1, x: 0, y: 0, fit: false } : fitted); }}
            onPointerDown={(event) => {
              suppressClick.current = false;
              if (event.button !== 0 || !canPan) return;
              event.preventDefault();
              drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, origin: current };
              event.currentTarget.setPointerCapture(event.pointerId);
              setDragging(true);
            }}
            onPointerMove={(event) => {
              const start = drag.current;
              if (!start || start.id !== event.pointerId) return;
              const x = event.clientX - start.x;
              const y = event.clientY - start.y;
              if (Math.hypot(x, y) < 3 && !suppressClick.current) return;
              suppressClick.current = true;
              setTransform(constrain({ ...start.origin, x: start.origin.x + x, y: start.origin.y + y, fit: false }));
            }}
            onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag} />
          {(loading || (!size.width && !error)) && <div className="image-loading"><Spinner size="tiny" label="正在读取图片" /></div>}
          {error && <span className="image-load-error" role="alert">图片暂时无法显示，请关闭后重试</span>}
          {count > 1 && <div className="image-navigation">
            <Button icon={<ChevronLeftRegular />} aria-label="上一张图片" disabled={index === 0} onClick={() => onNavigate(index - 1)} />
            <output aria-live="polite">{index + 1} / {count}</output>
            <Button icon={<ChevronRightRegular />} aria-label="下一张图片" disabled={index === count - 1} onClick={() => onNavigate(index + 1)} />
          </div>}
        </div>
      </DialogContent>
      <div className="image-footer">
        <DialogActions className="image-actions">
          <div className="image-zoom-controls">
            <Tooltip content="缩小（−）" relationship="label"><Button appearance="subtle" icon={<ZoomOutRegular />} aria-label="缩小图片" disabled={!ready || current.scale <= minScale} onClick={() => zoom(1 / 1.2, true)} /></Tooltip>
            <output className="image-scale" aria-label="图片缩放比例">{ready ? `${Number((current.scale * 100).toFixed(1))}%` : "—"}</output>
            <Tooltip content="放大（+）" relationship="label"><Button appearance="subtle" icon={<ZoomInRegular />} aria-label="放大图片" disabled={!ready || current.scale >= maxScale} onClick={() => zoom(1.2, true)} /></Tooltip>
          </div>
          <div className="image-size-controls">
            <Button appearance={current.fit ? "secondary" : "subtle"} aria-pressed={current.fit} disabled={!ready} onClick={() => setTransform(fitted)}>适合窗口</Button>
            <Button appearance={!current.fit && current.scale === 1 ? "secondary" : "subtle"} aria-pressed={!current.fit && current.scale === 1} disabled={!ready} onClick={() => zoom(1, false)}>原始大小</Button>
          </div>
          <Button className="image-save" icon={<ArrowDownloadRegular />} onClick={onSave}>保存图片</Button>
        </DialogActions>
        <div className="image-help"><span id={helpId}>{count > 1 ? "← / → 切换图片 · " : ""}滚轮缩放 · 放大后拖动 · + / − 缩放 · 0 适合窗口</span><span className="image-dimensions">{ready ? `${size.width} × ${size.height}` : ""}</span></div>
      </div>
    </DialogBody>
  </DialogSurface>;
}
