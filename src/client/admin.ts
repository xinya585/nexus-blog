/**
 * Admin client: CodeMirror editor, uploads, media library, settings.
 * Bundled by scripts/build.mjs into public/assets/admin.js (IIFE).
 */
import { EditorState } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { defaultHighlightStyle, syntaxHighlighting, bracketMatching } from '@codemirror/language';

/* ------------------------------------------------------------------ utils */

function csrf(): string {
  const hit = document.cookie.split('; ').find((c) => c.startsWith('nx_csrf='));
  return hit ? decodeURIComponent(hit.slice('nx_csrf='.length)) : '';
}

function toast(message: string, kind: 'ok' | 'err' = 'ok'): void {
  const wrap = document.getElementById('toasts');
  if (!wrap) return;
  const el = document.createElement('div');
  el.className = `toast ${kind === 'err' ? 'err' : ''}`;
  el.textContent = message;
  wrap.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(6px)';
    setTimeout(() => el.remove(), 260);
  }, kind === 'err' ? 4200 : 2200);
}

/** 居中确认弹窗：用于保存/发布/设置生效这类需要人点头的节点。 */
function confirmDialog(
  message: string,
  opts: { kind?: 'ok' | 'err'; title?: string; okText?: string; onConfirm?: () => void } = {},
): void {
  document.querySelectorAll('.nx-confirm').forEach((n) => n.remove());
  const kind = opts.kind || 'ok';

  const mask = document.createElement('div');
  mask.className = 'nx-confirm';

  const box = document.createElement('div');
  box.className = `nx-confirm-box${kind === 'err' ? ' err' : ''}`;
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');

  const head = document.createElement('div');
  head.className = 'nx-confirm-head';
  const dot = document.createElement('span');
  dot.className = 'nx-dot';
  const title = document.createElement('b');
  title.textContent = opts.title || (kind === 'err' ? '操作未完成' : '操作成功');
  head.append(dot, title);

  const msg = document.createElement('p');
  msg.className = 'nx-confirm-msg';
  msg.textContent = message;

  const foot = document.createElement('div');
  foot.className = 'nx-confirm-foot';
  const ok = document.createElement('button');
  ok.type = 'button';
  ok.className = 'btn primary sm nx-confirm-ok';
  ok.textContent = opts.okText || '确认';
  foot.append(ok);

  box.append(head, msg, foot);
  mask.append(box);
  document.body.append(mask);

  let done = false;
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' || e.key === 'Enter') {
      e.preventDefault();
      close();
    }
  };
  function close(): void {
    if (done) return;
    done = true;
    mask.remove();
    document.removeEventListener('keydown', onKey);
    if (opts.onConfirm) opts.onConfirm();
  }

  ok.addEventListener('click', close);
  mask.addEventListener('click', (e) => {
    if (e.target === mask) close();
  });
  document.addEventListener('keydown', onKey);
  ok.focus();
}

/** 居中二次确认：删除这类不可逆操作，点「取消」/遮罩/Esc 都当放弃，只有点确认才执行。 */
function askDialog(
  message: string,
  opts: { title?: string; okText?: string; cancelText?: string; danger?: boolean; onOk: () => void },
): void {
  document.querySelectorAll('.nx-confirm').forEach((n) => n.remove());

  const mask = document.createElement('div');
  mask.className = 'nx-confirm';
  const box = document.createElement('div');
  box.className = 'nx-confirm-box';
  box.setAttribute('role', 'alertdialog');
  box.setAttribute('aria-modal', 'true');

  const head = document.createElement('div');
  head.className = 'nx-confirm-head';
  const dot = document.createElement('span');
  dot.className = 'nx-dot';
  if (opts.danger) dot.style.background = '#f87171';
  const title = document.createElement('b');
  title.textContent = opts.title || '确认操作';
  head.append(dot, title);

  const msg = document.createElement('p');
  msg.className = 'nx-confirm-msg';
  msg.textContent = message;

  const foot = document.createElement('div');
  foot.className = 'nx-confirm-foot';
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'btn ghost sm';
  cancel.textContent = opts.cancelText || '取消';
  const ok = document.createElement('button');
  ok.type = 'button';
  ok.className = 'btn primary sm nx-confirm-ok';
  ok.textContent = opts.okText || '确认';
  foot.append(cancel, ok);

  box.append(head, msg, foot);
  mask.append(box);
  document.body.append(mask);

  let done = false;
  const close = (): void => {
    if (done) return;
    done = true;
    mask.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' || e.key === 'Enter') {
      e.preventDefault();
      if (e.key === 'Enter') {
        close();
        opts.onOk();
      } else close();
    }
  };

  cancel.addEventListener('click', close);
  ok.addEventListener('click', () => {
    close();
    opts.onOk();
  });
  mask.addEventListener('click', (e) => {
    if (e.target === mask) close();
  });
  document.addEventListener('keydown', onKey);
  ok.focus();
}

async function api<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers || {});
  headers.set('x-csrf', csrf());
  if (init.body && typeof init.body === 'string') headers.set('content-type', 'application/json');
  const res = await fetch(path, { ...init, headers, credentials: 'same-origin' });
  const type = res.headers.get('content-type') || '';
  const data = type.includes('json') ? await res.json() : null;
  if (!res.ok) throw new Error((data && (data.error as string)) || `请求失败 (${res.status})`);
  return data as T;
}

function humanSize(n: number): string {
  if (!n) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / 1024 ** i).toFixed(i ? 1 : 0)} ${units[i]}`;
}

/* ------------------------------------------------------------ media picker */

interface MediaItem {
  id: number;
  key: string;
  filename: string;
  mime: string;
  size: number;
}

function pickMedia(onPick: (item: MediaItem) => void): void {
  const back = document.createElement('div');
  back.style.cssText =
    'position:fixed;inset:0;z-index:120;background:rgba(3,6,12,.78);backdrop-filter:blur(8px);display:grid;place-items:center;padding:24px';
  const box = document.createElement('div');
  box.className = 'panel';
  box.style.cssText = 'width:min(880px,100%);max-height:80vh;display:flex;flex-direction:column;overflow:hidden';
  box.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;padding:14px 18px;border-bottom:1px solid var(--line)">
      <strong style="font-family:var(--mono);font-size:11px;letter-spacing:1.4px">媒体库</strong>
      <button type="button" class="btn ghost sm" data-close>关闭</button>
    </div>
    <div data-body style="padding:14px;overflow:auto"></div>`;
  back.appendChild(box);
  document.body.appendChild(back);

  const close = () => back.remove();
  back.addEventListener('click', (e) => {
    if (e.target === back) close();
  });
  box.querySelector('[data-close]')!.addEventListener('click', close);

  const body = box.querySelector('[data-body]') as HTMLElement;
  body.innerHTML = '<div class="empty" style="padding:30px"><div class="big">加载中</div></div>';

  api<{ items: MediaItem[] }>('/api/admin/media')
    .then(({ items }) => {
      if (!items.length) {
        body.innerHTML = '<div class="empty" style="padding:30px"><div class="big">暂无文件</div><p>先去媒体库上传文件。</p></div>';
        return;
      }
      body.innerHTML = `<div class="media-grid">${items
        .map(
          (m) => `<button type="button" class="media-item" data-key="${m.key}" style="text-align:left;cursor:pointer">
          <span class="thumb">${
            m.mime.startsWith('image/')
              ? `<img src="/media/${m.key}" alt="" loading="lazy">`
              : `<span class="vid">${(m.mime.split('/')[1] || 'FILE').toUpperCase()}</span>`
          }</span>
          <span class="meta"><span class="name">${m.filename}</span><span>${humanSize(m.size)}</span></span>
        </button>`,
        )
        .join('')}</div>`;
      body.querySelectorAll<HTMLButtonElement>('[data-key]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const item = items.find((m) => m.key === btn.dataset.key);
          if (item) {
            onPick(item);
            close();
          }
        });
      });
    })
    .catch((err: Error) => {
      body.innerHTML = `<div class="empty" style="padding:30px"><div class="big">出错了</div><p>${err.message}</p></div>`;
    });
}

/* ----------------------------------------------------------------- upload */

function uploadFile(file: File): Promise<{ url: string; mime: string; humanSize: string }> {
  const fd = new FormData();
  fd.append('file', file);
  return api<{ url: string; mime: string; humanSize: string }>('/api/admin/upload', { method: 'POST', body: fd });
}

function chooseFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.addEventListener('change', () => resolve(input.files?.[0] || null));
    input.click();
  });
}

/* ------------------------------------------------------------ the editor */

interface TextAdapter {
  getValue: () => string;
  getSelection: () => { from: number; to: number };
  replaceRange: (from: number, to: number, text: string) => void;
  setCursor: (pos: number) => void;
  focus: () => void;
}

function insertAtCursor(ad: TextAdapter, text: string): void {
  const { from, to } = ad.getSelection();
  ad.replaceRange(from, to, text);
  ad.setCursor(from + text.length);
  ad.focus();
}

function wrapSelection(ad: TextAdapter, before: string, after: string, placeholder: string): void {
  const { from, to } = ad.getSelection();
  const selected = ad.getValue().slice(from, to) || placeholder;
  ad.replaceRange(from, to, before + selected + after);
  ad.setCursor(from + before.length + selected.length);
  ad.focus();
}

function prefixLine(ad: TextAdapter, mark: string): void {
  const { from } = ad.getSelection();
  const value = ad.getValue();
  const lineStart = value.lastIndexOf('\n', Math.max(0, from - 1)) + 1;
  if (value.startsWith(mark, lineStart)) ad.replaceRange(lineStart, lineStart + mark.length, '');
  else ad.replaceRange(lineStart, lineStart, mark);
  ad.focus();
}

function setHeading(ad: TextAdapter, mark: string): void {
  const { from } = ad.getSelection();
  const value = ad.getValue();
  const lineStart = value.lastIndexOf('\n', Math.max(0, from - 1)) + 1;
  let lineEnd = value.indexOf('\n', from);
  if (lineEnd < 0) lineEnd = value.length;
  const text = value.slice(lineStart, lineEnd).replace(/^#{1,6}\s+/, '');
  ad.replaceRange(lineStart, lineEnd, mark + text);
  ad.setCursor(lineStart + mark.length);
  ad.focus();
}

async function applyFormat(ad: TextAdapter, kind: string): Promise<void> {
  switch (kind) {
    case 'bold':
      return wrapSelection(ad, '**', '**', '加粗文字');
    case 'italic':
      return wrapSelection(ad, '*', '*', '斜体文字');
    case 'strike':
      return wrapSelection(ad, '~~', '~~', '删除线文字');
    case 'quote':
      return prefixLine(ad, '> ');
    case 'list':
      return prefixLine(ad, '- ');
    case 'code':
      return insertAtCursor(ad, '```js\n\n```\n');
    case 'link':
      return insertAtCursor(ad, '[链接文字](https://example.com)');
    case 'table':
      return insertAtCursor(ad, '| 列一 | 列二 |\n| --- | --- |\n| 内容 | 内容 |\n');
    case 'image':
    case 'video': {
      const file = await chooseFile(kind === 'image' ? 'image/*' : 'video/*');
      if (!file) return;
      try {
        toast(`上传中… ${humanSize(file.size)}`);
        const res = await uploadFile(file);
        insertAtCursor(ad, `![${file.name.replace(/\.[^.]+$/, '')}](${res.url})\n`);
        toast('已插入文件');
      } catch (err) {
        toast((err as Error).message, 'err');
      }
    }
  }
}

function countChars(text: string): string {
  return `${text.replace(/\s/g, '').length} 字`;
}

function bindTabs(
  shell: HTMLElement | null,
  onChange: (mode: 'edit' | 'live' | 'preview') => void,
): void {
  if (!shell) return;
  shell.querySelectorAll<HTMLButtonElement>('.cm-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      const mode = (tab.dataset.tab || 'edit') as 'edit' | 'live' | 'preview';
      shell.querySelectorAll('.cm-tab').forEach((t) => t.classList.toggle('on', t === tab));
      onChange(mode);
    });
  });
}

function bindFullscreen(btn: HTMLElement | null, shell: HTMLElement | null): void {
  if (!btn || !shell) return;
  btn.addEventListener('click', () => {
    const on = shell.classList.toggle('fullscreen');
    document.body.classList.toggle('editor-lock', on);
    btn.textContent = on ? '退出全屏' : '全屏';
  });
}

function mountEditor(): void {
  const host = document.getElementById('editor-host');
  const dataEl = document.getElementById('post-data');
  if (!host || !dataEl) return;

  const data = JSON.parse(dataEl.textContent || '{}') as {
    id: number | null;
    slug: string;
    title: string;
    summary: string;
    content: string;
    cover: string;
    status: string;
    featured: number;
    featured_role?: string;
    featured_until?: string;
    category_id?: number | string;
    category_ids?: (number | string)[];
  };

  const theme = EditorView.theme(
    {
      '&': { color: '#e9eef8', backgroundColor: 'transparent', fontSize: '13.5px' },
      '.cm-content': { fontFamily: 'ui-monospace, SFMono-Regular, "JetBrains Mono", Menlo, monospace', padding: '16px 0', lineHeight: '1.75' },
      '.cm-gutters': { backgroundColor: 'transparent', color: '#3f5170', border: 'none' },
      '.cm-activeLine': { backgroundColor: 'rgba(34,211,238,.04)' },
      '.cm-activeLineGutter': { backgroundColor: 'transparent', color: '#7fe7f6' },
      '&.cm-focused': { outline: 'none' },
      '.cm-selectionBackground, ::selection': { backgroundColor: 'rgba(34,211,238,.22) !important' },
      '.cm-cursor': { borderLeftColor: '#22d3ee' },
    },
    { dark: true },
  );

  let previewTimer: number | undefined;
  let mode: 'edit' | 'live' | 'preview' = 'edit';
  const shell = document.getElementById('cm-shell') as HTMLElement | null;

  const view = new EditorView({
    parent: host,
    state: EditorState.create({
      doc: data.content || '',
      extensions: [
        lineNumbers(),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        drawSelection(),
        history(),
        bracketMatching(),
        markdown({ base: markdownLanguage, addKeymap: true }),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
        EditorView.lineWrapping,
        theme,
        EditorView.updateListener.of(() => {
          updateCount();
          if (mode !== 'edit') schedulePreview();
        }),
      ],
    }),
  });

  const pane = document.getElementById('preview-pane') as HTMLElement;
  const titleEl = document.getElementById('f-title') as HTMLInputElement;
  const slugEl = document.getElementById('f-slug') as HTMLInputElement;
  const summaryEl = document.getElementById('f-summary') as HTMLTextAreaElement;
  const coverEl = document.getElementById('f-cover') as HTMLInputElement;
  const featuredEl = document.getElementById('f-featured') as HTMLInputElement;
  const featuredOpts = document.getElementById('featured-opts') as HTMLElement | null;
  const featuredRoleEl = document.getElementById('f-featured-role') as HTMLSelectElement | null;
  const featuredUntilEl = document.getElementById('f-featured-until') as HTMLInputElement | null;
  function syncFeatured(): void {
    if (featuredOpts) featuredOpts.style.display = featuredEl.checked ? 'block' : 'none';
  }
  featuredEl.addEventListener('change', syncFeatured);
  syncFeatured();
  const categoryBoxes = Array.from(
    document.querySelectorAll<HTMLInputElement>('input[data-cat]'),
  );
  function selectedCategoryIds(): number[] {
    return categoryBoxes.filter((el) => el.checked).map((el) => Number(el.dataset.cat)).filter((n) => n > 0);
  }
  const coverPreview = document.getElementById('cover-preview') as HTMLElement;

  function syncPreview(): void {
    api<{ html: string }>('/api/admin/preview', {
      method: 'POST',
      body: JSON.stringify({ markdown: view.state.doc.toString() }),
    })
      .then((res) => {
        pane.innerHTML = res.html;
      })
      .catch(() => {
        pane.innerHTML = '<p class="dim">预览生成失败。</p>';
      });
  }

  function schedulePreview(): void {
    window.clearTimeout(previewTimer);
    previewTimer = window.setTimeout(syncPreview, 420);
  }

  function insert(text: string): void {
    const { from, to } = view.state.selection.main;
    view.dispatch({
      changes: { from, to, insert: text },
      selection: { anchor: from + text.length },
    });
    view.focus();
  }

  const adapter: TextAdapter = {
    getValue: () => view.state.doc.toString(),
    getSelection: () => {
      const r = view.state.selection.main;
      return { from: r.from, to: r.to };
    },
    replaceRange: (from, to, text) => view.dispatch({ changes: { from, to, insert: text } }),
    setCursor: (pos) => view.dispatch({ selection: { anchor: pos } }),
    focus: () => view.focus(),
  };

  function syncCover(): void {
    if (coverEl.value.trim()) {
      coverPreview.style.display = 'block';
      const img = coverPreview.querySelector('img');
      if (img) img.src = coverEl.value.trim();
    } else {
      coverPreview.style.display = 'none';
    }
  }

  /* 视图模式：正文 / 实时预览 / 预览 */
  const countEl = document.getElementById('tb-count');
  function updateCount(): void {
    if (countEl) countEl.textContent = countChars(view.state.doc.toString());
  }

  bindTabs(shell, (next) => {
    mode = next;
    host.style.display = next === 'preview' ? 'none' : 'block';
    pane.classList.toggle('on', next !== 'edit');
    shell?.classList.toggle('live', next === 'live');
    if (next !== 'edit') syncPreview();
  });
  bindFullscreen(document.getElementById('btn-fullscreen'), document.getElementById('cm-zone'));
  updateCount();

  /* 工具栏 */
  document.querySelectorAll<HTMLButtonElement>('[data-insert]').forEach((btn) => {
    btn.addEventListener('click', () => void applyFormat(adapter, btn.dataset.insert || ''));
  });

  const heading = document.getElementById('tb-heading') as HTMLSelectElement | null;
  heading?.addEventListener('change', () => {
    if (heading.value) setHeading(adapter, heading.value);
    heading.value = '';
  });

  /* cover */
  document.getElementById('btn-cover')?.addEventListener('click', () => {
    pickMedia((m) => {
      coverEl.value = `/media/${m.key}`;
      syncCover();
    });
  });
  document.getElementById('btn-cover-clear')?.addEventListener('click', () => {
    coverEl.value = '';
    syncCover();
  });
  coverEl.addEventListener('input', syncCover);

  /* save */
  let saving = false;
  async function save(status: 'draft' | 'published', trigger?: HTMLButtonElement): Promise<void> {
    if (saving) return;
    const title = titleEl.value.trim();
    if (!title) {
      toast('标题不能为空', 'err');
      titleEl.focus();
      return;
    }
    const ids = selectedCategoryIds();
    const payload = {
      title,
      slug: slugEl.value.trim(),
      summary: summaryEl.value.trim(),
      content: view.state.doc.toString(),
      cover: coverEl.value.trim(),
      featured: featuredEl.checked ? 1 : 0,
      featured_role: featuredRoleEl?.value || 'rotate',
      featured_until: featuredUntilEl?.value || '',
      status,
      category_ids: ids,
      category_id: ids[0] ?? null,
    };
    const originalText = trigger ? trigger.textContent : '';
    saving = true;
    if (trigger) {
      trigger.disabled = true;
      trigger.setAttribute('aria-busy', 'true');
      trigger.textContent = status === 'published' ? '发布中…' : '保存中…';
    }
    try {
      const res = data.id
        ? await api<{ id: number; slug: string; featured_notice?: string }>(`/api/admin/posts/${data.id}`, {
            method: 'PUT',
            body: JSON.stringify(payload),
          })
        : await api<{ id: number; slug: string; featured_notice?: string }>('/api/admin/posts', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
      const isNew = !data.id;
      const featuredNote = res.featured_notice ? `\n\n${res.featured_notice}` : '';
      if (isNew) {
        confirmDialog(
          (status === 'published' ? '文章已发布，正在打开编辑页。' : '草稿已保存，正在打开编辑页。') + featuredNote,
          {
            title: status === 'published' ? '发布成功' : '保存成功',
            okText: '进入编辑',
            onConfirm: () => {
              window.location.href = `/admin/posts/${res.id}`;
            },
          },
        );
      } else {
        slugEl.value = res.slug;
        confirmDialog(
          (status === 'published' ? '文章已更新并发布，前台已生效。' : '文章已保存为草稿，不会出现在前台。') +
            featuredNote,
          { title: status === 'published' ? '发布成功' : '保存成功' },
        );
      }
    } catch (err) {
      confirmDialog((err as Error).message, { kind: 'err', title: '保存失败' });
    } finally {
      saving = false;
      if (trigger) {
        trigger.disabled = false;
        trigger.removeAttribute('aria-busy');
        trigger.textContent = originalText;
      }
    }
  }

  document.querySelectorAll<HTMLButtonElement>('[data-status]').forEach((btn) => {
    btn.addEventListener('click', () => save(btn.dataset.status === 'published' ? 'published' : 'draft', btn));
  });

  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      save('draft');
    }
  });

  document.getElementById('btn-delete')?.addEventListener('click', async () => {
    if (!data.id) return;
    askDialog('删除后无法恢复，确定继续？', {
      title: '删除文章',
      okText: '删除',
      danger: true,
      onOk: async () => {
        try {
          await api(`/api/admin/posts/${data.id}`, { method: 'DELETE' });
          window.location.href = '/admin/posts';
        } catch (err) {
          confirmDialog((err as Error).message, { kind: 'err', title: '文章未删除' });
        }
      },
    });
  });

  syncCover();
}

/* ----------------------------------------------------------- media screen */

function mountMedia(): void {
  const drop = document.getElementById('dropzone');
  const input = document.getElementById('file-input') as HTMLInputElement | null;
  if (!drop || !input) return;
  const status = document.getElementById('upload-status') as HTMLElement;
  const grid = document.querySelector('.media-grid');

  async function send(files: FileList | File[]): Promise<void> {
    const list = Array.from(files);
    for (let i = 0; i < list.length; i++) {
      const file = list[i];
      status.textContent = `上传 ${i + 1}/${list.length} · ${file.name} · ${humanSize(file.size)}`;
      try {
        await uploadFile(file);
      } catch (err) {
        status.textContent = `${file.name} 失败：${(err as Error).message}`;
        toast((err as Error).message, 'err');
        return;
      }
    }
    status.textContent = '上传完成，正在刷新…';
    window.location.reload();
  }

  drop.addEventListener('click', () => input.click());
  input.addEventListener('change', () => {
    if (input.files?.length) send(input.files);
  });
  ['dragenter', 'dragover'].forEach((ev) =>
    drop.addEventListener(ev, (e) => {
      e.preventDefault();
      drop.classList.add('on');
    }),
  );
  ['dragleave', 'drop'].forEach((ev) =>
    drop.addEventListener(ev, (e) => {
      e.preventDefault();
      drop.classList.remove('on');
    }),
  );
  drop.addEventListener('drop', (e) => {
    const dt = (e as DragEvent).dataTransfer;
    if (dt?.files?.length) send(dt.files);
  });

  grid?.addEventListener('click', async (e) => {
    const target = e.target as HTMLElement;
    const item = target.closest<HTMLElement>('.media-item');
    if (!item) return;

    const copyBtn = target.closest('[data-copy]');
    if (copyBtn) {
      const raw = (copyBtn as HTMLElement).dataset.copy as string;
      const url = /^https?:\/\//i.test(raw) ? raw : location.origin + (raw.startsWith('/') ? raw : '/' + raw);
      try {
        await navigator.clipboard.writeText(url);
        toast('完整链接已复制');
      } catch {
        prompt('复制这个链接：', url);
      }
      return;
    }

    const delBtn = target.closest('[data-del]');
    if (delBtn) {
      if (!confirm('删除该文件？外链会立即失效。')) return;
      try {
        await api(`/api/admin/media/${(delBtn as HTMLElement).dataset.del}`, { method: 'DELETE' });
        item.remove();
        toast('已删除');
      } catch (err) {
        toast((err as Error).message, 'err');
      }
    }
  });
}

/* -------------------------------------------------------------- settings */

interface BrandImageField {
  inputId: string;
  previewId: string;
  uploadId: string;
  pickId: string;
  resetId: string;
  fallback: string;
  label: string;
  maxMB?: number;
}

function mountBrandImage(field: BrandImageField): void {
  const input = document.getElementById(field.inputId) as HTMLInputElement | null;
  const img = document.getElementById(field.previewId) as HTMLImageElement | null;
  if (!input || !img) return;

  const setUrl = (url: string): void => {
    input.value = url;
    img.src = url || field.fallback;
  };

  input.addEventListener('input', () => {
    img.src = input.value.trim() || field.fallback;
  });

  document.getElementById(field.uploadId)?.addEventListener('click', async () => {
    const file = await chooseFile('image/*');
    if (!file) return;
    const maxMB = field.maxMB || 1;
    if (file.size > maxMB * 1024 * 1024) {
      toast(`${field.label}建议小于 ${maxMB} MB`, 'err');
      return;
    }
    try {
      toast('上传中…');
      const res = await uploadFile(file);
      setUrl(res.url);
      toast(`${field.label}已上传，点「保存设置」生效`);
    } catch (err) {
      toast((err as Error).message, 'err');
    }
  });

  document.getElementById(field.pickId)?.addEventListener('click', () => {
    pickMedia((item) => {
      if (!item.mime.startsWith('image/')) {
        toast('请选择图片文件', 'err');
        return;
      }
      setUrl('/media/' + item.key);
      toast(`${field.label}已选择，点「保存设置」生效`);
    });
  });

  document.getElementById(field.resetId)?.addEventListener('click', () => {
    setUrl('');
    toast(`已恢复默认${field.label}，点「保存设置」生效`);
  });
}

function mountSettings(): void {
  const saveBtn = document.getElementById('btn-save-settings');
  if (!saveBtn) return;

  saveBtn.addEventListener('click', async () => {
    const payload: Record<string, string> = {};
    document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-key]').forEach((el) => {
      payload[el.dataset.key as string] = el.value;
    });
    try {
      await api('/api/admin/settings', { method: 'POST', body: JSON.stringify(payload) });
      confirmDialog('设置已保存，刷新前台即可看到新的效果。', { title: '设置已保存' });
    } catch (err) {
      confirmDialog((err as Error).message, { kind: 'err', title: '设置未保存' });
    }
  });

  /* 品牌 Logo / 浏览器图标 */
  mountBrandImage({
    inputId: 's-logo_url',
    previewId: 'logo-preview-img',
    uploadId: 'btn-logo-upload',
    pickId: 'btn-logo-pick',
    resetId: 'btn-logo-reset',
    fallback: '/favicon.svg',
    label: 'Logo',
  });
  mountBrandImage({
    inputId: 's-favicon_url',
    previewId: 'favicon-preview-img',
    uploadId: 'btn-favicon-upload',
    pickId: 'btn-favicon-pick',
    resetId: 'btn-favicon-reset',
    fallback: '/favicon.svg',
    label: '浏览器图标',
  });

  /* 头像上传 */
  const avatarBtn = document.getElementById('btn-avatar') as HTMLButtonElement | null;
  const avatarInput = document.getElementById('s-avatar_url') as HTMLInputElement | null;
  const avatarImg = document.getElementById('avatar-preview') as HTMLImageElement | null;
  if (avatarBtn && avatarInput && avatarImg) {
    avatarBtn.addEventListener('click', async () => {
      const file = await chooseFile('image/*');
      if (!file) return;
      if (file.size > 1024 * 1024) {
        toast('头像建议小于 1 MB', 'err');
        return;
      }
      try {
        toast('上传中…');
        const res = await uploadFile(file);
        avatarInput.value = res.url;
        avatarImg.src = res.url;
        toast('头像已上传，点「保存设置」生效');
      } catch (err) {
        toast((err as Error).message, 'err');
      }
    });
    document.getElementById('btn-avatar-reset')?.addEventListener('click', () => {
      avatarInput.value = '';
      avatarImg.src = '/avatar.svg';
      toast('已恢复默认 Logo，点「保存设置」生效');
    });
  }

  /* 媒体存储：Telegram 相关字段显隐 + 连接测试 */
  const storageSel = document.getElementById('s-media_storage') as HTMLSelectElement | null;
  const tgBox = document.getElementById('tg-box');
  if (storageSel && tgBox) {
    const sync = (): void => tgBox.classList.toggle('hidden', storageSel.value !== 'telegram');
    storageSel.addEventListener('change', sync);
    sync();
  }
  document.getElementById('btn-tg-test')?.addEventListener('click', async () => {
    const token = (document.getElementById('s-tg_bot_token') as HTMLInputElement | null)?.value.trim() || '';
    const chat = (document.getElementById('s-tg_chat_id') as HTMLInputElement | null)?.value.trim() || '';
    const status = document.getElementById('tg-status');
    const setStatus = (msg: string, ok: boolean): void => {
      if (!status) return;
      status.textContent = msg;
      status.classList.toggle('ok', ok);
      status.classList.toggle('err', !ok);
    };
    if (!token || !chat) {
      setStatus('先填写 Bot Token 和 Chat ID', false);
      return;
    }
    setStatus('连接中…', true);
    try {
      const res = await api<{ ok: boolean; bot?: string; chat?: string; error?: string }>('/api/admin/tg/test', {
        method: 'POST',
        body: JSON.stringify({ token, chat }),
      });
      setStatus(`连接正常：${res.bot || 'bot'} → ${res.chat || chat}`, true);
      toast('Telegram 连接正常');
    } catch (err) {
      setStatus((err as Error).message, false);
      toast((err as Error).message, 'err');
    }
  });

  document.getElementById('btn-save-username')?.addEventListener('click', async () => {
    const nameEl = document.getElementById('acct-name') as HTMLInputElement | null;
    const pwEl = document.getElementById('pw-old') as HTMLInputElement | null;
    if (!nameEl) return;
    const username = nameEl.value.trim();
    if (!pwEl || !pwEl.value) {
      toast('请先填写下方的当前密码', 'err');
      pwEl?.focus();
      return;
    }
    try {
      await api('/api/admin/account', {
        method: 'POST',
        body: JSON.stringify({ current: pwEl.value, username }),
      });
      nameEl.value = username;
      const run = document.getElementById('run-login');
      if (run) run.textContent = username;
      pwEl.value = '';
      confirmDialog('用户名已更新，下次请用 ' + username + ' 登录。', { title: '用户名已更新' });
    } catch (err) {
      confirmDialog((err as Error).message, { kind: 'err', title: '用户名未更新' });
    }
  });

  document.getElementById('btn-change-pw')?.addEventListener('click', async () => {
    const oldEl = document.getElementById('pw-old') as HTMLInputElement;
    const nextEl = document.getElementById('pw-new') as HTMLInputElement;
    try {
      await api('/api/admin/password', {
        method: 'POST',
        body: JSON.stringify({ old: oldEl.value, next: nextEl.value }),
      });
      confirmDialog('密码已更新，确认后跳到登录页重新登录。', {
        title: '密码已更新',
        okText: '去登录',
        onConfirm: () => (window.location.href = '/admin/login'),
      });
    } catch (err) {
      confirmDialog((err as Error).message, { kind: 'err', title: '密码未更新' });
    }
  });
}

/* --------------------------------------------------------- about editor */

interface AboutImage {
  start: number;
  end: number;
  alt: string;
  url: string;
  title: string;
  raw: string;
}

const ABOUT_IMAGE_RE = /!\[([^\]\n]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g;

function parseAboutImage(raw: string): { alt: string; url: string; title: string; raw: string } | null {
  const match = /^\s*!\[([^\]\n]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)\s*$/.exec(raw);
  if (!match) return null;
  return {
    alt: match[1],
    url: match[2],
    title: match[3] || '',
    raw: raw.trim(),
  };
}

function imageMeta(title: string): { width: string; align: '' | 'left' | 'center' | 'right'; caption: string } {
  let width = '';
  let align: '' | 'left' | 'center' | 'right' = '';
  const caption: string[] = [];
  for (const part of title.trim().split(/\s+/).filter(Boolean)) {
    const size = /^(?:width|w)=(\d{1,4})(%|px)?$/i.exec(part);
    if (size) {
      const value = Number(size[1]);
      const percent = size[2] === '%';
      if (percent ? value >= 1 && value <= 100 : value >= 1 && value <= 2400) {
        width = percent ? `${value}%` : String(value);
        continue;
      }
    }
    const side = /^(?:align|a)=(left|center|right)$/i.exec(part);
    if (side) {
      align = side[1].toLowerCase() as typeof align;
      continue;
    }
    caption.push(part);
  }
  return { width, align, caption: caption.join(' ') };
}

function imageTitle(caption: string, width: string, align: string): string {
  return [caption, width ? `width=${width}` : '', align ? `align=${align}` : ''].filter(Boolean).join(' ');
}

function mountAboutEditor(): void {
  const editor = document.getElementById('about-editor') as HTMLElement | null;
  const area = document.getElementById('s-about_md') as HTMLTextAreaElement | null;
  if (!editor || !area) return;

  const pane = document.getElementById('about-preview-pane') as HTMLElement | null;
  const size = document.getElementById('about-img-size') as HTMLSelectElement | null;
  const previewBtn = document.getElementById('about-preview-toggle') as HTMLButtonElement | null;
  const alignButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-about-align]'));
  let currentAlign: 'left' | 'center' | 'right' = 'center';

  function markInput(): void {
    area.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function findImage(): AboutImage | null {
    const text = area.value;
    const start = area.selectionStart;
    const end = area.selectionEnd;

    if (start !== end) {
      const selected = text.slice(start, end);
      const parsed = parseAboutImage(selected);
      if (!parsed) return null;
      const pad = selected.length - selected.trimStart().length;
      return { ...parsed, start: start + pad, end: start + pad + parsed.raw.length };
    }

    for (const match of text.matchAll(ABOUT_IMAGE_RE)) {
      const index = match.index ?? 0;
      if (start >= index && start <= index + match[0].length) {
        const parsed = parseAboutImage(match[0]);
        if (parsed) return { ...parsed, start: index, end: index + match[0].length };
      }
    }
    return null;
  }

  function updateImage(kind: 'width' | 'align', value: string): boolean {
    const target = findImage();
    if (!target) return false;
    const meta = imageMeta(target.title);
    if (kind === 'width') meta.width = value;
    else if (value === 'left' || value === 'center' || value === 'right') meta.align = value;

    const title = imageTitle(meta.caption, meta.width, meta.align).replace(/"/g, '');
    const next = `![${target.alt}](${target.url}${title ? ` "${title}"` : ''})`;
    area.setRangeText(next, target.start, target.end, 'select');
    area.focus();
    markInput();
    return true;
  }

  function insertImage(url: string, alt: string): void {
    showEdit();
    const width = size?.value && size.value !== 'auto' ? size.value : '';
    const title = imageTitle('', width, currentAlign);
    const token = `![${alt.replace(/[\[\]]/g, '')}](${url}${title ? ` "${title}"` : ''})`;
    const text = area.value;
    const start = area.selectionStart;
    const end = area.selectionEnd;
    const before = text.slice(0, start);
    const after = text.slice(end);
    const prefix = before && !before.endsWith('\n') ? '\n' : '';
    const suffix = after && !after.startsWith('\n') ? '\n' : '';
    const tokenStart = start + prefix.length;
    area.setRangeText(`${prefix}${token}${suffix}`, start, end, 'end');
    area.setSelectionRange(tokenStart, tokenStart + token.length);
    area.focus();
    markInput();
  }

  document.getElementById('about-insert-image')?.addEventListener('click', async () => {
    const file = await chooseFile('image/*');
    if (!file) return;
    try {
      toast(`上传中… ${humanSize(file.size)}`);
      const res = await uploadFile(file);
      insertImage(res.url, file.name.replace(/\.[^.]+$/, ''));
      toast('图片已插入');
    } catch (err) {
      toast((err as Error).message, 'err');
    }
  });

  document.getElementById('about-pick-image')?.addEventListener('click', () => {
    pickMedia((item) => {
      if (!item.mime.startsWith('image/')) {
        toast('请选择图片文件', 'err');
        return;
      }
      insertImage(`/media/${item.key}`, item.filename.replace(/\.[^.]+$/, ''));
      toast('图片已插入');
    });
  });

  size?.addEventListener('change', () => {
    const value = size.value === 'auto' ? '' : size.value;
    if (updateImage('width', value)) toast('图片宽度已更新');
    else toast(value ? `后续插入图片宽度：${size.options[size.selectedIndex]?.text || value}` : '后续插入图片使用原图宽度');
  });

  function setAlign(value: 'left' | 'center' | 'right'): void {
    currentAlign = value;
    alignButtons.forEach((btn) => {
      const on = btn.dataset.aboutAlign === value;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', String(on));
    });
  }

  alignButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const value = btn.dataset.aboutAlign as 'left' | 'center' | 'right';
      if (!value) return;
      setAlign(value);
      if (updateImage('align', value)) toast(`图片已${btn.textContent || '对齐'}`);
      else toast(`后续插入图片${btn.textContent || '对齐'}`);
    });
  });

  function showEdit(): void {
    editor.dataset.mode = 'edit';
    pane?.classList.remove('on');
    if (previewBtn) {
      previewBtn.textContent = '预览';
      previewBtn.setAttribute('aria-expanded', 'false');
    }
  }

  async function showPreview(): Promise<void> {
    if (!pane) return;
    editor.dataset.mode = 'preview';
    pane.classList.add('on');
    if (previewBtn) {
      previewBtn.textContent = '返回编辑';
      previewBtn.setAttribute('aria-expanded', 'true');
    }
    pane.innerHTML = '<p class="empty-preview">预览生成中…</p>';
    try {
      const res = await api<{ html: string }>('/api/admin/preview', {
        method: 'POST',
        body: JSON.stringify({ markdown: area.value }),
      });
      pane.innerHTML = res.html || '<p class="empty-preview">还没有内容。</p>';
    } catch (err) {
      pane.innerHTML = `<p class="empty-preview">预览生成失败：${(err as Error).message}</p>`;
    }
  }

  previewBtn?.addEventListener('click', () => {
    if (editor.dataset.mode === 'preview') showEdit();
    else void showPreview();
  });
}

/* ------------------------------------------------------------- categories */

function mountCategories(): void {
  const addBtn = document.getElementById('cat-add') as HTMLButtonElement | null;
  const newEl = document.getElementById('cat-new') as HTMLInputElement | null;
  if (!addBtn || !newEl) return;

  const add = async (): Promise<void> => {
    const name = newEl.value.trim();
    if (!name) {
      toast('先填一个分类名称', 'err');
      newEl.focus();
      return;
    }
    try {
      await api('/api/admin/categories', { method: 'POST', body: JSON.stringify({ name }) });
      confirmDialog(`分类「${name}」已添加。`, {
        title: '分类已添加',
        onConfirm: () => window.location.reload(),
      });
    } catch (err) {
      confirmDialog((err as Error).message, { kind: 'err', title: '分类未添加' });
    }
  };

  addBtn.addEventListener('click', add);
  newEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void add();
    }
  });

  document.querySelectorAll<HTMLButtonElement>('[data-cat-save]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.catSave;
      const input = document.querySelector<HTMLInputElement>(`input.cat-name[data-id="${id}"]`);
      if (!id || !input) return;
      try {
        await api(`/api/admin/categories/${id}`, {
          method: 'PUT',
          body: JSON.stringify({ name: input.value.trim() }),
        });
        confirmDialog(`分类「${input.value.trim()}」已重命名。`, { title: '分类已保存' });
      } catch (err) {
        confirmDialog((err as Error).message, { kind: 'err', title: '分类未保存' });
      }
    });
  });

  const currentOrder = (): number[] =>
    Array.from(document.querySelectorAll<HTMLButtonElement>('[data-cat-up]')).map((b) => Number(b.dataset.catUp));

  const saveOrder = async (ids: number[]): Promise<void> => {
    try {
      await api('/api/admin/categories/order', { method: 'POST', body: JSON.stringify({ ids }) });
      confirmDialog('分类顺序已保存，前台分类列表按新顺序显示。', {
        title: '排序已保存',
        onConfirm: () => window.location.reload(),
      });
    } catch (err) {
      confirmDialog((err as Error).message, { kind: 'err', title: '排序未保存' });
    }
  };

  const move = (id: number, dir: -1 | 1): void => {
    const ids = currentOrder();
    const i = ids.indexOf(id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    void saveOrder(ids);
  };

  document.querySelectorAll<HTMLButtonElement>('[data-cat-up]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.dataset.catUp);
      if (id) move(id, -1);
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-cat-down]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.dataset.catDown);
      if (id) move(id, 1);
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-cat-del]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.catDel;
      if (!id) return;
      askDialog('删除这个分类？该分类下的文章会变成「未分类」，文章本身不会被删除。', {
        title: '删除分类',
        okText: '删除',
        danger: true,
        onOk: async () => {
          try {
            await api(`/api/admin/categories/${id}`, { method: 'DELETE' });
            confirmDialog('分类已删除，相关文章已转为「未分类」。', {
              title: '分类已删除',
              onConfirm: () => window.location.reload(),
            });
          } catch (err) {
            confirmDialog((err as Error).message, { kind: 'err', title: '分类未删除' });
          }
        },
      });
    });
  });
}

/* ------------------------------------------------------- 自定义菜单链接 */

function mountNavLinks(): void {
  document.querySelectorAll<HTMLButtonElement>('[data-nl-save]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.nlSave;
      if (!id) return;
      const label = document.querySelector<HTMLInputElement>(`input.nl-label[data-id="${id}"]`);
      const url = document.querySelector<HTMLInputElement>(`input.nl-url[data-id="${id}"]`);
      const tabEl = document.querySelector<HTMLInputElement>(`input.nl-newtab[data-id="${id}"]`);
      const parentEl = document.querySelector<HTMLSelectElement>(`select.nl-parent[data-id="${id}"]`);
      const isChild = !!parentEl?.value;
      if (!label || !label.value.trim()) return;
      /* 一级菜单允许留空链接（纯名字分组），二级菜单必须填链接 */
      if (!url.value.trim() && isChild) {
        confirmDialog('二级菜单必须填链接，否则前台点了没反应。', { kind: 'err', title: '链接不能为空' });
        return;
      }
      try {
        await api(`/api/admin/nav-links/${id}`, {
          method: 'PUT',
          body: JSON.stringify({
            label: label.value.trim(),
            url: url.value.trim(),
            new_tab: tabEl?.checked ? 1 : 0,
            parent_id: parentEl && parentEl.value ? Number(parentEl.value) : null,
          }),
        });
        confirmDialog(`菜单项「${label.value.trim()}」已保存。`, {
          title: '菜单已保存',
          onConfirm: () => window.location.reload(),
        });
      } catch (err) {
        confirmDialog((err as Error).message, { kind: 'err', title: '菜单未保存' });
      }
    });
  });

  const groupIds = (group: string): number[] =>
    Array.from(document.querySelectorAll<HTMLTableRowElement>(`tr[data-nl-row][data-sid="${group}"]`))
      .map((tr) => Number(tr.dataset.nid))
      .filter((n) => n > 0);

  const move = async (id: number, group: string, dir: -1 | 1): Promise<void> => {
    const ids = groupIds(group);
    const i = ids.indexOf(id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    try {
      await api('/api/admin/nav-links/order', { method: 'POST', body: JSON.stringify({ ids }) });
      confirmDialog('菜单顺序已保存，数字已自动重排，前台按新的顺序显示。', {
        title: '排序已保存',
        onConfirm: () => window.location.reload(),
      });
    } catch (err) {
      confirmDialog((err as Error).message, { kind: 'err', title: '排序未保存' });
    }
  };

  document.querySelectorAll<HTMLButtonElement>('[data-nl-up]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.dataset.nlUp);
      const group = btn.dataset.group || '0';
      if (id) void move(id, group, -1);
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-nl-down]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.dataset.nlDown);
      const group = btn.dataset.group || '0';
      if (id) void move(id, group, 1);
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-nl-del]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.nlDel;
      if (!id) return;
      askDialog('删除这个菜单链接？如果它下面挂了二级菜单，子项会自动升级成一级菜单。', {
        title: '删除菜单链接',
        okText: '删除',
        danger: true,
        onOk: async () => {
          try {
            await api(`/api/admin/nav-links/${id}`, { method: 'DELETE' });
            confirmDialog('菜单链接已删除。', {
              title: '菜单已删除',
              onConfirm: () => window.location.reload(),
            });
          } catch (err) {
            confirmDialog((err as Error).message, { kind: 'err', title: '菜单未删除' });
          }
        },
      });
    });
  });
}

/* ------------------------------------------------- 独立页面编辑器（文本域） */

function mountPageEditor(): void {
  const ta = document.getElementById('pg-body') as HTMLTextAreaElement | null;
  const shell = document.getElementById('page-shell');
  const pane = document.getElementById('page-preview');
  if (!ta || !shell || !pane) return;

  let mode: 'edit' | 'live' | 'preview' = 'edit';
  let timer: number | undefined;
  const countEl = document.getElementById('page-count');

  const adapter: TextAdapter = {
    getValue: () => ta.value,
    getSelection: () => ({ from: ta.selectionStart, to: ta.selectionEnd }),
    replaceRange: (from, to, text) => {
      ta.value = ta.value.slice(0, from) + text + ta.value.slice(to);
      ta.selectionStart = ta.selectionEnd = from + text.length;
    },
    setCursor: (pos) => {
      ta.selectionStart = ta.selectionEnd = pos;
    },
    focus: () => ta.focus(),
  };

  function updateCount(): void {
    if (countEl) countEl.textContent = countChars(ta.value);
  }

  function previewNow(): void {
    api<{ html: string }>('/api/admin/preview', {
      method: 'POST',
      body: JSON.stringify({ markdown: ta.value }),
    })
      .then((res) => {
        pane.innerHTML = res.html || '<p class="dim">还没有内容。</p>';
      })
      .catch(() => {
        pane.innerHTML = '<p class="dim">预览生成失败。</p>';
      });
  }

  function schedule(): void {
    window.clearTimeout(timer);
    timer = window.setTimeout(previewNow, 420);
  }

  bindTabs(shell, (next) => {
    mode = next;
    ta.style.display = next === 'preview' ? 'none' : 'block';
    pane.classList.toggle('on', next !== 'edit');
    shell.classList.toggle('live', next === 'live');
    if (next !== 'edit') previewNow();
  });
  bindFullscreen(document.getElementById('page-fullscreen'), document.getElementById('page-zone'));

  document.getElementById('page-toolbar')?.querySelectorAll<HTMLButtonElement>('[data-insert]').forEach((btn) => {
    btn.addEventListener('click', () => void applyFormat(adapter, btn.dataset.insert || ''));
  });

  const heading = document.getElementById('page-heading') as HTMLSelectElement | null;
  heading?.addEventListener('change', () => {
    if (heading.value) setHeading(adapter, heading.value);
    heading.value = '';
  });

  ta.addEventListener('input', () => {
    updateCount();
    if (mode !== 'edit') schedule();
  });
  updateCount();
}

/* ------------------------------------- 独立页面列表：删除确认 + 保存后提示 */

function mountPageForms(): void {
  document.querySelectorAll<HTMLFormElement>('form.pg-del-form').forEach((form) => {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const title = form.dataset.title || '这个页面';
      askDialog(`删除页面「${title}」？删除后前台 /p/ 链接会失效，导航里的入口也会消失。`, {
        title: '删除页面',
        okText: '删除',
        danger: true,
        onOk: () => form.submit(),
      });
    });
  });

  const params = new URLSearchParams(location.search);
  const flash = params.get('saved') === '1' ? ['页面已保存，前台刷新即可看到最新内容。', '页面已保存'] : params.get('nav') === '1' ? ['自定义菜单链接已添加。', '菜单已添加'] : null;
  if (flash) {
    confirmDialog(flash[0], { title: flash[1] });
    params.delete('saved');
    params.delete('nav');
    const qs = params.toString();
    history.replaceState(null, '', location.pathname + (qs ? `?${qs}` : '') + location.hash);
  }
}

/* ------------------------------------------------------------------ boot */

function boot(): void {
  mountEditor();
  mountPageEditor();
  mountPageForms();
  mountNavLinks();
  mountMedia();
  mountSettings();
  mountAboutEditor();
  mountCategories();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
