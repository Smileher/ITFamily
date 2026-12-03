import { useEffect, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { Button } from "@fluentui/react-components";
import { ArrowSyncRegular, ArrowUpRightRegular, CheckmarkCircleRegular, ColorRegular, TextFontRegular, PersonRegular, StorageRegular, InfoRegular, TagRegular, AlertRegular } from "@fluentui/react-icons";
import { backend, native } from "../bridge";
import { listen } from "@tauri-apps/api/event";
import { bytesLabel, errorText } from "../domain";
import type { Profile, Settings, Stats, UpdateCheck } from "../types";
import appLogo from "../assets/app.svg";

const categories = [
  ["appearance", "外观", ColorRegular], ["reading", "阅读", TextFontRegular],
  ["account", "账号", PersonRegular], ["notifications", "通知", AlertRegular], ["storage", "存储", StorageRegular], ["diagnostics", "诊断", InfoRegular], ["about", "关于", InfoRegular],
] as const;
type Category = typeof categories[number][0];
export default function SettingsView({ settings, channel, version, onChange, onReset, onError, onConfirm, profile, onLogin, onBlacklist, notificationStatus, initialCategory, onThemeChange }: {
  settings: Settings; channel: string; version: string;
  onChange: (patch: Partial<Settings>) => void; onReset: () => Promise<void>;
  onError: (text: string) => void; onConfirm: (title: string, action: () => Promise<void>) => void;
  profile: Profile; onLogin: () => void; onBlacklist: () => void;
  onThemeChange: (theme: Settings["theme"], event: ReactMouseEvent<HTMLButtonElement>) => void;
  notificationStatus?: string;
  initialCategory?: "notifications";
}) {
  const [category, setCategory] = useState<Category>(initialCategory || "appearance");
  const [update, setUpdate] = useState<UpdateCheck | null>(null);
  const [updateBusy, setUpdateBusy] = useState(false);
  const [updateStatus, setUpdateStatus] = useState("");
  async function checkUpdates() {
    setUpdateBusy(true); setUpdate(null); setUpdateStatus("正在检查最新版本…");
    try {
      const result = await backend.checkUpdates();
      setUpdate(result);
      setUpdateStatus(result.mode === "store" ? "已打开 Microsoft Store，请在商店中获取更新。" : result.available ? `发现新版本 v${result.version}` : `当前 v${version} 已是最新版本。`);
    } catch (error) { setUpdateStatus(`检查失败：${errorText(error)}`); }
    finally { setUpdateBusy(false); }
  }
  async function installUpdate() {
    if (!update?.canInstall) return;
    setUpdateBusy(true); setUpdateStatus(`正在下载并校验 v${update.version}，完成后将静默安装并重新打开客户端…`);
    try { await backend.installUpdate(update.version); setUpdateStatus("已交给安装器，请等待客户端重新打开。"); }
    catch (error) { setUpdateStatus(`更新失败：${errorText(error)}，可重新检查后再试。`); setUpdate(null); }
    finally { setUpdateBusy(false); }
  }
  const [testKind, setTestKind] = useState("messages");
  const [testDelayed, setTestDelayed] = useState(false);
  const [testBusy, setTestBusy] = useState(false);
  const [testStatus, setTestStatus] = useState("");
  const [diagnosticBusy, setDiagnosticBusy] = useState(false);
  const [diagnosticStatus, setDiagnosticStatus] = useState("");
  const diagnosticAction = async (action: "export" | "open" | "clear") => {
    setDiagnosticBusy(true);
    try {
      if (action === "export") setDiagnosticStatus(await backend.exportDiagnostics() ? "诊断包已导出，可将 ZIP 文件附在问题反馈中。" : "已取消导出。");
      else if (action === "open") { await backend.openDiagnostics(); setDiagnosticStatus("已打开日志目录。"); }
      else { await backend.clearDiagnostics(); setDiagnosticStatus("诊断日志已清空，后续事件会重新记录。"); }
    } catch (error) { setDiagnosticStatus("操作未完成，请重试。"); onError(errorText(error)); }
    finally { setDiagnosticBusy(false); }
  };
  const [stats, setStats] = useState<Stats | null>(null);
  const [tailPreview, setTailPreview] = useState("正在读取官方预览…");
  const [detectedModel, setDetectedModel] = useState("");
  const reload = () => { void backend.stats().then(setStats).catch((error) => onError(errorText(error))); };
  useEffect(reload, []);
  useEffect(() => { if (initialCategory) setCategory(initialCategory); }, [initialCategory]);
  useEffect(() => {
    if (!native) return;
    let live = true;
    let dispose: (() => void) | undefined;
    void backend.noticeStatus().then((value) => { if (live && value.testResult) setTestStatus(value.testResult); }).catch(() => {});
    void listen<string>("notification-test-result", (event) => { if (live) setTestStatus(event.payload); })
      .then((unlisten) => { if (live) dispose = unlisten; else unlisten(); }).catch(() => {});
    return () => { live = false; dispose?.(); };
  }, []);
  useEffect(() => {
    if (category !== "account") return;
    let live = true;
    void backend.deviceTail(settings.deviceTailMode).then((value) => {
      if (!live) return;
      const name = value.official.deviceName || "官方服务未返回机型";
      setDetectedModel(value.detectedModel || "");
      setTailPreview(settings.deviceTailMode === "official" ? "服务端自动识别（未指定机型）" : name);
    }).catch((e) => { if (live) setTailPreview(errorText(e)); });
    return () => { live = false; };
  }, [category, settings.deviceTailMode]);
  const clear = async (kind: "cache" | "history" | "draft") => { await backend.clear(kind); reload(); };
  function toggle(key: keyof Settings, title: string, description: string, disabled = false) {
    return <div className="setting-row" key={key}><div><strong>{title}</strong><p>{description}</p></div>
      <input className="setting-switch" type="checkbox" role="switch" aria-label={title}
        checked={Boolean(settings[key])} disabled={disabled} onChange={(event) => onChange({ [key]: event.target.checked })} />
    </div>;
  }
  async function sendTest() {
    setTestBusy(true); setTestStatus("");
    try {
      await backend.testNotification(testKind, testDelayed);
      setTestStatus(testDelayed ? "已安排，8 秒后发送。现在可以关闭窗口；请保持后台通知开启。" : "测试通知已交给系统，请检查通知中心并点击验证跳转。");
    } catch (error) { setTestStatus(errorText(error)); onError(errorText(error)); }
    finally { setTestBusy(false); }
  }
  return <section className="settings-page">
    <div className="page-heading"><span className="eyebrow">偏好与管理</span><h1>设置</h1><p>让阅读更适合你</p></div>
    <div className="settings-layout">
      <nav className="settings-sections" aria-label="设置分类">
        {categories.map(([id, name, Icon]) => <button key={id} aria-current={category === id ? "page" : undefined}
          onClick={() => setCategory(id)}><Icon /><span>{name}</span><span className="settings-chevron">›</span></button>)}
        <span className="settings-version">第三方 · 非官方<br />v{version}</span>
      </nav>
      <div className="settings-content" key={category}>
        <h2>{categories.find(([id]) => id === category)?.[1]}</h2>
        {category === "appearance" && <>
          <p className="settings-description">清晰的层次，舒适的显示密度。</p>
          <div className="setting-group">
            <div className="setting-row"><div><strong>应用主题</strong><p>单独选择主题，或跟随系统</p></div>
              <div className="theme-options" aria-label="应用主题">{([ ["system", "跟随系统"], ["light", "浅色"], ["dark", "深色"] ] as const).map(([value, title]) =>
                <button key={value} aria-pressed={settings.theme === value} onClick={(event) => onThemeChange(value, event)}><i className={`theme-swatch ${value}`} />{title}</button>)}</div>
            </div>
            {toggle("compact", "紧凑列表", "在同一窗口中显示更多资讯")}
            {([ ["uiFont", "界面字体"], ["bodyFont", "正文字体"] ] as const).map(([key, title]) =>
              <div className="setting-row" key={key}><div><strong>{title}</strong><p>使用已安装字体，缺失时由系统回退</p></div>
                <select className="setting-select" aria-label={title} value={settings[key]} onChange={(event) => onChange({ [key]: event.target.value })}>
                  {["system", "Microsoft YaHei UI", "SimSun", "Segoe UI"].map((font) => <option key={font} value={font}>{font === "system" ? "跟随系统" : font}</option>)}
                </select></div>)}
          </div>
          <div className="settings-preview"><span className="eyebrow">阅读预览</span><h3>爱科技，爱这里。</h3><p style={{ fontSize: settings.fontSize, lineHeight: settings.lineHeight }}>从每一个新发现开始，让科技成为生活的一部分。</p></div>
        </>}
        {category === "reading" && <>
          <p className="settings-description">正文、图片与评论的阅读习惯。</p>
          <div className="setting-group">
            <div className="setting-row"><div><strong>正文字号</strong><p>调整文章内容大小</p></div><select className="setting-select" aria-label="正文字号" value={settings.fontSize} onChange={(event) => onChange({ fontSize: Number(event.target.value) })}>{[14, 15, 16, 17, 18, 20, 22, 24].map((n) => <option key={n} value={n}>{n} px</option>)}</select></div>
            <div className="setting-row"><div><strong>正文行距</strong><p>调整长文的阅读密度</p></div><select className="setting-select" aria-label="正文行距" value={settings.lineHeight} onChange={(event) => onChange({ lineHeight: Number(event.target.value) })}>{[1.5, 1.7, 1.9, 2.1, 2.4].map((n) => <option key={n} value={n}>{n} 倍</option>)}</select></div>
            {toggle("showImages", "显示资讯缩略图", "关闭后列表使用纯文字排版")}
            {toggle("articleImages", "显示文章图片", "关闭后正文使用纯文字阅读")}
            {toggle("autoOpenArticle", "桌面自动打开首篇资讯", "进入频道时打开首篇内容")}
            {toggle("showCommentComposer", "显示评论区写评论按钮", "关闭后可通过阅读工具栏或回复按钮发表评论")}
            {toggle("pinnedCard", "置顶资讯卡片", "独立呈现官方置顶内容")}
            {toggle("circleGrid", "圈子图片网格", "关闭后使用大图逐张展示")}
          </div>
        </>}
        {category === "account" && <>
          <p className="settings-description">官方账号、授权与互动权限。</p>
          <div className="setting-group">
            <div className="setting-row"><div><strong>IT之家账号</strong><p>{profile.id ? profile.nick : "未登录"} · 官方扫码或账号登录</p></div><Button onClick={onLogin}>{profile.id ? "重新授权" : "登录"}</Button></div>
            <div className="setting-row"><div><strong>黑名单管理</strong><p>与官方账号同步屏蔽列表</p></div><Button onClick={onBlacklist}>管理</Button></div>
            {toggle("rememberLogin", "保持登录", "在本机加密保存授权；关闭后仅保留本次会话")}
            {toggle("validateSessionOnStart", "启动时验证登录状态", "网络异常时保留本地授权")}
            {toggle("readOnly", "只读模式", "禁用评论、点赞、收藏和屏蔽等写入操作")}
            <div className="setting-row tail-setting-row"><div><strong><TagRegular /> 机型小尾巴</strong><p>官方服务预览；最终显示以发布后的官方结果为准</p></div><span className="tail-preview-chip">{tailPreview}</span></div>
            <div className="setting-row"><div><strong>尾巴模式</strong><p>{detectedModel ? `识别型号：${detectedModel}；选择后随评论和帖子发送` : "仅提供 Windows 标识及真实识别的本机型号"}</p></div><select className="setting-select" aria-label="尾巴模式" value={settings.deviceTailMode} onChange={(event) => onChange({ deviceTailMode: event.target.value as Settings["deviceTailMode"] })}><option value="official">跟随官方默认</option><option value="windows">Windows 客户端</option><option value="detected">识别本机型号</option></select></div>
          </div>
        </>}
        {category === "notifications" && <>
          <div className={`notification-overview ${settings.notificationsEnabled ? "is-enabled" : ""}`}>
            <span className="notification-overview-icon"><AlertRegular /></span>
            <div><span className="eyebrow">消息，不必一直守着</span><h3>关掉窗口，也不错过新消息</h3><p>同步 IT之家官方选定的新闻与账号未读消息，通过系统通知提醒你。</p></div>
            <span className="notification-state"><i />{!settings.notificationsEnabled ? "通知已关闭" : settings.backgroundNotifications ? "后台通知已开启" : "仅窗口打开时"}</span>
            <div className="notification-flow"><span>官方新闻与消息</span><b>→</b><span>轻量后台检查</span><b>→</b><span>系统通知</span></div>
          </div>
          <div className="setting-group">
            {toggle("notificationsEnabled", "通知总开关", "约每两分钟检查一次。首次开启只记录当前内容，不补发历史通知。")}
            {toggle("backgroundNotifications", "关闭窗口后继续接收通知", "关闭窗口后释放网页，仅保留占用少量内存的轻量后台进程，用于新闻和消息提醒。完全退出客户端后停止。", !settings.notificationsEnabled)}
          </div>
          <h3 className="notification-section-title">接收哪些内容</h3>
          <div className="setting-group">
            {toggle("notifyNews", "官方热点推送", "由 IT之家服务端选定。Windows 支持标题、摘要及可用图片；macOS、Linux 使用文字通知。", !settings.notificationsEnabled)}
            {toggle("notifyReplies", "评论与帖子回复", "登录后检查新闻评论和圈子回复，未读数增加时提醒；回复摘要可能显示在系统通知中心。", !settings.notificationsEnabled)}
            {toggle("notifyMessages", "会话与系统消息", "登录后检查官方会话和系统通知的未读数，只提示有新消息，点击后查看正文。", !settings.notificationsEnabled)}
          </div>
          <div className="notification-account-note"><InfoRegular /><p>{profile.id ? `当前账号：${profile.nick}。` : "新闻无需登录；回复、会话与系统消息需要登录。"}后台检查不会自动标记已读。尚未确认独立的“@我”通知接口，暂不单独提供此类别。</p>{!profile.id && <Button size="small" onClick={onLogin}>登录账号</Button>}</div>
          <div className="notification-test-panel">
            <div className="notification-test-heading"><CheckmarkCircleRegular /><div><h3>试一条，确认能收到</h3><p>检查通知展示、关闭窗口后接收，以及点击通知后的跳转。</p></div></div>
            <div className="notification-test-controls"><label>测试内容<select className="setting-select" aria-label="通知测试类型" value={testKind} onChange={(event) => setTestKind(event.target.value)}><option value="news">官方新闻</option><option value="news-replies">新闻回复</option><option value="circle-replies">圈子回复</option><option value="messages">会话与系统消息</option></select></label><Button appearance="primary" disabled={testBusy} onClick={() => void sendTest()}>{testBusy ? "正在发送…" : "发送测试通知"}</Button></div>
            <label className="notification-delay"><input type="checkbox" checked={testDelayed} onChange={(event) => setTestDelayed(event.target.checked)} />8 秒后发送，方便关闭窗口测试</label>
            {testDelayed && (!settings.notificationsEnabled || !settings.backgroundNotifications) && <p className="notification-test-warning">后台通知当前未开启，关闭窗口会退出客户端，延迟测试也会停止。</p>}
            <p className="notification-test-status" role="status">{testStatus || "测试通知会标注“测试”。发送本身不改变开关或未读状态，点击后遵循消息中心已读设置；新闻测试读取今日官方推送。"}</p>
          </div>
          <div className="notification-footnote"><p>{notificationStatus || "系统通知权限、免打扰及专注模式可能影响展示。"}</p><p>托盘 / 菜单栏可重新打开或完全退出。系统睡眠期间暂停检查，唤醒后继续；实际内存占用随系统与运行状态变化。不随系统自动启动。</p></div>
        </>}
        {category === "storage" && <>
          <p className="settings-description">可下载内容与本机记录分别管理。</p>
          <div className="storage-summary"><StorageRegular /><div><strong>{stats ? bytesLabel(stats.cacheBytes) : "正在统计…"}</strong><span>图片与文章磁盘缓存</span></div></div>
          <div className="setting-group">
            <div className="setting-row"><div><strong>图片和文章缓存</strong><p>清理时保留配置、收藏和草稿</p></div><Button onClick={() => onConfirm("清理可重新下载的缓存？", () => clear("cache"))}>清理缓存</Button></div>
            <div className="setting-row"><div><strong>缓存上限</strong><p>磁盘上限，达到后清理较久未使用的内容</p></div><select className="setting-select" aria-label="缓存上限" value={settings.cacheLimitMb} onChange={(event) => onChange({ cacheLimitMb: Number(event.target.value) })}>{[64, 128, 256, 512, 1024, 2048].map((n) => <option key={n} value={n}>{n} MB</option>)}</select></div>
            <div className="setting-row"><div><strong>浏览记录</strong><p>{stats?.historyCount || 0} 条本机记录，最多保留 2000 条</p></div><Button onClick={() => onConfirm("清空这台电脑上的浏览记录？", () => clear("history"))}>清空记录</Button></div>
            <div className="setting-row"><div><strong>未发送草稿</strong><p>只清理当前账号的全部未发送草稿</p></div><Button onClick={() => onConfirm("删除当前账号的全部未发送草稿？", () => clear("draft"))}>删除草稿</Button></div>
            <div className="setting-row"><div><strong>恢复默认设置</strong><p>保留原配置备份，收藏和历史不受影响</p></div><Button onClick={() => onConfirm("恢复默认设置并保留配置备份？", onReset)}>恢复默认</Button></div>
          </div>
        </>}
        {category === "diagnostics" && <>
          <p className="settings-description">遇到问题时，导出诊断包协助排查。日志保存在本机，不会自动上传。</p>
          <div className="setting-group">
            <div className="setting-row"><div><strong>导出诊断日志包</strong><p>包含版本、平台、WebView 版本和错误类型；不含账号、Cookie、正文、草稿或数据库。</p></div><Button disabled={!native || diagnosticBusy} onClick={() => void diagnosticAction("export")}>导出诊断包</Button></div>
            <div className="setting-row"><div><strong>本地日志</strong><p>每个文件最多 1 MiB，最多保留 5 个文件，达到上限后自动淘汰旧日志。</p></div><Button disabled={!native || diagnosticBusy} onClick={() => void diagnosticAction("open")}>打开日志目录</Button></div>
            <div className="setting-row"><div><strong>清空诊断日志</strong><p>仅清理诊断日志，保留设置、登录状态和阅读数据。</p></div><Button disabled={!native || diagnosticBusy} onClick={() => onConfirm("清空本机诊断日志？", () => diagnosticAction("clear"))}>清空日志</Button></div>
          </div>
          <p className="muted" role="status">{!native ? "请在桌面客户端使用诊断功能。" : diagnosticBusy ? "正在处理…" : diagnosticStatus}</p>
        </>}
        {category === "about" && <>
          <div className="about-card"><img src={appLogo} className="app-logo" alt="客户端图标" /><div><strong>ITFamily</strong><p>v{version} · {channel === "store" ? "Microsoft Store 版" : channel === "installed" ? "Windows 安装版" : channel === "macos" ? "macOS Apple Silicon 版" : channel === "linux" ? "Linux x64 预览版" : channel === "preview" ? "浏览器预览" : channel === "standalone" ? "Windows 便携版" : "本地开发构建"}</p></div></div>
          <p className="about-note">ITFamily 是 IT之家的第三方、非官方客户端，与 IT之家及软媒无隶属关系。内容与相关品牌归原权利人所有。</p>
          <div className="about-links">
            <Button icon={<ArrowUpRightRegular />} onClick={() => void backend.external("https://www.ithome.com/").catch((error) => onError(errorText(error)))}>IT之家官网</Button>
            <Button icon={<ArrowUpRightRegular />} onClick={() => void backend.external("https://smileher.github.io/ITFamily/").catch((error) => onError(errorText(error)))}>产品网站</Button>
            <Button icon={<ArrowSyncRegular />} disabled={updateBusy} onClick={() => void checkUpdates()}>{updateBusy ? "正在处理…" : "检查更新"}</Button>
          </div>
          <div className="muted about-update"><CheckmarkCircleRegular />{channel === "store" ? "更新由 Microsoft Store 管理。" : channel === "installed" ? "每次点击都会检查新版；确认后通过签名校验并静默安装。" : "每次点击都会检查新版。便携版需手动下载；推荐商店版或 Windows 安装版，可静默更新。"}</div>
          {updateStatus && <div className="about-update-result" role="status"><strong>{updateStatus}</strong>{update?.available && <>
            <p>{update.canInstall ? "更新时客户端将关闭，请先保存手头内容。" : update.mode === "installed" ? "此版本尚未提供本机架构的安装更新包，可先查看下载。" : "当前版本需手动下载替换。推荐商店版或 Windows 安装版，可静默更新。"}</p>
            {update.canInstall && <Button appearance="primary" disabled={updateBusy} onClick={() => void installUpdate()}>下载并静默更新</Button>}
            <Button disabled={updateBusy} onClick={() => void backend.external(update.url).catch((error) => onError(errorText(error)))}>查看新版</Button>
          </>}</div>}
        </>}
      </div>
    </div>
  </section>;
}
