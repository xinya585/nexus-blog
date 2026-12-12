import type { Env, PostRow } from './env';
import { renderMarkdown, excerptFrom } from './markdown';
import { esc, formatDate, relTime, truncate } from './util';

export const DEFAULT_SETTINGS: Record<string, string> = {
  site_title: 'NEXUS',
  site_tagline: '在边缘运行的博客内核',
  site_description: '一个跑在 Cloudflare Workers 上的自托管博客。',
  logo_url: '',
  favicon_url: '',
  author_name: 'admin',
  author_bio: '',
  avatar_url: '',
  social_github: '',
  social_telegram: '',
  social_email: '',
  about_md: '',
  footer_note: 'Powered by NEXUS · Cloudflare Workers + D1 + R2',
  posts_per_page: '9',
  site_url: '',
  media_storage: 'r2',
  tg_bot_token: '',
  tg_chat_id: '',
  installed_at: '',
};

export type Settings = Record<string, string>;

/** 自定义导航条目：来自 pages（站内页面）与 nav_links（自由链接） */
export interface NavItem {
  label: string;
  href: string;
  external: boolean;
  children?: NavItem[];
}

const navStore = new WeakMap<Settings, NavItem[]>();

/** 取某个 settings 对象对应的导航条目（loadSettings 时已查好） */
export function navOf(settings: Settings): NavItem[] {
  return navStore.get(settings) || [];
}

async function loadNav(env: Env): Promise<NavItem[]> {
  try {
    const out: NavItem[] = [];
    const pages = await env.DB.prepare(
      `SELECT slug, title FROM pages WHERE in_nav = 1 AND status = 'published' ORDER BY sort ASC, id ASC`,
    ).all<{ slug: string; title: string }>();
    for (const p of pages.results || []) {
      out.push({ label: p.title, href: `/p/${encodeURIComponent(p.slug)}`, external: false });
    }
    const links = await env.DB.prepare(
      `SELECT id, label, url, parent_id FROM nav_links ORDER BY sort ASC, id ASC`,
    ).all<{ id: number; label: string; url: string; parent_id: number | null }>();
    const rows = links.results || [];
    const byId = new Map<number, { id: number; label: string; url: string; parent_id: number | null }>();
    for (const r of rows) byId.set(Number(r.id), r);

    const toItem = (r: { label: string; url: string }): NavItem => {
      const href = (r.url || '').trim();
      return { label: r.label, href, external: !!href && !href.startsWith('/') };
    };

    /* 只有一级条目能当父节点：父节点若自己也有父节点，则把子项提升为一级，避免多级嵌套 */
    const isTop = (r: { parent_id: number | null }): boolean => {
      if (!r.parent_id) return true;
      const p = byId.get(Number(r.parent_id));
      return !p || !!p.parent_id;
    };

    for (const r of rows) {
      if (!isTop(r)) continue;
      const item = toItem(r);
      const kids = rows.filter((c) => Number(c.parent_id) === Number(r.id));
      /* 一级菜单允许不填链接：只显示名字，靠子项撑起下拉；没有子项就没意义，直接跳过 */
      if (!item.href && !kids.length) continue;
      if (kids.length) {
        item.children = kids
          .filter((c) => (c.url || '').trim())
          .map((c) => toItem(c));
      }
      out.push(item);
    }
    return out;
  } catch {
    /* 迁移尚未执行时静默降级，站点不会因此 500 */
    return [];
  }
}

export async function loadSettings(env: Env): Promise<Settings> {
  const { results } = await env.DB.prepare('SELECT key, value FROM settings').all<{ key: string; value: string }>();
  const out: Settings = { ...DEFAULT_SETTINGS };
  for (const row of results || []) out[row.key] = row.value;

  /* 安装时间：首次读取时用最早的数据行回填，之后固定不再变化 */
  if (!out.installed_at) {
    const row = await env.DB.prepare(
      `SELECT MIN(t) AS t FROM (
         SELECT MIN(created_at) AS t FROM users
         UNION ALL SELECT MIN(created_at) AS t FROM posts
       )`,
    ).first<{ t: string | null }>();
    const since = (row?.t || '').trim() || new Date().toISOString().slice(0, 10);
    out.installed_at = since;
    await env.DB.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)')
      .bind('installed_at', since)
      .run();
  }
  navStore.set(out, await loadNav(env));
  return out;
}

/** 把秒数格式化成「X 天 Y 小时 Z 分钟 N 秒」的运行时长，天不限上限 */
function uptimeSpan(sec: number): string {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const ss = String(s).padStart(2, '0');
  if (d > 0) return `${d} 天 ${h} 小时 ${m} 分钟 ${ss} 秒`;
  if (h > 0) return `${h} 小时 ${m} 分钟 ${ss} 秒`;
  if (m > 0) return `${m} 分钟 ${ss} 秒`;
  return `${s} 秒`;
}

/** 终端卡用的英文短写法：5h 20m 23s */
function uptimeSpanEn(sec: number): string {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const ss = String(s).padStart(2, '0');
  if (d > 0) return `${d}d ${h}h ${m}m ${ss}s`;
  if (h > 0) return `${h}h ${m}m ${ss}s`;
  if (m > 0) return `${m}m ${ss}s`;
  return `${s}s`;
}

function uptimeStart(since: string): number {
  const iso = since.includes('T') ? since : since.replace(' ', 'T') + (since.length <= 10 ? 'T00:00:00Z' : 'Z');
  return Date.parse(iso);
}

export function formatUptime(since: string): string {
  const start = uptimeStart(since);
  if (!Number.isFinite(start)) return '';
  return uptimeSpan(Math.max(0, Math.floor((Date.now() - start) / 1000)));
}

/** 页脚用的运行时长片段，前面带分隔符 */
function uptimeText(settings: Settings): string {
  const since = settings.installed_at;
  if (!since) return '';
  const start = uptimeStart(since);
  if (!Number.isFinite(start)) return '';
  const sec = Math.max(0, Math.floor((Date.now() - start) / 1000));
  return ` · <span class="uptime" data-since="${start}" data-prefix="已运行 " title="安装于 ${esc(since)}">已运行 ${uptimeSpan(sec)}</span>`;
}

export function originOf(settings: Settings, url: URL): string {
  return (settings.site_url || url.origin).replace(/\/$/, '');
}

/** 社交链接规范化：允许填用户名、@用户名、域名路径或完整 URL */
export function socialUrl(kind: 'github' | 'telegram' | 'email', raw: string): string {
  const v = (raw || '').trim();
  if (!v) return '';
  if (kind === 'email') return /^mailto:/i.test(v) ? v : `mailto:${v.replace(/^mailto:/i, '')}`;
  if (/^https?:\/\//i.test(v)) return v;

  const bare = v.replace(/^@/, '').replace(/^\/+/, '').replace(/\/+$/, '');
  const hosts: Record<string, string> = { github: 'github.com', telegram: 't.me' };
  const host = hosts[kind];
  /* 用户把 www.github.com/xxx、t.me/xxx 这类写法直接贴进来时补协议 */
  if (new RegExp(`^(www\\.)?${host.replace('.', '\\.')}\\/`, 'i').test(bare)) return `https://${bare}`;
  return `https://${host}/${bare}`;
}

/* ------------------------------------------------------------------ icons */

const ICON = {
  search: '<svg class="i" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  arrow: '<svg class="i" viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  rss: '<svg class="i" viewBox="0 0 24 24"><path d="M5 19a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z"/><path d="M5 12a7 7 0 0 1 7 7M5 5a14 14 0 0 1 14 14"/></svg>',
  github: '<svg class="i" viewBox="0 0 24 24"><path d="M12 2a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48v-1.7c-2.78.6-3.37-1.34-3.37-1.34-.45-1.16-1.1-1.47-1.1-1.47-.9-.62.07-.6.07-.6 1 .07 1.53 1.03 1.53 1.03.9 1.52 2.34 1.08 2.9.83.1-.65.36-1.09.64-1.34-2.22-.25-4.56-1.11-4.56-4.95 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.65 0 0 .84-.27 2.75 1.02a9.6 9.6 0 0 1 5 0c1.91-1.29 2.75-1.02 2.75-1.02.55 1.38.2 2.4.1 2.65.64.7 1.03 1.59 1.03 2.68 0 3.85-2.35 4.7-4.57 4.94.36.31.68.92.68 1.85v2.74c0 .27.18.58.69.48A10 10 0 0 0 12 2Z" fill="currentColor" stroke="none"/></svg>',
  telegram: '<svg class="i" viewBox="0 0 24 24"><path d="m21 4-3 15-6-4.5M21 4 3 11l6 2.5M9 13.5 9 18l3-3"/></svg>',
  mail: '<svg class="i" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>',
  lock: '<svg class="i" viewBox="0 0 24 24"><rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
};

/* 主题切换：黑(月亮) / 白(太阳) / 自动(半明半暗圆) */
const THEME_ICON: Record<string, string> = {
  dark: '<svg class="ti" viewBox="0 0 24 24" aria-hidden="true"><path d="M20.6 15.1A8.9 8.9 0 0 1 8.9 3.4a8.9 8.9 0 1 0 11.7 11.7Z"/></svg>',
  light:
    '<svg class="ti" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.4 5.4l1.6 1.6M17 17l1.6 1.6M18.6 5.4 17 7M7 17l-1.6 1.6"/></svg>',
  auto: '<svg class="ti" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.2"/><path d="M12 3.8v16.4A8.2 8.2 0 0 0 12 3.8Z" fill="currentColor" stroke="none"/></svg>',
};

export function themeSwitch(style = ''): string {
  const item = (mode: string, label: string) =>
    `<button type="button" data-theme-set="${mode}" aria-pressed="false" title="${label}" aria-label="${label}">${THEME_ICON[mode]}</button>`;
  return `<div class="theme-switch" role="group" aria-label="主题模式"${style ? ` style="${style}"` : ''}>${item('dark', '深色')}${item('light', '浅色')}${item('auto', '跟随系统')}</div>`;
}

export function logo(size = 30): string {
  return `<svg viewBox="0 0 32 32" width="${size}" height="${size}" aria-hidden="true">
    <defs><linearGradient id="nxg" x1="4" y1="2" x2="28" y2="30" gradientUnits="userSpaceOnUse">
      <stop stop-color="#22d3ee"/><stop offset="1" stop-color="#8b5cf6"/></linearGradient></defs>
    <rect x="1" y="1" width="30" height="30" rx="8.5" fill="#070b14" stroke="url(#nxg)" stroke-width="1.4"/>
    <path d="M10 22.5V9.5l12 13V9.5" fill="none" stroke="url(#nxg)" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>
  </svg>`;
}

export function logoMark(settings: Settings, size = 30): string {
  const url = (settings.logo_url || '').trim();
  if (!url) return logo(size);
  return `<img class="brand-logo" src="${esc(url)}" alt="" style="height:${size}px;width:auto">`;
}

export function faviconHref(settings: Settings): string {
  return (settings.favicon_url || '').trim() || '/favicon.svg';
}

/* ----------------------------------------------------------------- layout */

export interface LayoutOptions {
  settings: Settings;
  title: string;
  description?: string;
  canonical?: string;
  origin: string;
  active?: string;
  content: string;
  bodyClass?: string;
  head?: string;
  hideChrome?: boolean;
}

export function layout(opts: LayoutOptions): string {
  const { settings, title, content, origin } = opts;
  const siteTitle = settings.site_title || 'NEXUS';
  const favicon = faviconHref(settings);
  const fullTitle = opts.canonical === '/' ? `${siteTitle} · ${settings.site_tagline}` : `${title} · ${siteTitle}`;
  const description = opts.description || settings.site_description || '';
  const canonical = opts.canonical ? `${origin}${opts.canonical}` : '';
  const active = opts.active || '';

  const baseNav = [
    ['/', '首页'],
    ['/posts', '文章'],
  ]
    .map(([href, label]) => `<a href="${href}"${active === href ? ' aria-current="page"' : ''}>${label}</a>`)
    .join('');

  const linkHtml = (it: NavItem, cls = ''): string =>
    `<a${cls ? ` class="${cls}"` : ''} href="${esc(it.href)}"${it.external ? ' target="_blank" rel="noopener"' : ''}${
      active === it.href ? ' aria-current="page"' : ''
    }>${esc(it.label)}${it.external ? '<span class="nav-ext" aria-hidden="true">↗</span>' : ''}</a>`;

  const extraNav = navOf(settings)
    .map((it) => {
      if (!it.children || !it.children.length) return linkHtml(it);
      /* 不填链接的一级菜单用 span 当触发器：只显示名字，不产生可点击的跳转 */
      const trigger = it.href
        ? `<a href="${esc(it.href)}"${it.external ? ' target="_blank" rel="noopener"' : ''}${
            active === it.href ? ' aria-current="page"' : ''
          } aria-haspopup="true">${esc(it.label)}<span class="nav-caret" aria-hidden="true">▾</span></a>`
        : `<span class="nav-drop-tab" role="button" tabindex="0" aria-haspopup="true">${esc(it.label)}<span class="nav-caret" aria-hidden="true">▾</span></span>`;
      return `<div class="nav-drop">
        ${trigger}
        <div class="nav-sub" role="menu">
          <div class="nav-sub-inner">${it.children.map((c) => linkHtml(c, 'nav-sub-link')).join('')}</div>
        </div>
      </div>`;
    })
    .join('');

  const nav = `${baseNav}${extraNav}<a href="/about"${active === '/about' ? ' aria-current="page"' : ''}>关于</a>`;

  return `<!DOCTYPE html>
<html lang="${esc(settings.site_lang || 'zh-CN')}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(fullTitle)}</title>
<meta name="description" content="${esc(truncate(description, 160))}">
${canonical ? `<link rel="canonical" href="${esc(canonical)}">` : ''}
<meta name="color-scheme" content="dark light">
<meta name="theme-color" content="#04060c">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(fullTitle)}">
<meta property="og:description" content="${esc(truncate(description, 180))}">
${canonical ? `<meta property="og:url" content="${esc(canonical)}">` : ''}
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="${esc(favicon)}"${/\.svg(?:[?#].*)?$/i.test(favicon) ? ' type="image/svg+xml"' : ''}>
<link rel="alternate" type="application/rss+xml" title="${esc(siteTitle)}" href="/rss.xml">
<link rel="stylesheet" href="/assets/site.css?v=57">
<script src="/theme.js?v=2"></script>
${opts.head || ''}
</head>
<body class="${esc(opts.bodyClass || '')}">
${opts.hideChrome ? '' : `<header class="site-head">
  <div class="wrap nav">
    <a class="brand" href="/">${logoMark(settings, 30)}<b>${esc(siteTitle)}</b><em>v0.1</em></a>
    <nav class="nav-links">${nav}</nav>
    <button class="nav-search-btn" type="button" data-search-open aria-label="搜索文章" aria-haspopup="dialog">${ICON.search}</button>
    ${themeSwitch()}
  </div>
</header>
<div class="nx-search" data-search-modal hidden>
  <div class="nx-search-box" role="dialog" aria-modal="true" aria-label="搜索文章">
    <div class="nx-search-head">
      <span class="nx-dot"></span><b>搜索文章</b>
      <button class="nx-search-close" type="button" data-search-close aria-label="关闭搜索">×</button>
    </div>
    <form action="/search" method="get" role="search">
      <div class="nx-search-field">
        <input type="search" name="q" placeholder="输入标题或正文关键词…" aria-label="搜索关键词" autocomplete="off" data-search-input>
        <button class="btn primary" type="submit">搜索</button>
      </div>
      <p class="nx-search-tip">回车直接搜，结果按匹配度排序。</p>
    </form>
  </div>
</div>`}
${content}
${opts.hideChrome ? '' : `<footer class="site-foot">
  <div class="wrap foot-inner">
    <p>© ${new Date().getFullYear()} ${esc(settings.author_name || siteTitle)} · ${esc(settings.footer_note)}${uptimeText(settings)}</p>
    <div class="foot-links">
      <a href="/rss.xml">RSS</a>
      <a href="/sitemap.xml">SITEMAP</a>
      ${settings.social_github ? `<a href="${esc(socialUrl('github', settings.social_github))}" target="_blank" rel="noopener">GITHUB</a>` : ''}
    </div>
  </div>
</footer>`}
<script src="/site.js?v=13" defer></script>
</body>
</html>`;
}

/* ------------------------------------------------------------- components */

export function postCard(post: PostRow): string {
  const cover = post.cover
    ? `<img class="post-cover" src="${esc(post.cover)}" alt="" loading="lazy" decoding="async">`
    : `<div class="post-cover ph">暂无封面</div>`;
  return `<a class="post-card" href="/post/${encodeURIComponent(post.slug)}">
    ${cover}
    <div class="post-card-body">
      <div class="meta"><span>${formatDate(post.published_at || post.created_at)}</span><span>·</span><span>${post.reading_time || 1} 分钟</span><span>·</span><span>${post.views} 次浏览</span></div>
      <h3>${esc(post.title)}</h3>
      <p>${esc(post.summary || excerptFrom(post.content, 96))}</p>
    </div>
  </a>`;
}

export function pager(base: string, page: number, totalPages: number): string {
  if (totalPages <= 1) return '';
  const sep = base.includes('?') ? '&' : '?';
  const link = (p: number, label: string) => `<a href="${esc(base)}${sep}page=${p}">${label}</a>`;
  const items: string[] = [];
  if (page > 1) items.push(link(page - 1, '‹'));
  const from = Math.max(1, page - 2);
  const to = Math.min(totalPages, page + 2);
  if (from > 1) items.push(link(1, '1'), '<span>…</span>');
  for (let p = from; p <= to; p++) {
    items.push(p === page ? `<span class="on">${p}</span>` : link(p, String(p)));
  }
  if (to < totalPages) items.push('<span>…</span>', link(totalPages, String(totalPages)));
  if (page < totalPages) items.push(link(page + 1, '›'));
  return `<nav class="pager" aria-label="分页">${items.join('')}</nav>`;
}

export interface HomeData {
  posts: PostRow[];
  latest: PostRow | null;
  featured: PostRow[];
  totalPosts: number;
  categoryCount: number;
  lastUpdated: string | null;
  totalViews: number;
}

const HOME_CARDS = 6;

export function homePage(settings: Settings, url: URL, data: HomeData): string {
  const origin = originOf(settings, url);
  const siteTitle = settings.site_title || 'NEXUS';
  const featuredList = Array.isArray(data.featured) ? data.featured : [];
  const featured = featuredList[0] || data.latest;
  const pinned = featuredList.length > 0;
  const featuredItems = featuredList.length ? featuredList : featured ? [featured] : [];
  const featuredIds = new Set(featuredItems.map((p) => p.id));
  const rest = (featured ? data.posts.filter((p) => !featuredIds.has(p.id)) : data.posts).slice(0, HOME_CARDS);
  const rotate = featuredItems.length > 1;
  const hasAnchor = featuredItems.some((p) => p.featured_role === 'anchor');
  const storageLabel = `d1 + r2${settings.media_storage === 'telegram' ? ' + tg' : ''}`;
  const upStart = settings.installed_at ? uptimeStart(settings.installed_at) : NaN;
  const upLine = Number.isFinite(upStart)
    ? `<div class="term-line"><s>uptime</s><span class="val uptime" data-since="${upStart}" data-lang="en">${uptimeSpanEn(Math.max(0, Math.floor((Date.now() - upStart) / 1000)))}</span></div>`
    : '';

  const fcMedia = featuredItems
    .map(
      (post, i) => `<div class="fc-slide fc-media-slide${i === 0 ? ' on' : ''}" data-fc-slide="${i}">${
        post.cover
          ? `<img src="${esc(post.cover)}" alt="" loading="${i === 0 ? 'eager' : 'lazy'}">`
          : `<div class="post-cover ph" style="height:100%">置顶</div>`
      }</div>`,
    )
    .join('');
  const fcBody = featuredItems
    .map(
      (post, i) => `<div class="fc-slide fc-body-slide${i === 0 ? ' on' : ''}" data-fc-slide="${i}"${hasAnchor && i === 0 ? ' data-fc-anchor' : ''} data-fc-body-slide data-fc-slug="${esc(post.slug)}">
        <div><span class="badge-status${post.featured_role === 'anchor' ? ' pinned' : ''}">${post.featured_role === 'anchor' ? '主编推荐' : pinned ? '轮换推荐' : '最新发布'}</span></div>
        <div class="meta"><span>${formatDate(post.published_at || post.created_at)}</span><span>·</span><span>${post.reading_time || 1} 分钟阅读</span><span>·</span><span>${post.views} 次浏览</span></div>
        <h2><a href="/post/${encodeURIComponent(post.slug)}">${esc(post.title)}</a></h2>
        <p>${esc(post.summary || excerptFrom(post.content, 130))}</p>
        <div><a class="btn ghost" href="/post/${encodeURIComponent(post.slug)}">阅读全文 ${ICON.arrow}</a></div>
      </div>`,
    )
    .join('');
  const fcDots = rotate
    ? `<div class="fc-dots" role="tablist" aria-label="推荐切换">${featuredItems
        .map(
          (post, i) =>
            `<button type="button" class="fc-dot${i === 0 ? ' on' : ''}" data-fc-dot="${i}" role="tab" aria-selected="${i === 0 ? 'true' : 'false'}" aria-label="第 ${i + 1} 篇：${esc(post.title)}"></button>`,
        )
        .join('')}<button type="button" class="fc-pause" data-fc-pause aria-label="暂停自动轮换">Ⅱ</button></div>`
    : '';
  const featuredHtml = featured
    ? `<div class="featured fc-rotator" data-fc-rotator data-fc-interval="4500" data-fc-anchor-interval="7000" role="region" aria-label="${rotate ? '置顶推荐轮换' : '置顶推荐'}">
        <div class="fc-media">
          <div class="fc-stack">${fcMedia}</div>
          <div class="fc-scan" aria-hidden="true"></div>
          <div class="fc-hud" aria-hidden="true"><i></i><span data-fc-count>01 / ${String(featuredItems.length).padStart(2, '0')}</span></div>
          ${fcDots}
        </div>
        <div class="fc-body">
          <div class="fc-stack">${fcBody}</div>
        </div>
      </div>`
    : '';

  const content = `<main class="wrap">
  <section class="hero">
    <div>
      <div class="kicker">系统在线 · 边缘运行</div>
      <h1>${esc(settings.site_tagline || '在边缘运行的博客内核')}<br><em>零服务器 · 全球边缘</em></h1>
      <p class="lede">${esc(settings.site_description || '')}</p>
      <div class="hero-actions">
        <a class="btn primary" href="${featured ? `/post/${encodeURIComponent(featured.slug)}` : '#latest'}"${rotate ? ' data-fc-hero' : ''}>开始阅读 ${ICON.arrow}</a>
        <a class="btn ghost" href="/about">关于本站</a>
      </div>
      <div class="hero-stats">
        <div class="hstat"><b>${String(data.totalPosts).padStart(2, '0')}</b><span>已发布文章</span></div>
        <div class="hstat"><b>${String(data.categoryCount).padStart(2, '0')}</b><span>个分类</span></div>
        <div class="hstat"><b>${data.lastUpdated ? formatDate(data.lastUpdated).slice(5) : '—'}</b><span>最近更新</span></div>
      </div>
    </div>
    <div class="terminal">
      <div class="term-bar"><i></i><i></i><i></i><span>nexus@edge</span></div>
      <div class="term-body">
        <div class="term-line"><b>$</b><span>nexus --status</span></div>
        <div class="term-line"><s>runtime</s><span class="val">workerd</span></div>
        <div class="term-line"><s>storage</s><span class="val">${storageLabel}</span></div>
        <div class="term-line"><s>posts</s><span class="val">${data.totalPosts}</span></div>
        <div class="term-line"><s>views</s><span class="val">${data.totalViews}</span></div>
        <div class="term-line"><s>updated</s><span class="val">${data.lastUpdated ? formatDate(data.lastUpdated) : '—'}</span></div>
        ${upLine}
        <div class="term-prompt">ready<span class="mono">_</span></div>
      </div>
    </div>
  </section>

  <section class="section" id="latest">
    <div class="section-head">
      <div>
        <div class="kicker">最新</div>
        <h2>最新发布</h2>
      </div>
      <a class="more" href="/posts">全部文章 →</a>
    </div>
    ${featuredHtml}
    ${rest.length ? `<div class="post-grid">${rest.map(postCard).join('')}</div>` : featured ? '' : `<div class="empty"><div class="big">暂无数据</div><p>还没有已发布的文章。</p></div>`}
    ${rest.length ? `<div style="display:flex;justify-content:center;margin-top:30px"><a class="btn ghost" href="/posts">查看全部 ${data.totalPosts} 篇文章 ${ICON.arrow}</a></div>` : ''}
  </section>
</main>`;

  return layout({
    settings,
    title: `${siteTitle} · ${settings.site_tagline}`,
    description: settings.site_description,
    canonical: '/',
    origin,
    active: '/',
    content,
  });
}

export interface ArticleData {
  post: PostRow;
  html: string;
  toc: { id: string; text: string; level: number }[];
  prev: PostRow | null;
  next: PostRow | null;
  categories?: { id: number; name: string }[];
}

export function postPage(settings: Settings, url: URL, data: ArticleData): string {
  const origin = originOf(settings, url);
  const { post } = data;
  const published = post.published_at || post.created_at;
  const authorName = settings.author_name || 'admin';
  const authorAvatar = settings.avatar_url || '/avatar.svg';
  const tocHtml = data.toc.length >= 2
    ? `<aside class="toc"><div class="toc-title">本页目录</div>${data.toc
        .map((t) => `<a class="l${t.level}" href="#${esc(t.id)}">${esc(t.text)}</a>`)
        .join('')}</aside>`
    : '';

  const content = `<main class="wrap">
  <article>
    <header class="article-head">
      <div class="byline">
        <img class="byline-avatar" src="${esc(authorAvatar)}" alt="">
        <span class="byline-name">${esc(authorName)}</span>
      </div>
      <div class="meta-row">
        <span>${formatDate(published)}</span><span>·</span>
        <span>${post.reading_time || 1} 分钟阅读</span><span>·</span>
        <span>${post.views} 次浏览</span>
        ${(data.categories || [])
          .map((c) => `<span>·</span><a class="meta-cat" href="/posts?category=${c.id}">${esc(c.name)}</a>`)
          .join('')}
      </div>
      <h1>${esc(post.title)}</h1>
      ${post.summary ? `<p class="article-summary">${esc(post.summary)}</p>` : ''}
      ${post.cover ? `<figure class="article-cover"><img src="${esc(post.cover)}" alt="" loading="eager"></figure>` : ''}
    </header>
    <div class="article-layout">
      <div class="prose">${data.html}</div>
      ${tocHtml}
    </div>
    <div class="article-foot">
      <div class="meta-row" style="color:var(--dim-2)">最后更新 ${formatDate(post.updated_at, true)}</div>
      <a class="btn ghost sm" href="/">← 返回列表</a>
    </div>
    ${data.prev || data.next ? `<nav class="post-nav">
      ${data.prev ? `<a href="/post/${encodeURIComponent(data.prev.slug)}"><span class="lbl">← 上一篇 · ${data.prev.views} 次浏览</span><span class="ttl">${esc(data.prev.title)}</span></a>` : '<span></span>'}
      ${data.next ? `<a class="next" href="/post/${encodeURIComponent(data.next.slug)}"><span class="lbl">下一篇 · ${data.next.views} 次浏览 →</span><span class="ttl">${esc(data.next.title)}</span></a>` : ''}
    </nav>` : ''}
  </article>
</main>`;

  const jsonLd = `<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: post.title,
    datePublished: published,
    dateModified: post.updated_at,
    author: {
      '@type': 'Person',
      name: authorName,
      image: authorAvatar.startsWith('http') ? authorAvatar : `${origin}${authorAvatar}`,
    },
    image: post.cover ? `${origin}${post.cover}` : undefined,
  }).replace(/</g, '\\u003c')}</script>`;

  return layout({
    settings,
    title: post.title,
    description: post.summary || excerptFrom(post.content, 150),
    canonical: `/post/${encodeURIComponent(post.slug)}`,
    origin,
    content,
    head: jsonLd,
  });
}

export interface ListData {
  title: string;
  kicker: string;
  description?: string;
  posts: PostRow[];
  page: number;
  totalPages: number;
  base: string;
  empty?: string;
  active?: string;
  categories?: CategoryChip[];
  total?: number;
  activeCategory?: number | null;
}

export interface CategoryChip {
  id: number;
  name: string;
  count: number;
}

function categoryBar(categories: CategoryChip[], total: number, activeId: number | null | undefined): string {
  if (!categories.length) return '';
  const chip = (href: string, label: string, count: number, on: boolean) =>
    `<a class="cat-chip${on ? ' on' : ''}" href="${href}"${on ? ' aria-current="page"' : ''}>${esc(label)}<b>${count}</b></a>`;
  return `<div class="cat-bar">
    ${chip('/posts', '全部', total, !activeId)}
    ${categories.map((c) => chip(`/posts?category=${c.id}`, c.name, c.count, activeId === c.id)).join('')}
  </div>`;
}

export function listPage(settings: Settings, url: URL, data: ListData): string {
  const origin = originOf(settings, url);
  const content = `<main class="wrap">
  <div class="page-head">
    <div class="kicker">${esc(data.kicker)}</div>
    <h1>${esc(data.title)}</h1>
    ${data.description ? `<p>${esc(data.description)}</p>` : ''}
    ${data.categories ? categoryBar(data.categories, data.total ?? 0, data.activeCategory) : ''}
  </div>
  <section class="section">
    ${data.posts.length
      ? `<div class="post-grid">${data.posts.map(postCard).join('')}</div>`
      : `<div class="empty"><div class="big">暂无内容</div><p>${esc(data.empty || '没有找到相关内容。')}</p></div>`}
    ${pager(data.base, data.page, data.totalPages)}
  </section>
</main>`;
  return layout({
    settings,
    title: data.title,
    description: data.description || settings.site_description,
    canonical: data.base,
    origin,
    content,
    active: data.active,
  });
}

export function aboutPage(settings: Settings, url: URL): string {
  const origin = originOf(settings, url);
  const html = renderMarkdown(settings.about_md || '').html;
  const social = [
    settings.social_github ? `<a class="tag" href="${esc(socialUrl('github', settings.social_github))}" target="_blank" rel="noopener">GitHub</a>` : '',
    settings.social_telegram ? `<a class="tag" href="${esc(socialUrl('telegram', settings.social_telegram))}" target="_blank" rel="noopener">Telegram</a>` : '',
    settings.social_email ? `<a class="tag" href="${esc(socialUrl('email', settings.social_email))}">Email</a>` : '',
  ].join('');

  const content = `<main class="wrap">
  <section class="section about-content">
    <div class="prose">${html || '<p>还没有填写关于页面，去后台设置里补充吧。</p>'}</div>
  </section>
  <section class="section about-author">
    <div class="kicker">作者</div>
    <h2>${esc(settings.author_name || 'About')}</h2>
    ${settings.author_bio ? `<p>${esc(settings.author_bio)}</p>` : ''}
    <div class="tag-cloud">${social}</div>
  </section>
</main>`;
  return layout({ settings, title: '关于', origin, canonical: '/about', content });
}

export function pagePage(
  settings: Settings,
  url: URL,
  page: { slug: string; title: string; content: string },
): string {
  const origin = originOf(settings, url);
  const rendered = renderMarkdown(page.content || '');
  const plain = (page.content || '').replace(/[#>*`_\-\[\]()!]/g, ' ').replace(/\s+/g, ' ').trim();
  const content = `<main class="wrap">
  <section class="section">
    <div class="kicker">页面 / ${esc(page.slug)}</div>
    <h1 style="font-size:clamp(26px,4vw,40px);margin:12px 0 6px">${esc(page.title)}</h1>
    <div class="prose">${rendered.html || '<p>这个页面还没有内容。</p>'}</div>
  </section>
</main>`;
  return layout({
    settings,
    title: page.title,
    description: truncate(plain, 150),
    canonical: `/p/${encodeURIComponent(page.slug)}`,
    origin,
    content,
    active: `/p/${encodeURIComponent(page.slug)}`,
  });
}

export function notFoundPage(settings: Settings, url: URL): string {
  const origin = originOf(settings, url);
  const content = `<main class="wrap">
  <section class="section" style="min-height:56vh;display:grid;place-items:center;text-align:center">
    <div>
      <div class="kicker" style="justify-content:center">页面不存在</div>
      <h1 style="font-size:clamp(54px,10vw,110px);margin:14px 0 6px;letter-spacing:-4px">404</h1>
      <p class="dim" style="margin:0 0 22px">这条路径没有对应的内容。</p>
      <a class="btn primary" href="/">返回首页</a>
    </div>
  </section>
</main>`;
  return layout({ settings, title: '404', origin, content, description: '页面不存在' });
}

/* ------------------------------------------------------------------- feeds */

export function rssFeed(settings: Settings, origin: string, posts: PostRow[]): string {
  const items = posts
    .map(
      (p) => `<item>
  <title>${esc(p.title)}</title>
  <link>${origin}/post/${encodeURIComponent(p.slug)}</link>
  <guid isPermaLink="true">${origin}/post/${encodeURIComponent(p.slug)}</guid>
  <pubDate>${new Date(p.published_at || p.created_at).toUTCString()}</pubDate>
  <description>${esc(p.summary || excerptFrom(p.content, 200))}</description>
</item>`,
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
  <title>${esc(settings.site_title)}</title>
  <link>${origin}</link>
  <description>${esc(settings.site_description)}</description>
  <language>zh-CN</language>
  <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
${items}
</channel></rss>`;
}

export function sitemap(origin: string, posts: PostRow[], categories: { id: number }[] = []): string {
  const urls = [
    `<url><loc>${origin}/</loc><changefreq>daily</changefreq></url>`,
    `<url><loc>${origin}/posts</loc><changefreq>daily</changefreq></url>`,
    `<url><loc>${origin}/about</loc></url>`,
    ...posts.map(
      (p) =>
        `<url><loc>${origin}/post/${encodeURIComponent(p.slug)}</loc><lastmod>${new Date(p.updated_at).toISOString().slice(0, 10)}</lastmod></url>`,
    ),
    ...categories.map((c) => `<url><loc>${origin}/posts?category=${c.id}</loc></url>`),
  ].join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>`;
}

export { relTime };
