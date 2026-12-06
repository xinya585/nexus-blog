import type { Env, PostRow } from './env';
import { Router, type Ctx } from './router';
import { registerAdmin, attachUser } from './admin';
import { renderMarkdown, excerptFrom } from './markdown';
import {
  aboutPage,
  homePage,
  listPage,
  loadSettings,
  notFoundPage,
  originOf,
  postPage,
  rssFeed,
  sitemap,
  tagsPage,
  type Settings,
} from './views';
import { esc, html, json, parsePagination, text, truncate } from './util';

const router = new Router();
registerAdmin(router);

/* ------------------------------------------------------------------ site */

async function publishedPosts(env: Env, limit: number, offset = 0): Promise<PostRow[]> {
  const { results } = await env.DB.prepare(
    `SELECT * FROM posts WHERE status = 'published' ORDER BY COALESCE(published_at, created_at) DESC LIMIT ? OFFSET ?`,
  )
    .bind(limit, offset)
    .all<PostRow>();
  return results || [];
}

router.get('/', async (ctx) => {
  const { env, url } = ctx;
  const settings = await loadSettings(env);

  const agg = await env.DB.prepare(
    `SELECT COUNT(*) AS total, COALESCE(SUM(views),0) AS views, MAX(updated_at) AS updated
       FROM posts WHERE status = 'published'`,
  ).first<{ total: number; views: number; updated: string | null }>();
  const tagAgg = await env.DB.prepare(
    `SELECT COUNT(DISTINCT t.tag) AS n FROM post_tags t JOIN posts p ON p.id = t.post_id WHERE p.status = 'published'`,
  ).first<{ n: number }>();

  // 首页只展示一条置顶 + 六张卡片，完整列表交给 /posts
  const posts = await publishedPosts(env, 7, 0);
  const total = Number(agg?.total || 0);

  const body = homePage(settings, url, {
    posts,
    latest: posts[0] || null,
    totalPosts: total,
    tagCount: Number(tagAgg?.n || 0),
    lastUpdated: agg?.updated || null,
    totalViews: Number(agg?.views || 0),
  });
  return html(body, 200, { 'cache-control': 'public, max-age=30, s-maxage=60' });
});

router.get('/posts', async (ctx) => {
  const { env, url } = ctx;
  const settings = await loadSettings(env);
  const { page, size, offset } = parsePagination(url, 12, 36);

  const { results: catRows } = await env.DB.prepare(
    `SELECT c.id, c.name, COUNT(p.id) AS n FROM categories c
       LEFT JOIN posts p ON p.category_id = c.id AND p.status = 'published'
      GROUP BY c.id ORDER BY c.id ASC`,
  ).all<{ id: number; name: string; n: number }>();
  const categories = (catRows || []).map((c) => ({ id: Number(c.id), name: c.name, count: Number(c.n) || 0 }));

  const wanted = Number(url.searchParams.get('category') || '');
  const current = categories.find((c) => c.id === wanted) || null;

  const where = current ? `status = 'published' AND category_id = ?` : `status = 'published'`;
  const binds: unknown[] = current ? [current.id] : [];
  const totalRow = await env.DB.prepare(`SELECT COUNT(*) AS n FROM posts WHERE ${where}`)
    .bind(...binds)
    .first<{ n: number }>();
  const { results } = await env.DB.prepare(
    `SELECT * FROM posts WHERE ${where}
      ORDER BY COALESCE(updated_at, published_at, created_at) DESC LIMIT ? OFFSET ?`,
  )
    .bind(...binds, size, offset)
    .all<PostRow>();
  const total = Number(totalRow?.n || 0);
  const allTotal = categories.reduce((sum, c) => sum + c.count, 0);

  return html(
    listPage(settings, url, {
      title: current ? current.name : '全部文章',
      kicker: current ? `分类 / ${current.name}` : '归档 / 文章',
      description: current
        ? `「${current.name}」分类共 ${total} 篇，按更新时间倒序排列。`
        : `共 ${total} 篇，按更新时间倒序排列。`,
      posts: results || [],
      page,
      totalPages: Math.max(1, Math.ceil(total / size)),
      base: current ? `/posts?category=${current.id}` : '/posts',
      empty: current ? '这个分类下还没有已发布的文章。' : '还没有已发布的文章。',
      active: '/posts',
      categories,
      total: allTotal,
      activeCategory: current ? current.id : null,
    }),
  );
});

router.get('/post/:slug', async (ctx) => {
  const { env, url } = ctx;
  const settings = await loadSettings(env);
  const post = await env.DB.prepare(`SELECT * FROM posts WHERE slug = ? AND status = 'published'`)
    .bind(ctx.params.slug)
    .first<PostRow>();
  if (!post) return html(notFoundPage(settings, url), 404);

  const rendered = renderMarkdown(post.content);
  const prev = await env.DB.prepare(
    `SELECT * FROM posts WHERE status='published' AND COALESCE(published_at, created_at) < COALESCE(?, created_at)
      ORDER BY COALESCE(published_at, created_at) DESC LIMIT 1`,
  )
    .bind(post.published_at || post.created_at)
    .first<PostRow>();
  const next = await env.DB.prepare(
    `SELECT * FROM posts WHERE status='published' AND COALESCE(published_at, created_at) > COALESCE(?, created_at)
      ORDER BY COALESCE(published_at, created_at) ASC LIMIT 1`,
  )
    .bind(post.published_at || post.created_at)
    .first<PostRow>();

  const category = post.category_id
    ? await env.DB.prepare('SELECT id, name FROM categories WHERE id = ?')
        .bind(post.category_id)
        .first<{ id: number; name: string }>()
    : null;

  ctx.waitUntil?.(env.DB.prepare('UPDATE posts SET views = views + 1 WHERE id = ?').bind(post.id).run());

  return html(
    postPage(settings, url, {
      post,
      html: rendered.html,
      toc: rendered.toc,
      prev: prev || null,
      next: next || null,
      category: category ? { id: Number(category.id), name: category.name } : null,
    }),
    200,
    { 'cache-control': 'public, max-age=0, must-revalidate' },
  );
});

router.get('/tags', async (ctx) => {
  const settings = await loadSettings(ctx.env);
  const { results } = await ctx.env.DB.prepare(
    `SELECT t.tag AS name, COUNT(*) AS count FROM post_tags t
       JOIN posts p ON p.id = t.post_id WHERE p.status = 'published'
      GROUP BY t.tag ORDER BY count DESC, t.tag ASC`,
  ).all<{ name: string; count: number }>();
  const tags = (results || []).map((t) => ({ name: t.name, slug: t.name, count: Number(t.count) }));
  return html(tagsPage(settings, ctx.url, tags));
});

router.get('/tag/:name', async (ctx) => {
  const { env, url } = ctx;
  const settings = await loadSettings(env);
  const name = ctx.params.name;
  const { page, size, offset } = parsePagination(url, 12, 36);
  const totalRow = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM post_tags t JOIN posts p ON p.id = t.post_id WHERE p.status='published' AND t.tag = ?`,
  )
    .bind(name)
    .first<{ n: number }>();
  const { results } = await env.DB.prepare(
    `SELECT p.* FROM post_tags t JOIN posts p ON p.id = t.post_id
      WHERE p.status='published' AND t.tag = ?
      ORDER BY COALESCE(p.published_at, p.created_at) DESC LIMIT ? OFFSET ?`,
  )
    .bind(name, size, offset)
    .all<PostRow>();

  return html(
    listPage(settings, url, {
      title: `#${name}`,
      kicker: '主题',
      description: `标记为「${name}」的全部文章。`,
      posts: results || [],
      page,
      totalPages: Math.max(1, Math.ceil(Number(totalRow?.n || 0) / size)),
      base: `/tag/${encodeURIComponent(name)}`,
      empty: '这个标签下暂时没有文章。',
    }),
  );
});

router.get('/search', async (ctx) => {
  const { env, url } = ctx;
  const settings = await loadSettings(env);
  const q = (url.searchParams.get('q') || '').trim().slice(0, 80);
  if (!q) {
    return html(
      listPage(settings, url, {
        title: '搜索',
        kicker: '搜索',
        description: '输入关键词，检索标题与正文。',
        posts: [],
        page: 1,
        totalPages: 1,
        base: '/search',
        empty: '在右上角输入关键词开始搜索。',
      }),
    );
  }
  const { page, size, offset } = parsePagination(url, 12, 36);
  const like = `%${q}%`;
  const totalRow = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM posts WHERE status='published' AND (title LIKE ? OR content LIKE ?)`,
  )
    .bind(like, like)
    .first<{ n: number }>();
  const { results } = await env.DB.prepare(
    `SELECT * FROM posts WHERE status='published' AND (title LIKE ? OR content LIKE ?)
      ORDER BY COALESCE(published_at, created_at) DESC LIMIT ? OFFSET ?`,
  )
    .bind(like, like, size, offset)
    .all<PostRow>();

  return html(
    listPage(settings, url, {
      title: `搜索 “${q}”`,
      kicker: '搜索结果',
      description: `共 ${Number(totalRow?.n || 0)} 条匹配结果。`,
      posts: results || [],
      page,
      totalPages: Math.max(1, Math.ceil(Number(totalRow?.n || 0) / size)),
      base: `/search?q=${encodeURIComponent(q)}`,
      empty: '没有找到匹配的文章，换个关键词试试。',
    }),
  );
});

router.get('/about', async (ctx) => {
  const settings = await loadSettings(ctx.env);
  return html(aboutPage(settings, ctx.url));
});

router.get('/rss.xml', async (ctx) => {
  const settings = await loadSettings(ctx.env);
  const origin = (ctx.env.SITE_URL || settings.site_url || originOf(settings, ctx.url)).replace(/\/$/, '');
  const posts = await publishedPosts(ctx.env, 20);
  return new Response(rssFeed(settings, origin, posts), {
    headers: { 'content-type': 'application/rss+xml; charset=utf-8', 'cache-control': 'public, max-age=600' },
  });
});

router.get('/sitemap.xml', async (ctx) => {
  const settings = await loadSettings(ctx.env);
  const origin = (ctx.env.SITE_URL || settings.site_url || originOf(settings, ctx.url)).replace(/\/$/, '');
  const posts = await publishedPosts(ctx.env, 2000);
  const { results } = await ctx.env.DB.prepare(
    `SELECT DISTINCT tag FROM post_tags`,
  ).all<{ tag: string }>();
  return new Response(sitemap(origin, posts, (results || []).map((r) => r.tag)), {
    headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=600' },
  });
});

/* ----------------------------------------------------------------- media */

router.get('/media/*', async (ctx) => {
  const key = ctx.params['*'];
  if (!key) return text('not found', 404);
  const rangeHeader = ctx.req.headers.get('range');
  const object = await ctx.env.MEDIA.get(key, rangeHeader ? { range: ctx.req.headers } : undefined);
  if (!object) return text('not found', 404);

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('etag', object.httpEtag);
  headers.set('cache-control', 'public, max-age=31536000, immutable');
  headers.set('accept-ranges', 'bytes');
  headers.set('x-content-type-options', 'nosniff');

  if (rangeHeader && object.range) {
    const range = object.range as { offset?: number; length?: number };
    const offset = range.offset ?? 0;
    const length = range.length ?? object.size - offset;
    headers.set('content-range', `bytes ${offset}-${offset + length - 1}/${object.size}`);
    headers.set('content-length', String(length));
    return new Response(object.body, { status: 206, headers });
  }
  headers.set('content-length', String(object.size));
  return new Response(object.body, { status: 200, headers });
});

/* -------------------------------------------------------------- 404 + boot */

const SECURITY_HEADERS: Record<string, string> = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'DENY',
  'permissions-policy': 'geolocation=(), microphone=(), camera=()',
  'content-security-policy':
    "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};

function harden(res: Response): Response {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
  return out;
}

export default {
  async fetch(req: Request, env: Env, executionCtx?: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;

    // Static assets are served straight from the ASSETS binding.
    if (path.startsWith('/assets/') || path === '/favicon.svg' || path === '/robots.txt' || path === '/site.js') {
      const res = await env.ASSETS.fetch(req);
      if (res.status !== 404) return harden(res);
    }

    const matched = router.match(req.method, path);
    if (!matched) {
      const settings = await loadSettings(env);
      return harden(html(notFoundPage(settings, url), 404));
    }

    const ctx: Ctx = {
      req,
      env,
      url,
      params: matched.params,
      waitUntil: executionCtx ? (p) => executionCtx.waitUntil(p) : undefined,
    };
    await attachUser(ctx);

    try {
      const res = await matched.handler(ctx);
      return harden(res);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error('request failed', path, message);
      if (path.startsWith('/api/')) return json({ ok: false, error: 'internal error' }, 500);
      return harden(html(`<!doctype html><meta charset="utf-8"><title>500</title>
<body style="background:#04060c;color:#e9eef8;font-family:system-ui;padding:60px">
<h1 style="font-size:22px">500 · 内部错误</h1>
<pre style="color:#93a4bd;white-space:pre-wrap">${esc(message)}</pre>
<a href="/" style="color:#22d3ee">返回首页</a></body>`, 500));
    }
  },
};
