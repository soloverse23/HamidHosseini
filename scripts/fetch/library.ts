/**
 * The Imam Ali Foundation library (biblioteca.imamali.ro) → covers and full text
 *
 * Every edition of a book here links to its page in the library: the original
 * through its "read" link, a translation through `translations.<lang>.source`.
 * The library's open API (https://biblioteca.imamali.ro/api/docs/) gives, for
 * each of those books:
 *
 *  - the cover, which the library redraws from time to time. A new cover
 *    replaces the file the book's JSON names in public/media/books/, so the
 *    JSON itself never changes. The library's cover version is kept, so an
 *    unchanged cover is not downloaded again.
 *  - the text, chapter by chapter, with its footnotes. It is cleaned of the
 *    word processor's markup and stored in src/data/book-text/<edition>.json;
 *    lib/book-text.ts turns it into one readable, indexable page per chapter.
 *
 * Like every fetcher it never deletes: a book the library cannot serve keeps
 * its stored text and cover. A book is read again only when the library says
 * it changed (`updated_at`), or with --full.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sanitizeHtml from 'sanitize-html';
import sharp from 'sharp';
import { BOOKS } from '../../src/data/writings';
import type { Locale } from '../../src/i18n/locales';
import { ensureDir, ROOT, sleep } from './lib/store';

const HOST = 'https://biblioteca.imamali.ro';
const API = `${HOST}/api/v1`;
export const TEXT_DIR = join(ROOT, 'src/data/book-text');
/** The API allows 120 requests a minute; stay well under it. */
const GAP = 650;

export interface StoredChapter {
  /** Chapter id in the library */
  id: number;
  title: string;
  /** Page in the printed book, as the library gives it ("۷", "12"), or empty */
  page: string;
  /** Address of the chapter in the library, credited on our page */
  url: string;
  html: string;
  notes: string;
  updated: string;
}

export interface StoredText {
  /** Book id in the library */
  id: number;
  lang: Locale;
  url: string;
  /** The library's `updated_at` for the book when it was last read */
  updated: string;
  /** The library's cover version (the `v` of its cover links) */
  coverVersion?: string;
  chapters: StoredChapter[];
}

interface LibBook {
  id: number;
  lang: Locale;
  url: string;
  updated_at: string;
  cover: { lg?: string } | Record<string, never>;
  chapters?: { id: number; order: number; title: string; page: string; url: string; api_url: string }[];
}

let last = 0;
async function api<T>(path: string): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const wait = last + GAP - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    const res = await fetch(path.startsWith('http') ? path : `${API}${path}`, { headers: { accept: 'application/json' } });
    if (res.ok) return (await res.json()) as T;
    if (attempt >= 4 || (res.status !== 429 && res.status < 500)) throw new Error(`${res.status} ${path}`);
    await sleep(res.status === 429 ? (Number(res.headers.get('retry-after')) || 30) * 1000 : 3000 * (attempt + 1));
  }
}

const norm = (u: string) => {
  try {
    return decodeURI(new URL(u).pathname).replace(/\/+$/, '');
  } catch {
    return u;
  }
};

/** Our editions that live in the library: key, language, library page and cover file. */
function editions() {
  return BOOKS.flatMap((b) => {
    const own = b.links.find((l) => l.url.startsWith(`${HOST}/`))?.url;
    const list = own ? [{ key: b.id, lang: b.lang, url: own, cover: b.cover }] : [];
    for (const [lang, t] of Object.entries(b.translations ?? {})) {
      if (t?.source?.startsWith(`${HOST}/`)) list.push({ key: `${b.id}.${lang}`, lang: lang as Locale, url: t.source, cover: t.cover ?? undefined });
    }
    return list;
  });
}

async function catalogue(): Promise<Map<string, LibBook>> {
  const all: LibBook[] = [];
  for (let page = 1; ; page++) {
    const r = await api<{ pages: number; results: LibBook[] }>(`/books?all=1&page_size=100&page=${page}`);
    all.push(...r.results);
    if (page >= r.pages) break;
  }
  return new Map(all.map((b) => [norm(b.url), b]));
}

// ---------- Cleaning the chapter HTML ----------

/** Word's footnote anchors: _ftn3 is the note, _ftnref3 the mark in the text. */
const NOTE = /^#?_ftn(\d+)$/;
const MARK = /^#?_ftnref(\d+)$/;

export function clean(html: string): string {
  let out = sanitizeHtml(html, {
    allowedTags: ['p', 'h2', 'h3', 'h4', 'blockquote', 'strong', 'b', 'em', 'i', 'u', 'sup', 'sub', 'ul', 'ol', 'li', 'br', 'a', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'hr'],
    allowedAttributes: { a: ['href', 'id', 'rel', 'target'], td: ['colspan', 'rowspan'], th: ['colspan', 'rowspan'] },
    allowedSchemes: ['http', 'https', 'mailto'],
    transformTags: {
      h1: 'h2',
      h5: 'h4',
      h6: 'h4',
      b: 'strong',
      a: (tag, attribs) => {
        const href = attribs.href ?? '';
        const id = attribs.id ?? '';
        const note = href.match(NOTE)?.[1] ?? id.match(MARK)?.[1];
        const back = href.match(MARK)?.[1] ?? id.match(NOTE)?.[1];
        if (note && !back) return { tagName: 'a', attribs: { href: `#fn${note}`, id: `fnref${note}` } };
        if (back) return { tagName: 'a', attribs: { href: `#fnref${back}`, id: `fn${back}` } };
        if (/^https?:/.test(href)) return { tagName: 'a', attribs: { href, rel: 'noopener', target: '_blank' } };
        if (href.startsWith('/')) return { tagName: 'a', attribs: { href: `${HOST}${href}`, rel: 'noopener', target: '_blank' } };
        return { tagName: 'span', attribs: {} };
      },
    },
    // Spans carry only Word's styling: keep their text, drop the tag.
    exclusiveFilter: (frame) => ['p', 'li', 'h2', 'h3', 'h4', 'blockquote', 'strong', 'em'].includes(frame.tag) && !frame.text.replace(/[\s\u00a0\u200c]/g, ''),
  });
  out = out
    .replace(/<\/?span>/g, '')
    // A mark in the text is a superscript number, whatever Word wrapped it in.
    .replace(/<a href="#fn(\d+)" id="fnref\1">\s*\[?\s*(\d+)\s*\]?\s*<\/a>/g, '<sup class="fn"><a href="#fn$1" id="fnref$1">$2</a></sup>')
    // A note starts with its number, a link back to the mark: "[1] . text" becomes "1 text".
    .replace(/<a href="#fnref(\d+)" id="fn\1">\s*\[?\s*(\d+)\s*\]?\s*<\/a>\s*\.?\s*/g, '<a class="fn-back" href="#fnref$1" id="fn$1">$2</a> ')
    .replace(/<sup>\s*(<sup class="fn">.*?<\/sup>)\s*<\/sup>/g, '$1')
    .replace(/<p>(?:\s|&nbsp;|\u00a0)*<\/p>/g, '')
    .replace(/^\s*<hr \/>\s*/, '')
    .trim();
  return out;
}

const visible = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&nbsp;|[\s\u00a0\u200c]/g, '');

// ---------- Covers ----------

const coverVersion = (u?: string) => (u ? (new URL(u).searchParams.get('v') ?? u) : undefined);

async function syncCover(remote: string, file: string): Promise<boolean> {
  const res = await fetch(remote);
  if (!res.ok) throw new Error(`cover ${res.status}`);
  const abs = join(ROOT, 'public', file);
  await ensureDir(abs);
  await sharp(Buffer.from(await res.arrayBuffer()))
    .resize({ width: 800, withoutEnlargement: true })
    .webp({ quality: 82 })
    .toFile(abs);
  return true;
}

// ---------- Run ----------

async function readStored(key: string): Promise<StoredText | undefined> {
  try {
    return JSON.parse(await readFile(join(TEXT_DIR, `${key}.json`), 'utf8'));
  } catch {
    return undefined;
  }
}

export async function run({ full = false }: { full?: boolean } = {}) {
  const lib = await catalogue();
  const failures: string[] = [];
  let covers = 0;
  let texts = 0;

  for (const ed of editions()) {
    const book = lib.get(norm(ed.url));
    if (!book) {
      failures.push(`${ed.key}: not in the library (${ed.url})`);
      continue;
    }
    const stored = await readStored(ed.key);
    const next: StoredText = stored ? { ...stored } : { id: book.id, lang: ed.lang, url: book.url, updated: '', chapters: [] };

    try {
      const v = coverVersion(book.cover.lg);
      if (book.cover.lg && ed.cover?.startsWith('/media/') && (full || v !== stored?.coverVersion)) {
        await syncCover(book.cover.lg, ed.cover);
        next.coverVersion = v;
        covers++;
        console.log(`  cover  ${ed.key}`);
      }
    } catch (err) {
      failures.push(`${ed.key} cover: ${(err as Error).message}`);
    }

    try {
      if (full || book.updated_at !== stored?.updated || !stored.chapters.length) {
        const detail = await api<LibBook>(`/books/${book.id}`);
        const chapters: StoredChapter[] = [];
        for (const c of [...(detail.chapters ?? [])].sort((a, b) => a.order - b.order)) {
          const ch = await api<{ id: number; title: string; page: string; url: string; content_html: string; footnotes_html: string; updated_at: string }>(c.api_url);
          const html = clean(ch.content_html);
          // A chapter that is only pictures or a file (the "multimedia guide") has no text to read here.
          if (visible(html).length < 40) continue;
          chapters.push({ id: ch.id, title: ch.title.trim(), page: String(ch.page ?? '').trim(), url: ch.url, html, notes: clean(ch.footnotes_html ?? ''), updated: ch.updated_at });
        }
        // Never trade stored text for an empty answer.
        if (chapters.length) {
          Object.assign(next, { id: book.id, lang: ed.lang, url: book.url, updated: book.updated_at, chapters });
          texts++;
          console.log(`  text   ${ed.key}: ${chapters.length} chapters`);
        }
      }
    } catch (err) {
      failures.push(`${ed.key} text: ${(err as Error).message}`);
    }

    if (JSON.stringify(next) !== JSON.stringify(stored)) {
      const file = join(TEXT_DIR, `${ed.key}.json`);
      await ensureDir(file);
      await writeFile(file, `${JSON.stringify(next, null, 1)}\n`);
    }
  }

  console.log(`library: ${covers} cover(s), ${texts} book text(s) updated`);
  if (failures.length) throw new Error(failures.join('; '));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  run({ full: process.argv.includes('--full') }).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
