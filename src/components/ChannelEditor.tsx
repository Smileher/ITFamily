import { useState } from "react";
import { Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle } from "@fluentui/react-components";
import { channels } from "../types";

export default function ChannelEditor({ selected, onSave, onSelect, onClose }: { selected: string[]; onSave: (ids: string[]) => void; onSelect: (id: string) => void; onClose: () => void }) {
  const [ids, setIds] = useState([...selected]);
  const [editing, setEditing] = useState(false);
  function move(index: number, direction: number) {
    const next = [...ids];
    [next[index], next[index + direction]] = [next[index + direction], next[index]];
    setIds(next);
  }
  return <Dialog open onOpenChange={(_, data) => { if (!data.open) onClose(); }}><DialogSurface className="channel-editor"><DialogBody>
    <DialogTitle>我的栏目</DialogTitle><DialogContent>
      <div className="channel-editor-heading"><p>{editing ? "调整顺序或移除栏目；最新栏目固定保留" : "点击进入栏目"}</p><Button onClick={() => setEditing((value) => !value)}>{editing ? "完成编辑" : "编辑"}</Button></div>
      <div className="channel-grid">{ids.map((id, index) => {
        const name = channels.find((value) => value.id === id)!.name;
        return <div className={`channel-chip ${id === "news" ? "fixed" : ""}`} key={id}>
          <button disabled={editing && id === "news"} onClick={() => { if (editing) setIds(ids.filter((value) => value !== id)); else { onSave(ids); onSelect(id); } }} aria-label={editing && id !== "news" ? `移除${name}` : name}>{name}{editing && id !== "news" && <span>×</span>}</button>
          {editing && id !== "news" && <div className="channel-move"><button disabled={index === 1} aria-label={`前移${name}`} onClick={() => move(index, -1)}>←</button><button disabled={index === ids.length - 1} aria-label={`后移${name}`} onClick={() => move(index, 1)}>→</button></div>}
        </div>;
      })}</div>
      <h3>更多栏目 <small>点击添加栏目</small></h3><div className="channel-grid more-channels">{channels.filter((value) => !ids.includes(value.id)).map((value) => <button key={value.id} onClick={() => setIds([...ids, value.id])}>＋ {value.name}</button>)}</div>
    </DialogContent><DialogActions><Button onClick={onClose}>取消</Button><Button appearance="primary" onClick={() => onSave(ids)}>保存</Button></DialogActions>
  </DialogBody></DialogSurface></Dialog>;
}
