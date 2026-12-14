// The full text of the books, chapter by chapter, as the library serves it
// (scripts/fetch/library.ts stores it in src/data/book-text/<edition>.json).
//
// Each chapter of each edition gets a page of its own, in the edition's
// language only: /fa/books/<id>/<n>/ for the Persian original,
// /ar/books/<id>/<n>/ for its Arabic translation. That is the text search
// engines index and the site search finds.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locale } from '../i18n/locales';

interface Stored {
  id: number;
  lang: Locale;
  url: string;
  updated: string;
  chapters: { id: number; title: string; page: string; url: string; html: string; notes: string; updated: string }[];
}

export interface BookChapter {
  /** 1-based position in the edition, and the last part of its address */
  n: number;
  title: string;
  /** Page in the printed book, as printed ("۷", "12"), or empty */
  page: string;
  html: string;
  /** The chapter's own subheadings, in order */
  sections: Section[];
  notes: string;
  /** Plain text of the chapter, without notes */
  text: string;
  words: number;
  minutes: number;
  /** Opening of the chapter, for descriptions and search results */
  excerpt: string;
  /** The chapter in the library, credited on the page */
  source: string;
  /** Its id in the library */
  sourceId: number;
  updated: string;
}

export interface EditionText {
  /** Edition key: the book id, or <id>.<lang> for a translation */
  key: string;
  lang: Locale;
  /** The book in the library */
  source: string;
  chapters: BookChapter[];
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' };
export const plain = (html: string) =>
  html
    .replace(/<sup class="fn">.*?<\/sup>/g, '')
    .replace(/<\/(p|h\d|li|blockquote|tr)>|<br\s*\/?>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#?\w+);/g, (m, e: string) => {
      if (ENTITIES[e]) return ENTITIES[e];
      const code = e.startsWith('#x') ? parseInt(e.slice(2), 16) : e.startsWith('#') ? Number(e.slice(1)) : NaN;
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    })
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/\n\s*/g, '\n')
    .trim();

/** About 160 characters, cut between words. */
export function excerpt(text: string, max = 160): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  const cut = flat.lastIndexOf(' ', max);
  return `${flat.slice(0, cut > max * 0.6 ? cut : max).replace(/[\s،,؛;:.]+$/u, '')}…`;
}

export interface Section {
  id: string;
  title: string;
}

/**
 * The author's subheadings, made real headings. The books mark them as a
 * paragraph that is only bold text; as <h2 id> each part of a chapter can be
 * linked to, listed under "In this chapter", and read by search and answer
 * engines as a passage with its own title.
 */
function sectioned(html: string): { html: string; sections: Section[] } {
  const sections: Section[] = [];
  const used = new Set<string>();
  const slug = (t: string) => {
    const base =
      t
        .replace(/[^\p{L}\p{N}\s-]/gu, '')
        .trim()
        .replace(/\s+/g, '-')
        .slice(0, 60) || 's';
    let id = base;
    for (let i = 2; used.has(id); i++) id = `${base}-${i}`;
    used.add(id);
    return id;
  };
  const head = (inner: string) => {
    const title = plain(inner).replace(/\s+/g, ' ').trim();
    const id = slug(title);
    sections.push({ id, title });
    return `<h2 id="${id}">${inner.trim()}</h2>`;
  };
  const out = html
    .replace(/<h[234]>(.*?)<\/h[234]>/g, (_, inner) => head(inner))
    // Only short lines: a whole paragraph in bold is emphasis, not a heading.
    .replace(/<p>\s*<strong>((?:(?!<\/?(?:strong|p)\b).){2,140})<\/strong>\s*<\/p>/g, (m, inner: string) =>
      /[.!؟?:]\s*$/.test(plain(inner)) && plain(inner).length > 80 ? m : head(inner),
    );
  return { html: out, sections };
}

/** Footnote numbers in the script of the text: ۱ in Persian and Urdu, ١ in Arabic. */
function digits(html: string, lang: Locale): string {
  const zero = lang === 'fa' || lang === 'ur' ? 0x6f0 : lang === 'ar' ? 0x660 : 0;
  if (!zero) return html;
  const local = (d: string) => d.replace(/\d/g, (x) => String.fromCharCode(zero + Number(x)));
  return html.replace(/(<a (?:class="fn-back" )?href="#fn(?:ref)?\d+" id="fn(?:ref)?\d+">)(\d+)(<\/a>)/g, (_, a, d, b) => a + local(d) + b);
}

const DIR = join(process.cwd(), 'src/data/book-text');

function load(): Map<string, EditionText> {
  let files: string[] = [];
  try {
    files = readdirSync(DIR).filter((f) => f.endsWith('.json'));
  } catch {
    return new Map();
  }
  return new Map(
    files.map((f) => {
      const key = f.replace(/\.json$/, '');
      const s = JSON.parse(readFileSync(join(DIR, f), 'utf8')) as Stored;
      const chapters = s.chapters.map((c, i): BookChapter => {
        const { html, sections } = sectioned(digits(c.html, s.lang));
        const text = plain(html);
        const words = text.split(/\s+/).filter(Boolean).length;
        return {
          n: i + 1,
          title: c.title,
          page: c.page,
          html,
          sections,
          notes: digits(c.notes, s.lang),
          text,
          words,
          minutes: Math.max(1, Math.round(words / 200)),
          excerpt: excerpt(text),
          source: c.url,
          sourceId: c.id,
          updated: c.updated,
        };
      });
      return [key, { key, lang: s.lang, source: s.url, chapters }];
    }),
  );
}

const texts = load();

/** The text of one edition (`namaz-e-qurani`, `namaz-e-qurani.en`), if the library has it. */
export const textOf = (key: string): EditionText | undefined => (texts.get(key)?.chapters.length ? texts.get(key) : undefined);

/** Address of a chapter, without the locale (it lives under the edition's language). */
export const chapterPath = (bookId: string, n: number) => `books/${bookId}/${n}`;

/** Every edition that has text, with its book id. */
export const allTexts = () =>
  [...texts.values()].filter((t) => t.chapters.length).map((t) => ({ ...t, bookId: t.key.split('.')[0] }));
