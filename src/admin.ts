import type { Router, Ctx } from './router';
import type { Env, PostRow, MediaRow } from './env';
import * as A from './auth';
import { DEFAULT_SETTINGS, loadSettings, type Settings } from './views';
import { tgConfig, tgSendDocument, tgDeleteMessage, tgSelfCheck, TG_MAX_BYTES, type TgConfig } from './tg';
import * as V from './admin-views';
import { renderMarkdown, excerptFrom, readingTime } from './markdown';
import {
  bytes as fmtBytes,
  clamp,
  esc,
  html,
  json,
  parsePagination,
  redirect,
  slugify,
  truncate,
} from './util';

/* --------------------------------------------------------------- guards */

function requireUser(ctx: Ctx): { id: number; email: string; name: string; role: string } | null {
  return ctx.user || null;
}

function unauthorized(): Response {
  return json({ ok: false, error: 'unauthorized' }, 401);
}

function bad(message: string, status = 400): Response {
  return json({ ok: false, error: message }, status);
}

async function apiGuard(ctx: Ctx): Promise<Response | null> {
  if (!requireUser(ctx)) return unauthorized();
  const token = ctx.req.headers.get('x-csrf');
  if (!A.checkCsrf(ctx.req, token)) return json({ ok: false, error: 'csrf' }, 403);
  return null;
}

/* ---------------------------------------------------------------- helpers */

async function readJson<T>(req: Request): Promise<T | null> {
  try {
    return (await req.json()) as T;
  } catch {
    return null;
  }
}

async function readForm(req: Request): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  try {
    const fd = await req.formData();
    fd.forEach((v, k) => {
      if (typeof v === 'string') out[k] = v;
    });
  } catch {
    /* ignore */
  }
  return out;
}

function withCookie(res: Response, cookie?: string): Response {
  if (!cookie) return res;
  const r = new Response(res.body, res);
  r.headers.append('set-cookie', cookie);
  return r;
}

function uniqueSlugPart(): string {
  return Math.random().toString(36).slice(2, 7);
}

async function ensureSlug(env: Env, raw: string, title: string, ignoreId: number | null): Promise<string> {
  const base = slugify(raw || title) || `post-${uniqueSlugPart()}`;
  let candidate = base;
  for (let i = 0; i < 30; i++) {
    const row = await env.DB.prepare('SELECT id FROM posts WHERE slug = ?').bind(candidate).first<{ id: number }>();
    if (!row || row.id === ignoreId) return candidate;
    candidate = `${base}-${i + 2}`;
  }
  return `${base}-${uniqueSlugPart()}`;
}

async function getPost(env: Env, id: number): Promise<PostRow | null> {
  return env.DB.prepare('SELECT * FROM posts WHERE id = ?').bind(id).first<PostRow>();
}

interface FeaturedPick {
  id: number;
  title: string;
  featured_role: string;
  featured_until: string | null;
  ts: number | null;
}

interface FeaturedPlan {
  demote: number[];
  evict: number[];
  notice: string;
}

async function planFeatured(
  env: Env,
  targetId: number | null,
  featured: number,
  role: 'anchor' | 'rotate',
): Promise<FeaturedPlan> {
  if (!featured) return { demote: [], evict: [], notice: '' };
  const { results } = await env.DB.prepare(
    `SELECT id, title, featured_role, featured_until,
            CAST(strftime('%s', COALESCE(published_at, created_at)) AS INTEGER) AS ts
       FROM posts
      WHERE featured = 1
        AND (featured_until IS NULL OR featured_until = '' OR featured_until >= date('now'))`,
  ).all<FeaturedPick>();
  const base = (results || []).filter((p) => p.id !== targetId);
  const demoted = role === 'anchor' ? base.filter((p) => p.featured_role === 'anchor') : [];
  const demoteSet = new Set(demoted.map((p) => p.id));
  const rotations = base.filter((p) => p.featured_role === 'rotate' || demoteSet.has(p.id));
  const limit = role === 'anchor' ? 3 : 2;
  const overflow = Math.max(0, rotations.length - limit);
  const byExpiry = (a: FeaturedPick, b: FeaturedPick): number => {
    const av = a.featured_until || '9999-12-31';
    const bv = b.featured_until || '9999-12-31';
    if (av !== bv) return av < bv ? -1 : 1;
    return Number(a.ts || 0) - Number(b.ts || 0);
  };
  // 新主编加入时先保住刚降位的旧主编，再淘汰最早到期的其他轮换位
  const evictCandidates = [
    ...rotations.filter((p) => !demoteSet.has(p.id)).sort(byExpiry),
    ...rotations.filter((p) => demoteSet.has(p.id)).sort(byExpiry),
  ].slice(0, overflow);
  const evictSet = new Set(evictCandidates.map((p) => p.id));
  const demote = demoted.filter((p) => !evictSet.has(p.id)).map((p) => p.id);
  const notes: string[] = [];
  for (const p of demoted) {
    if (!evictSet.has(p.id)) notes.push(`《${p.title}》已从主编位自动降为轮换推荐`);
  }
  for (const p of evictCandidates) notes.push(`《${p.title}》推荐到期最早，已自动退出`);
  return {
    demote,
    evict: evictCandidates.map((p) => p.id),
    notice: notes.join('；') + (notes.length ? '。' : ''),
  };
}

async function applyFeaturedPlan(env: Env, plan: FeaturedPlan): Promise<void> {
  const ops = [
    ...plan.demote.map((id) => env.DB.prepare(`UPDATE posts SET featured_role = 'rotate' WHERE id = ?`).bind(id)),
    ...plan.evict.map((id) =>
      env.DB.prepare(`UPDATE posts SET featured = 0, featured_role = 'rotate', featured_until = NULL WHERE id = ?`).bind(id),
    ),
  ];
  if (ops.length) await env.DB.batch(ops);
}

const RESERVED_PAGE_SLUGS = new Set([
  'about',
  'posts',
  'post',
  'p',
  'admin',
  'media',
  'search',
  'tag',
  'tags',
  'rss',
  'sitemap',
  'assets',
]);

async function ensurePageSlug(env: Env, raw: string, title: string, ignoreId: number | null): Promise<string> {
  const base = (slugify(raw || title) || `page-${uniqueSlugPart()}`).slice(0, 60);
  let candidate = base;
  for (let i = 0; i < 40; i++) {
    const row = await env.DB.prepare('SELECT id FROM pages WHERE slug = ?').bind(candidate).first<{ id: number }>();
    const free = (!row || row.id === ignoreId) && !RESERVED_PAGE_SLUGS.has(candidate);
    if (free) return candidate;
    candidate = `${base}-${i + 2}`;
  }
  return `${base}-${uniqueSlugPart()}`;
}

async function listCategories(env: Env): Promise<{ id: number; name: string; count: number; sort: number }[]> {
  const { results } = await env.DB.prepare(
    `SELECT c.id, c.name, c.sort, COUNT(DISTINCT p.id) AS n FROM categories c
       LEFT JOIN post_categories pc ON pc.category_id = c.id
       LEFT JOIN posts p ON p.id = pc.post_id
      GROUP BY c.id ORDER BY c.sort ASC, c.id ASC`,
  ).all<{ id: number; name: string; sort: number; n: number }>();
  return (results || []).map((r) => ({
    id: Number(r.id),
    name: r.name,
    sort: Number(r.sort) || 0,
    count: Number(r.n) || 0,
  }));
}

function cleanCategoryName(input: unknown): string | null {
  const name = String(input ?? '').trim().replace(/\s+/g, ' ');
  if (!name) return null;
  return name.slice(0, 24);
}

/** 二级菜单只挂在一级条目下；父级自己若是子项则拒绝，避免多级嵌套。 */
async function resolveNavParent(env: Env, input: unknown, selfId: number | null): Promise<number | null> {
  const pid = Number(input);
  if (!Number.isFinite(pid) || pid <= 0) return null;
  if (selfId && pid === selfId) return null;
  const row = await env.DB.prepare('SELECT id, parent_id FROM nav_links WHERE id = ?')
    .bind(pid)
    .first<{ id: number; parent_id: number | null }>();
  if (!row || row.parent_id) return null;
  return Number(row.id);
}

/** 同一分组（同一个父级）内取下一个排序号，新条目自动排到末尾。 */
async function nextNavSort(env: Env, parentId: number | null): Promise<number> {
  const row = parentId
    ? await env.DB.prepare('SELECT COALESCE(MAX(sort), 0) AS m FROM nav_links WHERE parent_id = ?')
        .bind(parentId)
        .first<{ m: number }>()
    : await env.DB.prepare('SELECT COALESCE(MAX(sort), 0) AS m FROM nav_links WHERE parent_id IS NULL')
        .first<{ m: number }>();
  return (Number(row?.m) || 0) + 1;
}

/** 一篇文章可归入多个分类：入参既接受数组，也兼容旧的单个 category_id。 */async function resolveCategoryIds(env: Env, input: unknown): Promise<number[]> {
  const raw = Array.isArray(input) ? input : input === null || input === undefined || input === '' ? [] : [input];
  const wanted: number[] = [];
  for (const v of raw) {
    const n = Number(v);
    if (Number.isFinite(n) && n > 0 && !wanted.includes(n)) wanted.push(n);
  }
  if (!wanted.length) return [];
  const { results } = await env.DB.prepare(
    `SELECT id FROM categories WHERE id IN (${wanted.map(() => '?').join(',')})`,
  )
    .bind(...wanted)
    .all<{ id: number }>();
  const valid = new Set((results || []).map((r) => Number(r.id)));
  return wanted.filter((id) => valid.has(id)).slice(0, 12);
}

/** 写入关联表；主分类（posts.category_id）取第一个，便于旧逻辑与列表排序兼容。 */
async function savePostCategories(env: Env, postId: number, ids: number[]): Promise<void> {
  await env.DB.prepare('DELETE FROM post_categories WHERE post_id = ?').bind(postId).run();
  if (!ids.length) return;
  const stmt = env.DB.prepare('INSERT OR IGNORE INTO post_categories (post_id, category_id) VALUES (?, ?)');
  await env.DB.batch(ids.map((cid) => stmt.bind(postId, cid)));
}

async function postCategoryIds(env: Env, post: PostRow): Promise<number[]> {
  const { results } = await env.DB.prepare(
    'SELECT category_id FROM post_categories WHERE post_id = ? ORDER BY category_id ASC',
  )
    .bind(post.id)
    .all<{ category_id: number }>();
  const ids = (results || []).map((r) => Number(r.category_id));
  if (!ids.length && post.category_id) return [Number(post.category_id)];
  return ids;
}

const MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/svg+xml': 'svg',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'video/x-m4v': 'm4v',
  'video/ogg': 'ogv',
};

const MAX_UPLOAD = 80 * 1024 * 1024;

/* ----------------------------------------------------------------- routes */

export function registerAdmin(r: Router): void {
  /* ---------- auth pages ---------- */

  r.get('/admin/login', async (ctx) => {
    const user = await A.currentUser(ctx.env, ctx.req);
    if (user) return redirect('/admin');
    const settings = await loadSettings(ctx.env);
    const needsSetup = (await A.countUsers(ctx.env)) === 0;
    const csrf = A.issueCsrf(ctx.req);
    const error = ctx.url.searchParams.get('error') || undefined;
    return withCookie(html(V.loginPage(settings, { csrf: csrf.token, error, needsSetup })), csrf.cookie);
  });

  r.post('/admin/login', async (ctx) => {
    const form = await readForm(ctx.req);
    if (!A.checkCsrf(ctx.req, form.csrf || null)) {
      return redirect('/admin/login?error=' + encodeURIComponent('会话已过期，请重试。'));
    }
    const ip = A.clientIp(ctx.req);
    if (await A.loginBlocked(ctx.env, ip)) {
      return redirect('/admin/login?error=' + encodeURIComponent('尝试次数过多，请 15 分钟后再试。'));
    }
    const email = (form.email || '').trim();
    const password = form.password || '';
    const user = await A.findUserByEmail(ctx.env, email);
    const ok = user ? await A.verifyPassword(password, user.password) : false;
    if (!ok || !user) {
      await A.recordLoginAttempt(ctx.env, ip);
      return redirect('/admin/login?error=' + encodeURIComponent('邮箱或密码不正确。'));
    }
    await A.clearLoginAttempts(ctx.env, ip);
    if (A.storedIterations(user.password) < A.targetIterations(ctx.env)) {
      const upgraded = await A.hashPassword(password, A.targetIterations(ctx.env));
      await ctx.env.DB.prepare('UPDATE users SET password = ? WHERE id = ?').bind(upgraded, user.id).run();
    }
    const session = await A.createSession(ctx.env, user.id);
    const csrf = A.issueCsrf(ctx.req);
    const res = redirect('/admin', 303);
    res.headers.append('set-cookie', A.sessionCookie(session.token));
    if (csrf.cookie) res.headers.append('set-cookie', csrf.cookie);
    return res;
  });

  r.post('/admin/setup', async (ctx) => {
    const form = await readForm(ctx.req);
    if ((await A.countUsers(ctx.env)) > 0) return redirect('/admin/login');
    if (!A.checkCsrf(ctx.req, form.csrf || null)) {
      return redirect('/admin/login?error=' + encodeURIComponent('会话已过期，请重试。'));
    }
    const email = (form.email || '').trim();
    const password = form.password || '';
    const name = (form.name || '').trim() || 'Owner';
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      return redirect('/admin/login?error=' + encodeURIComponent('邮箱格式不正确。'));
    }
    if (password.length < 8) {
      return redirect('/admin/login?error=' + encodeURIComponent('密码至少 8 位。'));
    }
    const id = await A.createOwner(ctx.env, email, name, password);
    const session = await A.createSession(ctx.env, id);
    const res = redirect('/admin', 303);
    res.headers.append('set-cookie', A.sessionCookie(session.token));
    return res;
  });

  r.post('/admin/logout', async (ctx) => {
    await A.destroySession(ctx.env, ctx.req);
    const res = redirect('/admin/login', 303);
    res.headers.append('set-cookie', A.clearSessionCookie());
    return res;
  });

  /* ---------- admin pages ---------- */

  r.get('/admin', async (ctx) => {
    if (!ctx.user) return redirect('/admin/login');
    const env = ctx.env;
    const settings = await loadSettings(env);
    const stats = await env.DB.prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN status='published' THEN 1 ELSE 0 END) AS published,
              SUM(CASE WHEN status='draft' THEN 1 ELSE 0 END) AS drafts,
              COALESCE(SUM(views),0) AS views
         FROM posts`,
    ).first<{ total: number; published: number; drafts: number; views: number }>();
    const catCount = await env.DB.prepare('SELECT COUNT(*) AS n FROM categories').first<{ n: number }>();
    const mediaAgg = await env.DB.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(size),0) AS bytes FROM media').first<{
      n: number;
      bytes: number;
    }>();
    const recent = await env.DB.prepare('SELECT * FROM posts ORDER BY updated_at DESC LIMIT 6').all<PostRow>();
    const latestMedia = await env.DB.prepare('SELECT * FROM media ORDER BY id DESC LIMIT 4').all<MediaRow>();

    const page = V.dashboardPage(
      settings,
      ctx.user,
      {
        total: Number(stats?.total || 0),
        published: Number(stats?.published || 0),
        drafts: Number(stats?.drafts || 0),
        views: Number(stats?.views || 0),
        mediaCount: Number(mediaAgg?.n || 0),
        mediaBytes: Number(mediaAgg?.bytes || 0),
        categories: Number(catCount?.n || 0),
      },
      recent.results || [],
      latestMedia.results || [],
    );
    const csrf = A.issueCsrf(ctx.req);
    return withCookie(html(page), csrf.cookie);
  });

  r.get('/admin/posts', async (ctx) => {
    if (!ctx.user) return redirect('/admin/login');
    const env = ctx.env;
    const settings = await loadSettings(env);
    const q = (ctx.url.searchParams.get('q') || '').trim();
    const status = ctx.url.searchParams.get('status') || '';
    const sortKey = ctx.url.searchParams.get('sort') || 'updated';
    const catParam = ctx.url.searchParams.get('cat') || '';
    const { page, size, offset } = parsePagination(ctx.url, 10, 10);

    const where: string[] = [];
    const binds: unknown[] = [];
    if (q) {
      where.push('(p.title LIKE ? OR p.content LIKE ?)');
      binds.push(`%${q}%`, `%${q}%`);
    }
    if (status === 'published' || status === 'draft') {
      where.push('p.status = ?');
      binds.push(status);
    }
    if (catParam === 'none') {
      where.push('NOT EXISTS (SELECT 1 FROM post_categories pc WHERE pc.post_id = p.id)');
    } else if (Number(catParam) > 0) {
      where.push('EXISTS (SELECT 1 FROM post_categories pc WHERE pc.post_id = p.id AND pc.category_id = ?)');
      binds.push(Number(catParam));
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const orderSql = {
      updated: 'p.updated_at DESC',
      published: 'p.published_at DESC, p.created_at DESC',
      views: 'p.views DESC, p.updated_at DESC',
      title: 'p.title ASC',
    }[sortKey] || 'p.updated_at DESC';

    const totalRow = await env.DB.prepare(`SELECT COUNT(*) AS n FROM posts p ${whereSql}`)
      .bind(...binds)
      .first<{ n: number }>();
    const total = Number(totalRow?.n || 0);
    const rows = await env.DB.prepare(
      `SELECT p.*, (SELECT GROUP_CONCAT(c.name, ' / ') FROM post_categories pc
           JOIN categories c ON c.id = pc.category_id
          WHERE pc.post_id = p.id ORDER BY c.sort ASC, c.id ASC) AS category_name FROM posts p
         ${whereSql} ORDER BY ${orderSql} LIMIT ? OFFSET ?`,
    )
      .bind(...binds, size, offset)
      .all<PostRow & { category_name: string | null }>();

    const categories = await listCategories(env);
    const pageHtml = V.postsPage(settings, ctx.user, rows.results || [], {
      q,
      status,
      sort: sortKey,
      cat: catParam,
      categories,
      page,
      totalPages: Math.max(1, Math.ceil(total / size)),
    });
    const csrf = A.issueCsrf(ctx.req);
    return withCookie(html(pageHtml), csrf.cookie);
  });

  r.get('/admin/posts/new', async (ctx) => {
    if (!ctx.user) return redirect('/admin/login');
    const settings = await loadSettings(ctx.env);
    const categories = await listCategories(ctx.env);
    const page = V.editorPage(settings, ctx.user, null, categories, []);
    const csrf = A.issueCsrf(ctx.req);
    return withCookie(html(page), csrf.cookie);
  });

  r.get('/admin/posts/:id', async (ctx) => {
    if (!ctx.user) return redirect('/admin/login');
    const id = Number(ctx.params.id);
    const post = Number.isFinite(id) ? await getPost(ctx.env, id) : null;
    if (!post) return redirect('/admin/posts');
    const settings = await loadSettings(ctx.env);
    const categories = await listCategories(ctx.env);
    const selected = await postCategoryIds(ctx.env, post);
    const page = V.editorPage(settings, ctx.user, post, categories, selected);
    const csrf = A.issueCsrf(ctx.req);
    return withCookie(html(page), csrf.cookie);
  });

  r.get('/admin/categories', async (ctx) => {
    if (!ctx.user) return redirect('/admin/login');
    const settings = await loadSettings(ctx.env);
    const categories = await listCategories(ctx.env);
    const csrf = A.issueCsrf(ctx.req);
    return withCookie(html(V.categoriesPage(settings, ctx.user, categories)), csrf.cookie);
  });

  r.get('/admin/media', async (ctx) => {
    if (!ctx.user) return redirect('/admin/login');
    const env = ctx.env;
    const settings = await loadSettings(env);
    const media = await env.DB.prepare('SELECT * FROM media ORDER BY id DESC LIMIT 120').all<MediaRow>();
    const agg = await env.DB.prepare('SELECT COALESCE(SUM(size),0) AS bytes FROM media').first<{ bytes: number }>();
    const page = V.mediaPage(settings, ctx.user, media.results || [], Number(agg?.bytes || 0));
    const csrf = A.issueCsrf(ctx.req);
    return withCookie(html(page), csrf.cookie);
  });

  r.get('/admin/settings', async (ctx) => {
    if (!ctx.user) return redirect('/admin/login');
    const settings = await loadSettings(ctx.env);
    const csrf = A.issueCsrf(ctx.req);
    return withCookie(html(V.settingsPage(settings, ctx.user, csrf.token)), csrf.cookie);
  });

  /* ---------- JSON API ---------- */

  r.post('/api/admin/preview', async (ctx) => {
    const blocked = await apiGuard(ctx);
    if (blocked) return blocked;
    const body = await readJson<{ markdown?: string }>(ctx.req);
    const rendered = renderMarkdown(body?.markdown || '');
    return json({ ok: true, html: rendered.html, toc: rendered.toc, readingTime: rendered.readingTime });
  });

  r.post('/api/admin/posts', async (ctx) => {
    const blocked = await apiGuard(ctx);
    if (blocked) return blocked;
    const body = await readJson<Record<string, unknown>>(ctx.req);
    if (!body) return bad('invalid json');
    const title = String(body.title || '').trim();
    const content = String(body.content || '');
    if (!title) return bad('标题不能为空');
    const status = body.status === 'published' ? 'published' : 'draft';
    const slug = await ensureSlug(ctx.env, String(body.slug || ''), title, null);
    const summary = String(body.summary || '').trim() || excerptFrom(content, 140);
    const cover = String(body.cover || '').trim() || null;
    const featured = body.featured ? 1 : 0;
    const featuredRole = featured && body.featured_role === 'anchor' ? 'anchor' : 'rotate';
    const featuredUntil = featured
      ? String(body.featured_until || '').trim().slice(0, 10) || new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10)
      : null;
    const categoryIds = await resolveCategoryIds(ctx.env, body.category_ids ?? body.category_id);
    const categoryId = categoryIds[0] ?? null;
    const featuredPlan = await planFeatured(ctx.env, null, featured, featuredRole);

    const res = await ctx.env.DB.prepare(
      `INSERT INTO posts (slug, title, summary, content, cover, status, featured, featured_role, featured_until, views, reading_time, published_at, category_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, datetime('now'), datetime('now'))`,
    )
      .bind(
        slug,
        title,
        summary,
        content,
        cover,
        status,
        featured,
        featuredRole,
        featuredUntil,
        readingTime(content),
        status === 'published' ? new Date().toISOString() : null,
        categoryId,
      )
      .run();
    const id = Number(res.meta.last_row_id);
    await savePostCategories(ctx.env, id, categoryIds);
    await applyFeaturedPlan(ctx.env, featuredPlan);
    return json({ ok: true, id, slug, featured_notice: featuredPlan.notice });
  });

  r.put('/api/admin/posts/:id', async (ctx) => {
    const blocked = await apiGuard(ctx);
    if (blocked) return blocked;
    const id = Number(ctx.params.id);
    const existing = Number.isFinite(id) ? await getPost(ctx.env, id) : null;
    if (!existing) return bad('not found', 404);
    const body = await readJson<Record<string, unknown>>(ctx.req);
    if (!body) return bad('invalid json');
    const title = String(body.title || '').trim();
    const content = String(body.content || '');
    if (!title) return bad('标题不能为空');
    const status = body.status === 'published' ? 'published' : 'draft';
    const slug = await ensureSlug(ctx.env, String(body.slug || ''), title, id);
    const summary = String(body.summary || '').trim() || excerptFrom(content, 140);
    const cover = String(body.cover || '').trim() || null;
    const featured = body.featured ? 1 : 0;
    const featuredRole = featured && body.featured_role === 'anchor' ? 'anchor' : 'rotate';
    const featuredUntil = featured
      ? String(body.featured_until || '').trim().slice(0, 10) || new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10)
      : null;
    const categoryIds = await resolveCategoryIds(ctx.env, body.category_ids ?? body.category_id);
    const categoryId = categoryIds[0] ?? null;
    const publishedAt = status === 'published' ? existing.published_at || new Date().toISOString() : null;
    const featuredPlan = await planFeatured(ctx.env, id, featured, featuredRole);

    const update = ctx.env.DB.prepare(
      `UPDATE posts SET slug=?, title=?, summary=?, content=?, cover=?, status=?, featured=?, featured_role=?, featured_until=?, category_id=?,
         reading_time=?, published_at=?, updated_at=datetime('now') WHERE id=?`,
    )
      .bind(
        slug,
        title,
        summary,
        content,
        cover,
        status,
        featured,
        featuredRole,
        featuredUntil,
        categoryId,
        readingTime(content),
        publishedAt,
        id,
      );
    const ops = [update];
    await ctx.env.DB.batch(ops);
    await savePostCategories(ctx.env, id, categoryIds);
    await applyFeaturedPlan(ctx.env, featuredPlan);
    return json({ ok: true, id, slug, featured_notice: featuredPlan.notice });
  });

  r.delete('/api/admin/posts/:id', async (ctx) => {
    const blocked = await apiGuard(ctx);
    if (blocked) return blocked;
    const id = Number(ctx.params.id);
    if (!Number.isFinite(id)) return bad('bad id');
    await ctx.env.DB.batch([
      ctx.env.DB.prepare('DELETE FROM post_categories WHERE post_id = ?').bind(id),
      ctx.env.DB.prepare('DELETE FROM posts WHERE id = ?').bind(id),
    ]);
    return json({ ok: true });
  });

  r.post('/api/admin/categories', async (ctx) => {
    const blocked = await apiGuard(ctx);
    if (blocked) return blocked;
    const body = await readJson<{ name?: string }>(ctx.req);
    const name = cleanCategoryName(body?.name);
    if (!name) return bad('分类名称不能为空');
    try {
      const res = await ctx.env.DB.prepare('INSERT INTO categories (name) VALUES (?)').bind(name).run();
      return json({ ok: true, id: Number(res.meta.last_row_id), name });
    } catch {
      return bad('这个分类已经存在');
    }
  });

  r.put('/api/admin/categories/:id', async (ctx) => {
    const blocked = await apiGuard(ctx);
    if (blocked) return blocked;
    const id = Number(ctx.params.id);
    if (!Number.isFinite(id)) return bad('bad id');
    const body = await readJson<{ name?: string }>(ctx.req);
    const name = cleanCategoryName(body?.name);
    if (!name) return bad('分类名称不能为空');
    const exists = await ctx.env.DB.prepare('SELECT id FROM categories WHERE id = ?').bind(id).first<{ id: number }>();
    if (!exists) return bad('分类不存在', 404);
    try {
      await ctx.env.DB.prepare('UPDATE categories SET name = ? WHERE id = ?').bind(name, id).run();
      return json({ ok: true, id, name });
    } catch {
      return bad('这个分类已经存在');
    }
  });

  r.post('/api/admin/categories/order', async (ctx) => {
    const blocked = await apiGuard(ctx);
    if (blocked) return blocked;
    const body = await readJson<{ ids?: unknown[] }>(ctx.req);
    const ids = (body?.ids || []).map((v) => Number(v)).filter((v) => Number.isFinite(v) && v > 0);
    if (!ids.length) return bad('缺少分类顺序');
    const stmt = ctx.env.DB.prepare('UPDATE categories SET sort = ? WHERE id = ?');
    await ctx.env.DB.batch(ids.map((id, i) => stmt.bind(i + 1, id)));
    return json({ ok: true, ids });
  });

  r.delete('/api/admin/categories/:id', async (ctx) => {
    const blocked = await apiGuard(ctx);
    if (blocked) return blocked;
    const id = Number(ctx.params.id);
    if (!Number.isFinite(id)) return bad('bad id');
    await ctx.env.DB.batch([
      ctx.env.DB.prepare('DELETE FROM post_categories WHERE category_id = ?').bind(id),
      ctx.env.DB.prepare('UPDATE posts SET category_id = NULL WHERE category_id = ?').bind(id),
      ctx.env.DB.prepare('DELETE FROM categories WHERE id = ?').bind(id),
    ]);
    return json({ ok: true });
  });

  /* ---------- 页面与导航 ---------- */

  r.get('/admin/pages', async (ctx) => {
    if (!ctx.user) return redirect('/admin/login');
    const env = ctx.env;
    const settings = await loadSettings(env);
    const pages = await env.DB.prepare('SELECT * FROM pages ORDER BY sort ASC, id ASC').all<V.PageRow>();
    const links = await env.DB.prepare('SELECT * FROM nav_links ORDER BY sort ASC, id ASC').all<V.NavLinkRow>();
    const csrf = A.issueCsrf(ctx.req);
    const linkRows = links.results || [];
    const nextSort = linkRows.reduce((max, l) => Math.max(max, Number(l.sort) || 0), -1) + 1;
    const page = V.pagesPage(settings, ctx.user, {
      pages: pages.results || [],
      links: linkRows,
      csrf: csrf.token,
      nextSort,
    });
    return withCookie(html(page), csrf.cookie);
  });

  r.get('/admin/pages/new', async (ctx) => {
    if (!ctx.user) return redirect('/admin/login');
    const settings = await loadSettings(ctx.env);
    const csrf = A.issueCsrf(ctx.req);
    return withCookie(html(V.pageEditor(settings, ctx.user, null, csrf.token)), csrf.cookie);
  });

  r.get('/admin/pages/:id', async (ctx) => {
    if (!ctx.user) return redirect('/admin/login');
    const id = Number(ctx.params.id);
    if (!Number.isFinite(id) || id <= 0) return redirect('/admin/pages/new');
    const page = await ctx.env.DB.prepare('SELECT * FROM pages WHERE id = ?').bind(id).first<V.PageRow>();
    if (!page) return redirect('/admin/pages');
    const settings = await loadSettings(ctx.env);
    const csrf = A.issueCsrf(ctx.req);
    return withCookie(html(V.pageEditor(settings, ctx.user, page, csrf.token)), csrf.cookie);
  });

  r.post('/admin/pages/save', async (ctx) => {
    if (!ctx.user) return redirect('/admin/login');
    const form = await readForm(ctx.req);
    if (!A.checkCsrf(ctx.req, form.csrf || null)) return redirect('/admin/pages');
    const id = Number(form.id || 0);
    const title = (form.title || '').trim().slice(0, 80);
    if (!title) return redirect('/admin/pages');
    const status = form.status === 'draft' ? 'draft' : 'published';
    const inNav = form.in_nav ? 1 : 0;
    const sort = Number.isFinite(Number(form.sort)) ? Math.max(-999, Math.min(999, Math.floor(Number(form.sort)))) : 0;
    const content = (form.content || '').slice(0, 200_000);
    const slug = await ensurePageSlug(ctx.env, form.slug || '', title, id > 0 ? id : null);

    if (id > 0) {
      await ctx.env.DB.prepare(
        `UPDATE pages SET slug = ?, title = ?, content = ?, status = ?, in_nav = ?, sort = ?, updated_at = datetime('now') WHERE id = ?`,
      )
        .bind(slug, title, content, status, inNav, sort, id)
        .run();
      return redirect(`/admin/pages/${id}?saved=1`);
    }
    const res = await ctx.env.DB.prepare(
      `INSERT INTO pages (slug, title, content, status, in_nav, sort) VALUES (?, ?, ?, ?, ?, ?)`,
    )
      .bind(slug, title, content, status, inNav, sort)
      .run();
    const newId = Number(res.meta.last_row_id);
    return redirect(newId > 0 ? `/admin/pages/${newId}?saved=1` : '/admin/pages');
  });

  r.post('/admin/pages/:id/delete', async (ctx) => {
    if (!ctx.user) return redirect('/admin/login');
    const form = await readForm(ctx.req);
    if (!A.checkCsrf(ctx.req, form.csrf || null)) return redirect('/admin/pages');
    const id = Number(ctx.params.id);
    if (Number.isFinite(id) && id > 0) await ctx.env.DB.prepare('DELETE FROM pages WHERE id = ?').bind(id).run();
    return redirect('/admin/pages');
  });

  r.post('/admin/nav-links/save', async (ctx) => {
    if (!ctx.user) return redirect('/admin/login');
    const form = await readForm(ctx.req);
    if (!A.checkCsrf(ctx.req, form.csrf || null)) return redirect('/admin/pages');
    const label = (form.label || '').trim().slice(0, 24);
    const url = (form.url || '').trim().slice(0, 300);
    const okUrl = /^https:\/\/|^http:\/\/|^\//i.test(url);
    const parentId = await resolveNavParent(ctx.env, form.parent_id, null);
    /* 一级菜单可以不填链接（只显示名字，当纯分组），二级菜单必须有链接 */
    if (!label || (url && !okUrl) || (!url && parentId)) return redirect('/admin/pages');
    const newTab = form.new_tab ? 1 : 0;
    const sort = await nextNavSort(ctx.env, parentId);
    await ctx.env.DB.prepare('INSERT INTO nav_links (label, url, new_tab, sort, parent_id) VALUES (?, ?, ?, ?, ?)')
      .bind(label, url, newTab, sort, parentId)
      .run();
    return redirect('/admin/pages?nav=1');
  });

  r.post('/admin/nav-links/:id/delete', async (ctx) => {
    if (!ctx.user) return redirect('/admin/login');
    const form = await readForm(ctx.req);
    if (!A.checkCsrf(ctx.req, form.csrf || null)) return redirect('/admin/pages');
    const id = Number(ctx.params.id);
    if (Number.isFinite(id) && id > 0) {
      await ctx.env.DB.batch([
        ctx.env.DB.prepare('UPDATE nav_links SET parent_id = NULL WHERE parent_id = ?').bind(id),
        ctx.env.DB.prepare('DELETE FROM nav_links WHERE id = ?').bind(id),
      ]);
    }
    return redirect('/admin/pages');
  });

  r.put('/api/admin/nav-links/:id', async (ctx) => {
    const blocked = await apiGuard(ctx);
    if (blocked) return blocked;
    const id = Number(ctx.params.id);
    if (!Number.isFinite(id) || id <= 0) return bad('bad id');
    const body = await readJson<{
      label?: string;
      url?: string;
      new_tab?: unknown;
      parent_id?: unknown;
    }>(ctx.req);
    const label = String(body?.label ?? '').trim().slice(0, 24);
    const url = String(body?.url ?? '').trim().slice(0, 300);
    if (!label) return bad('名称不能为空');
    if (url && !/^https?:\/\/|^\//i.test(url)) return bad('链接要以 http(s):// 或 / 开头');
    const exists = await ctx.env.DB.prepare('SELECT id, parent_id, sort FROM nav_links WHERE id = ?')
      .bind(id)
      .first<{ id: number; parent_id: number | null; sort: number }>();
    if (!exists) return bad('链接不存在', 404);
    const newTab = body?.new_tab ? 1 : 0;
    const parentId = await resolveNavParent(ctx.env, body?.parent_id, id);
    /* 如果这一条本身有子项，就不能再挂到别人下面 */
    const kid = await ctx.env.DB.prepare('SELECT id FROM nav_links WHERE parent_id = ? LIMIT 1')
      .bind(id)
      .first<{ id: number }>();
    const finalParent = kid ? null : parentId;
    if (!url && finalParent) return bad('二级菜单必须填链接');
    const parentChanged = Number(exists.parent_id || 0) !== Number(finalParent || 0);
    const sort = parentChanged ? await nextNavSort(ctx.env, finalParent) : Number(exists.sort) || 1;
    await ctx.env.DB.prepare('UPDATE nav_links SET label = ?, url = ?, new_tab = ?, sort = ?, parent_id = ? WHERE id = ?')
      .bind(label, url, newTab, sort, finalParent, id)
      .run();
    return json({ ok: true, id, label, url, new_tab: newTab, sort, parent_id: finalParent });
  });

  /** 同组内重排：前端传该分组当前的 id 序列，服务端按 1..n 重写 sort，避免重复数字相互覆盖。 */
  r.post('/api/admin/nav-links/order', async (ctx) => {
    const blocked = await apiGuard(ctx);
    if (blocked) return blocked;
    const body = await readJson<{ ids?: unknown[] }>(ctx.req);
    const ids = (body?.ids || []).map((v) => Number(v)).filter((v) => Number.isFinite(v) && v > 0);
    if (!ids.length) return bad('缺少菜单顺序');
    const { results } = await ctx.env.DB.prepare(
      `SELECT id, parent_id FROM nav_links WHERE id IN (${ids.map(() => '?').join(',')})`,
    )
      .bind(...ids)
      .all<{ id: number; parent_id: number | null }>();
    const rows = results || [];
    const groups = new Set(rows.map((r) => String(r.parent_id || 0)));
    if (groups.size > 1) return bad('只能在同一分组内排序');
    const stmt = ctx.env.DB.prepare('UPDATE nav_links SET sort = ? WHERE id = ?');
    await ctx.env.DB.batch(ids.map((id, i) => stmt.bind(i + 1, id)));
    return json({ ok: true, ids });
  });

  r.delete('/api/admin/nav-links/:id', async (ctx) => {
    const blocked = await apiGuard(ctx);
    if (blocked) return blocked;
    const id = Number(ctx.params.id);
    if (!Number.isFinite(id) || id <= 0) return bad('bad id');
    await ctx.env.DB.batch([
      ctx.env.DB.prepare('UPDATE nav_links SET parent_id = NULL WHERE parent_id = ?').bind(id),
      ctx.env.DB.prepare('DELETE FROM nav_links WHERE id = ?').bind(id),
    ]);
    return json({ ok: true });
    });

  r.post('/api/admin/upload', async (ctx) => {
    if (!ctx.user) return unauthorized();
    const csrf = ctx.req.headers.get('x-csrf');
    if (!A.checkCsrf(ctx.req, csrf)) return json({ ok: false, error: 'csrf' }, 403);

    const settings = await loadSettings(ctx.env);
    const useTelegram = settings.media_storage === 'telegram' && !!tgConfig(settings);
    const limit = useTelegram ? TG_MAX_BYTES : MAX_UPLOAD;

    const declared = Number(ctx.req.headers.get('content-length') || 0);
    if (declared > limit + 1024 * 64) return bad(`文件太大（上限 ${fmtBytes(limit)}）`, 413);

    let file: File | null = null;
    try {
      const fd = await ctx.req.formData();
      const value = fd.get('file');
      if (value && typeof value === 'object' && 'arrayBuffer' in value) file = value as File;
    } catch {
      return bad('invalid multipart');
    }
    if (!file) return bad('没有收到文件');
    const mime = (file.type || '').toLowerCase();
    const ext = MIME_EXT[mime] || (file.name.split('.').pop() || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!mime.startsWith('image/') && !mime.startsWith('video/')) return bad('只支持图片与视频');
    if (file.size > limit) return bad(`文件太大（上限 ${fmtBytes(limit)}）`, 413);

    const now = new Date();
    const dir = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}`;

    if (useTelegram) {
      const cfg = tgConfig(settings)!;
      let sent: Awaited<ReturnType<typeof tgSendDocument>>;
      try {
        sent = await tgSendDocument(cfg, file);
      } catch (err) {
        return json({ ok: false, error: (err as Error).message }, 502);
      }
      const key = `tg/${dir}/${crypto.randomUUID()}.${ext || 'bin'}`;
      const res = await ctx.env.DB.prepare(
        "INSERT INTO media (key, filename, mime, size, storage, external_id, message_id, created_at) VALUES (?, ?, ?, ?, 'telegram', ?, ?, datetime('now'))",
      )
        .bind(key, file.name.slice(0, 160) || key.split('/').pop(), mime, sent.size || file.size, sent.fileId, sent.messageId)
        .run();

      return json({
        ok: true,
        id: Number(res.meta.last_row_id),
        key,
        url: `/media/${key}`,
        mime,
        size: sent.size || file.size,
        humanSize: fmtBytes(sent.size || file.size),
        storage: 'telegram',
      });
    }

    const key = `${dir}/${crypto.randomUUID()}.${ext || 'bin'}`;
    await ctx.env.MEDIA.put(key, file.stream(), {
      httpMetadata: { contentType: mime || 'application/octet-stream' },
      customMetadata: { filename: file.name.slice(0, 120) },
    });
    const res = await ctx.env.DB.prepare(
      'INSERT INTO media (key, filename, mime, size, created_at) VALUES (?, ?, ?, ?, datetime(\'now\'))',
    )
      .bind(key, file.name.slice(0, 160) || key.split('/').pop(), mime, file.size)
      .run();

    return json({
      ok: true,
      id: Number(res.meta.last_row_id),
      key,
      url: `/media/${key}`,
      mime,
      size: file.size,
      humanSize: fmtBytes(file.size),
      storage: 'r2',
    });
  });

  /* Telegram 配置自检：把表单里的 token / chat 传进来，未保存也能测 */
  r.post('/api/admin/tg/test', async (ctx) => {
    const blocked = await apiGuard(ctx);
    if (blocked) return blocked;
    const body = await readJson<{ token?: string; chat?: string }>(ctx.req);
    if (!body) return bad('invalid json');
    const cfg: TgConfig | null = tgConfig({
      tg_bot_token: body.token || '',
      tg_chat_id: body.chat || '',
    } as Settings);
    if (!cfg) return bad('先填写 Bot Token 和 Chat ID');
    try {
      const info = await tgSelfCheck(cfg);
      return json({ ok: true, ...info });
    } catch (err) {
      return json({ ok: false, error: (err as Error).message }, 502);
    }
  });

  r.get('/api/admin/media', async (ctx) => {
    if (!ctx.user) return unauthorized();
    const rows = await ctx.env.DB.prepare('SELECT * FROM media ORDER BY id DESC LIMIT 100').all<MediaRow>();
    return json({ ok: true, items: rows.results || [] });
  });

  r.delete('/api/admin/media/:id', async (ctx) => {
    const blocked = await apiGuard(ctx);
    if (blocked) return blocked;
    const id = Number(ctx.params.id);
    if (!Number.isFinite(id)) return bad('bad id');
    const row = await ctx.env.DB.prepare('SELECT * FROM media WHERE id = ?').bind(id).first<MediaRow>();
    if (!row) return bad('not found', 404);
    if (row.storage === 'telegram') {
      const settings = await loadSettings(ctx.env);
      const cfg = tgConfig(settings);
      if (cfg && row.message_id) {
        try {
          await tgDeleteMessage(cfg, row.message_id);
        } catch {
          /* 消息可能已被手动删掉 */
        }
      }
    } else {
      try {
        await ctx.env.MEDIA.delete(row.key);
      } catch {
        /* the object may already be gone */
      }
    }
    await ctx.env.DB.prepare('DELETE FROM media WHERE id = ?').bind(id).run();
    return json({ ok: true });
  });

  r.post('/api/admin/settings', async (ctx) => {
    const blocked = await apiGuard(ctx);
    if (blocked) return blocked;
    const body = await readJson<Record<string, unknown>>(ctx.req);
    if (!body) return bad('invalid json');
    const allowed = new Set(Object.keys(DEFAULT_SETTINGS));
    const stmts = Object.entries(body)
      .filter(([key]) => allowed.has(key))
      .map(([key, value]) =>
        ctx.env.DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(
          key,
          String(value ?? '').slice(0, 20000),
        ),
      );
    if (stmts.length) await ctx.env.DB.batch(stmts);
    return json({ ok: true, updated: stmts.length });
  });

  r.post('/api/admin/account', async (ctx) => {
    const user = requireUser(ctx);
    if (!user) return unauthorized();
    if (!A.checkCsrf(ctx.req, ctx.req.headers.get('x-csrf'))) return json({ ok: false, error: 'csrf' }, 403);
    const body = await readJson<{ current?: string; username?: string }>(ctx.req);
    if (!body) return bad('invalid json');
    const username = (body.username || '').trim();
    if (!/^[A-Za-z0-9._-]{3,32}$/.test(username)) return bad('用户名需 3–32 位，仅限字母、数字、点、下划线或短横线');
    if (username.toLowerCase() === user.email.toLowerCase()) return json({ ok: true, unchanged: true });
    const row = await ctx.env.DB.prepare('SELECT password FROM users WHERE id = ?').bind(user.id).first<{ password: string }>();
    if (!row) return bad('not found', 404);
    if (!(await A.verifyPassword(body.current || '', row.password))) return bad('当前密码不正确', 400);
    const taken = await ctx.env.DB.prepare('SELECT id FROM users WHERE lower(email) = lower(?) AND id != ?').bind(username, user.id).first<{ id: number }>();
    if (taken) return bad('该用户名已被占用', 409);
    await ctx.env.DB.prepare('UPDATE users SET email = ? WHERE id = ?').bind(username, user.id).run();
    return json({ ok: true, username });
  });

  r.post('/api/admin/password', async (ctx) => {
    const user = requireUser(ctx);
    if (!user) return unauthorized();
    const token = ctx.req.headers.get('x-csrf');
    if (!A.checkCsrf(ctx.req, token)) return json({ ok: false, error: 'csrf' }, 403);
    const body = await readJson<{ old?: string; next?: string }>(ctx.req);
    if (!body) return bad('invalid json');
    const row = await ctx.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(user.id).first<{ password: string }>();
    if (!row) return bad('not found', 404);
    if (!(await A.verifyPassword(body.old || '', row.password))) return bad('当前密码不正确', 400);
    if ((body.next || '').length < 8) return bad('新密码至少 8 位');
    const hash = await A.hashPassword(body.next as string, A.targetIterations(ctx.env));
    await ctx.env.DB.prepare('UPDATE users SET password = ? WHERE id = ?').bind(hash, user.id).run();
    await ctx.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id).run();
    const res = json({ ok: true });
    res.headers.append('set-cookie', A.clearSessionCookie());
    return res;
  });
}

/* ------------------------------------------------------------- middleware */

/** Attach the current user to every request that carries a session cookie. */
export async function attachUser(ctx: Ctx): Promise<void> {
  if (ctx.url.pathname.startsWith('/admin') || ctx.url.pathname.startsWith('/api/admin')) {
    ctx.user = (await A.currentUser(ctx.env, ctx.req)) || undefined;
  }
}

export function adminPageTitle(path: string): string {
  if (path.startsWith('/admin/posts')) return 'Posts';
  if (path.startsWith('/admin/media')) return 'Media';
  if (path.startsWith('/admin/settings')) return 'Settings';
  return 'Overview';
}

export { clamp, esc, truncate, type Settings };
