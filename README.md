# ITFamily · IT之家第三方客户端

[中文网站](https://smileher.github.io/ITFamily/) · [English website](https://smileher.github.io/ITFamily/en/) · [Downloads](https://github.com/Smileher/ITFamily/releases)

ITFamily is a third-party Windows, Apple Silicon macOS and Linux x64 desktop client for IT Home, with a focused reading layout, official news and comments, cloud favorites, and persistent drafts.

**This is an independent, unofficial project. It is not affiliated with IT Home or Ruanmei.** Content, comments, and third-party brands belong to their respective owners.

## Preview status

- Native news channels, article reading, comment browsing, official favorites, history, and settings. The reading toolbar jumps to comments; writing and replying use a dialog.
- Official WeChat / IT Home QR sign-in windows, automatic session sync and encrypted persistence. Phone confirmation and account writes require user validation.
- Native public circles, topics, post details and replies; official news/post favorites, account comments, posts, following and blacklist management. Account reads have been checked with a real session; account mutation checks use fixtures.
- Circle text posts, replies, likes and favorites use the official service, with account-scoped local drafts. Automated write checks use fixtures; live publishing requires user validation.
- Read conversations, official unread totals, news replies and circle replies inside the client. Rust checks for updates about every two minutes, including after closing the WebView; the tray restores the window or fully exits. Windows supports news images and macOS/Linux support text notifications.
- The account hub includes local drafts/history and verified official-page shortcuts for the mall, assets, coin tasks, contributions and profile editing. Notification settings expose news, replies and conversation switches.
- Source labels follow official responses; there is no custom tail or device impersonation.
- Local diagnostics rotate at 1 MiB per file (5 files maximum); Settings can export a ZIP, open the folder or clear logs without exporting sessions or account data.
- Light, dark and system themes use a circular transition, with native titlebars following the selected appearance.
- Microsoft Store builds use this application’s own identity; Check for updates opens its Store page.

## Development

Requires Node.js 24, pnpm 11, stable Rust, MSVC C++ tools, Windows SDK and WebView2.

在 VS Code 中打开项目根目录，首次执行 `pnpm install`，然后按 F5（或“运行 → 启动调试”），选择“ITFamily: 桌面开发运行（热更新）”。此配置与 RemindOn 使用相同的开发启动方式：自动启动 Vite 和 Tauri Debug 桌面窗口，前端修改即时更新，Rust 修改自动重新编译，无需生成安装包。首次启动仍需编译 Rust。此入口提供开发运行与热更新；Rust 断点需要另配原生调试器。

```sh
pnpm install
pnpm tauri:dev
pnpm build
pnpm test
cargo test --manifest-path src-tauri/Cargo.toml
```

Windows x64 is the primary validation target. ARM64 builds are provided with hardware validation tracked separately. Windows 11 is preferred; package minimum is Windows 10 version 2004.

See [project guide](docs/PROJECT_GUIDE.md), [feature status](docs/FEATURES.md), [interface evidence](docs/API_EVIDENCE.md), and [privacy notice](docs/PRIVACY.md).

## Distribution

- Microsoft Store: updates managed by the Store, with an in-app Store update shortcut.
- Windows x64 / ARM64 installer: signed Tauri update packages on future releases. Check for updates fetches the latest published desktop version each time; after confirmation, installed copies verify the signature and install silently. Store builds use a separate channel.
- Windows x64 / ARM64 portable ZIP: GitHub Releases with SHA-256 checksums; Check for updates reports the latest version and offers manual download, recommending the Store or installer edition for silent updates.
- Linux x64 preview: .deb and AppImage; desktop Secret Service required for remembered sign-in. Desktop/tray compatibility still needs community validation.
- Apple Silicon macOS DMG: GitHub Releases with SHA-256 checksums; Check for updates reports the latest version and offers manual download, as on Linux.
- Windows portable builds require WebView2. Application data stays in the user's application data directory.

Windows release builds require this project's `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` secrets. `scripts/build-release.ps1` produces installers, signatures and portable ZIPs; use `-PortableOnly` for a local unsigned portable build. The release workflow publishes `latest.json` only after both Windows architectures are built. Keep the private key outside the repository and back it up securely. Existing releases without a signed installer remain manual downloads until the next release.

Application source is MIT licensed. That license does not grant rights to IT Home content, trademarks, or other third-party material.
