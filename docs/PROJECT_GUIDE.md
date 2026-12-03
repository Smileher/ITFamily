# 开发与分发

## 本地开发

Node.js 24、pnpm 11、稳定版 Rust、MSVC C++ 工具、Windows SDK、WebView2。

```powershell
pnpm install --frozen-lockfile
pnpm tauri:dev
```

`pnpm dev` 仅启动浏览器预览，地址为 `http://127.0.0.1:5173/`。浏览器预览使用本地开发代理读取真实资讯；账号写操作仅限桌面客户端。浏览器预览状态与桌面数据分离，不用于证明会话加密或原生持久化正确。

```powershell
pnpm build
pnpm test
cargo test --locked --manifest-path src-tauri/Cargo.toml
# 保持开发服务运行，再执行真实匿名接口与受控响应交互测试：
pnpm test:e2e
pnpm test:site
# 原生程序已构建且没有登录真实账号时，可执行原生 IPC 与窗口隔离检查：
pnpm test:native
```

## 数据与登录

通过 Tauri 的应用本地数据目录保存数据，Windows 通常为 `%LOCALAPPDATA%\com.smileher.ithomedesktop\`。包括 settings.json、data.sqlite3、cache/images 和勾选保持登录时生成的 session.bin。产品改名为 ITFamily 后仍保留原有应用标识、通知身份和凭据键。

登录按钮打开官方登录窗口。用户完成验证后点击同步登录；客户端通过评论接口核验 userId/userNick，再把必要会话材料保存在内存或 AES-GCM 密文文件（密钥由 Windows 凭据管理器、macOS 钥匙串或 Linux Secret Service保存）。官方窗口不获得 Tauri 系统权限。真实登录验证码和账号授权由用户完成。

配置保存失败会显示错误；损坏或未来版本配置不会自动覆盖，设置中显式恢复默认会保留原文件备份。收藏为本机收藏，不宣称与官方云端同步。历史最多保留 2000 条。

## Windows 便携版与 Apple Silicon macOS

```powershell
./scripts/build-release.ps1 -Architecture x64
./scripts/build-release.ps1 -Architecture arm64
```

便携 ZIP 输出到 `src-tauri/target/release-assets/<架构>/`，文件名为 `ITFamily_<版本>_<架构>_portable.zip`，附 SHA256SUMS.txt。ZIP 内为 ITFamily.exe 和使用说明，需要已有 WebView2；配置与登录数据仍保存在当前用户的应用本地目录。打包时显式清除 Store 构建标记，结束后恢复原环境，确保便携版检查更新进入官网。

Windows x64 构建后可运行 `node tests/native-appearance.mjs`，检查产品名、原生窗口主题和关于页。测试默认期望 Store 渠道；便携版先设置 `$env:ITHOME_EXPECT_CHANNEL = 'standalone'`，也可用 `ITHOME_NATIVE_EXE` 指定测试程序。测试结束后恢复原设置，报告按渠道写入 test-results。

### Apple Silicon macOS

```sh
pnpm tauri build --target aarch64-apple-darwin --bundles dmg --ci -- --locked
```

在 Mac runner 上构建 Apple Silicon DMG，发布文件名为 `ITFamily_<版本>_mac_arm64.dmg`，附 SHA256SUMS.txt。当前程序未配置商业代码签名；校验和用于核对下载完整性，不能代替代码签名。Windows 便携版、Microsoft Store 版与 Mac 版并行分发。

## Microsoft Store

继续使用 Partner Center 中此应用已有的 Identity Name、Publisher 和 Application Id，改名仅调整显示名称与可执行文件名。不要复用 RemindOn 的应用身份或产品链接。

```powershell
$env:ITHOME_MSIX_IDENTITY = '<此应用的 Identity Name>'
$env:ITHOME_MSIX_PUBLISHER = '<Partner Center 的 Publisher CN>'
./scripts/build-store.ps1 -AllArchitectures
```

脚本使用 Windows SDK MakeAppx 生成 MSIX/MSIXBundle，不假定 Tauri CLI 直接生成 MSIX。输出位于 `src-tauri/target/store/<四段版本>/upload/`；上传包由商店发布时签名。Store 工作流在版本标签推送时读取仓库变量 ITHOME_MSIX_IDENTITY 和 ITHOME_MSIX_PUBLISHER，也支持手动输入本应用身份生成提交包；不自动提交 Partner Center。

`./scripts/build-store.ps1 -DevelopmentPackage` 仅验证开发身份下的未签名包，不可上传商店，也不代表已通过安装或商店认证。脚本不修改系统证书信任。

Store 构建通过 ITHOME_STORE_BUILD 标记更新渠道；检查更新打开本应用商店产品 9PL7J9WNJTJC；Windows 便携版与 Mac 检查更新打开官网的下载区。关于页仅保留官网和检查更新。

## GitHub 与网站

仓库：`https://github.com/Smileher/ITFamily`；Pages：`https://smileher.github.io/ITFamily/`。

Check 工作流执行构建和测试；Release 在匹配 `v<应用版本>` 标签时构建 Windows x64/ARM64 便携 ZIP、Apple Silicon macOS DMG、Linux x64 .deb / AppImage 及校验文件，作为预览版本发布。源码、Cargo、Tauri 与标签版本必须一致，发布说明必须存在。已公开版本不覆盖。手动触发 Release 只构建产物，不创建或发布 Release。

Pages 使用 Actions 构建并发布中英文官网和隐私页。网站从 Releases 读取公开版本与下载包；无可用版本时提供版本页链接。不会将构建令牌写入页面。

```powershell
pnpm site:build
```

网站图片来自真实匿名阅读测试的界面截图；更新界面后重新检查截图。常规测试只写入忽略的 test-results，设置 ITHOME_CAPTURE_SITE=1 才从浏览器测试更新网站截图。新增业务功能前更新 FEATURES.md，保持实现与宣传一致。

## Linux x64 预览版

Release 工作流使用 Ubuntu 22.04、WebKitGTK 4.1、GTK / AppIndicator、OpenSSL 和 D-Bus 开发依赖，构建 .deb 与 AppImage。桌面环境需提供 Secret Service（例如 GNOME Keyring 或兼容服务）才能加密保持登录；不可用时报告错误，不退回明文。通知为文字通知；托盘使用菜单恢复窗口，托盘初始化失败时保留前台应用。Wayland / X11 及不同桌面环境仍需社区实机验证。关于页显示 Linux 渠道，更新打开官网。

## 诊断日志

设置 → 诊断：导出诊断包、打开目录、清空日志。文件位于应用本地数据目录的 diagnostics/；每个最多 1 MiB、保留 5 个，自动轮换。ZIP 只导出固定诊断文件及不含个人数据的平台信息；不会复制数据库、会话或设置。记录启动、原生错误代码/位置、HTTP 状态、前端错误类别和窗口生命周期，不记录请求参数或错误原文。日志写入失败不替代业务操作结果。
