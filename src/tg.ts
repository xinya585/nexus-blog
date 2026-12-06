import type { Env, MediaRow } from './env';
import type { Settings } from './views';

/**
 * Telegram Bot API 作为媒体后端。
 * 上传用 sendDocument（原图原视频，不压缩），下载用 getFile 代理，
 * 这样 Token 不会出现在任何前端 URL 里。
 */

const API = 'https://api.telegram.org';

export interface TgConfig {
  token: string;
  chat: string;
}

/** Bot API 的 getFile 单文件下载上限是 20 MB，超过就无法回源，因此上传也限制在 20 MB。 */
export const TG_MAX_BYTES = 20 * 1024 * 1024;

export function tgConfig(settings: Settings): TgConfig | null {
  const token = (settings.tg_bot_token || '').trim();
  const chat = (settings.tg_chat_id || '').trim();
  if (!token || !chat) return null;
  return { token, chat };
}

type TgOk<T> = { ok: true; result: T };
type TgErr = { ok: false; description?: string; error_code?: number };

async function call<T>(token: string, method: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API}/bot${token}/${method}`, init);
  } catch {
    throw new Error('无法连接 Telegram API');
  }
  const data = (await res.json().catch(() => null)) as TgOk<T> | TgErr | null;
  if (!data) throw new Error('Telegram API 返回异常');
  if (!data.ok) throw new Error(tgErrorText(data.description, data.error_code));
  return data.result;
}

function tgErrorText(desc?: string, code?: number): string {
  const d = (desc || '').toLowerCase();
  if (d.includes('unauthorized')) return 'Bot Token 无效';
  if (d.includes('chat not found')) return '找不到该频道/群，检查 Chat ID 或先把机器人拉进去';
  if (d.includes('not enough rights')) return '机器人在该频道/群里没有发言权限，请设为管理员';
  if (d.includes('file is too big')) return '文件超过 Telegram 单文件上限（20 MB）';
  return `Telegram 接口报错${code ? ` ${code}` : ''}：${desc || '未知错误'}`;
}

export interface TgUploadResult {
  fileId: string;
  fileUniqueId: string;
  messageId: number;
  size: number;
}

export async function tgSendDocument(cfg: TgConfig, file: File): Promise<TgUploadResult> {
  const form = new FormData();
  form.set('chat_id', cfg.chat);
  form.set('disable_notification', 'true');
  form.set('document', file, file.name || 'file');
  const msg = await call<{ message_id: number; document?: { file_id: string; file_unique_id: string; file_size?: number } }>(
    cfg.token,
    'sendDocument',
    { method: 'POST', body: form },
  );
  const doc = msg.document;
  if (!doc) throw new Error('Telegram 未返回文件信息');
  return {
    fileId: doc.file_id,
    fileUniqueId: doc.file_unique_id,
    messageId: msg.message_id,
    size: doc.file_size || file.size,
  };
}

export async function tgDeleteMessage(cfg: TgConfig, messageId: number): Promise<void> {
  await call(cfg.token, 'deleteMessage', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: cfg.chat, message_id: messageId }),
  });
}

export async function tgSelfCheck(cfg: TgConfig): Promise<{ bot: string; chat: string }> {
  const me = await call<{ username?: string; first_name?: string }>(cfg.token, 'getMe');
  const chat = await call<{ title?: string; username?: string; type?: string }>(cfg.token, 'getChat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: cfg.chat }),
  });
  return {
    bot: me.username ? `@${me.username}` : me.first_name || 'bot',
    chat: chat.title || (chat.username ? `@${chat.username}` : chat.type || cfg.chat),
  };
}

/** 通过 getFile 换取临时下载地址，再用 Token 拉取正文。 */
async function download(cfg: TgConfig, fileId: string): Promise<Response> {
  const info = await call<{ file_path?: string; file_size?: number }>(cfg.token, 'getFile', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ file_id: fileId }),
  });
  if (!info.file_path) throw new Error('该文件已无法从 Telegram 取回');
  return fetch(`${API}/file/bot${cfg.token}/${info.file_path}`);
}

/** 处理 /media/tg/... 请求；key 形如 tg/<uuid>.<ext> */
export async function serveTelegramMedia(env: Env, key: string, rangeHeader: string | null): Promise<Response | null> {
  const row = await env.DB.prepare('SELECT * FROM media WHERE key = ? AND storage = ?')
    .bind(key, 'telegram')
    .first<MediaRow>();
  if (!row || !row.external_id) return null;

  const settings = (await env.DB.prepare('SELECT key, value FROM settings').all<{ key: string; value: string }>()).results || [];
  const map: Settings = {};
  for (const r of settings) map[r.key] = r.value;
  const cfg = tgConfig(map);
  if (!cfg) return null;

  let upstream: Response;
  try {
    upstream = await download(cfg, row.external_id);
  } catch {
    return null;
  }
  if (!upstream.ok || !upstream.body) return null;

  const headers = new Headers();
  headers.set('content-type', row.mime || upstream.headers.get('content-type') || 'application/octet-stream');
  headers.set('cache-control', 'public, max-age=31536000, immutable');
  headers.set('accept-ranges', 'bytes');
  headers.set('x-content-type-options', 'nosniff');
  if (row.size) headers.set('content-length', String(row.size));

  /* 图片走 Cloudflare 边缘缓存，避免每次都回源 Telegram */
  const cacheable = row.mime.startsWith('image/') && !rangeHeader;
  const cacheStore = (caches as unknown as { default: Cache }).default;
  const cacheKey = new Request(`https://nexus-media.internal/${encodeURIComponent(key)}`);
  if (cacheable) {
    const hit = await cacheStore.match(cacheKey);
    if (hit) return hit;
  }

  if (rangeHeader) {
    // Telegram 不支持 Range，回源后本地切片
    const m = /bytes=(\d*)-(\d*)/.exec(rangeHeader);
    const buf = await upstream.arrayBuffer();
    if (!m) {
      headers.set('content-length', String(buf.byteLength));
      return new Response(buf, { status: 200, headers });
    }
    const total = buf.byteLength;
    const start = m[1] ? Number(m[1]) : 0;
    const end = m[2] ? Math.min(Number(m[2]), total - 1) : total - 1;
    if (start >= total || start > end) {
      headers.set('content-range', `bytes */${total}`);
      return new Response(null, { status: 416, headers });
    }
    headers.set('content-range', `bytes ${start}-${end}/${total}`);
    headers.set('content-length', String(end - start + 1));
    return new Response(buf.slice(start, end + 1), { status: 206, headers });
  }

  if (cacheable) {
    const buf = await upstream.arrayBuffer();
    headers.set('content-length', String(buf.byteLength));
    const res = new Response(buf, { status: 200, headers });
    try {
      await cacheStore.put(cacheKey, res.clone());
    } catch {
      /* 缓存失败不影响返回 */
    }
    return res;
  }

  return new Response(upstream.body, { status: 200, headers });
}
