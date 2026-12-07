import { Marked, type Tokens } from 'marked';
import hljs from 'highlight.js/lib/core';
import javascript from 'highlight.js/lib/languages/javascript';
import typescript from 'highlight.js/lib/languages/typescript';
import json from 'highlight.js/lib/languages/json';
import bash from 'highlight.js/lib/languages/bash';
import python from 'highlight.js/lib/languages/python';
import go from 'highlight.js/lib/languages/go';
import rust from 'highlight.js/lib/languages/rust';
import css from 'highlight.js/lib/languages/css';
import xml from 'highlight.js/lib/languages/xml';
import sql from 'highlight.js/lib/languages/sql';
import yaml from 'highlight.js/lib/languages/yaml';
import markdownLang from 'highlight.js/lib/languages/markdown';
import diff from 'highlight.js/lib/languages/diff';
import c from 'highlight.js/lib/languages/c';
import cpp from 'highlight.js/lib/languages/cpp';
import java from 'highlight.js/lib/languages/java';
import { esc, slugify } from './util';

const LANGS: Record<string, unknown> = {
  javascript, typescript, json, bash, python, go, rust, css, xml, sql, yaml,
  markdown: markdownLang, diff, c, cpp, java,
};
for (const [name, def] of Object.entries(LANGS)) hljs.registerLanguage(name, def as never);

const ALIASES: Record<string, string> = {
  js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript', node: 'javascript',
  ts: 'typescript', tsx: 'typescript',
  sh: 'bash', shell: 'bash', zsh: 'bash', console: 'bash',
  py: 'python',
  golang: 'go',
  rs: 'rust',
  html: 'xml', svg: 'xml', vue: 'xml',
  yml: 'yaml',
  md: 'markdown',
  h: 'c',
  'c++': 'cpp', cc: 'cpp', hpp: 'cpp',
  text: '', plaintext: '', txt: '', '': '',
};

export interface TocItem { id: string; text: string; level: number }
export interface RenderedPost { html: string; toc: TocItem[]; readingTime: number }

export function normalizeLang(raw: string | undefined): string {
  const first = (raw || '').trim().toLowerCase().split(/\s+/)[0] || '';
  if (first in ALIASES) return ALIASES[first];
  return first in LANGS ? first : '';
}

export function stripInline(html: string): string {
  return html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

function safeHref(href: string | null | undefined): string | null {
  const value = (href || '').trim();
  if (!value) return null;
  if (/^(https?:|mailto:|tel:)/i.test(value)) return value;
  if (/^(\/|#|\.\/|\.\.\/)/.test(value)) return value;
  // bare domain like example.com/path
  if (/^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(value)) return `https://${value}`;
  return null;
}

const VIDEO_EXT = /\.(mp4|webm|mov|m4v|ogv)(\?.*)?$/i;

interface ImageMeta {
  width: string;
  align: '' | 'left' | 'center' | 'right';
  caption: string;
}

/** Read the optional `width=640 align=center` directives stored in an image title. */
function parseImageMeta(title: string | null | undefined): ImageMeta {
  const meta: ImageMeta = { width: '', align: '', caption: '' };
  const caption: string[] = [];
  for (const part of (title || '').trim().split(/\s+/).filter(Boolean)) {
    const width = /^(?:width|w)=(\d{1,4})(%|px)?$/i.exec(part);
    if (width) {
      const value = Number(width[1]);
      const percent = width[2] === '%';
      if (percent ? value >= 1 && value <= 100 : value >= 1 && value <= 2400) {
        meta.width = percent ? `${value}%` : String(value);
        continue;
      }
    }
    const align = /^(?:align|a)=(left|center|right)$/i.exec(part);
    if (align) {
      meta.align = align[1].toLowerCase() as ImageMeta['align'];
      continue;
    }
    caption.push(part);
  }
  meta.caption = caption.join(' ');
  return meta;
}

const ids = new Map<string, number>();
let toc: TocItem[] = [];

function uniqueId(text: string): string {
  const base = slugify(text) || 'section';
  const seen = ids.get(base) || 0;
  ids.set(base, seen + 1);
  return seen === 0 ? base : `${base}-${seen + 1}`;
}

function codeBlock(token: Tokens.Code): string {
  const lang = normalizeLang(token.lang);
  let body: string;
  let cls = 'hljs';
  if (lang) {
    try {
      body = hljs.highlight(token.text, { language: lang, ignoreIllegals: true }).value;
      cls += ` language-${lang}`;
    } catch {
      body = esc(token.text);
    }
  } else {
    body = esc(token.text);
  }
  return `<pre><button class="code-copy" type="button" aria-label="复制代码">复制</button><code class="${cls}">${body}</code></pre>`;
}

const md = new Marked({
  gfm: true,
  breaks: false,
  renderer: {
    heading(this: { parser: { parseInline: (t: Tokens.Generic[]) => string } }, token: Tokens.Heading) {
      const inner = this.parser.parseInline(token.tokens as Tokens.Generic[]);
      const text = stripInline(inner);
      const id = uniqueId(text);
      if (token.depth === 2 || token.depth === 3) toc.push({ id, text, level: token.depth });
      return `<h${token.depth} id="${esc(id)}">${inner}</h${token.depth}>\n`;
    },
    code(token: Tokens.Code) {
      return codeBlock(token);
    },
    link(token: Tokens.Link) {
      const href = safeHref(token.href);
      const text = this.parser.parseInline(token.tokens);
      if (!href) return `<span class="link-blocked">${text}</span>`;
      const external = /^https?:/i.test(href);
      return `<a href="${esc(href)}"${external ? ' target="_blank" rel="noopener noreferrer nofollow"' : ''}${
        token.title ? ` title="${esc(token.title)}"` : ''
      }>${text}</a>`;
    },
    image(token: Tokens.Image) {
      const src = safeHref(token.href);
      if (!src) return esc(token.text || '');
      const alt = esc(token.text || '');
      if (VIDEO_EXT.test(src)) {
        return `<video controls preload="metadata" playsinline src="${esc(src)}"></video>`;
      }
      const meta = parseImageMeta(token.title);
      const cls = `md-image${meta.align ? ` align-${meta.align}` : ''}`;
      const style = `max-width:100%;height:auto;${meta.width ? `width:${meta.width}${meta.width.endsWith('%') ? '' : 'px'};` : ''}`;
      return `<img src="${esc(src)}" alt="${alt}" class="${cls}" style="${style}" loading="lazy" decoding="async"${
        meta.caption ? ` title="${esc(meta.caption)}"` : ''
      }>`;
    },
    html(token: Tokens.HTML | Tokens.Tag) {
      // Raw HTML is never executed: it is shown as text so authors notice it.
      return `<p>${esc(token.text)}</p>`;
    },
  },
});

export function renderMarkdown(source: string): RenderedPost {
  ids.clear();
  toc = [];
  const parsed = md.parse(source || '') as string;
  // Let wide tables scroll inside their own container instead of widening the page.
  const html = parsed
    .replace(/<table>/g, '<div class="table-wrap"><table>')
    .replace(/<\/table>/g, '</table></div>');
  return { html, toc: toc.slice(), readingTime: readingTime(source) };
}

/** Rough reading time: CJK characters count as one, latin words as one. */
export function readingTime(source: string): number {
  const text = (source || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_~\-|]/g, ' ');
  const cjk = (text.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) || []).length;
  const words = (text.replace(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g, ' ').match(/[A-Za-z0-9]+/g) || []).length;
  const minutes = Math.ceil(cjk / 350 + words / 220);
  return Math.max(1, minutes);
}

/** Plain-text excerpt from markdown, used when the author leaves the summary empty. */
export function excerptFrom(source: string, max = 140): string {
  const text = (source || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^[#>\-\s*]+/gm, '')
    .replace(/[*_~`]/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim();
  const chars = [...text];
  if (chars.length <= max) return text;
  return chars.slice(0, max).join('').trim() + '…';
}
