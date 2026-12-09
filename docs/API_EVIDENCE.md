# 接口依据与限制

调研日期：2026-11-24。仅列接口地址，不包含访问凭据。

2026-12-03 固定启动首屏素材核验：

- 官方软件下载页 `https://m.ruanmei.com/d/it/` 引用 `https://img.ithome.com/file/js/appua.js`，其中 `androidurl` 指向 `https://imtt.dd.qq.com/16891/apk/864EC1A19FB35F4DC21E480F2DFB4271.apk`。本次实际下载包的 SHA-256 为 `b5a8703fe0e6ebe07d3ed7793cade604b6d8750e61670a182352b3fcd32725d2`。
- 首屏图片来自该包的 `res/drawable-xxhdpi-v4/splash_logo.png`、`splash_logo_night.png`、`splash_slogan.png`、`splash_slogan_night.png`，原文件复制至 `public/startup/`；加载图标来自 `assets/NewsTemplate/imgs/loading.svg`，原文件也保持不变。
- `assets/NewsTemplate/css/style.css` 的 `.header .audio .main .play_btn img.loading` 使用 `loading 0.5s linear infinite` 旋转。本客户端复用此图标与转速，随系统减少动态效果设置停用旋转。
- 按用户确认使用固定首屏：不接入动态节气图片或广告接口，不执行安装包中的脚本。素材随应用打包，首次资讯读取完成或失败后退出启动页，不设置强制停留时间；显示 ITFamily 第三方、非官方标识。

2026-12-03 匿名读取补充：

- 轮播使用 `https://api.ithome.com/json/slide/index` 的实际数组响应，读取 `title`、`image`、`link`、`isad`，保留官方目标和广告标记。
- 栏目来自 `https://m.ithome.com/` 官方导航及其 `data-tag`。新增栏目通过 `/api/news/newslistpageget?Tag={tag}&ot={毫秒时间戳}&page=1&hitCountAuthority=false` 核验 `Success=1` 与真实新闻：rankm、jingdum、originalm、labsm、harmonyos、livem、itaccountm、5gm、balconym、votenews、phonem、geekm、vrm、pcm、jdm、internetm、linuxsm、discoverym。原有八个栏目继续沿用原接口。
- 热榜顺序以官方移动页 `https://m.ithome.com/rankm/` 的 `.rank .placeholder[data-news-id]` 为准，提取标题、日期、图片与评论数，不把历史 `json/newslist/hot` 冒充实时热榜，也不按时间分页。
- `specialm` 未得到可用列表，未加入。关注、事件、现场的完整读取契约尚未核实，按用户确认暂不提供。以上不代表账号关注流已实测。
- 客户端更新读取本项目 GitHub Releases 的公开版本与附件；包含已发布的 Preview 桌面版本。安装版只接受当前架构的签名安装包及同一版本 `latest.json`，Tauri 校验签名后静默安装。便携版仅提示手动下载，Store 构建独立跳转本产品商店更新页。

| 用途 | 已观察到的官方依据 |
| --- | --- |
| 首页与频道 | `https://api.ithome.com/json/newslist/news`；核验过 news、win11、android、ios、digi、it、auto、game 的列表结构 |
| 分页 | `https://m.ithome.com/api/news/newslistpageget`；实际响应字段 `Success`、`Result`，游标来自列表的 `orderdate` |
| 正文 | `https://api.ithome.com/json/newscontent/{newsid}`；实际字段 detail、newsauthor、newssource、forbidcomment |
| 评论令牌 | PC 文章页中 `#post_comm` 的 `data-id`；按实际页面提取，不猜测签名 |
| 评论列表与展开 | 官方 `https://img.ithome.com/file/js/comment/comment.es5.min.js?v=1.1.202608201000` 中的 getnewscomment、getcommentcontent 请求 |
| 评论来源与小尾巴 | IT之家 App 公开读取协议使用 `https://cmt.ithome.com/apiv2/comment/getnewscomment?sn=...&appver=933`；`sn` 为文章 ID 经过公开 DES/ECB 编码后的值，响应中的 `deviceTailModel.name`、`extraTails` 和 `pictures` 用于补充网页评论数据 |
| 提交、点赞、取消点赞 | 同一官方脚本的 apiv2/comment/submit、api/comment/vote、api/comment/cancelvote；请求结构按脚本，不填写 device/client 参数 |
| 登录 | 搜索页实际跳转到 `https://www.ithome.com/user-login/index.htm`；官方 login.min.js 调用软媒登录面板 |
| 搜索 | 官方 site.min.js 使用 `/search/{keyword}.html`；匿名访问要求登录 |
| 好物列表 | 当前 `https://www.ithome.com/` 首页公开输出 `https://lapin.ithome.com/html/{category}/{newsid}.htm` 链接；正文 ID 可由现有资讯正文接口读取 |

官方网页的评论响应使用 `content.userId`、`userNick` 判断会话身份。客户端只把通过此核验的会话作为已同步登录，前端不接收 Cookie。

旧 `https://apiquan.ithome.com/api/post` 返回迁移提示，不能据此判断新版圈子不可用。分析用户提供的 ITHomeWinUI 2.2611.20.0 程序中的请求地址后，已用实际官方响应核验新版接口：

| 用途 | 当前接口与字段依据 |
| --- | --- |
| 新闻置顶、广告、视频 | 同一 newslist 响应中的 `toplist`、`aid`、`v`；原实现遗漏置顶并将首条新闻移至焦点区，现已恢复完整列表，刷新附带时间参数 |
| 最新圈子 | `https://qapi.ithome.com/api/home/getnewmenufeeds`，pageId=2000000004；menuId=2000000002/2000000001/2000000011；首屏使用 flowType=0、appver=933、platform=ithome_android 的读取契约 |
| 推荐圈子 | `/api/home/getrecommendedmenufeeds`，pageId=2000000002；menuId=2000000012/2000000003/2000000004 |
| 话题帖子 | `/api/topic/gettopicfeeds`，topicId、pid=0、menuId、page、stamp |
| 圈子正文、评论、楼中楼 | `/api/content/getcontentdetail`、`/api/comment/getcomments`、`/api/comment/getsinglefloorcomment`；评论排序 0=最新、1=最早、2=热门，已对照实时楼层顺序 |
| 新闻云收藏 | `https://napi.ithome.com/api/favnews/get?page=...`；addlist/deletelist 的 JSON `newsids` 数组来自参考程序请求契约 |
| 账号评论 | `https://cmt.ithome.com/apiv2/comment/getusercommentlist`；真实响应为 news/comment 对，分页游标使用 comment.id |
| 我的帖子、帖子收藏、关注 | qapi 的 `/api/content/getmycontents`、`/api/content/getstaredcontents`、`/api/user/getfollowedusers`，实际读取通过 |
| 官方黑名单 | napi 的 `/api/userselfblock/getblockusers`；实际字段 UserID、UserNick、AddTime；create/delete 使用 userId |
| 二维码登录 | 官方 `my.ruanmei.com/user-login/` 页面及其 main.49ad7041.js；微信 getwxqrcode/getwxqrcodelogininfo、App qrcodelogin/create/check 由官方页面执行，客户端仅调整显示布局并核验最终 Cookie |

账号接口需要 JWT。凭据由现有加密 Cookie 会话或官方 `loginbyuserhash` 授权流程取得，仅短暂保留在 Rust 内存，不发送至前端、不写日志。公开圈子列表不附带账号凭据；登录后的详情及评论携带授权以读取自身点赞/收藏状态，不写入公共缓存；个人黑名单在本地显示时生效。写操作只发送一次，结果不确定时要求先刷新核对。

0.1.5 补充（参考用户提供的 WinUI 客户端请求契约；消息均已做官方服务只读核验）：

| 用途 | 当前接口与字段依据 |
| --- | --- |
| 会话、未读数 | chat.ithome.com 的 `/api/conversation/getconversations`、`/api/message/getnotreadcount`；列表含 anotherUserId、summary、lastTime、notReadMessageCount，计数为 totalCount |
| 会话历史 | `/api/message/getmessages`；anotherUserId 是有符号整数，系统会话可能为负数，lastTime 为分页游标；实际空数组保留为空，不构造消息 |
| 回复我的新闻评论 | cmt 的 `/apiv2/comment/getreplymecommentlist`；外层 comment 是被回复的原评论，收到的回复位于 comment.children；使用收到的回复 ID 分页（2026-12-09 重新核验并纠正早期解析） |
| 回复我的圈子评论 | qapi 的 `/api/comment/getreplymecomments`；current/list/pageSize/total，评论关联 contentId |
| 圈子文字发帖 | `/api/content/postmicroblog`；id=0、contents、topicId、timeStamp、location、whoCanSee、bigImage。只使用真实列表中返回的话题，不伪造设备来源 |
| 圈子回复 | `/api/comment/postcomment`；contentId 和 replyCommentId 分开，contents 为服务端内容结构 |
| 圈子点赞、收藏 | `/api/content/vote`、`/api/comment/vote`（voteType=1/0）；`/api/content/star`、`/api/content/unstar`（query id）。仅隔离写测试，尚未向真实账号提交验证 |

实时对比中，无参数、r=0、时间参数的新闻源返回相同最新新闻，未证明第三方拥有更快的独立新闻源。官方 CDN 自身的更新时间仍取决于服务端。

2026-12-09 消息修复依据：使用已有登录会话，只读调用消息接口，仅输出字段类型、条目数及身份关系布尔值，不记录账号、评论正文或访问凭据。新闻回复首屏实际返回 10 个 news/comment 对，每个 comment.children 含 1 条收到的回复；原评论 ID 可重复，不能以原评论去重。对比末条原评论 ID 与末条收到回复 ID 两种 lessthanid 请求，前者在本次样本中跳过了 2 条回复，因此分页和去重都使用收到的回复 ID。圈子接口仍返回 current/list/pageSize/total，回复身份使用 id，原帖使用 contentId，维持现有读取协议。新闻回复为空或不可见时明确提示，不以自己的原评论充当收到的回复；打开“我的评论／我的帖子”不代表已阅读收到的回复，不再清除对应未读状态。截图中的投稿分类沿用项目已有官方投稿页面入口，本轮不新增投稿接口。

HTTP 401、403、404、429、服务器异常和网络故障分别处理。只有网络或服务端暂时故障允许使用缓存；权限拒绝与内容移除不回退到旧内容。评论写入超时保留草稿，提示核对结果，不自动重发。

本项目未复制无许可证第三方客户端的实现代码。公开项目仅用于发现线索；运行协议以官方页面、脚本和实际响应为依据。

0.1.7 核验：对 1032096、1032092、1032090 等多篇文章读取，官方评论接口的 `hotCount` 均为 10，但实际列表可分别为 0、6、22 条，新闻源计数也不同，因此不能作为评论总数。保留新闻源的计数并以实际楼层作补充，不以分页行数冒充总数。

关注列表 `/api/user/getfollowedusers` 需要指定当前账号 `userId`。同一登录会话下，未传该参数返回 total=0；补齐后返回 total=8、list=8。客户端只修正该查询，不修改关注关系。

2026-11-30 圈子图文补充：

- 匿名读取用户指定的公开帖子详情，实际内容块为 `type=0` 文本、`type=1` 图片、`type=2` 链接、`type=3` 话题。图片说明位于图片块 `content`，图片原图为 `originSrc`；链接位于 `link`，话题标识位于 `topicId`。文章必须按 `contents` 顺序显示，不能把图片统一移到文末；列表 `pictures` 的 `alt` 是图片说明。
- 图片上传沿用用户提供的 WinUI 程序中的请求契约：qapi `/api/image/uploadimage?appver=799&platform=ithome_uwp`，multipart 字段 `file1`，首选部件类型 `application/json`，响应为 `success`、`data.url/width/height`。该官方端点的匿名空表单请求实际返回 HTTP 401，未执行真实账号上传。官方评论脚本也实际包含 `/api/image/uploadimage` 的 multipart 上传，但评论脚本使用 `file` 字段，不能据此混同两个端点。
- 动态提交仍使用 `postmicroblog`；图片块与话题/链接块的读取结构已由官方详情响应核实。`bigImage` 来自现有动态契约。客户端上传完成后保存官方返回的图片地址供发布使用，不接受前端任意指定已上传地址。
- 客户端单张图片上限为 20 MB，是本地资源保护限制，不宣称为官方上传上限。附件保存在当前账号的本地草稿目录，独立于缓存；清理当前账号草稿同时清理附件及已确认上传记录。未核实视频上传、创作声明和长文章编辑的完整契约，本次不提供这些入口。
