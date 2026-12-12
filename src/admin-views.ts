import type { PostRow, MediaRow } from './env';
import type { Settings } from './views';
import { faviconHref, logoMark, themeSwitch } from './views';
import { bytes, esc, formatDate } from './util';

const ICON = {
  dash: '<svg class="i" viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/></svg>',
  posts: '<svg class="i" viewBox="0 0 24 24"><path d="M5 4h11l3 3v13H5z"/><path d="M8 9h8M8 13h8M8 17h5"/></svg>',
  page: '<svg class="i" viewBox="0 0 24 24"><path d="M6 3h9l4 4v14H6z"/><path d="M10 11h6M10 15h6M10 7h2"/></svg>',
  tag: '<svg class="i" viewBox="0 0 24 24"><path d="M4 5h9l7 7-7 7H4z"/><circle cx="8.5" cy="12" r="1.5"/></svg>',
  media: '<svg class="i" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m21 16-5-5-6 6"/></svg>',
  gear: '<svg class="i" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1Z"/></svg>',
  eye: '<svg class="i" viewBox="0 0 24 24"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>',
  out: '<svg class="i" viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-8 8"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
  plus: '<svg class="i" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  lock: '<svg class="i" viewBox="0 0 24 24"><rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
};

function faviconTag(settings: Settings): string {
  const href = faviconHref(settings);
  return `<link rel="icon" href="${esc(href)}"${/\.svg(?:[?#].*)?$/i.test(href) ? ' type="image/svg+xml"' : ''}>`;
}

function shell(
  settings: Settings,
  user: { name: string; email: string },
  active: string,
  title: string,
  crumbs: string,
  content: string,
  head = '',
): string {
  const nav: [string, string, string][] = [
    ['/admin', '概览', ICON.dash],
    ['/admin/posts', '文章', ICON.posts],
    ['/admin/pages', '页面', ICON.page],
    ['/admin/categories', '分类', ICON.tag],
    ['/admin/media', '媒体库', ICON.media],
    ['/admin/settings', '设置', ICON.gear],
  ];
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · ${esc(settings.site_title)} Admin</title>
<meta name="robots" content="noindex,nofollow">
<meta name="color-scheme" content="dark light">
<meta name="theme-color" content="#04060c">
${faviconTag(settings)}
<link rel="stylesheet" href="/assets/site.css?v=57">
<script src="/theme.js?v=2"></script>
${head}
</head>
<body>
<div class="admin">
  <aside class="side">
    <a class="brand" href="/admin">${logoMark(settings, 26)}<b style="font-size:14px">${esc(settings.site_title)}</b></a>
    <div class="side-label">工作台</div>
    ${nav
      .map(
        ([href, label, icon]) =>
          `<a class="side-link${active === href ? ' on' : ''}" href="${href}">${icon}<span>${label}</span></a>`,
      )
      .join('')}
    <div class="side-bottom">
      ${themeSwitch()}
      <a class="side-link" href="/" target="_blank" rel="noopener">${ICON.out}<span>查看站点</span></a>
      <div class="side-user"><span class="avatar">${esc((user.name || 'A').slice(0, 1).toUpperCase())}</span><span>${esc(user.email)}</span></div>
      <form method="post" action="/admin/logout" style="margin:0">
        <button class="side-link" type="submit" style="width:100%;background:none;border:0;cursor:pointer;text-align:left">${ICON.lock}<span>退出登录</span></button>
      </form>
    </div>
  </aside>
  <main class="main">
    <div class="main-head">
      <div>
        <div class="crumbs">${crumbs}</div>
        <h1>${esc(title)}</h1>
      </div>
      <div style="display:flex;gap:8px;align-items:center">
        <a class="btn primary" href="/admin/posts/new">${ICON.plus} 写文章</a>
      </div>
    </div>
    ${content}
  </main>
</div>
<div class="toast-wrap" id="toasts"></div>
<script src="/assets/admin.js?v=14" defer></script>
</body>
</html>`;
}

export function loginPage(settings: Settings, opts: { csrf: string; error?: string; needsSetup: boolean }): string {
  const body = `<div class="auth-wrap">
  <div class="auth-card panel corner">
    <a class="brand" href="/" style="text-decoration:none">${logoMark(settings, 34)}<b>${esc(settings.site_title)}</b></a>
    <h1>${opts.needsSetup ? '初始化站点' : '控制台登录'}</h1>
    <p class="sub">${opts.needsSetup ? '还没有管理员账号，先创建一个。' : '只有站点所有者可以进入后台。'}</p>
    ${opts.error ? `<div class="toast err" style="margin-bottom:14px;animation:none">${esc(opts.error)}</div>` : ''}
    <form method="post" action="${opts.needsSetup ? '/admin/setup' : '/admin/login'}">
      <input type="hidden" name="csrf" value="${esc(opts.csrf)}">
      ${opts.needsSetup ? `<div class="field"><label for="name">显示名称</label><input class="input" id="name" name="name" placeholder="admin" autocomplete="nickname"></div>` : ''}
      <div class="field">
        <label for="email">${opts.needsSetup ? '邮箱' : '邮箱或用户名'}</label>
        <input class="input" id="email" name="email" type="${opts.needsSetup ? 'email' : 'text'}" required autocomplete="username" placeholder="${opts.needsSetup ? 'you@example.com' : 'admin'}">
      </div>
      <div class="field">
        <label for="password">密码</label>
        <input class="input" id="password" name="password" type="password" required autocomplete="${opts.needsSetup ? 'new-password' : 'current-password'}" placeholder="${opts.needsSetup ? '至少 8 位' : '输入密码'}">
        ${opts.needsSetup ? '<span class="hint">建议 12 位以上，混大小写与符号。</span>' : ''}
      </div>
      <button class="btn primary block" type="submit">${opts.needsSetup ? '创建并进入' : '进入控制台'}</button>
    </form>
    ${themeSwitch('margin:18px auto 0;display:flex;width:max-content')}
    <div class="auth-foot">NEXUS · 边缘原生博客引擎</div>
  </div>
</div>`;
  return `<!DOCTYPE html><html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${opts.needsSetup ? '初始化' : '登录'} · ${esc(settings.site_title)}</title>
<meta name="robots" content="noindex,nofollow"><meta name="color-scheme" content="dark light">
<meta name="theme-color" content="#04060c">
${faviconTag(settings)}<link rel="stylesheet" href="/assets/site.css?v=57">
<script src="/theme.js?v=2"></script>
</head><body>${body}</body></html>`;
}

export interface AdminStats {
  total: number;
  published: number;
  drafts: number;
  views: number;
  mediaCount: number;
  mediaBytes: number;
  categories: number;
}

export function dashboardPage(
  settings: Settings,
  user: { name: string; email: string },
  stats: AdminStats,
  recent: PostRow[],
  media: MediaRow[],
): string {
  const content = `
  <div class="stats">
    <div class="stat"><span class="k">文章</span><span class="v">${stats.total}</span><span class="d">${stats.published} 已发布 · ${stats.drafts} 草稿</span></div>
    <div class="stat"><span class="k">浏览</span><span class="v">${stats.views}</span><span class="d">全部文章累计</span></div>
    <div class="stat"><span class="k">分类</span><span class="v">${stats.categories}</span><span class="d">内容分区</span></div>
    <div class="stat"><span class="k">媒体</span><span class="v">${stats.mediaCount}</span><span class="d">${bytes(stats.mediaBytes)} 占用</span></div>
  </div>

  <div style="display:grid;grid-template-columns:minmax(0,1.55fr) minmax(0,1fr);gap:16px" class="dash-grid">
    <section class="panel panel-pad">
      <div class="panel-head"><h2>最近文章</h2><a class="note" href="/admin/posts">查看全部 →</a></div>
      ${recent.length
        ? `<table class="table"><thead><tr><th>标题</th><th>状态</th><th>更新</th></tr></thead><tbody>${recent
            .map(
              (p) => `<tr>
          <td><a class="t-title" href="/admin/posts/${p.id}">${esc(p.title)}</a></td>
          <td>${p.status === 'published' ? '<span class="pill live dot">已发布</span>' : '<span class="pill draft dot">草稿</span>'}</td>
          <td class="mono">${formatDate(p.updated_at, true)}</td>
        </tr>`,
            )
            .join('')}</tbody></table>`
        : `<div class="empty"><div class="big">暂无文章</div><p>从右上角「写文章」开始。</p></div>`}
    </section>

    <section class="panel panel-pad">
      <div class="panel-head"><h2>最近上传</h2><a class="note" href="/admin/media">媒体库 →</a></div>
      ${media.length
        ? `<div class="media-grid" style="grid-template-columns:repeat(2,1fr)">${media
            .map(
              (m) => `<div class="media-item"><div class="thumb">${
                m.mime.startsWith('image/')
                  ? `<img src="/media/${esc(m.key)}" alt="" loading="lazy">`
                  : `<span class="vid">${esc(m.mime.split('/')[1] || 'FILE')}</span>`
              }</div></div>`,
            )
            .join('')}</div>`
        : `<div class="empty"><div class="big">暂无文件</div><p>还没有上传文件。</p></div>`}
    </section>
  </div>`;
  return shell(settings, user, '/admin', '概览', '工作台 / <b>概览</b>', content);
}

export function postsPage(
  settings: Settings,
  user: { name: string; email: string },
  posts: (PostRow & { category_name?: string | null })[],
  opts: {
    q: string;
    status: string;
    sort: string;
    cat: string;
    categories: { id: number; name: string; count: number; sort: number }[];
    page: number;
    totalPages: number;
  },
): string {
  const extra = (o: { status?: string; sort?: string; cat?: string; q?: string }) => {
    const params: string[] = [];
    const status = o.status ?? opts.status;
    const sort = o.sort ?? opts.sort;
    const cat = o.cat ?? opts.cat;
    const q = o.q ?? opts.q;
    if (status) params.push(`status=${encodeURIComponent(status)}`);
    if (sort && sort !== 'updated') params.push(`sort=${encodeURIComponent(sort)}`);
    if (cat) params.push(`cat=${encodeURIComponent(cat)}`);
    if (q) params.push(`q=${encodeURIComponent(q)}`);
    return params.join('&');
  };
  const qs = (p: number) => {
    const qsStr = extra({});
    return `/admin/posts?page=${p}${qsStr ? `&${qsStr}` : ''}`;
  };
  const rows = posts
    .map(
      (p) => `<tr>
      <td><a class="t-title" href="/admin/posts/${p.id}">${esc(p.title)}</a><div class="mono" style="font-size:10.5px;margin-top:2px">/${esc(p.slug)}</div></td>
      <td>${p.category_name ? `<span class="pill" style="text-transform:none;letter-spacing:0">${esc(p.category_name)}</span>` : '<span class="mono" style="font-size:11px;color:var(--dim-2)">未分类</span>'}</td>
      <td>${p.status === 'published' ? '<span class="pill live dot">已发布</span>' : '<span class="pill draft dot">草稿</span>'}</td>
      <td class="mono">${p.views}</td>
      <td class="mono">${formatDate(p.updated_at, true)}</td>
      <td><div class="t-actions">
        <a class="btn ghost sm" href="/post/${encodeURIComponent(p.slug)}" target="_blank" rel="noopener">查看</a>
        <a class="btn ghost sm" href="/admin/posts/${p.id}">编辑</a>
      </div></td>
    </tr>`,
    )
    .join('');

  const content = `
  <section class="panel panel-pad">
    <div class="panel-head">
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        ${[
          ['', '全部'],
          ['published', '已发布'],
          ['draft', '草稿'],
        ]
          .map(
            ([v, label]) =>
              `<a class="btn ${opts.status === v ? 'primary' : 'ghost'} sm" href="/admin/posts${extra({ status: v, q: '' }) ? `?${extra({ status: v, q: '' })}` : ''}">${label}</a>`,
          )
          .join('')}
      </div>
      <form method="get" action="/admin/posts" style="display:flex;gap:8px;flex-wrap:wrap">
        ${opts.status ? `<input type="hidden" name="status" value="${esc(opts.status)}">` : ''}
        <input class="input" name="q" value="${esc(opts.q)}" placeholder="搜索标题 / 内容" style="width:190px;padding:7px 11px">
        <select class="select" name="cat" style="width:150px;padding:7px 11px" onchange="this.form.submit()">
          <option value="">全部分类</option>
          ${opts.categories
            .map((c) => `<option value="${c.id}"${String(c.id) === opts.cat ? ' selected' : ''}>${esc(c.name)}（${c.count}）</option>`)
            .join('')}
          <option value="none"${opts.cat === 'none' ? ' selected' : ''}>未分类</option>
        </select>
        <select class="select" name="sort" style="width:150px;padding:7px 11px" onchange="this.form.submit()">
          ${[
            ['updated', '按更新时间'],
            ['published', '按发布时间'],
            ['views', '按浏览量'],
            ['title', '按标题'],
          ]
            .map(([v, label]) => `<option value="${v}"${opts.sort === v ? ' selected' : ''}>${label}</option>`)
            .join('')}
        </select>
        <button class="btn ghost sm" type="submit">搜索</button>
      </form>
    </div>
    ${posts.length
      ? `<table class="table"><thead><tr><th>标题</th><th>分类</th><th>状态</th><th>浏览</th><th>更新</th><th></th></tr></thead><tbody>${rows}</tbody></table>`
      : `<div class="empty"><div class="big">暂无结果</div><p>没有符合条件的文章。</p></div>`}
  </section>
  ${opts.totalPages > 1
    ? `<nav class="pager">${Array.from({ length: opts.totalPages }, (_, i) => i + 1)
        .map((p) => (p === opts.page ? `<span class="on">${p}</span>` : `<a href="${qs(p)}">${p}</a>`))
        .join('')}</nav>`
    : ''}`;
  return shell(settings, user, '/admin/posts', '文章', '工作台 / <b>文章</b>', content);
}

export function categoriesPage(
  settings: Settings,
  user: { name: string; email: string },
  categories: { id: number; name: string; count: number; sort: number }[],
): string {
  const rows = categories
    .map(
      (c, i) => `<tr data-row="${c.id}">
      <td class="mono" style="width:88px">
        <div style="display:flex;align-items:center;gap:4px">
          <span style="color:var(--dim-2)">${String(i + 1).padStart(2, '0')}</span>
          <button class="btn ghost sm" style="width:28px;padding:0;justify-content:center" type="button" data-cat-up="${c.id}"${i === 0 ? ' disabled' : ''} title="上移"><svg class="i" style="width:13px;height:13px" viewBox="0 0 24 24"><path d="M6 14.5l6-6 6 6"/></svg></button>
          <button class="btn ghost sm" style="width:28px;padding:0;justify-content:center" type="button" data-cat-down="${c.id}"${i === categories.length - 1 ? ' disabled' : ''} title="下移"><svg class="i" style="width:13px;height:13px" viewBox="0 0 24 24"><path d="M6 9.5l6 6 6-6"/></svg></button>
        </div>
      </td>
      <td><input class="input cat-name" data-id="${c.id}" value="${esc(c.name)}" style="max-width:280px"></td>
      <td class="mono">${c.count} 篇</td>
      <td><div class="t-actions">
        <button class="btn primary sm" type="button" data-cat-save="${c.id}">保存</button>
        <a class="btn ghost sm" href="/posts?category=${c.id}" target="_blank" rel="noopener">查看</a>
        <button class="btn danger sm" type="button" data-cat-del="${c.id}">删除</button>
      </div></td>
    </tr>`,
    )
    .join('');

  const content = `
  <section class="panel panel-pad" style="margin-bottom:16px">
    <h3 style="margin:0 0 12px;font-size:15px">新建分类</h3>
    <div style="display:flex;gap:10px;flex-wrap:wrap">
      <input class="input" id="cat-new" placeholder="分类名称，例如：教程 / 随笔 / 折腾" style="max-width:320px">
      <button class="btn primary sm" type="button" id="cat-add">添加分类</button>
    </div>
    <p class="hint" style="margin:10px 0 0">分类用于把文章分组，<b>一篇文章可以勾选多个分类</b>（勾选中最靠前的一个作为主分类，用于列表与导出）；用 ↑ ↓ 调整顺序，顺序会同步到文章页顶部的分类按钮。</p>
  </section>
  <section class="panel panel-pad">
    ${categories.length
      ? `<table class="table"><thead><tr><th>顺序</th><th>名称</th><th>文章数</th><th style="width:260px"></th></tr></thead><tbody>${rows}</tbody></table>`
      : `<div class="empty"><div class="big">还没有分类</div><p>先在上方创建一个，然后在文章里选择它。</p></div>`}
  </section>`;
  return shell(settings, user, '/admin/categories', '分类', '工作台 / <b>分类</b>', content);
}

export function editorPage(
  settings: Settings,
  user: { name: string; email: string },
  post: PostRow | null,
  categories: { id: number; name: string }[] = [],
  selectedCategoryIds: number[] = [],
): string {
  const chosen = selectedCategoryIds.length
    ? selectedCategoryIds.map(String)
    : post?.category_id
      ? [String(post.category_id)]
      : [];
  const data = {
    id: post?.id ?? null,
    slug: post?.slug || '',
    title: post?.title || '',
    summary: post?.summary || '',
    content: post?.content || '',
    cover: post?.cover || '',
    status: post?.status || 'draft',
    featured: post?.featured ? 1 : 0,
    featured_role: post?.featured_role || 'rotate',
    featured_until: post?.featured_until ? String(post.featured_until).slice(0, 10) : '',
    category_id: post?.category_id ?? '',
    category_ids: chosen,
  };
  const json = JSON.stringify(data).replace(/</g, '\\u003c');

  const content = `
  <div class="editor-grid">
    <div class="editor-main">
      <div class="panel panel-pad" style="padding:18px 20px">
        <input class="title-input" id="f-title" placeholder="文章标题…" value="${esc(data.title)}">
        <div style="display:flex;gap:12px;margin-top:12px;align-items:center;flex-wrap:wrap">
          <span class="mono" style="font-size:11px;color:var(--dim-2)">/post/</span>
          <input class="input" id="f-slug" value="${esc(data.slug)}" placeholder="slug" style="width:240px;padding:6px 10px;font-family:var(--mono);font-size:12px">
          <span class="mono" style="font-size:10.5px;color:var(--dim-2)">留空将根据标题生成</span>
        </div>
      </div>

      <div class="editor-zone" id="cm-zone">
      <div class="editor-toolbar" id="editor-toolbar">
        <select class="tb tb-select" id="tb-heading" title="标题级别" aria-label="标题级别">
          <option value="">标题</option>
          <option value="# ">H1</option>
          <option value="## ">H2</option>
          <option value="### ">H3</option>
        </select>
        <button class="tb" type="button" data-insert="bold" title="加粗 Ctrl+B"><b>B</b></button>
        <button class="tb" type="button" data-insert="italic" title="斜体"><i>I</i></button>
        <button class="tb" type="button" data-insert="strike" title="删除线"><span style="text-decoration:line-through">S</span></button>
        <button class="tb" type="button" data-insert="quote" title="引用">引用</button>
        <button class="tb" type="button" data-insert="code" title="代码块">&lt;/&gt;</button>
        <button class="tb" type="button" data-insert="link" title="链接">链接</button>
        <button class="tb" type="button" data-insert="table" title="表格">表格</button>
        <button class="tb" type="button" data-insert="list" title="列表">列表</button>
        <button class="tb" type="button" data-insert="image" title="插入图片">图片</button>
        <button class="tb" type="button" data-insert="video" title="插入视频">视频</button>
        <span class="spacer"></span>
        <span class="tb-count mono" id="tb-count">0 字</span>
        <button class="tb" type="button" id="btn-fullscreen" title="全屏编辑">全屏</button>
      </div>

      <div class="panel cm-shell" id="cm-shell">
        <div class="cm-tabs">
          <button class="cm-tab on" type="button" data-tab="edit">正文</button>
          <button class="cm-tab" type="button" data-tab="live">实时预览</button>
          <button class="cm-tab" type="button" data-tab="preview">预览</button>
        </div>
        <div class="cm-body" id="cm-body">
          <div class="cm-host" id="editor-host"></div>
          <div class="preview-pane prose" id="preview-pane"></div>
        </div>
      </div>
      </div>
    </div>

    <aside>
      <div class="panel side-card">
        <h3>状态</h3>
        <div style="display:flex;gap:8px;margin-bottom:14px">
          <button class="btn ghost sm" type="button" data-status="draft">存草稿</button>
          <button class="btn primary sm" type="button" data-status="published">发布</button>
        </div>
        <div class="field">
          <label for="f-summary">摘要</label>
          <textarea class="textarea" id="f-summary" rows="3" placeholder="列表页与 SEO 描述，留空自动截取">${esc(data.summary)}</textarea>
        </div>
      </div>

      <div class="panel side-card">
        <h3>封面</h3>
        <div class="field" style="margin-bottom:8px">
          <input class="input" id="f-cover" value="${esc(data.cover)}" placeholder="/media/2026/…/cover.jpg" style="font-family:var(--mono);font-size:11.5px">
        </div>
        <div style="display:flex;gap:8px;margin-bottom:12px">
          <button class="btn ghost sm" type="button" id="btn-cover">从媒体库选择</button>
          <button class="btn ghost sm" type="button" id="btn-cover-clear">清除</button>
        </div>
        <div id="cover-preview" style="border-radius:8px;overflow:hidden;border:1px solid var(--line);display:${data.cover ? 'block' : 'none'}">
          <img src="${esc(data.cover)}" alt="" style="width:100%;display:block;aspect-ratio:16/9;object-fit:cover">
        </div>
      </div>

      <div class="panel side-card">
        <h3>分类</h3>
        <div class="field" style="margin-bottom:0">
          ${categories.length
            ? `<div id="f-categories" style="display:flex;flex-wrap:wrap;gap:6px 8px;margin-bottom:8px">
            ${categories
              .map(
                (c) => `<label class="cat-check" style="display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border:1px solid var(--line);border-radius:999px;cursor:pointer;font-size:12px;line-height:1">
                  <input type="checkbox" data-cat="${c.id}"${chosen.includes(String(c.id)) ? ' checked' : ''} style="margin:0;accent-color:var(--cyan)">
                  <span>${esc(c.name)}</span>
                </label>`,
              )
              .join('')}
          </div>`
            : `<div class="hint" style="margin-bottom:8px">还没有分类，先去<a href="/admin/categories" style="color:var(--cyan)">分类</a>页建一个。</div>`}
          <span class="hint">可多选；按分类列表顺序，勾选中最靠前的一个作为主分类（用于列表与导出）。可在<a href="/admin/categories" style="color:var(--cyan)">分类</a>页增删改。</span>
        </div>
      </div>

      <div class="panel side-card">
        <h3>其他</h3>
        <label class="switch" style="margin-bottom:8px"><input type="checkbox" id="f-featured"${data.featured ? ' checked' : ''}> 置顶推荐</label>
        <div id="featured-opts" style="display:${data.featured ? 'block' : 'none'};margin:0 0 12px">
          <label class="hint" for="f-featured-role" style="display:block;margin:0 0 5px">推荐角色</label>
          <select class="select" id="f-featured-role" style="width:100%;margin-bottom:8px">
            <option value="rotate"${data.featured_role === 'rotate' ? ' selected' : ''}>轮换位</option>
            <option value="anchor"${data.featured_role === 'anchor' ? ' selected' : ''}>主编位（固定第一位）</option>
          </select>
          <label class="hint" for="f-featured-until" style="display:block;margin:0 0 5px">推荐到期</label>
          <input class="input" type="date" id="f-featured-until" value="${esc(data.featured_until)}" style="width:100%">
        </div>
        <div style="margin:0 0 14px;color:var(--dim-2);font-size:12px;line-height:1.6">主编位 1 篇、轮换位最多 3 篇；改选新主编时，旧主编自动降为轮换。满额时新推荐优先，最早到期的轮换位自动退出；到期日留空按 30 天计算。</div>
        ${post ? `<button class="btn danger sm block" type="button" id="btn-delete">删除这篇文章</button>` : ''}
      </div>
    </aside>
  </div>
  <script id="post-data" type="application/json">${json}</script>`;

  return shell(
    settings,
    user,
    '/admin/posts',
    post ? '编辑文章' : '新建文章',
    `工作台 / <b>文章</b> / ${post ? `#${post.id}` : '新建'}`,
    content,
  );
}

export function mediaPage(
  settings: Settings,
  user: { name: string; email: string },
  media: MediaRow[],
  usage: number,
): string {
  const tg = settings.media_storage === 'telegram' && settings.tg_bot_token && settings.tg_chat_id;
  const content = `
  <section class="panel panel-pad">
    <div class="panel-head"><h2>上传</h2><span class="note">${media.length} 个文件 · ${bytes(usage)}</span></div>
    <div class="dropzone" id="dropzone">
      <div class="big">拖拽文件到此处</div>
      <div class="small">图片与视频，单文件上限 ${tg ? '20 MB · 存 Telegram' : '80 MB · 存 R2'} · 点击也可选择</div>
      <input type="file" id="file-input" multiple accept="image/*,video/*" hidden>
    </div>
    <div id="upload-status" class="mono" style="margin-top:10px;font-size:11px;color:var(--dim-2)"></div>
  </section>

  <section class="panel panel-pad" style="margin-top:16px">
    <div class="panel-head"><h2>媒体库</h2><span class="note">点击 ⧉ 复制完整链接</span></div>
    ${media.length
      ? `<div class="media-grid">${media
          .map(
            (m) => `<div class="media-item" data-url="/media/${esc(m.key)}" data-id="${m.id}">
        <div class="thumb">${
          m.mime.startsWith('image/')
            ? `<img src="/media/${esc(m.key)}" alt="" loading="lazy">`
            : `<span class="vid">${esc((m.mime.split('/')[1] || 'FILE').toUpperCase())}</span>`
        }</div>
        <div class="meta"><span class="name">${esc(m.filename)}</span><span>${bytes(m.size)}</span></div>
        <div class="ops">
          <button type="button" data-copy="${esc('/media/' + m.key)}" title="复制链接">⧉</button>
          <button type="button" data-del="${m.id}" title="删除">✕</button>
        </div>
      </div>`,
          )
          .join('')}</div>`
      : `<div class="empty"><div class="big">暂无文件</div><p>上传第一张图片试试。</p></div>`}
  </section>`;
  return shell(settings, user, '/admin/media', '媒体库', '工作台 / <b>媒体库</b>', content);
}

export function settingsPage(
  settings: Settings,
  user: { name: string; email: string },
  csrf: string,
): string {
  const f = (key: string, label: string, opts: { ph?: string; hint?: string; rows?: number; mono?: boolean } = {}) => `
    <div class="field">
      <label for="s-${key}">${label}</label>
      ${opts.rows
        ? `<textarea class="textarea" id="s-${key}" data-key="${key}" rows="${opts.rows}" placeholder="${esc(opts.ph || '')}">${esc(settings[key] || '')}</textarea>`
        : `<input class="input" id="s-${key}" data-key="${key}" value="${esc(settings[key] || '')}" placeholder="${esc(opts.ph || '')}"${opts.mono ? ' style="font-family:var(--mono);font-size:12px"' : ''}>`}
      ${opts.hint ? `<span class="hint">${opts.hint}</span>` : ''}
    </div>`;

  const content = `
  <div class="settings-grid">
    <div>
      <section class="panel panel-pad" style="margin-bottom:16px">
        <div class="panel-head"><h2>站点信息</h2></div>
        ${f('site_title', '站点名称', { ph: 'NEXUS' })}
        ${f('site_tagline', '首页主标题', { ph: '在边缘运行的博客内核' })}
        ${f('site_description', '站点描述', { rows: 3 })}
        ${f('site_url', '站点地址', { ph: 'https://blog.example.com', hint: '用于 RSS、sitemap 与分享链接，留空自动使用当前域名。', mono: true })}
      </section>

      <section class="panel panel-pad" style="margin-bottom:16px">
        <div class="panel-head"><h2>品牌 Logo</h2><span class="note">页头 / 登录页 / 后台</span></div>
        <div class="field">
          <label for="s-logo_url">站点 Logo</label>
          <div class="logo-field">
            <div class="logo-preview"><img id="logo-preview-img" src="${esc(settings.logo_url || '/favicon.svg')}" alt="当前 Logo"></div>
            <div class="logo-ops">
              <div class="logo-actions">
                <button class="btn ghost sm" type="button" id="btn-logo-upload">上传 Logo</button>
                <button class="btn ghost sm" type="button" id="btn-logo-pick">媒体库</button>
                <button class="btn ghost sm" type="button" id="btn-logo-reset">恢复默认</button>
              </div>
              <input class="input" id="s-logo_url" data-key="logo_url" value="${esc(settings.logo_url || '')}" placeholder="/media/2026/12/..." style="font-family:var(--mono);font-size:12px">
              <span class="hint">建议 SVG 或透明 PNG；正方形图标或横版字标都可以。页头按 30px 高度显示，留空使用默认 NEXUS 图标。上传或选择后点「保存设置」生效。</span>
            </div>
          </div>
        </div>
        <div class="field" style="margin-bottom:0">
          <label for="s-favicon_url">浏览器图标</label>
          <div class="logo-field">
            <div class="logo-preview sm"><img id="favicon-preview-img" src="${esc(settings.favicon_url || '/favicon.svg')}" alt="当前浏览器图标"></div>
            <div class="logo-ops">
              <div class="logo-actions">
                <button class="btn ghost sm" type="button" id="btn-favicon-upload">上传图标</button>
                <button class="btn ghost sm" type="button" id="btn-favicon-pick">媒体库</button>
                <button class="btn ghost sm" type="button" id="btn-favicon-reset">恢复默认</button>
              </div>
              <input class="input" id="s-favicon_url" data-key="favicon_url" value="${esc(settings.favicon_url || '')}" placeholder="/media/2026/12/..." style="font-family:var(--mono);font-size:12px">
              <span class="hint">显示在浏览器标签页；建议 64×64 或 128×128 的 SVG / PNG，留空使用默认图标。上传或选择后点「保存设置」生效。</span>
            </div>
          </div>
        </div>
      </section>

      <section class="panel panel-pad" style="margin-bottom:16px">
        <div class="panel-head"><h2>媒体存储</h2><span class="note">R2 免费 10 GB</span></div>
        <div class="field">
          <label for="s-media_storage">存储位置</label>
          <select class="select" id="s-media_storage" data-key="media_storage">
            <option value="r2"${(settings.media_storage || 'r2') === 'r2' ? ' selected' : ''}>Cloudflare R2（默认）</option>
            <option value="telegram"${settings.media_storage === 'telegram' ? ' selected' : ''}>Telegram 机器人</option>
          </select>
          <span class="hint">R2 容量吃紧时切到 Telegram：文件存进你自己的频道，不占 R2 空间。切换后新上传走新位置，已有文件仍可访问。</span>
        </div>
        <div id="tg-box" class="tg-box${settings.media_storage === 'telegram' ? '' : ' hidden'}">
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
            ${f('tg_bot_token', 'Bot Token', { ph: '123456789:AA…', mono: true })}
            ${f('tg_chat_id', 'Chat ID / 频道', { ph: '-1001234567890 或 @channel', mono: true })}
          </div>
          <div class="hint" style="margin-top:-4px">
            ① 找 @BotFather 建机器人拿 Token；② 建一个频道或群，把机器人拉进去并设为管理员（有发消息权限）；
            ③ 频道的 Chat ID 是 <span class="mono">-100</span> 开头的一串数字，公开频道也可填 <span class="mono">@用户名</span>。
            单文件上限 20 MB（Telegram 机器人下载限制）。
          </div>
          <div style="display:flex;align-items:center;gap:12px;margin-top:10px;flex-wrap:wrap">
            <button class="btn ghost sm" type="button" id="btn-tg-test">测试连接</button>
            <span class="hint" id="tg-status">保存后可在媒体库上传测试</span>
          </div>
        </div>
      </section>

      <section class="panel panel-pad" style="margin-bottom:16px">
        <div class="panel-head"><h2>作者</h2></div>
        ${f('author_name', '显示名称', { ph: 'admin', hint: '文章页展示的作者名；默认为登录账号 admin。' })}
        ${f('author_bio', '一句话简介')}
        <div class="field">
          <label for="s-avatar_url">头像</label>
          <div class="avatar-field">
            <img class="avatar-preview" id="avatar-preview" src="${esc(settings.avatar_url || '/avatar.svg')}" alt="">
            <div class="avatar-ops">
              <div style="display:flex;gap:8px;flex-wrap:wrap">
                <button class="btn ghost sm" type="button" id="btn-avatar">上传头像</button>
                <button class="btn ghost sm" type="button" id="btn-avatar-reset">恢复默认</button>
              </div>
              <span class="hint">不设置时使用默认 NEXUS 头像。建议正方形图片，1 MB 以内。</span>
            </div>
          </div>
          <input type="hidden" id="s-avatar_url" data-key="avatar_url" value="${esc(settings.avatar_url || '')}">
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
          ${f('social_github', 'GitHub', { ph: 'xinya585 或 https://github.com/xinya585' })}
          ${f('social_telegram', 'Telegram', { ph: '@handle 或 https://t.me/handle' })}
          <div style="grid-column:1/-1">${f('social_email', '邮箱', { ph: 'name@example.com' })}</div>
        </div>
      </section>

      <section class="panel panel-pad">
        <div class="panel-head"><h2>关于页面</h2><span class="note">Markdown + 图片</span></div>
        <div class="field">
          <label for="s-about_md">内容</label>
          <div class="about-editor" id="about-editor" data-mode="edit">
            <div class="editor-toolbar about-toolbar">
              <button class="btn ghost sm" type="button" id="about-insert-image">插入图片</button>
              <button class="btn ghost sm" type="button" id="about-pick-image">媒体库</button>
              <span class="about-sep" aria-hidden="true"></span>
              <label class="about-label" for="about-img-size">宽度</label>
              <select class="select about-size" id="about-img-size" aria-label="图片宽度">
                <option value="auto">原图</option>
                <option value="100%">100%</option>
                <option value="75%">75%</option>
                <option value="50%">50%</option>
                <option value="25%">25%</option>
                <option value="800">800px</option>
                <option value="640">640px</option>
                <option value="480">480px</option>
                <option value="320">320px</option>
              </select>
              <div class="about-seg" role="group" aria-label="图片对齐">
                <button type="button" data-about-align="left" aria-pressed="false">靠左</button>
                <button type="button" data-about-align="center" class="on" aria-pressed="true">居中</button>
                <button type="button" data-about-align="right" aria-pressed="false">靠右</button>
              </div>
              <span class="spacer"></span>
              <button class="btn ghost sm" type="button" id="about-preview-toggle" aria-expanded="false">预览</button>
            </div>
            <div class="about-edit-pane" id="about-edit-pane">
              <textarea class="textarea" id="s-about_md" data-key="about_md" rows="16" placeholder="支持 Markdown；插入图片后可设置宽度与对齐。">${esc(settings.about_md || '')}</textarea>
            </div>
            <div class="about-preview-pane prose" id="about-preview-pane" aria-live="polite"></div>
          </div>
          <span class="hint">插入图片后可先在编辑区选中该图片，再调整宽度或对齐；图片语法为 <span class="mono">![说明](图片地址 "width=640 align=center")</span>。</span>
        </div>
        ${f('footer_note', '页脚说明')}
      </section>

      <section class="panel panel-pad">
        <div class="panel-head"><h2>文章列表</h2><span class="note">/posts</span></div>
        ${f('posts_per_page', '每页文章数', { ph: '9', hint: '控制前台 /posts 列表每页显示的文章数，范围 1–36；首页大卡片和后台文章列表不受影响。' })}
      </section>
    </div>

    <aside class="settings-aside">
      <section class="panel panel-pad">
        <div class="panel-head"><h2>保存</h2></div>
        <p class="dim" style="font-size:12.5px;margin-top:0">修改后点击保存，立即生效。</p>
        <button class="btn primary block" type="button" id="btn-save-settings">保存设置</button>
      </section>

      <section class="panel panel-pad">
        <div class="panel-head"><h2>账号与密码</h2></div>
        <div class="field">
          <label for="acct-name">登录用户名</label>
          <input class="input" id="acct-name" value="${esc(user.email)}" autocomplete="username" spellcheck="false">
          <span class="hint">用于登录后台，3–32 位字母、数字、点、下划线或短横线。修改需填写下方当前密码。</span>
        </div>
        <button class="btn ghost block" type="button" id="btn-save-username" style="margin-bottom:18px">保存用户名</button>
        <hr style="border:0;border-top:1px solid var(--line);margin:0 0 18px">
        <div class="field"><label for="pw-old">当前密码</label><input class="input" type="password" id="pw-old" autocomplete="current-password"></div>
        <div class="field"><label for="pw-new">新密码</label><input class="input" type="password" id="pw-new" autocomplete="new-password"></div>
        <button class="btn ghost block" type="button" id="btn-change-pw">更新密码</button>
      </section>

      <section class="panel panel-pad">
        <div class="panel-head"><h2>运行信息</h2></div>
        <div class="mono" style="font-size:11.5px;color:var(--dim-2);line-height:2">
          engine · workerd<br>
          storage · d1 + r2<br>
          version · 0.1.0<br>
          login · <span id="run-login">${esc(user.email)}</span>
        </div>
      </section>
    </aside>
  </div>
  <input type="hidden" id="csrf" value="${esc(csrf)}">`;
  return shell(settings, user, '/admin/settings', '设置', '工作台 / <b>设置</b>', content);
}

/* ------------------------------------------------------------ pages & nav */

export interface PageRow {
  id: number;
  slug: string;
  title: string;
  content: string;
  status: 'draft' | 'published';
  in_nav: number;
  sort: number;
  created_at: string;
  updated_at: string;
}

export interface NavLinkRow {
  id: number;
  label: string;
  url: string;
  new_tab: number;
  sort: number;
  parent_id?: number | null;
}

export function pagesPage(
  settings: Settings,
  user: { name: string; email: string },
  data: { pages: PageRow[]; links: NavLinkRow[]; csrf: string; nextSort: number },
): string {
  const pageRows = data.pages
    .map(
      (p) => `<tr>
      <td><a class="t-title" href="/admin/pages/${p.id}">${esc(p.title)}</a><div class="mono" style="font-size:10.5px;margin-top:2px">/p/${esc(p.slug)}</div></td>
      <td>${p.status === 'published' ? '<span class="pill live dot">已发布</span>' : '<span class="pill draft dot">草稿</span>'}</td>
      <td>${p.in_nav ? '<span class="pill live dot">菜单显示</span>' : '<span class="pill draft dot">仅页面</span>'}</td>
      <td class="mono">${p.sort}</td>
      <td><div class="t-actions">
        <a class="btn ghost sm" href="/p/${encodeURIComponent(p.slug)}" target="_blank" rel="noopener">查看</a>
        <a class="btn ghost sm" href="/admin/pages/${p.id}">编辑</a>
        <form method="post" action="/admin/pages/${p.id}/delete" class="pg-del-form" data-title="${esc(p.title)}" style="margin:0">
          <input type="hidden" name="csrf" value="${esc(data.csrf)}">
          <button class="btn danger sm" type="submit">删除</button>
        </form>
      </div></td>
    </tr>`,
    )
    .join('');

  const tops = data.links.filter((l) => !l.parent_id);
  const kidsOf = (id: number) => data.links.filter((l) => Number(l.parent_id) === Number(id));

  const parentSelect = (self: NavLinkRow): string => {
    const cur = self.parent_id ? String(self.parent_id) : '';
    const opts = tops
      .filter((t) => t.id !== self.id)
      .map((t) => `<option value="${t.id}"${cur === String(t.id) ? ' selected' : ''}>${esc(t.label)}</option>`)
      .join('');
    return `<select class="input nl-parent" data-id="${self.id}" style="min-width:120px;padding:6px 10px;font-size:12px" aria-label="上级菜单">
      <option value=""${cur === '' ? ' selected' : ''}>一级菜单</option>${opts}
    </select>`;
  };

  const sortCell = (l: NavLinkRow, groupKey: string, group: NavLinkRow[]): string => {
    const idx = group.findIndex((x) => x.id === l.id);
    const last = group.length - 1;
    return `<td style="width:118px"><div style="display:flex;align-items:center;gap:4px">
        <span class="mono" style="color:var(--dim-2);min-width:20px;text-align:right">${idx + 1}</span>
        <button class="btn ghost sm" style="width:28px;padding:0;justify-content:center" type="button" data-nl-up="${l.id}" data-group="${groupKey}"${idx <= 0 ? ' disabled' : ''} title="上移"><svg class="i" style="width:13px;height:13px" viewBox="0 0 24 24"><path d="M6 14.5l6-6 6 6"/></svg></button>
        <button class="btn ghost sm" style="width:28px;padding:0;justify-content:center" type="button" data-nl-down="${l.id}" data-group="${groupKey}"${idx >= last ? ' disabled' : ''} title="下移"><svg class="i" style="width:13px;height:13px" viewBox="0 0 24 24"><path d="M6 9.5l6 6 6-6"/></svg></button>
      </div></td>`;
  };

  const linkRow = (l: NavLinkRow, groupKey: string, group: NavLinkRow[], child = false): string => `<tr data-nl-row data-nid="${l.id}" data-sid="${groupKey}">
      <td>${child ? '<span class="mono" style="color:var(--dim-2);margin-right:6px">↳</span>' : ''}<input class="input nl-label" data-id="${l.id}" value="${esc(l.label)}" style="max-width:200px;padding:6px 10px" aria-label="名称"></td>
      <td><input class="input mono nl-url" data-id="${l.id}" value="${esc(l.url)}" placeholder="留空 = 只显示名字" style="width:100%;padding:6px 10px;font-size:11.5px" aria-label="链接"></td>
      <td>${parentSelect(l)}</td>
      <td><label style="display:flex;gap:6px;align-items:center;font-size:12.5px;white-space:nowrap"><input type="checkbox" class="nl-newtab" data-id="${l.id}"${l.new_tab ? ' checked' : ''}> 新窗口</label></td>
      ${sortCell(l, groupKey, group)}
      <td><div class="t-actions">
        <button class="btn primary sm" type="button" data-nl-save="${l.id}">保存</button>
        <button class="btn danger sm" type="button" data-nl-del="${l.id}">删除</button>
      </div></td>
    </tr>`;

  const linkRows = tops
    .map((t) => {
      const kids = kidsOf(t.id);
      return linkRow(t, '0', tops, false) + kids.map((c) => linkRow(c, String(t.id), kids, true)).join('');
    })
    .join('');

  const content = `
  <section class="panel panel-pad" style="margin-bottom:16px">
    <div class="panel-head"><h2>独立页面</h2><div style="display:flex;gap:8px;align-items:center"><span class="note">前台地址 /p/&lt;slug&gt;</span><a class="btn primary sm" href="/admin/pages/new">新建页面</a></div></div>
    ${data.pages.length
      ? `<table class="table"><thead><tr><th>标题</th><th>状态</th><th>导航</th><th>排序</th><th style="width:250px"></th></tr></thead><tbody>${pageRows}</tbody></table>`
      : `<div class="empty"><div class="big">还没有独立页面</div><p>点右上角「新建页面」开始写一个。</p></div>`}
    <p class="hint" style="margin:14px 0 0">勾选「显示在导航」的页面会出现在顶部菜单里，顺序按「排序」升序，排在「首页 / 文章」之后、「关于」之前。</p>
  </section>

  <section class="panel panel-pad">
    <div class="panel-head"><h2>自定义菜单链接</h2><span class="note">一级菜单可挂二级菜单，鼠标悬停展开</span></div>
    ${data.links.length
      ? `<table class="table"><thead><tr><th>名称</th><th>链接</th><th>上级菜单</th><th>打开方式</th><th>排序</th><th style="width:150px"></th></tr></thead><tbody>${linkRows}</tbody></table>`
      : `<div class="empty"><div class="big">还没有自定义链接</div><p>用下面的表单加一个，比如「GitHub」或「归档」。</p></div>`}
    <form method="post" action="/admin/nav-links/save" style="margin-top:16px">
      <input type="hidden" name="csrf" value="${esc(data.csrf)}">
      <div style="display:grid;grid-template-columns:1fr 1.8fr 1fr auto auto;gap:10px;align-items:end">
        <div class="field" style="margin:0"><label for="nl-label">名称</label><input class="input" id="nl-label" name="label" placeholder="例如 GitHub" required></div>
        <div class="field" style="margin:0"><label for="nl-url">链接</label><input class="input" id="nl-url" name="url" placeholder="留空则只显示名字（当分组用）"></div>
        <div class="field" style="margin:0"><label for="nl-parent">上级菜单</label><select class="input" id="nl-parent" name="parent_id">
          <option value="">无（一级菜单）</option>
          ${tops.map((t) => `<option value="${t.id}">${esc(t.label)}</option>`).join('')}
        </select></div>
        <label class="check" style="display:flex;gap:6px;align-items:center;font-size:12.5px;white-space:nowrap"><input type="checkbox" name="new_tab" value="1" checked> 新窗口</label>
        <button class="btn primary" type="submit">添加</button>
      </div>
      <p class="hint" style="margin:10px 0 0">一级菜单可以留空链接：前台只显示名字、点击不跳转，专门当二级菜单的「分组」用（没有子项的空分组不会显示）。选了「上级菜单」就是建它的二级菜单，二级菜单必须填链接。鼠标移到一级菜单名上，二级项向下浮出。站外链接自动带 <code>target="_blank" rel="noopener"</code>；新条目自动排到所在分组末尾，表格里用 ↑ ↓ 调整顺序、数字自动重排，改名、改链接、换上级后点「保存」即可生效。</p>
    </form>
  </section>`;
  return shell(settings, user, '/admin/pages', '页面', '工作台 / <b>页面</b>', content);
}

export function pageEditor(
  settings: Settings,
  user: { name: string; email: string },
  page: PageRow | null,
  csrf: string,
): string {
  const isNew = !page;
  const title = page?.title || '';
  const slug = page?.slug || '';
  const status = page?.status || 'published';
  const inNav = page?.in_nav ? ' checked' : '';
  const sort = page?.sort ?? 0;
  const body = page?.content || '';

  const content = `
  <form method="post" action="/admin/pages/save">
    <input type="hidden" name="csrf" value="${esc(csrf)}">
    <input type="hidden" name="id" value="${page?.id || 0}">
    <div style="display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:16px;align-items:start">
      <div>
        <section class="panel panel-pad" style="margin-bottom:16px">
          <div class="field">
            <label for="pg-title">页面标题</label>
            <input class="input" id="pg-title" name="title" value="${esc(title)}" placeholder="例如：项目 / 友链 / 关于这个站" required>
            <span class="hint">这个标题同时是导航菜单上显示的文字。</span>
          </div>
          <div class="field">
            <label for="pg-slug">页面地址</label>
            <input class="input" id="pg-slug" name="slug" value="${esc(slug)}" placeholder="projects（留空自动生成）" spellcheck="false">
            <span class="hint">最终地址：<code>/p/${esc(slug || 'your-slug')}</code>；只能用小写字母、数字、短横线。</span>
          </div>
          <div class="field">
            <label>页面内容（Markdown）</label>
            <div class="editor-zone" id="page-zone">
            <div class="editor-toolbar" id="page-toolbar" style="margin-bottom:8px">
              <select class="tb tb-select" id="page-heading" title="标题级别" aria-label="标题级别">
                <option value="">标题</option>
                <option value="# ">H1</option>
                <option value="## ">H2</option>
                <option value="### ">H3</option>
              </select>
              <button class="tb" type="button" data-insert="bold" title="加粗"><b>B</b></button>
              <button class="tb" type="button" data-insert="italic" title="斜体"><i>I</i></button>
              <button class="tb" type="button" data-insert="strike" title="删除线"><span style="text-decoration:line-through">S</span></button>
              <button class="tb" type="button" data-insert="quote" title="引用">引用</button>
              <button class="tb" type="button" data-insert="code" title="代码块">&lt;/&gt;</button>
              <button class="tb" type="button" data-insert="link" title="链接">链接</button>
              <button class="tb" type="button" data-insert="table" title="表格">表格</button>
              <button class="tb" type="button" data-insert="list" title="列表">列表</button>
              <button class="tb" type="button" data-insert="image" title="插入图片">图片</button>
              <button class="tb" type="button" data-insert="video" title="插入视频">视频</button>
              <span class="spacer"></span>
              <span class="tb-count mono" id="page-count">0 字</span>
              <button class="tb" type="button" id="page-fullscreen" title="全屏编辑">全屏</button>
            </div>
            <div class="cm-shell" id="page-shell">
              <div class="cm-tabs">
                <button class="cm-tab on" type="button" data-tab="edit">正文</button>
                <button class="cm-tab" type="button" data-tab="live">实时预览</button>
                <button class="cm-tab" type="button" data-tab="preview">预览</button>
              </div>
              <div class="cm-body">
                <textarea class="cm-textarea mono" id="pg-body" name="content" rows="20" spellcheck="false">${esc(body)}</textarea>
                <div class="preview-pane prose" id="page-preview"></div>
              </div>
            </div>
            </div>
            <span class="hint">支持标题、列表、表格、代码块、图片。图片先在「媒体库」上传，再复制 <code>/media/...</code> 地址插入。</span>
          </div>
        </section>
      </div>
      <aside>
        <section class="panel panel-pad">
          <div class="panel-head"><h2>发布</h2></div>
          <div class="field">
            <label for="pg-status">状态</label>
            <select class="select" id="pg-status" name="status">
              <option value="published"${status === 'published' ? ' selected' : ''}>已发布</option>
              <option value="draft"${status === 'draft' ? ' selected' : ''}>草稿</option>
            </select>
          </div>
          <div class="field">
            <label for="pg-nav">顶部导航</label>
            <label style="display:flex;gap:8px;align-items:center;font-size:13px;margin-top:6px">
              <input type="checkbox" id="pg-nav" name="in_nav" value="1"${inNav}> 显示在导航菜单
            </label>
            <span class="hint">草稿状态的页面不会出现在菜单里。</span>
          </div>
          <div class="field">
            <label for="pg-sort">排序</label>
            <input class="input" id="pg-sort" name="sort" type="number" value="${sort}" style="max-width:120px">
            <span class="hint">数字越小越靠前。</span>
          </div>
          <button class="btn primary block" type="submit">保存页面</button>
          <a class="btn ghost block" href="/admin/pages" style="margin-top:8px">返回列表</a>
          ${isNew ? '' : `<a class="btn ghost block" href="/p/${encodeURIComponent(slug)}" target="_blank" rel="noopener" style="margin-top:8px">前台预览 →</a>`}
        </section>
        <section class="panel panel-pad" style="margin-top:16px">
          <div class="panel-head"><h2>写法提示</h2></div>
          <div class="mono" style="font-size:11.5px;color:var(--dim-2);line-height:2">
            ## 二级标题<br>
            - 列表项<br>
            **加粗** · <code>行内代码</code><br>
            ![图片](/media/…)
          </div>
        </section>
      </aside>
    </div>
  </form>`;
  return shell(settings, user, '/admin/pages', isNew ? '新建页面' : '编辑页面', '工作台 / <a href="/admin/pages">页面</a> / <b>编辑</b>', content);
}
