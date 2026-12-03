import fs from "node:fs/promises";
import path from "node:path";
const root = path.resolve(import.meta.dirname, "..");
const out = path.join(root, "site/dist");
const pkg = JSON.parse(
  await fs.readFile(path.join(root, "package.json"), "utf8"),
);
const repo = "https://github.com/Smileher/ITFamily";
const esc = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
let release = null;
if (!process.env.ITHOME_SITE_OFFLINE) {
  try {
    const response = await fetch(
      "https://api.github.com/repos/Smileher/ITFamily/releases",
      {
        headers: {
          Accept: "application/vnd.github+json",
          ...(process.env.GH_TOKEN
            ? { Authorization: `Bearer ${process.env.GH_TOKEN}` }
            : {}),
        },
        signal: AbortSignal.timeout(10000),
      },
    );
    if (response.ok) {
      const values = await response.json();
      release = values.find((value) => !value.draft && value.assets?.some((asset) => /^ITFamily_\d+\.\d+\.\d+_(?:x64|arm64)_portable\.zip$/.test(asset.name))) || null;
    }
  } catch {}
}
await fs.mkdir(out, { recursive: true });
await fs.mkdir(path.join(out, "en"), { recursive: true });
await fs.mkdir(path.join(out, "assets"), { recursive: true });
await fs.copyFile(
  path.join(root, "src/assets/app.svg"),
  path.join(out, "assets/app.svg"),
);
await fs.copyFile(
  path.join(root, "site/style.css"),
  path.join(out, "assets/style.css"),
);
for (const language of ["zh", "en"]) {
  for (const theme of ["light", "dark"]) {
    const name = `store-${language}-${theme}.svg`;
    await fs.copyFile(path.join(root, "site/assets", name), path.join(out, "assets", name));
  }
}
await fs.copyFile(path.join(root, "site/downloads.js"), path.join(out, "assets/downloads.js"));
let screenshot = false;
try {
  await fs.copyFile(
    path.join(root, "site/assets/desktop.png"),
    path.join(out, "assets/desktop.png"),
  );
  screenshot = true;
} catch {}
let mobile = false;
try {
  await fs.copyFile(
    path.join(root, "site/assets/mobile.png"),
    path.join(out, "assets/mobile.png"),
  );
  mobile = true;
} catch {}
for (const en of [false, true]) {
  const prefix = en ? "../" : "";
  const title = en ? "ITFamily · Unofficial IT Home Client" : "ITFamily · IT之家第三方客户端";
  const nav = `<nav><a class="brand" href="${en ? "../en/" : "./"}"><img src="${prefix}assets/app.svg" alt=""><strong>${title}</strong></a><div><a href="#download">${en ? "Download" : "下载"}</a><a href="${repo}" target="_blank" rel="noopener">GitHub ↗</a><a href="${en ? "../" : "en/"}">${en ? "中文" : "EN"}</a><button id="theme" aria-label="${en ? "Toggle theme" : "切换明暗主题"}">◐</button></div></nav>`;
  const version = release?.tag_name || `v${pkg.version}`;
  const download =
    release?.html_url &&
    release.html_url.toLowerCase().startsWith(repo.toLowerCase() + "/releases/")
      ? release.html_url
      : repo + "/releases";
  const assets = (release?.assets || []).filter((asset) => {
    const version = release?.tag_name?.replace(/^v/, "");
    return asset.name.startsWith(`ITFamily_${version}_`) &&
      /^ITFamily_\d+\.\d+\.\d+_(?:(?:x64|arm64)_(?:portable\.zip|setup\.exe)|mac_arm64\.dmg|linux_x64\.(?:deb|AppImage))$/.test(asset.name) &&
      asset.browser_download_url.startsWith(`${repo}/releases/download/${release.tag_name}/`);
  });
  const option = (suffix, label) => {
    const asset = assets.find((asset) => asset.name.endsWith(suffix));
    return asset
      ? `<a class="download-option" href="${esc(asset.browser_download_url)}"><span>${label}</span><span>${(asset.size / 1024 / 1024).toFixed(1)} MB ↓</span></a>`
      : `<div class="download-option unavailable"><span>${label}</span><span>${en ? "Not released yet" : "暂未发布"}</span></div>`;
  };
  const windows = `<a class="store-download" href="https://apps.microsoft.com/detail/9PL7J9WNJTJC" target="_blank" rel="noopener" aria-label="${en ? "Get it from Microsoft Store" : "从 Microsoft Store 获取"}"><span><strong>Microsoft Store</strong><small>${en ? "Recommended · Automatic updates" : "推荐 · 自动更新，无需手动替换"}</small></span><span class="store-badge"><img class="store-image-light" src="${prefix}assets/store-${en ? "en" : "zh"}-light.svg" alt="${en ? "Get it from Microsoft Store" : "从 Microsoft Store 获取"}" width="132" height="36"><img class="store-image-dark" src="${prefix}assets/store-${en ? "en" : "zh"}-dark.svg" alt="" width="132" height="36"></span></a><h3 class="download-group-label">${en ? "Installer · Signed, silent in-app updates" : "安装版 · 签名校验，应用内静默更新"}</h3>` +
    option("_x64_setup.exe", en ? "Windows x64 · Installer" : "Windows x64 · 安装版") +
    option("_arm64_setup.exe", en ? "Windows ARM64 · Installer" : "Windows ARM64 · 安装版") +
    `<h3 class="download-group-label">${en ? "Portable · Manual updates" : "便携版 · 免安装，手动更新"}</h3>` +
    option("_x64_portable.zip", en ? "Windows x64 · Portable ZIP" : "Windows x64 · 便携 ZIP") +
    option("_arm64_portable.zip", en ? "Windows ARM64 · Portable ZIP" : "Windows ARM64 · 便携 ZIP");
  const mac = option("_mac_arm64.dmg", "macOS · Apple Silicon · DMG");
  const linux = `<p>${en ? "x64 preview. Requires a desktop Secret Service for remembered sign-in. Tray support depends on your desktop; export diagnostics from Settings when reporting problems." : "x64 预览版。保持登录需要桌面密钥环（Secret Service）；托盘支持取决于桌面环境。遇到问题可在设置中导出诊断包。"}</p>` +
    option("_linux_x64.deb", "Linux x64 · .deb") + option("_linux_x64.AppImage", "Linux x64 · AppImage");
  const platforms = [["windows", "Windows", windows], ["mac", "macOS", mac], ["linux", "Linux", linux]];
  const downloads = `<div class="platform-tabs" role="tablist" aria-label="${en ? "Download platform" : "下载平台"}">${platforms.map(([id, label], index) => `<button type="button" role="tab" id="tab-${id}" aria-controls="download-${id}" aria-selected="${index === 0}" tabindex="${index === 0 ? 0 : -1}">${label}</button>`).join("")}</div>` +
    platforms.map(([id, , content]) => `<section class="download-platform" role="tabpanel" id="download-${id}" aria-labelledby="tab-${id}" tabindex="0">${content}</section>`).join("");
  const html = `<!doctype html><html lang="${en ? "en" : "zh-CN"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="${en ? "ITFamily, an unofficial desktop client for IT Home on Windows, Apple Silicon Macs and Linux. Read tech news, browse comments, and keep your reading organized." : "ITFamily，面向 Windows、Apple Silicon Mac 与 Linux 的 IT之家第三方、非官方客户端。读科技资讯、浏览评论，找回舒服的桌面阅读体验。"}"><meta name="color-scheme" content="light dark"><link rel="icon" href="${prefix}assets/app.svg"><link rel="stylesheet" href="${prefix}assets/style.css"><title>${title}</title></head><body>${nav}<main><section class="hero"><div class="hero-copy"><span class="eyebrow">${en ? "ITFAMILY · UNOFFICIAL IT HOME CLIENT" : "ITFAMILY · IT之家第三方客户端 · 非官方"}</span><h1>${en ? "Your desktop.<br>Your window into <em>technology.</em>" : "连接科技，<br>打开你的<em>桌面视野。</em>"}</h1><p>${en ? "ITFamily brings the IT Home app to your desktop. Read IT Home news, browse comments, and join circle conversations on Windows, Mac and Linux." : "ITFamily 是 IT之家 App 的第三方、非官方桌面客户端。将 IT之家资讯、评论与圈子带到 Windows、Mac 和 Linux，与家友一起阅读、交流，追踪科技新动态。"}</p><a class="release-highlight" href="#download"><span>${en ? (release ? "LATEST RELEASE" : "CURRENT BUILD") : (release ? "当前最新版本" : "当前构建")}</span><strong>${esc(version)}</strong><span>Preview ↗</span></a><div class="hero-actions"><a class="primary" href="#download">${en ? "Download" : "下载"} <span>↓</span></a><a href="${repo}/issues" target="_blank" rel="noopener">${en ? "Feedback" : "反馈"} ↗</a></div><div class="hero-note">${en ? "Third-party. Unofficial. Independent of IT Home and Ruanmei." : "第三方 · 非官方 · 与 IT之家及软媒无隶属关系"}</div></div><div class="hero-aside"><span class="version">${esc(version)} <small>PREVIEW</small></span><div class="quiet-symbol"><img src="${prefix}assets/app.svg" alt=""></div><span>WINDOWS · macOS · LINUX</span></div></section>${screenshot ? `<section class="product-shot" aria-label="${en ? "Application screenshot" : "客户端界面截图"}"><img src="${prefix}assets/desktop.png" alt="${en ? "Three-column Windows interface with news list, article and comments" : "Windows 三栏布局：导航、资讯列表与文章评论"}" width="1280" height="860"></section>` : ""}<section class="features"><div class="section-heading"><span class="eyebrow">${en ? "READ. FOLLOW. RETURN." : "阅读、讨论，再回来。"}</span><h2>${en ? "Familiar content.<br>A considered desktop." : "内容很熟悉，<br>体验更从容。"}</h2></div><div class="feature-grid"><article><span>01</span><h3>${en ? "Room to read" : "适合桌面的阅读空间"}</h3><p>${en ? "Channels, readable typography, light and dark themes, and a focused reading layout." : "频道资讯、清晰排版、明暗主题，以及可以收起列表的专注阅读。"}</p></article><article><span>02</span><h3>${en ? "Keep the conversation" : "顺手接上家友讨论"}</h3><p>${en ? "Browse official comments and replies. Drafts stay with their article and account." : "查看官方评论与楼中楼，按文章、账号和回复对象保存草稿。来源标记遵循官方结果。"}</p></article><article><span>03</span><h3>${en ? "Pick up where you left off" : "收藏喜欢的，找回读过的"}</h3><p>${en ? "Official cloud favorites and local reading history help you return to interesting stories." : "官方云收藏与本机足迹，帮你找回感兴趣的文章。缓存与草稿分别管理。"}</p></article><article><span>04</span><h3>${en ? "Circles and your account" : "与家友交流，连接你的账号"}</h3><p>${en ? "Browse current circle posts and topics. Read your official favorites, comments, posts and blacklist after signing in." : "原生浏览新版圈子、话题和评论；扫码登录后查看官方收藏、评论、帖子和黑名单。"}</p></article></div></section>${mobile ? `<section class="mobile-section"><div><span class="eyebrow">NARROW WINDOWS</span><h2>${en ? "A layout for<br>narrow windows." : "小窗口，<br>也有自己的布局。"}</h2><p>${en ? "A full-width feed, a dedicated reading page, and lightweight floating navigation. Bookmarks, history and settings live together under My." : "全宽资讯列表、独立阅读页，还有轻巧的悬浮底栏。窗口缩小时，收藏、历史和设置集中在“我的”，内容始终清晰。"}</p></div><img src="${prefix}assets/mobile.png" alt="${en ? "Narrow-window layout with floating bottom navigation" : "窄窗口下的单栏资讯与悬浮底部导航"}" width="375" height="860"></section>` : ""}<section id="download" class="download-section"><div><span class="eyebrow">DESKTOP DOWNLOADS</span><h2>${en ? "Ready for your desktop." : "从这里，开始阅读。"}</h2><div class="download-version"><span>${en ? (release ? "Latest release" : "Current build") : (release ? "当前最新版本" : "当前构建")}</span><strong>${esc(version)}</strong><small>Preview</small></div><p>${en ? "Choose your platform, then your download. Windows offers Microsoft Store, installers with silent updates, and portable ZIPs; Apple Silicon Macs use a DMG; Linux x64 offers a preview in .deb and AppImage formats." : "先选择平台，再选择下载方式。Windows 提供商店版、支持静默更新的安装版，以及免安装便携 ZIP；Mac 提供 Apple Silicon DMG；Linux x64 提供 .deb 和 AppImage 预览版。"}</p><p class="small">${en ? "Windows requires WebView2. Installer downloads appear when published; unavailable packages are never linked to older versions. " : "Windows 版需要 WebView2，数据保存在当前用户的本地应用目录。安装包发布后在此提供；未发布的格式不会跳转到旧版。"}</p></div><div class="download-options">${downloads}<a class="download-secondary" href="${esc(download)}">${en ? "Release notes and checksums" : "版本说明与文件校验"} ↗</a></div></section><section class="faq"><h2>${en ? "A few things to know." : "你可能还想知道。"}</h2><details><summary>${en ? "Is this an official IT Home app?" : "这是 IT之家官方客户端吗？"}</summary><p>${en ? "No. This is an independent, third-party application. IT Home content, comments, and brands belong to their respective owners." : "不是。本项目由个人独立开发，是第三方、非官方客户端。IT之家内容、评论和相关品牌归相应权利人所有。"}</p></details><details><summary>${en ? "Which platforms are supported?" : "支持哪些系统和芯片？"}</summary><p>${en ? "Windows 10 version 2004 or later with WebView2; Windows 11 is the primary target. The Mac preview targets Apple Silicon only. Linux x64 is an experimental desktop build. " : "Windows 版面向 Windows 10 2004 及以上，需要 WebView2，优先适配 Windows 11；Mac 预览版仅面向 Apple Silicon；Linux x64 为实验性桌面版本。"}</p></details><details><summary>${en ? "Where are settings and sign-in data stored?" : "配置、草稿和登录数据放在哪里？"}</summary><p>${en ? "Settings, history, drafts and cache live in the current user’s local application directory. Remembered sessions are encrypted with keys held in the system credential store; passwords are not saved. Read the privacy notice for details." : "配置、历史、草稿和缓存位于当前用户的应用本地数据目录；保持登录时，会话使用系统凭据库中的密钥加密保存，不保存明文密码。详见隐私说明。"}</p></details></section></main><footer><span>${title}<small>${en ? "Independent project by Smileher" : "Smileher 独立开发"}</small></span><div><a href="${prefix}privacy.html">${en ? "Privacy" : "隐私说明"}</a><a href="${repo}/issues">${en ? "Feedback" : "反馈问题"} ↗</a><a href="${repo}">GitHub ↗</a></div></footer><script type="module" src="${prefix}assets/downloads.js"></script><script>document.getElementById('theme').addEventListener('click',()=>{const dark=document.documentElement.style.colorScheme==='dark'||(!document.documentElement.style.colorScheme&&matchMedia('(prefers-color-scheme:dark)').matches);document.documentElement.style.colorScheme=dark?'light':'dark';});</script></body></html>`;
  await fs.writeFile(
    path.join(out, en ? "en/index.html" : "index.html"),
    html,
    "utf8",
  );
}
const privacy = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><link rel="stylesheet" href="assets/style.css"><title>隐私说明 · ITFamily</title></head><body><nav><a class="brand" href="./"><img src="assets/app.svg" alt=""><strong>ITFamily · IT之家第三方客户端</strong></a><a href="./">返回首页</a></nav><main class="privacy"><span class="eyebrow">PRIVACY · 2026-12-03</span><h1>隐私说明</h1><p>ITFamily 为 Smileher 独立开发的第三方、非官方客户端，与 IT之家及软媒无隶属关系。</p><h2>网络服务</h2><p>资讯、正文和评论从 IT之家服务读取。扫码登录、云收藏、评论、点赞及黑名单等账号操作会将完成该操作所需的数据发送至官方服务。临时 JWT 只保留在原生内存，个人账号列表不写入公开缓存。官方页面、图片、视频或外部链接可能使用其各自的网络服务和隐私政策。GitHub Pages 托管本网站，GitHub Releases 提供程序下载。</p><h2>登录与本地数据</h2><p>客户端不保存明文密码。独立官方页面窗口使用临时浏览会话；主动同步登录后，必要的会话材料在程序内使用。选择保持登录时，使用系统凭据库中的密钥加密后保存。配置、浏览历史、本机收藏、草稿和缓存保存在应用本地数据目录；除会话材料外，这些数据未承诺额外加密。</p><h2>清理与控制</h2><p>设置中可分别清理缓存、浏览历史及当前账号的未发送草稿。清理缓存保留收藏、草稿和配置。退出登录清除客户端保存的会话材料，并关闭当前官方页面窗口；本机收藏、历史及按账号保存的草稿仍保留。</p><h2>消息与圈子互动</h2><p>消息与会话仅在当前页面内存中读取，不写入公共缓存；离开页面或切换账号后释放。圈子发帖、回复、点赞与收藏提交到官方服务，未发送草稿按账号保存在本机。</p><h2>遥测与后台行为</h2><p>本版本未添加第三方分析 SDK 或遥测上传功能。本地诊断日志记录版本、平台、操作类别及错误类型，每个最多 1 MiB，最多保留 5 个文件，超限自动轮换；不记录 Cookie、账号资料或正文。在设置中可导出诊断 ZIP、打开日志目录或清空日志。诊断包仅含平台信息和诊断日志，不含会话、设置、草稿或数据库，不会自动上传。新安装默认开启通知和关闭窗口后的后台检查，已有明确关闭的通知选择继续保留，可在设置中关闭。Rust 后台约每两分钟读取官方选定新闻及已登录账号的回复、会话和系统消息未读计数；首次开启不补发历史，后台检查不会标记已读。Windows 使用图文通知，macOS 与 Linux 使用文字通知，回复摘要可能出现在系统通知中心。关闭窗口释放网页资源，仅保留占用少量内存的原生后台，可通过托盘或菜单栏重新打开或完全退出；完全退出后停止检查，不注册系统服务，也不随系统自动启动。发送测试本身不修改账号消息或已读状态，点击后遵循原有消息页面设置。实际内存占用及通知时效受系统、权限、网络和睡眠状态影响。Microsoft Store 分发后的应用更新由商店管理。</p><h2>联系与反馈</h2><p>请通过 <a href="${repo}/issues">GitHub Issues</a> 反馈一般问题。请勿在公开反馈中附带密码、验证码、Cookie、会话文件或其他个人敏感数据。</p><p class="small">English: This unofficial client reads IT Home services and stores preferences, drafts and reading data locally. Remembered sessions use encryption keys held in the system credential store. No plaintext password storage or third-party analytics is included. Account actions and official pages communicate with their service providers. Use GitHub Issues for general feedback without sharing credentials.</p></main><footer><a href="./">ITFamily · IT之家第三方客户端 · 非官方</a></footer></body></html>`;
await fs.writeFile(path.join(out, "privacy.html"), privacy, "utf8");
await fs.writeFile(path.join(out, ".nojekyll"), "", "utf8");
console.log(
  `Built Chinese/English site; release: ${release?.tag_name || "not published"}; screenshot: ${screenshot}`,
);
