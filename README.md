# NEXUS

一个从零写起的、可直接部署在 **Cloudflare Workers** 上的博客引擎。
前台服务端渲染（SSR，SEO 友好），后台自带 Markdown + 代码高亮编辑器、图片/视频上传、
媒体库、站点设置与密码管理。零框架、零外部服务，只有 Workers + D1 + R2。

**在线演示**：<https://blog.133132131.xyz>

![首页](docs/screenshots/home.png)

<details>
<summary>更多截图（前台 + 后台）</summary>

**前台**

![搜索弹层](docs/screenshots/search.png)
![二级菜单](docs/screenshots/nav-dropdown.png)
![文章页](docs/screenshots/article.png)

**后台**

![概览](docs/screenshots/admin-dashboard.png)
![文章列表](docs/screenshots/admin-posts.png)
![编辑器](docs/screenshots/editor.png)
![分类管理](docs/screenshots/admin-categories.png)
![菜单与页面](docs/screenshots/admin-nav.png)
![媒体库](docs/screenshots/admin-media.png)
![设置](docs/screenshots/admin-settings.png)

</details>


```
Workers ── 路由 / SSR / 鉴权
   ├── D1  文章、分类、页面、菜单、用户、会话、设置、媒体索引、访问计数
   ├── R2  图片与视频（/media/<key>，支持 Range）
   ├── Telegram Bot API  可选的媒体后端（文件存进自己的频道，经 Worker 代理回源）
   └── ASSETS  静态资源（CSS / JS / favicon）
```

## 特性

**前台**

- 深色科技风设计系统（青→紫渐变、终端卡、HUD 角标、扫描线），完全响应式，支持深色/浅色/跟随系统
- 首页：Hero 指标、置顶文章、卡片流、分页
- 顶部搜索：只留一个放大镜，点击在页面中间弹出搜索框（Esc / 点遮罩关闭，`/` 快捷键唤起）
- 自定义导航菜单：一级菜单可挂二级菜单，鼠标悬停展开；一级菜单可以只填名字当分组
- 文章页：自动目录（TOC）、阅读时长、代码高亮 + 一键复制、视频自动 `<video>`、上一篇/下一篇、JSON-LD
- 分类索引 / 分类页 / 搜索 / 关于页 / 404，文章支持多分类
- 独立页面：`/p/<slug>`，可单独发布或挂进顶部导航
- `/rss.xml`、`/sitemap.xml`、`/robots.txt`

**后台 `/admin`**

- 首次访问走 setup 向导创建唯一所有者账号（不预置任何默认密码）
- 仪表盘：文章/浏览/分类/媒体统计 + 最近文章与最近上传
- 文章列表：搜索、状态筛选、分页
- 编辑器：CodeMirror 6、Markdown 实时预览（服务端渲染，样式与前台一致）、
  图片/视频上传即插入、媒体库选封面、分类多选、草稿/发布、`Ctrl/Cmd+S` 保存、删除
- 分类管理：新增/重命名/删除，上下箭头调顺序，数字自动重排
- 页面管理：独立页面增删改，控制是否进导航
- 自定义菜单：一级/二级菜单行内编辑，一级菜单可只显示名字当分组；排序用上下箭头，
  数字随位置自动重排，不会出现重复数字互相覆盖
- 所有改动类操作（保存、删除、排序、改密码）统一用页面中间的确认弹窗，右下角只留过程性提示
- 媒体库：拖拽上传、复制直链、删除（R2 对象或 Telegram 消息一并删除）
- 设置：站点信息、媒体存储（R2 / Telegram 机器人）、作者与社交链接、关于页 Markdown、每页文章数、账号与密码

**媒体存储**

R2 免费额度 10 GB，用满前可在「设置 → 媒体存储」切到 Telegram 机器人：

1. 找 `@BotFather` 建机器人，拿到 Bot Token；
2. 建一个频道或群，把机器人拉进去并设为管理员（需要发消息权限）；
3. Chat ID 填 `-100` 开头的一串数字，公开频道也可填 `@用户名`；
4. 点「测试连接」确认，再点「保存设置」。

上传走 `sendDocument`（原图不压缩，单文件上限 20 MB），文件以 `/media/tg/...` 暴露，
由 Worker 通过 `getFile` 代理回源（图片带边缘缓存），Token 不会出现在任何前端 URL 里。
切换只影响新上传，已有文件继续可访问。

**安全**

- 密码 **PBKDF2-SHA256 + 随机盐**，迭代次数写入哈希串，支持后续无痛升级
- 会话令牌 32 字节随机，库中只存 SHA-256，HttpOnly + Secure + SameSite=Lax，7 天过期
- 双提交 CSRF（`nx_csrf` Cookie + `x-csrf` 头 / 表单字段）
- 登录失败限流：同 IP 15 分钟 8 次
- 全站 CSP、`X-Frame-Options: DENY`、`nosniff`、Referrer-Policy
- Markdown 中的原始 HTML 一律转义（不执行），链接协议白名单（http/https/mailto/tel/相对路径）
- 上传类型白名单（image/*、video/*）+ 80 MB 上限

> 关于 PBKDF2 迭代次数：Workers 免费版每请求 CPU 时间约 10 ms，因此默认 **12,000 轮**（≈8 ms）。
> 在付费计划上设置 `KDF_ITERATIONS`（如 `210000`）即可，用户下次登录时哈希会自动升级。

## 快速开始

```bash
git clone https://github.com/xinya585/nexus-blog.git
cd nexus-blog
npm install

# 1) 创建 Cloudflare 资源
npx wrangler login
npx wrangler d1 create nexus-db      # 把返回的 database_id 填进 wrangler.jsonc
npx wrangler r2 bucket create nexus-media

# 2) 初始化本地库（按顺序跑完 migrations 下所有文件）
for f in migrations/*.sql; do npx wrangler d1 execute nexus-db --local --file="$f"; done
npm run build
npx wrangler dev            # http://localhost:8787
```

打开 `/admin`，按向导创建管理员，然后开始写。完整的线上部署流程见
[部署到 Cloudflare Workers](docs/deploy-cloudflare.md)。

## 部署

```bash
# 远程库：按编号顺序执行全部迁移
for f in migrations/*.sql; do npx wrangler d1 execute nexus-db --remote --file="$f"; done

npm run deploy              # 自动先 build
```

部署完成后访问 `https://<worker>.<account>.workers.dev/admin` 创建管理员。
绑定自定义域名的两种方式（`wrangler.jsonc` 的 `routes` 或控制台 Custom Domain）、
环境变量、Telegram 媒体、升级与备份、常见报错，都写在
**[docs/deploy-cloudflare.md](docs/deploy-cloudflare.md)** 里。

## 目录结构

```
src/
  index.ts        入口：前台路由、静态资源、/media 读取、错误兜底
  admin.ts        后台页面路由 + JSON API + 上传
  admin-views.ts  后台 SSR 模板（仪表盘/列表/编辑器/媒体/设置）
  views.ts        前台 SSR 模板（首页/文章/分类/关于/搜索/404/RSS/sitemap）
  auth.ts         PBKDF2、会话、CSRF、登录限流
  markdown.ts     marked + highlight.js 渲染管线
  router.ts       极简路由（:param 与 *）
  util.ts         转义、Cookie、日期、slug 等
  client/
    styles.css    设计系统（含深色/浅色主题、弹窗与移动端适配）
    admin.ts      CodeMirror 编辑器与后台交互（esbuild 打包）
migrations/       D1 结构（0001–0008，按编号顺序执行）
public/           静态资源（构建产物在 public/assets）
docs/
  deploy-cloudflare.md  部署教程
  screenshots/          README 截图
scripts/build.mjs esbuild 打包脚本
scripts/covers.mjs 封面生成（HTML 模板 → 无头浏览器截图，1600×900）
```

### 封面生成

18 张系列封面由 `scripts/covers.mjs` 统一产出：一份数据表（标题、副标、技术标签、图形类型）驱动同一套模板，所有元素居中排列在画布中央 1180×700 的安全区内，这样首页大图、列表卡片、文章详情三种容器裁切都不会伤到主体。

```bash
npm run covers                 # 输出到 .covers-out/（HTML + PNG）
npm run covers -- ./covers     # 指定输出目录
EDGE_PATH="/path/to/msedge" npm run covers   # 浏览器不在默认位置时
```

只想要模板不截图，追加 `-- --no-render`。生成的图上传到图床后，把地址填进文章后台的「封面」即可。

## 配置项

| 位置 | 键 | 说明 |
| --- | --- | --- |
| `wrangler.jsonc` `vars` | `KDF_ITERATIONS` | PBKDF2 迭代次数，默认 12000 |
| `wrangler.jsonc` `vars` | `SITE_URL` | 可选，固定站点源，用于 RSS/sitemap |
| 后台「设置」 | `site_title` 等 | 站点名称、描述、作者、社交链接、关于页 |

## 数据模型

`users` `sessions` `posts` `categories` `post_categories` `pages` `nav_links` `media` `settings` `login_attempts`，
见 `migrations/0001_init.sql` 及后续迁移。文章正文存 Markdown；一篇文章可关联多个分类
（`post_categories`），`posts.category_id` 保留第一个分类作为主分类。

## License

MIT
