# 部署到 Cloudflare Workers

这篇教程从一台空机器开始，把 NEXUS 部署到自己的 Cloudflare 账号，最后绑上自定义域名。
全程只需要一个 Cloudflare 账号、一个 Node.js 环境，不需要服务器，也不需要数据库。

在线演示：<https://blog.133132131.xyz>

---

## 1. 准备环境

- Node.js 18 或更高版本（`node -v` 确认）
- Git
- Cloudflare 账号（免费版就够用）
- 一个已经托管在 Cloudflare 的域名（绑自定义域名时才需要）

```bash
git clone https://github.com/xinya585/nexus-blog.git
cd nexus-blog
npm install
npx wrangler login
```

`wrangler login` 会打开浏览器，点「允许」即可。之后所有命令都以当前账号身份执行。

> 国内网络访问 Cloudflare API 偶尔会走 IPv6 超时。如果后面 `deploy` 或 `d1 execute --remote`
> 报 `The request to Cloudflare's API timed out`，先设置下面这个环境变量再重试：
>
> ```bash
> export NODE_OPTIONS=--dns-result-order=ipv4first     # macOS / Linux
> $env:NODE_OPTIONS='--dns-result-order=ipv4first'     # Windows PowerShell
> ```
>
> 仍然超时就再执行一次，通常是网络抖动，重试 1–3 次都能过。

## 2. 创建 D1 数据库和 R2 存储桶

```bash
npx wrangler d1 create nexus-db
npx wrangler r2 bucket create nexus-media
```

`d1 create` 会输出一段 JSON，把里面的 `database_id` 抄下来。
打开 `wrangler.jsonc`，替换 `d1_databases[0].database_id`：

```jsonc
"d1_databases": [
  {
    "binding": "DB",
    "database_name": "nexus-db",
    "database_id": "这里填你刚拿到的 id",
    "migrations_dir": "migrations"
  }
],
"r2_buckets": [
  { "binding": "MEDIA", "bucket_name": "nexus-media" }
],
```

`binding` 必须保持 `DB` 和 `MEDIA`，代码里按这两个名字取资源，改了会启动失败。

## 3. 初始化数据库

表结构按编号顺序放在 `migrations/`，一共 8 个文件，**必须从 0001 依次执行到最后 0008**。
倒着跑或漏跑，后台会出现「no such table」「no such column」这类错误。

macOS / Linux：

```bash
for f in migrations/*.sql; do
  npx wrangler d1 execute nexus-db --remote --file="$f"
done
```

Windows PowerShell：

```powershell
Get-ChildItem migrations\*.sql | Sort-Object Name | ForEach-Object {
  npx wrangler d1 execute nexus-db --remote --file=$_.FullName
}
```

每个文件执行完会打印 `executed successfully`。看到某个文件失败就停下来修，别继续往下跑。

想先本地跑通再上云，把 `--remote` 换成 `--local`，配合 `npx wrangler dev` 使用
（本地库在 `.wrangler/state`，删掉这个目录就是重来）。

## 4. 构建并部署

```bash
npm run deploy
```

`npm run deploy` 会先执行 `npm run build`：
把 `src/client/admin.ts` 用 esbuild 打成 `public/assets/admin.js`，压缩 `src/client/styles.css`
成 `public/assets/site.css`，然后 `wrangler deploy` 上传 Worker 和静态资源。

成功的输出结尾会有：

```
Deployed nexus-blog triggers
https://nexus-blog.<你的账号>.workers.dev
Current Version ID: xxxxxxxx-...
```

第一次打开 `https://nexus-blog.<你的账号>.workers.dev/admin`，会进入初始化向导：
设置站点名、管理员用户名和密码。**这个向导只会出现一次**，数据库里已有用户后自动跳到登录页。

登录后建议先做三件事：

1. 「设置 → 站点信息」填站点标题、描述、作者、社交链接；
2. 「设置 → 媒体存储」选 R2（默认），要省 R2 空间再切 Telegram；
3. 建一两个分类，然后写第一篇文章。

## 5. 绑定自定义域名

两条路，选一条即可。

**方式 A：写进 `wrangler.jsonc`（推荐，配置跟代码一起走）**

```jsonc
"routes": [
  { "pattern": "blog.example.com", "custom_domain": true }
]
```

改完重新 `npm run deploy`。Wrangler 会自动在 Cloudflare 里创建 Custom Domain 并签发证书，
前提是这个域名已经托管在同一个 Cloudflare 账号下。

**方式 B：控制台点**

Cloudflare Dashboard → Workers & Pages → `nexus-blog` → Settings → Domains & Routes →
Add custom domain，填 `blog.example.com`，等状态变成 Active。

绑定后把 `https://blog.example.com/admin` 作为新的后台入口。
如果站点要出现在 RSS / sitemap 的绝对地址里，再补一个变量：

```jsonc
"vars": {
  "KDF_ITERATIONS": "12000",
  "SITE_URL": "https://blog.example.com"
}
```

## 6. 可选：用 Telegram 存媒体

R2 免费额度 10 GB，用满之前也可以直接切到自己的 Telegram 频道，等于白嫖无限图床。

1. 找 `@BotFather` 发 `/newbot`，拿到 Bot Token；
2. 建一个频道，把机器人拉进去并设为管理员（给发消息权限）；
3. 后台「设置 → 媒体存储」选 Telegram，填 Token 和 Chat ID
   （`-100` 开头的那串数字，公开频道也可以填 `@channelname`）；
4. 点「测试连接」，通过后保存。

之后上传的图片视频走 `sendDocument` 存进频道，前台仍以 `/media/tg/...` 访问，
由 Worker 代理回源；Token 不会出现在任何前端 URL 里。切换只影响新文件，旧文件照旧可访问。

## 7. 后续升级

```bash
git pull
npm install
# 有新的 migrations/000N_*.sql 就补跑一次
npx wrangler d1 execute nexus-db --remote --file=./migrations/000N_xxx.sql
npm run deploy
```

D1 的迁移是普通 SQL，重复执行可能报 `table already exists`，属正常现象；
按文件名判断哪些还没跑过，只补新的就行。

升级前建议备份一次数据：

```bash
npx wrangler d1 export nexus-db --remote --output backup-$(date +%F).sql
```

## 8. 常见问题

**部署时报 Cloudflare API timed out**
国内到 `api.cloudflare.com` 的链路问题，先按第 1 节的 `NODE_OPTIONS` 设置，再重试 1–3 次。

**`d1 execute --remote` 返回空结果 / 超时**
同样是链路抖动，重试即可。不要因为一次空结果就判断表被删了，用
`npx wrangler d1 execute nexus-db --remote --command "SELECT COUNT(*) FROM posts"` 复核。

**打开 `/admin` 一直跳登录页**
会话 Cookie 是 `HttpOnly + Secure`，必须用 `https://` 访问；`workers.dev` 和自定义域名属于
不同域，换域名后要重新登录一次。

**登录很慢或报 CPU 超时**
免费版单请求 CPU 约 10 ms，所以默认 `KDF_ITERATIONS=12000`。升级到付费计划后把它调到
`210000`，下次登录哈希会自动升级，不用改代码。

**上传失败，提示 R2 未配置**
确认 `r2_buckets` 的 `binding` 是 `MEDIA`、桶名和 `r2 bucket create` 时一致；
R2 需要先在 Dashboard 里启用（首次创建桶时会引导）。

**改了 `public/` 里的静态文件但线上没变**
静态资源带版本号（`site.css?v=55`、`admin.js?v=12`）。改完先 `npm run build`，
再确认模板里的 `?v=` 已经递增，否则浏览器会一直用缓存。

---

部署完成后，前台是 SSR 直出，后台是 `/admin`，数据全在自己账号的 D1 里。
没有服务器要维护，也没有第三方服务会突然停服。
