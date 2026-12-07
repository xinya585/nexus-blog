import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';

const OUT = path.resolve(process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : '.covers-out');
fs.mkdirSync(OUT, { recursive: true });

// 安全区：所有内容落在画布中央 1180×700 内，任何常见裁剪比例（16:9 / 4:3 / 2:1）都不伤主体
const BASE_CSS = `
*{box-sizing:border-box;margin:0;padding:0}
body{width:1600px;height:900px;overflow:hidden;position:relative;background:#06080f;color:#e8ebf2;
  font-family:"Microsoft YaHei UI","Microsoft YaHei","PingFang SC",sans-serif;
  display:flex;flex-direction:column;align-items:center;justify-content:center}
.dots{position:absolute;inset:0;background-image:radial-gradient(rgba(255,255,255,.055) 1px,transparent 1px);
  background-size:34px 34px;mask-image:radial-gradient(70% 66% at 50% 46%,#000 34%,transparent 82%)}
.glow-a{position:absolute;left:50%;top:6%;width:1300px;height:760px;transform:translateX(-50%);
  background:radial-gradient(closest-side,var(--a1),transparent 72%)}
.glow-b{position:absolute;left:50%;bottom:-32%;width:1200px;height:700px;transform:translateX(-50%);
  background:radial-gradient(closest-side,var(--a2),transparent 74%)}
.topline{position:absolute;left:0;right:0;top:0;height:3px;
  background:linear-gradient(90deg,transparent,var(--ac) 22%,var(--ac2) 62%,transparent)}
.frame{position:absolute;inset:56px;border:1px solid rgba(255,255,255,.045);border-radius:26px}
.stage{position:relative;width:1180px;display:flex;flex-direction:column;align-items:center;text-align:center}
.kick{display:inline-flex;align-items:center;gap:13px;font:600 18px/1 ui-monospace,Consolas,monospace;
  letter-spacing:3.4px;color:var(--kf);border:1px solid var(--kb);background:var(--kg);
  padding:13px 24px;border-radius:999px}
.kick i{width:8px;height:8px;border-radius:50%;background:var(--ac);box-shadow:0 0 14px var(--ac);display:block}
h1{font-size:94px;line-height:1.02;letter-spacing:-4px;font-weight:800;margin:32px 0 0;
  background:linear-gradient(96deg,#ffffff 8%,var(--tf) 46%,var(--ac2) 96%);
  -webkit-background-clip:text;background-clip:text;color:transparent;white-space:nowrap}
.sub{margin-top:24px;font-size:24px;line-height:1.62;color:#94a1b8;letter-spacing:.3px}
.chips{margin-top:30px;display:flex;align-items:center;justify-content:center;gap:12px;
  font:500 17px/1 ui-monospace,Consolas,monospace;letter-spacing:1.4px;color:#5e6a80}
.chip{padding:11px 17px;border:1px solid rgba(255,255,255,.11);border-radius:9px;color:#c6cee0;background:rgba(255,255,255,.028)}
.art{margin-top:34px;width:1080px;height:280px;position:relative;
  border-radius:20px;border:1px solid rgba(255,255,255,.075);
  background:linear-gradient(168deg,rgba(20,24,34,.92),rgba(9,11,17,.96));
  box-shadow:0 50px 110px -46px #000, inset 0 1px 0 rgba(255,255,255,.05);overflow:hidden}
.art:before{content:"";position:absolute;inset:0;
  background-image:linear-gradient(rgba(255,255,255,.028) 1px,transparent 1px),
                   linear-gradient(90deg,rgba(255,255,255,.028) 1px,transparent 1px);
  background-size:44px 44px;mask-image:radial-gradient(80% 90% at 50% 50%,#000 30%,transparent 88%)}
`;

function flow(nodes, accent) {
  const ar = nodes.map((n, i) => {
    const last = i === nodes.length - 1;
    return `<div class="node"><span class="nd" style="background:${n.c || accent}"></span>
      <b>${n.t}</b><em>${n.s || ''}</em></div>` + (last ? '' : '<div class="arrow"></div>');
  }).join('');
  return `<div class="flow">${ar}</div>`;
}
function term(title, lines) {
  return `<div class="term"><div class="tbar"><i></i><i></i><i></i><span>${title}</span></div>
    <div class="tbody">${lines.map(l => `<div class="tl ${l.k || ''}">${l.h ? `<b>$</b>` : ''}<span>${l.s}</span></div>`).join('')}</div></div>`;
}
function cards(items) {
  return `<div class="cards">${items.map(c => `<div class="card"><span class="cg"></span>
    <b>${c.t}</b><em>${c.s}</em></div>`).join('')}</div>`;
}
function tiles(items, mode) {
  return `<div class="tiles">${items.map(t => `<div class="tile ${mode}"><span class="tl2">${t.g}</span><em>${t.s}</em></div>`).join('')}</div>`;
}
function bars(stats, data) {
  const max = Math.max(...data.map(d => d.v));
  const cols = data.map(d => {
    const h = Math.round((d.v / max) * 150);
    return `<div class="bcol"><span class="bv">${d.v}</span>
      <div class="bbar" style="height:${h}px;background:linear-gradient(180deg,${d.c},${d.c}22)"></div>
      <span class="bl">${d.t}</span></div>`;
  }).join('');
  return `<div class="bars"><div class="bstats">${stats.map(s => `<div class="bstat"><b>${s.v}</b><em>${s.t}</em></div>`).join('')}</div>
    <div class="bchart">${cols}</div></div>`;
}

const ART_CSS = `
.flow{position:relative;height:100%;display:flex;align-items:center;justify-content:center;gap:0;padding:0 44px}
.node{width:206px;height:152px;border-radius:16px;border:1px solid rgba(255,255,255,.09);
  background:linear-gradient(170deg,#151a26,#0d1119);padding:20px 18px;display:flex;flex-direction:column;
  align-items:flex-start;justify-content:center;gap:9px;position:relative}
.nd{width:8px;height:8px;border-radius:50%;box-shadow:0 0 12px currentColor}
.node b{font:700 17.5px/1.3 ui-monospace,Consolas,monospace;color:#e6ebf5;letter-spacing:.2px}
.node em{font-style:normal;font-size:12.5px;line-height:1.5;color:#78849a;letter-spacing:.3px}
.arrow{width:44px;height:2px;background:linear-gradient(90deg,rgba(255,255,255,.06),rgba(255,255,255,.22));
  position:relative;flex:none}
.arrow:after{content:"";position:absolute;right:-1px;top:-4px;width:9px;height:9px;
  border-right:2px solid rgba(255,255,255,.34);border-top:2px solid rgba(255,255,255,.34);transform:rotate(45deg)}

.term{height:100%;display:flex;flex-direction:column;padding:0 88px}
.tbar{height:52px;display:flex;align-items:center;gap:8px}
.tbar i{width:10px;height:10px;border-radius:50%;background:#252b39;display:block}
.tbar i:first-child{background:var(--ac);opacity:.85}
.tbar span{margin-left:auto;font:600 12px/1 ui-monospace,monospace;color:#5d6879;letter-spacing:2.6px}
.tbody{border-top:1px solid rgba(255,255,255,.06);padding-top:14px;display:flex;flex-direction:column;gap:9px}
.tl{display:flex;gap:12px;font:500 15.5px/1.45 ui-monospace,Consolas,monospace;color:#93a0b6;letter-spacing:.2px}
.tl b{color:var(--ac);font-weight:700}
.tl.ok span{color:#7fe3b4}
.tl.hi span{color:#cfd8ea}

.cards{height:100%;display:flex;align-items:center;justify-content:center;gap:34px;padding:0 44px}
.card{width:322px;height:198px;border-radius:16px;border:1px solid rgba(255,255,255,.085);
  background:linear-gradient(170deg,#151a26,#0d1119);padding:24px 22px;display:flex;flex-direction:column;gap:10px}
.cg{width:26px;height:26px;border-radius:8px;background:linear-gradient(140deg,var(--ac),var(--ac2));opacity:.9}
.card b{font-size:19px;font-weight:700;color:#e9edf6;letter-spacing:-.2px}
.card em{font-style:normal;font-size:13.5px;line-height:1.62;color:#7d889c}

.tiles{height:100%;display:grid;grid-template-columns:repeat(8,1fr);grid-template-rows:1fr 1fr;
  gap:13px;padding:20px 30px}
.tile{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;
  border-radius:12px;border:1px solid rgba(255,255,255,.075);background:rgba(255,255,255,.022)}
.tl2{font:700 15px/1 ui-monospace,Consolas,monospace;color:#cfd8e8;letter-spacing:1px}
.tile em{font-style:normal;font-size:10.5px;color:#67728a;letter-spacing:.6px}
.tile.img .tl2{font-size:11px;color:#5f6a80}
.tile.img{background:linear-gradient(150deg,rgba(34,211,238,.14),rgba(139,92,246,.12))}

.bars{height:100%;display:flex;align-items:center;gap:36px;padding:0 52px}
.bstats{width:250px;display:flex;flex-direction:column;gap:12px}
.bstat{border:1px solid rgba(255,255,255,.08);border-radius:12px;background:rgba(255,255,255,.022);padding:12px 16px}
.bstat b{display:block;font:800 25px/1 ui-monospace,Consolas,monospace;color:#e9edf6;letter-spacing:-1px}
.bstat em{display:block;margin-top:6px;font-style:normal;font:500 11px/1 ui-monospace,monospace;color:#6b7689;letter-spacing:1.6px}
.bchart{flex:1;display:flex;align-items:flex-end;justify-content:space-between;gap:20px;height:200px;
  padding-bottom:26px;position:relative;border-bottom:1px solid rgba(255,255,255,.08)}
.bcol{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:8px;position:relative}
.bv{font:600 12px/1 ui-monospace,monospace;color:#8b96ab}
.bbar{width:44px;border-radius:6px 6px 2px 2px}
.bl{position:absolute;bottom:-20px;font:500 11px/1 ui-monospace,monospace;color:#6b7689;letter-spacing:.8px}
`;

function html(d) {
  const size = d.size || 94;
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>
${BASE_CSS}
body{--ac:${d.ac};--ac2:${d.ac2};--a1:${d.a1};--a2:${d.a2};--kf:${d.kf};--kb:${d.kb};--kg:${d.kg};--tf:${d.tf}}
h1{font-size:${size}px}
${ART_CSS}
</style></head><body>
<div class="dots"></div><div class="glow-a"></div><div class="glow-b"></div><div class="topline"></div><div class="frame"></div>
<div class="stage">
  <div class="kick"><i></i>${d.kick}</div>
  <h1>${d.name}</h1>
  <div class="sub">${d.sub}</div>
  <div class="chips">${d.chips.map(c => `<span class="chip">${c}</span>`).join('')}</div>
  <div class="art">${d.art}</div>
</div>
</body></html>`;
}

const ACC = {
  cyan:   { ac:'#22d3ee', ac2:'#38bdf8', a1:'rgba(34,211,238,.16)', a2:'rgba(56,189,248,.10)', kf:'#b8f0ff', kb:'rgba(34,211,238,.34)', kg:'rgba(34,211,238,.08)', tf:'#a5f2ff' },
  violet: { ac:'#8b5cf6', ac2:'#6366f1', a1:'rgba(139,92,246,.19)', a2:'rgba(99,102,241,.12)', kf:'#d6c9ff', kb:'rgba(139,92,246,.36)', kg:'rgba(139,92,246,.09)', tf:'#c9baff' },
  green:  { ac:'#3ddc97', ac2:'#22d3ee', a1:'rgba(61,220,151,.15)', a2:'rgba(34,211,238,.09)', kf:'#a7f3d0', kb:'rgba(61,220,151,.32)', kg:'rgba(61,220,151,.08)', tf:'#a7f3d0' },
  amber:  { ac:'#f5b544', ac2:'#f0655f', a1:'rgba(245,181,68,.15)', a2:'rgba(240,101,95,.10)', kf:'#ffd79a', kb:'rgba(245,181,68,.32)', kg:'rgba(245,181,68,.08)', tf:'#ffd79a' },
  blue:   { ac:'#5b7cfa', ac2:'#3ddc97', a1:'rgba(91,124,250,.19)', a2:'rgba(61,220,151,.10)', kf:'#c3ccff', kb:'rgba(91,124,250,.34)', kg:'rgba(91,124,250,.09)', tf:'#c3ccff' },
};
const A = (k) => ACC[k];

const covers = [
  {
    slug:'workbuddy2api-panel-selfhosted-gateway', c:'blue', size:96,
    kick:'CODEBUDDY · GATEWAY', name:'WorkBuddy2API',
    sub:'把 CodeBuddy 账号包成 OpenAI 兼容接口，<br>再配一个能看余额、管冷却的自托管控制台。',
    chips:['Go 1.22','Docker','账号池'],
    art: flow([
      { t:'客户端', s:'OpenAI SDK / Cherry', c:'#22d3ee' },
      { t:'/v1 · 网关', s:'鉴权 · 提示词改写', c:'#5b7cfa' },
      { t:'账号池', s:'冷却 · 粘性 · 成本', c:'#3ddc97' },
      { t:'CodeBuddy', s:'OAuth 上游', c:'#f5b544' },
    ], '#5b7cfa'),
  },
  {
    slug:'tgautodown-telegram-to-nas', c:'green', size:92,
    kick:'TELEGRAM · ARCHIVE', name:'TG-AUTODOWN',
    sub:'频道里转一条，视频、音乐、文档、磁力<br>就自动分类落进 NAS。',
    chips:['Docker','任务队列','NAS 归档'],
    art: flow([
      { t:'订阅频道', s:'Telegram 消息', c:'#22d3ee' },
      { t:'监听 Worker', s:'事件去重', c:'#3ddc97' },
      { t:'解析分类', s:'视频 / 音乐 / 文档', c:'#5b7cfa' },
      { t:'NAS 目录', s:'按类型落盘', c:'#f5b544' },
    ]),
  },
  {
    slug:'gh-proxy-github-accelerator', c:'violet', size:92,
    kick:'GITHUB · ACCELERATOR', name:'GH-PROXY',
    sub:'187 行代码自建 GitHub 加速，<br>Release、raw、Archive 全走边缘节点。',
    chips:['Workers','187 行','零依赖'],
    art: flow([
      { t:'浏览器', s:'git / wget / 直链', c:'#22d3ee' },
      { t:'Worker', s:'前缀解析 · 回源', c:'#8b5cf6' },
      { t:'GitHub', s:'release-assets', c:'#3ddc97' },
      { t:'加速下载', s:'就近回源', c:'#f5b544' },
    ]),
  },
  {
    slug:'moviepilot-wxchat-proxy-custom-page', c:'green', size:82,
    kick:'MOVIEPILOT · NOTIFY', name:'WECHAT PROXY',
    sub:'一台固定 IP 的 VPS 转发微信通知，<br>再加一张自己写的联动首页。',
    chips:['VPS','反向代理','MoviePilot'],
    art: cards([
      { t:'固定 IP 出口', s:'只做一件事：把通知稳稳送出去，不暴露源站。' },
      { t:'微信通道', s:'服务号模板消息，免公众号、免企业认证。' },
      { t:'自定义首页', s:'深色卡片式入口，播放、订阅、日志一屏看完。' },
    ]),
  },
  {
    slug:'mtproto-mtg-seoul-vps', c:'blue', size:88,
    kick:'TELEGRAM · PROXY', name:'MTG · MTProto',
    sub:'在首尔 VPS 上用 mtg 搭一条 Telegram 专用通道，<br>以及它和 SOCKS5、Web 代理到底差在哪。',
    chips:['mtg','FakeTLS',':443'],
    art: flow([
      { t:'Telegram', s:'官方客户端', c:'#22d3ee' },
      { t:'mtg :443', s:'FakeTLS 伪装', c:'#5b7cfa' },
      { t:'DC 节点', s:'专用协议直连', c:'#3ddc97' },
      { t:'首尔 VPS', s:'固定出口', c:'#f5b544' },
    ]),
  },
  {
    slug:'tmdb-proxy-on-vercel', c:'violet', size:88,
    kick:'TMDB · REWRITE', name:'TMDB PROXY',
    sub:'两条 Rewrite 修好海报墙：<br>图片直连、API 转发、自有域名。',
    chips:['Vercel','Rewrite','Emby 适配'],
    art: flow([
      { t:'Emby / Jellyfin', s:'刮削器请求', c:'#22d3ee' },
      { t:'/tmdb 前缀', s:'图片与 API 分流', c:'#8b5cf6' },
      { t:'Vercel Edge', s:'两条 rewrite', c:'#3ddc97' },
      { t:'api.tmdb.org', s:'上游 API 源站', c:'#f5b544' },
    ]),
  },
  {
    slug:'deploy-nexus-on-workers', c:'cyan', size:104,
    kick:'CLOUDFLARE · WORKERS', name:'NEXUS',
    sub:'把博客搬上边缘：Workers + D1 + R2，<br>从 fork 到 wrangler deploy 的全流程。',
    chips:['Workers','D1','wrangler'],
    art: term('NEXUS · DEPLOY', [
      { h:1, s:'npm i && npx wrangler d1 migrations apply nexus --remote' },
      { s:'✓ 12 migrations applied in 1.84s', k:'ok' },
      { h:1, s:'npx wrangler deploy' },
      { s:'✓ Uploaded nexus (1.42 sec) · D1 + R2 bindings ready', k:'ok' },
      { s:'✓ Deployed 18 routes · https://blog.example.com', k:'hi' },
    ]),
  },
  {
    slug:'tmdb-hosts-on-cloudflare-pages', c:'blue', size:88,
    kick:'TMDB · DNS', name:'TMDB HOSTS',
    sub:'两个文件修好域名解析：<br>在线查看 IP，一键生成 hosts 片段。',
    chips:['Pages','hosts','直连'],
    art: cards([
      { t:'IP 池', s:'三网可用地址，按地区分批探测，掉线的自动下沉。' },
      { t:'hosts 片段', s:'复制即用，Windows、macOS、路由器三种格式。' },
      { t:'在线检测', s:'浏览器里实时测延迟，不用装任何客户端。' },
    ]),
  },
  {
    slug:'cookiecloud-worker-kv-self-host', c:'green', size:84,
    kick:'COOKIE · SYNC', name:'COOKIECLOUD',
    sub:'用 Worker + KV 自建加密 Cookie 同步，<br>数据不经过任何第三方服务器。',
    chips:['Worker','KV','端到端加密'],
    art: flow([
      { t:'浏览器扩展', s:'本地加密后上传', c:'#22d3ee' },
      { t:'Worker', s:'鉴权 · 读写', c:'#3ddc97' },
      { t:'KV', s:'按用户隔离', c:'#5b7cfa' },
      { t:'多设备', s:'拉取即解密', c:'#f5b544' },
    ]),
  },
  {
    slug:'text2img-workers-ai', c:'violet', size:92,
    kick:'CLOUDFLARE · AI', name:'WORKERS AI',
    sub:'用一个 Worker 搭个免费文生图站，<br>不用自己的密钥，也不占额度。',
    chips:['Workers AI','flux','免费'],
    art: term('POST /api/generate', [
      { h:1, s:'curl -X POST https://img.example.com/api/generate \\' },
      { s:'     -d \'{"prompt":"neon city at night"}\'', k:'hi' },
      { s:'→ 200 image/png · 1024×1024 · 3.4s', k:'ok' },
      { s:'→ model: @cf/black-forest-labs/flux-1-schnell', k:'hi' },
      { s:'→ quota: 10k neurons / day', k:'hi' },
    ]),
  },
  {
    slug:'telegram-web-proxy-on-workers', c:'cyan', size:80,
    kick:'TELEGRAM · WEB', name:'TG WEB PROXY',
    sub:'Workers 版 Telegram Web 反代，<br>打开网页版不用再等转圈。',
    chips:['Workers','反代','零成本'],
    art: flow([
      { t:'tgweb 入口', s:'web.telegram.org', c:'#22d3ee' },
      { t:'你的域名', s:'Worker 收口', c:'#38bdf8' },
      { t:'Worker', s:'头部改写 · 流式转发', c:'#3ddc97' },
      { t:'Telegram', s:'源站', c:'#f5b544' },
    ]),
  },
  {
    slug:'telegram-bot-api-proxy-cloudflare', c:'blue', size:80,
    kick:'TELEGRAM · BOT', name:'BOT API PROXY',
    sub:'把 api.telegram.org 换成自己的域名，<br>Bot 在国内也能直连。',
    chips:['Workers','Bot API','自定义域名'],
    art: flow([
      { t:'Bot 服务', s:'webhook / polling', c:'#22d3ee' },
      { t:'你的域名', s:'/bot<token>/…', c:'#5b7cfa' },
      { t:'Worker', s:'路径透传', c:'#3ddc97' },
      { t:'Bot API', s:'api.telegram.org', c:'#f5b544' },
    ]),
  },
  {
    slug:'cf-optimized-ip-worker-realtime', c:'amber', size:96,
    kick:'CLOUDFLARE · IP', name:'优选 IP',
    sub:'Worker 实时抓三网节点，<br>延迟、丢包、带宽一次看全。',
    chips:['Workers','三网','实时'],
    art: bars(
      [ { v:'38ms', t:'电信 中位延迟' }, { v:'99.2%', t:'可用率' }, { v:'42', t:'候选节点' } ],
      [ { t:'电信', v:38, c:'#22d3ee' }, { t:'联通', v:52, c:'#5b7cfa' }, { t:'移动', v:61, c:'#8b5cf6' },
        { t:'香港', v:44, c:'#3ddc97' }, { t:'日本', v:73, c:'#f5b544' }, { t:'新加坡', v:88, c:'#f0655f' } ]
    ),
  },
  {
    slug:'telegraph-image-on-pages-d1-telegram', c:'cyan', size:78,
    kick:'IMAGE · HOSTING', name:'TELEGRAPH IMG',
    sub:'Pages + D1 + Telegram，<br>一个不花存储费的图床。',
    chips:['Pages','D1','TG 存储'],
    art: tiles([
      { g:'IMG', s:'a1f3.png' }, { g:'IMG', s:'7c02.png' }, { g:'IMG', s:'d90e.png' }, { g:'IMG', s:'62ab.png' },
      { g:'IMG', s:'f4c1.png' }, { g:'IMG', s:'03de.png' }, { g:'IMG', s:'b7a8.png' }, { g:'IMG', s:'5e11.png' },
      { g:'IMG', s:'9cd4.png' }, { g:'IMG', s:'1b6f.png' }, { g:'IMG', s:'e820.png' }, { g:'IMG', s:'4a97.png' },
      { g:'IMG', s:'c35b.png' }, { g:'IMG', s:'88d1.png' }, { g:'IMG', s:'20fe.png' }, { g:'IMG', s:'6b0c.png' },
    ], 'img'),
  },
  {
    slug:'it-tools-on-cloudflare-pages', c:'violet', size:96,
    kick:'DEVELOPER · TOOLBOX', name:'IT-TOOLS',
    sub:'几十个开发者小工具，<br>一次部署到自己域名下。',
    chips:['Pages','Vue','离线可用'],
    art: tiles([
      { g:'JSON', s:'格式化' }, { g:'JWT', s:'解码' }, { g:'B64', s:'编解码' }, { g:'UUID', s:'生成' },
      { g:'HASH', s:'md5 / sha' }, { g:'CRON', s:'表达式' }, { g:'CIDR', s:'网段' }, { g:'QR', s:'二维码' },
      { g:'TIME', s:'时间戳' }, { g:'HEX', s:'进制' }, { g:'RSA', s:'密钥对' }, { g:'URL', s:'解析' },
      { g:'DIFF', s:'文本对比' }, { g:'COLOR', s:'取色' }, { g:'YAML', s:'转换' }, { g:'IP', s:'查询' },
    ]),
  },
  {
    slug:'edgetunnel-panel-on-cloudflare-pages', c:'blue', size:84,
    kick:'CLOUDFLARE · TUNNEL', name:'EDGETUNNEL',
    sub:'在 Pages 上跑一条 VLESS 通道，<br>带面板、带订阅、带优选。',
    chips:['Pages','VLESS','订阅'],
    art: flow([
      { t:'客户端', s:'v2rayN / sing-box', c:'#22d3ee' },
      { t:'Pages 域名', s:'WebSocket 入口', c:'#5b7cfa' },
      { t:'边缘网络', s:'CF 全球节点', c:'#3ddc97' },
      { t:'目标站点', s:'TCP / UDP', c:'#f5b544' },
    ]),
  },
  {
    slug:'one-ip-network-diagnostics-on-workers', c:'amber', size:96,
    kick:'NETWORK · DIAGNOSTICS', name:'ONE-IP',
    sub:'一个 Worker 做完网络诊断：<br>回显 IP、探测端口、对比线路。',
    chips:['Workers','诊断','无状态'],
    art: cards([
      { t:'回显 IP', s:'IPv4 与 IPv6 双栈，附 ASN、地区、时区信息。' },
      { t:'端口探测', s:'TCP 连通性与握手耗时，逐跳给出结论。' },
      { t:'线路对比', s:'三网延迟同屏，找出到你最快的那条路。' },
    ]),
  },
  {
    slug:'hd-icons-on-pages-r2', c:'green', size:96,
    kick:'ICON · LIBRARY', name:'HD-ICONS',
    sub:'图标放 R2，Pages 做前台，<br>按名称、分类、颜色检索。',
    chips:['Pages','R2','SVG'],
    art: tiles([
      { g:'SVG', s:'图标' }, { g:'PNG', s:'导出' }, { g:'AI', s:'源文件' }, { g:'ICON', s:'合集' },
      { g:'R2', s:'存储' }, { g:'CDN', s:'分发' }, { g:'WEBP', s:'压缩' }, { g:'ZIP', s:'打包' },
      { g:'DARK', s:'深色' }, { g:'LIGHT', s:'浅色' }, { g:'SIZE', s:'多规格' }, { g:'SEARCH', s:'检索' },
      { g:'TAG', s:'分类' }, { g:'API', s:'开放' }, { g:'FREE', s:'免费' }, { g:'HD', s:'高清' },
    ]),
  },
];

const BROWSERS = [
  process.env.EDGE_PATH,
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/microsoft-edge',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);

function findBrowser() {
  const hit = BROWSERS.find((p) => fs.existsSync(p));
  if (!hit) throw new Error('没找到 Edge / Chrome，可用 EDGE_PATH 指定可执行文件');
  return hit;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function getJson(port, pathname) {
  return new Promise((resolve, reject) => {
    http
      .get({ host: '127.0.0.1', port, path: pathname }, (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => resolve(JSON.parse(raw)));
      })
      .on('error', reject);
  });
}

function buildTemplates() {
  let n = 0;
  for (const d of covers) {
    fs.writeFileSync(path.join(OUT, `${d.slug}.html`), html({ ...d, ...A(d.c) }), 'utf8');
    n++;
  }
  console.log(`✓ ${n} 个封面模板 → ${OUT}`);
}

async function render() {
  const browser = findBrowser();
  const port = Number(process.env.CDP_PORT || 9411);
  const proc = spawn(
    browser,
    [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      '--force-device-scale-factor=1',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${path.join(OUT, '.edge-profile')}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

  let tabs = null;
  for (let i = 0; i < 60 && !tabs; i++) {
    try {
      tabs = await getJson(port, '/json/list');
    } catch {
      await sleep(400);
    }
  }
  if (!tabs) throw new Error('浏览器启动超时');

  const page = tabs.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let seq = 0;
  const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg.result);
      pending.delete(msg.id);
    }
  });
  const send = (method, params = {}) =>
    new Promise((res) => {
      const id = ++seq;
      pending.set(id, res);
      ws.send(JSON.stringify({ id, method, params }));
    });

  await new Promise((res) => ws.addEventListener('open', res, { once: true }));
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });

  const files = fs.readdirSync(OUT).filter((f) => f.endsWith('.html')).sort();
  for (const f of files) {
    const abs = path.join(OUT, f);
    await send('Page.navigate', { url: 'file:///' + abs.replace(/\\/g, '/') });
    await sleep(700);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, f.replace(/\.html$/, '.png')), Buffer.from(shot.data, 'base64'));
    console.log('  ·', f.replace(/\.html$/, '.png'));
  }

  ws.close();
  proc.kill();
  console.log(`✓ 渲染完成 → ${OUT}`);
}

buildTemplates();
if (!process.argv.includes('--no-render')) {
  render().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
