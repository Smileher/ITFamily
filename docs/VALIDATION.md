# 验证记录

## 评论提交状态修复（2026-12-09，0.1.13 本地测试包）

- 提交成功后的评论刷新改为后台执行，避免刷新未完成时输入窗口一直停留在“提交中…”。成功响应未附带评论内容时，按钮显示“已提交”，保留原有草稿处理规则。
- `ITHOME_FIXTURES_ONLY=1 node --experimental-strip-types tests/features-smoke.mjs` 通过，包含 `commentSubmitPendingPreventsDuplicate`、`commentSuccessDoesNotWaitForRefresh`、`commentRefreshFailureKeepsSubmissionSuccess`、`commentAcceptedWithoutContentIsVisible`、`commentUncertainRetainsDraft`；挂起刷新用例在修改前复现窗口无法关闭。
- `pnpm build` 与 `pnpm test` 通过，42 项逻辑测试通过。写入验证仅使用合成响应，没有发布真实评论；真实账号提交效果仍需用户使用新 exe 核验。
- `scripts/build-release.ps1 -Architecture x64 -PortableOnly` 成功，交付 `ITFamily_0.1.13_x64_comment-fix.exe`；包含此前的消息页修复，版本、依赖、接口及更新通道未改变。差异空白检查与本次文件的乱码特征扫描通过。

## 消息修复专项（2026-12-09，0.1.13 本地测试包）

| 检查 | 实际结果 |
| --- | --- |
| 前端构建与逻辑 | `pnpm build`、`pnpm test` 通过，42 项逻辑测试通过；新增 `newsReplyPage_displays_received_children_and_keeps_original_context`、`newsReplyPage_repeated_parent_keeps_distinct_replies_and_deduplicates_reply_ids`、`newsReplyPage_uses_ten_row_page_and_received_reply_cursor`、`newsReplyPage_missing_reply_never_presents_own_comment_as_incoming`、`newsReplyPage_preserves_direct_reply_contract_and_rejects_invalid_lists` |
| 合成响应界面回归 | `ITHOME_FIXTURES_ONLY=1 node --experimental-strip-types tests/features-smoke.mjs` 通过；`receivedReplyIdentity`、`replyPagination`、`messageLayout`、`missingReply`、`failedReplyRead`、`replyRequestRace`、`ownContentUnread`、`readonlyMessages` 均通过；桌面与 375px 截图仅使用合成账号，已查看布局 |
| 通知回归 | 指定本地 Vite 地址后执行 `node --experimental-strip-types --test tests/notifications-smoke.mjs`，7 项通过，包含通知点击进入帖子回复分类 |
| Windows x64 Release | `scripts/build-release.ps1 -Architecture x64 -PortableOnly` 成功；不改版本、依赖或更新通道，生成免安装 exe 和 ZIP |
| 真实账号消息专项 | `node tests/native-messages.mjs` 使用新 exe，通过 `nativeReceivedReplyIdentity`、`nativeReceivedReplyContent`、`nativeReceivedReplyContext`、`nativeReplyPaginationCursor`、`nativeReplyPaginationDistinctIncoming`、`nativeCircleReplyIdentity`；先用无效分类验证 IPC 请求层的已读拦截有效，再打开消息；不截图、不记录身份、正文或凭据；session/settings 哈希前后一致 |
| 原有整套原生检查 | `node tests/native-readonly.mjs` 被既有“实时新闻必须存在置顶项”断言阻断；当前新闻接口无置顶，不将整套检查记为通过，也未改动该断言 |
| 编码与范围 | 本次文件的差异空白检查通过；扫描替换符、常见中文乱码与拉丁乱码特征未命中；保留并基于已有图片内存修复提交继续工作 |

核验中发现当前 Tauri 的 `invoke` 属性不可覆盖，旧原生测试通过赋值屏蔽已读的方法无效。早期专项尝试打开评论分类可能已同步已读，无法据此宣称整轮未修改官方未读；已修正原生测试为请求层拦截，并在最终专项运行前验证拦截生效。最终通过的专项没有发送真实已读请求。

本轮仅处理消息页和相关未读问题；“我的”主页及投稿页未整体改版，投稿回复继续使用已有官方页面入口。已有回复的真实读取与模拟响应写入测试，不代表已触发新的真实回复、完成新消息到达的系统推送验证，或完成 ARM64、商店实测。

## 0.1.3 本轮验证（2026-11-24）

| 检查 | 实际结果 |
| --- | --- |
| TypeScript/Vite 正式构建 | 通过；依赖未新增，单个前端资源较大仍有 Vite 提示 |
| 前端协议/逻辑测试 | 8 项通过：官方账号数据映射、帖子结构过滤、黑名单字段、草稿身份、资讯游标与评论合并等 |
| Rust 测试 | 11 项通过；2 项联网检查默认忽略，账号读取已另外执行 |
| 浏览器基础回归 | 新闻、正文、好物、草稿、收藏、主题、图片与权限清理通过 |
| 新功能真实匿名请求 | 圈子列表、三个排序、话题、详情和手机返回通过；本轮读取 19～20 篇动态 |
| 新功能受控响应 | 官方收藏分页/取消、黑名单过滤/解除、草稿、只读模式、二次点击资讯清空阅读区、扫码成功后自动同步通过 |
| 官方二维码显示 | 微信和 IT之家 App 两种真实二维码均显示；未执行手机端扫码确认 |
| 窗口自适应 | 1280/1024/768/600/420/375/360 CSS px；手机底栏实测 60px，评论输入区与导航避让通过 |
| x64 Release 原生程序 | 正式包 IPC 读取 26 条新闻、19 条圈子动态，并读取帖子详情和评论 |
| 真实账号只读检查 | 新闻收藏、帖子收藏、我的评论、我的帖子、关注和黑名单均返回有效结构；不记录个人条目 |
| 远程页面隔离 | 官方独立窗口无法调用本地 bootstrap 命令 |
| 用户数据保护 | 原生检查前后 session.bin 和 settings.json 哈希一致；未修改真实收藏、屏蔽名单或发布评论 |
| 官网 | 中英首页及隐私页、4 种宽度、主题切换通过，截图已核对 |
| 本机 x64 包 | NSIS 安装包 2,740,622 字节；便携 ZIP 3,526,611 字节；均不包含共享 WebView2 运行时 |

新增测试命令：`pnpm test:features`、`pnpm test:native-readonly`。原有 `pnpm test:native` 包含配置和草稿写入，会拒绝在真实账号下执行；本轮没有绕过这一限制。

尚待用户/后续验证：手机扫码确认和新会话持久化的完整流程、真实账号的评论/点赞/云收藏写入、官方 H5 资产/金币任务的完成情况、Windows ARM64/Windows 10 实机、Microsoft Store 认证。圈子发帖与视频、后台推送、独立版自动更新未实现。不将 API 读取、受控响应或构建成功等同于这些项目已通过。

以下保留早期版本的验收与性能记录，数字不代表 0.1.3 的当前性能。

## 0.1.0 历史记录

日期：2026-11-23。对应 0.1.0 预览版。所有账号相关结论均限定为下面实际完成的检查。

| 检查 | 结果 |
| --- | --- |
| TypeScript 与 Vite 正式构建 | 通过 |
| 前端逻辑测试 | 3 项通过：官方链接、分页去重和游标、评论合并 |
| Rust 编译 | 通过 |
| Rust 单元测试 | 7 项通过：缓存回退边界、官方页面解析、Cookie 作用域、DPAPI、数据隔离和配置保护等 |
| 浏览器真实匿名服务 | 读取资讯、正文和真实评论；公开首页好物原生列表本次读取 33～34 条 |
| 浏览器受控响应测试 | 草稿切换/刷新恢复、收藏、设置、HTML 清理、评论图片/小尾巴和登录入口通过 |
| 浏览器窗口尺寸 | 1280、1024、768、600、420、375、360 CSS px 无横向溢出 |
| 手机布局 | 全宽列表、悬浮导航四周留白、独立阅读与返回、“我的”进入设置、评论输入区避让均通过 |
| 编译后的 Windows 程序 | 真实 IPC 读取资讯/正文/评论；SQLite 缓存、配置拒绝非法值、草稿身份隔离、拒绝未登录写请求通过 |
| 官方独立窗口 | 可打开真实文章；远程页面不能调用本地应用命令；浏览器 Cookie 读取和未登录会话拒绝通过 |
| 官网 | 中、英、隐私三页面；1280、768、375、320 宽度与主题切换通过，已查看截图 |
| Store 开发包 | x64 MSIX 已生成（3,430,564 字节），Windows SDK MakeAppx 10.0.26100.9457 校验通过；使用开发身份、未签名，不代表商店提交或安装认证通过 |
| Clippy | 本机稳定工具链未安装 clippy 组件；未将其记为通过 |

运行记录位于本机 `test-results/`，不提交账户数据。浏览器测试中的受控内容与真实匿名请求分开统计，不向真实用户发布测试评论或点赞。

## 尚待验证

- 真实账号的登录、验证码、会话续期/恢复、评论提交、回复、点赞和全站搜索。代码已接入官方网页协议，但没有真实账号实测结论。
- 非空且结构化的小尾巴响应。当前匿名样本为空；不添加自定义、伪装或猜测来源。
- Windows ARM64 实机运行、Windows 10 实机兼容及 Microsoft Store 认证。
- 原生圈子、发帖、云收藏与消息中心尚未完成。当前入口使用隔离官方页面，不能算原生功能验收通过。
- 后台消息同步/推送、独立版签名自动更新属于后续工作。

App 评论来源补充验证：对文章 1030924 的公开读取返回了 12 条带官方设备名称的小尾巴；网页评论接口本身仍返回空尾巴。客户端按评论 ID 合并两份只读响应，不改变网页接口的账号权限、评论内容或 userId。

好物补充验证：当前首页公开 lapin 链接解析为 33～34 条，链接严格限定为 HTTPS `lapin.ithome.com/html/...`，文章仍使用已有正文接口读取。圈子接口实测仍只返回迁移公告，官方网页为 App 下载引导页。

## 内存与体积

Release 构建实测：当前文章阅读场景下整个进程树约 **254.3 MB 专用工作集**，包含 7 个进程。原生测试从启动到完成资讯、正文及评论读取约 2.85 秒，包含网络与测试调用，不等同于纯窗口启动时间。内存随图片、媒体、浏览状态和系统版本变化。

x64 安装包 2,682,167 字节（约 2.56 MiB）；便携 ZIP 3,444,315 字节（约 3.28 MiB）。二者不包含共享的 WebView2 运行时，缓存也单独计算。安装包已由 NSIS 成功生成，Release 程序已通过上述原生检查。

开发构建另测得约 403 MB / 8 个进程，仅作调试场景记录，不作为产品体积或 Release 内存指标。

## GitHub 发布验证

`v0.1.0` 对应源码 `2c88e1aeb1fb81cee7b8adb2814c3f46f31cabb2`。GitHub Check、x64/ARM64 Release 构建及发布均成功；预览版包含两种架构的安装包、便携 ZIP 和合并的 SHA-256 清单。四个包的清单值均与 GitHub 资产 SHA-256 摘要一致。

发布的 x64 安装包为 2,693,046 字节，便携 ZIP 为 3,458,470 字节；ARM64 安装包为 2,447,089 字节，便携 ZIP 为 3,374,051 字节。上述数字来自 GitHub 构建，与本机构建体积分别记录；ARM64 构建成功不代表实机运行验证通过。

Release 完成后 Pages 工作流成功更新官网。中、英首页及隐私页面均返回 HTTP 200，中英首页各包含四个正确的 `v0.1.0` 资产下载链接和悬浮导航截图。

- [源码检查](https://github.com/Smileher/ITHomeDesktop/actions/runs/45106703152)
- [构建及发布](https://github.com/Smileher/ITHomeDesktop/actions/runs/45106703133)
- [官网部署](https://github.com/Smileher/ITHomeDesktop/actions/runs/45107473901)
- [预览版下载](https://github.com/Smileher/ITHomeDesktop/releases/tag/v0.1.0)
