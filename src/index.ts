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
  pagePage,
  postPage,
  rssFeed,
  sitemap,
  type Settings,
} from './views';
import { esc, html, json, parsePagination, text, truncate } from './util';
import { serveTelegramMedia } from './tg';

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
  const catAgg = await env.DB.prepare(`SELECT COUNT(*) AS n FROM categories`).first<{ n: number }>();

  // 首页推荐位：1 个主编位 + 最多 3 个轮换位；到期自动退出
  const { results: featuredRows } = await env.DB.prepare(
    `SELECT * FROM posts
      WHERE status = 'published' AND featured = 1
        AND (featured_until IS NULL OR featured_until = '' OR featured_until >= date('now'))
      ORDER BY CASE WHEN featured_role = 'anchor' THEN 0 ELSE 1 END,
               COALESCE(published_at, created_at) DESC
      LIMIT 8`,
  ).all<PostRow>();
  const featuredRowsAll = featuredRows || [];
  const anchor = featuredRowsAll.find((p) => p.featured_role === 'anchor') || null;
  const rotates = featuredRowsAll.filter((p) => p !== anchor).slice(0, anchor ? 3 : 4);
  const featured = anchor ? [anchor, ...rotates] : rotates;
  const posts = await publishedPosts(env, 6 + featured.length, 0);
  const total = Number(agg?.total || 0);

  const body = homePage(settings, url, {
    posts,
    latest: featured[0] || posts[0] || null,
    featured,
    totalPosts: total,
    categoryCount: Number(catAgg?.n || 0),
    lastUpdated: agg?.updated || null,
    totalViews: Number(agg?.views || 0),
  });
  return html(body, 200, { 'cache-control': 'public, max-age=30, s-maxage=60' });
});

router.get('/posts', async (ctx) => {
  const { env, url } = ctx;
  const settings = await loadSettings(env);
  const perPage = Math.min(36, Math.max(1, parseInt(settings.posts_per_page || '12', 10) || 12));
  const { page, size, offset } = parsePagination(url, perPage, 36);

  const { results: catRows } = await env.DB.prepare(
    `SELECT c.id, c.name, COUNT(DISTINCT p.id) AS n FROM categories c
       LEFT JOIN post_categories pc ON pc.category_id = c.id
       LEFT JOIN posts p ON p.id = pc.post_id AND p.status = 'published'
      GROUP BY c.id ORDER BY c.sort ASC, c.id ASC`,
  ).all<{ id: number; name: string; n: number }>();
  const categories = (catRows || []).map((c) => ({ id: Number(c.id), name: c.name, count: Number(c.n) || 0 }));

  const wanted = Number(url.searchParams.get('category') || '');
  const current = categories.find((c) => c.id === wanted) || null;

  const where = current
    ? `status = 'published' AND EXISTS (SELECT 1 FROM post_categories pc WHERE pc.post_id = posts.id AND pc.category_id = ?)`
    : `status = 'published'`;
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
  const allRow = await env.DB.prepare(`SELECT COUNT(*) AS n FROM posts WHERE status = 'published'`).first<{ n: number }>();
  const allTotal = Number(allRow?.n || 0);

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

  const { results: postCats } = await env.DB.prepare(
    `SELECT c.id, c.name FROM post_categories pc
       JOIN categories c ON c.id = pc.category_id
      WHERE pc.post_id = ? ORDER BY c.sort ASC, c.id ASC`,
  )
    .bind(post.id)
    .all<{ id: number; name: string }>();
  let categories = (postCats || []).map((c) => ({ id: Number(c.id), name: c.name }));
  if (!categories.length && post.category_id) {
    const legacy = await env.DB.prepare('SELECT id, name FROM categories WHERE id = ?')
      .bind(post.category_id)
      .first<{ id: number; name: string }>();
    if (legacy) categories = [{ id: Number(legacy.id), name: legacy.name }];
  }

  ctx.waitUntil?.(env.DB.prepare('UPDATE posts SET views = views + 1 WHERE id = ?').bind(post.id).run());

  return html(
    postPage(settings, url, {
      post,
      html: rendered.html,
      toc: rendered.toc,
      prev: prev || null,
      next: next || null,
      categories,
    }),
    200,
    { 'cache-control': 'public, max-age=0, must-revalidate' },
  );
});

// 标签功能已下线，旧链接统一回到文章列表
router.get('/tags', async () => new Response(null, { status: 301, headers: { location: '/posts' } }));
router.get('/tag/:name', async () => new Response(null, { status: 301, headers: { location: '/posts' } }));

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

// 后台自定义页面：/p/<slug>
router.get('/p/:slug', async (ctx) => {
  const settings = await loadSettings(ctx.env);
  const page = await ctx.env.DB.prepare(`SELECT slug, title, content, status FROM pages WHERE slug = ?`)
    .bind(ctx.params.slug)
    .first<{ slug: string; title: string; content: string; status: string }>();
  if (!page || page.status !== 'published') return html(notFoundPage(settings, ctx.url), 404);
  return html(pagePage(settings, ctx.url, page), 200, { 'cache-control': 'public, max-age=0, must-revalidate' });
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
  const { results } = await ctx.env.DB.prepare(`SELECT id FROM categories ORDER BY id ASC`).all<{ id: number }>();
  return new Response(sitemap(origin, posts, (results || []).map((r) => ({ id: Number(r.id) }))), {
    headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=600' },
  });
});

/* ----------------------------------------------------------------- media */

router.get('/media/*', async (ctx) => {
  const key = ctx.params['*'];
  if (!key) return text('not found', 404);
  const rangeHeader = ctx.req.headers.get('range');

  if (key.startsWith('tg/')) {
    const res = await serveTelegramMedia(ctx.env, key, rangeHeader);
    return res || text('not found', 404);
  }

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

/* --------------------------------------------------- attachment downloads */

const DOWNLOAD_NAMES: Record<string, string> = {
  'mp-custom-rules.json': 'MoviePilot-自定义规则.json',
  'mp-priority-rules.json': 'MoviePilot-优先级规则组.json',
};

router.get('/download/:name', async (ctx) => {
  const name = (ctx.params.name || '').replace(/[^a-zA-Z0-9._-]/g, '');
  if (!name) return text('not found', 404);
  const want = DOWNLOAD_NAMES[name];
  if (!want) return text('not found', 404);

  const res = await ctx.env.ASSETS.fetch(new URL(`/files/${name}`, ctx.url));
  if (res.status === 404) return text('not found', 404);

  const headers = new Headers();
  headers.set('content-type', 'application/json; charset=utf-8');
  headers.set('content-disposition', `attachment; filename="${name}"; filename*=UTF-8''${encodeURIComponent(want)}`);
  headers.set('cache-control', 'public, max-age=86400');
  headers.set('x-content-type-options', 'nosniff');
  return new Response(res.body, { status: 200, headers });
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

/* ----------------------------------------------------- edge cache (华南/国内) */
/** 页面在 Cloudflare 边缘节点缓存多久（每个节点各自缓存，命中时不再查 D1）。 */
const PAGE_CACHE_SECONDS = 90;
/** RSS / sitemap 缓存更久，反正它们更新频率低。 */
const FEED_CACHE_SECONDS = 600;
/** 带 ?v= 版本号的静态资源可以一年强缓存。 */
const STATIC_MAX_AGE = 31536000;

function isEdgeCacheablePath(path: string): boolean {
  return (
    path === '/' ||
    path === '/posts' ||
    path === '/about' ||
    path === '/rss.xml' ||
    path === '/sitemap.xml' ||
    path.startsWith('/post/') ||
    path.startsWith('/p/')
  );
}

/** 登录用户（后台）的页面带管理入口，绝不能进公共缓存。 */
function hasSession(req: Request): boolean {
  return (req.headers.get('cookie') || '').includes('nx_session=');
}

function edgeCache(): Cache | undefined {
  const store = (globalThis as unknown as { caches?: { default?: Cache } }).caches;
  return store?.default;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export default {
  async fetch(req: Request, env: Env, executionCtx?: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;
    const cache = edgeCache();

    // Static assets are served straight from the ASSETS binding.
    const isStatic =
      path.startsWith('/assets/') ||
      path === '/favicon.svg' ||
      path === '/robots.txt' ||
      path === '/site.js' ||
      path === '/theme.js';
    if (isStatic) {
      const res = await env.ASSETS.fetch(req);
      if (res.status !== 404) {
        const out = harden(res);
        // 页面里引用静态资源都带 ?v=版本号，可以放心长缓存，省掉每次的条件请求。
        out.headers.set(
          'cache-control',
          url.searchParams.has('v')
            ? `public, max-age=${STATIC_MAX_AGE}, immutable`
            : 'public, max-age=3600',
        );
        return out;
      }
    }

    // 页面级边缘缓存：命中时直接返回缓存 HTML，不再查 D1。
    const cacheable = req.method === 'GET' && !!cache && isEdgeCacheablePath(path) && !hasSession(req);
    if (cacheable && cache) {
      const hit = await cache.match(req);
      if (hit) {
        const out = harden(hit);
        out.headers.set('x-edge-cache', 'HIT');
        // 出自缓存也要照常计一次浏览，保持浏览量统计不断档。
        const slug = path.startsWith('/post/') ? safeDecode(path.slice('/post/'.length)) : '';
        if (slug && executionCtx) {
          executionCtx.waitUntil(
            env.DB.prepare(`UPDATE posts SET views = views + 1 WHERE slug = ? AND status = 'published'`)
              .bind(slug)
              .run()
              .catch(() => undefined),
          );
        }
        return out;
      }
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
      const out = harden(res);
      if (cacheable && cache && res.status === 200) {
        const ttl = path === '/rss.xml' || path === '/sitemap.xml' ? FEED_CACHE_SECONDS : PAGE_CACHE_SECONDS;
        const stored = new Headers(out.headers);
        stored.delete('set-cookie');
        stored.set('cache-control', `public, max-age=${ttl}, s-maxage=${ttl}`);
        // 浏览器端也用同一个短 TTL：max-age=0 会被 Cloudflare 的浏览器缓存设置改写成 4 小时，反而更不新鲜
        out.headers.set('cache-control', `public, max-age=${ttl}, s-maxage=${ttl}`);
        out.headers.set('x-edge-cache', 'MISS');
        const body = await out.clone().arrayBuffer();
        if (executionCtx) executionCtx.waitUntil(cache.put(req, new Response(body, { status: 200, headers: stored })));
      }
      return out;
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
