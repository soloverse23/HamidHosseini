// Hand-written content edited in the CMS (/admin/): questions and answers,
// and reading paths for newcomers. One JSON file per entry.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locale } from '../i18n/locales';
import { chapterPath, textOf, type BookChapter } from './book-text';

function load<T>(folder: string): T[] {
  const dir = join(process.cwd(), 'src/data/content', folder);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as T);
}

export interface Source {
  kind: 'verse' | 'note' | 'video' | 'article' | 'link' | 'book';
  /**
   * "9:8", a post number, an episode number, an article id, a URL, or for a
   * book "<book id>/<chapter>" (optionally "#<section id>"), read in the
   * question's language: "namaz-e-qurani/3", "keshti-nejat/10#…".
   */
  ref: string;
  label?: string;
}

export interface Question {
  slug: string;
  lang: Locale;
  question: string;
  /** Answer in two or three sentences, shown first and used in search results */
  short: string;
  /** The full answer; paragraphs separated by an empty line */
  answer?: string;
  topics?: string[];
  sources?: Source[];
  date?: string;
  /** Other ways people search for the same question (keyword research) */
  keywords?: string[];
  draft?: boolean;
}

export interface ReadingPath {
  id: string;
  lang: Locale;
  title: string;
  intro?: string;
  steps: { label: string; url: string; note?: string }[];
  order?: number;
  draft?: boolean;
}

export const QUESTIONS = load<Question>('qa').filter((q) => !q.draft && q.slug && q.question && q.short);

/* ---------- Questions answered from a book ---------- */

export interface BookRef {
  bookId: string;
  /** Edition key: the book id, or <id>.<lang> for a translation */
  key: string;
  chapter: BookChapter;
  section?: string;
}

/** The book chapter a `book` source points to, in the question's language. */
export function bookRef(s: Source, lang: Locale): BookRef | undefined {
  const m = s.ref.match(/^([a-z0-9-]+)\/(\d+)(?:#(.+))?$/);
  if (!m) return undefined;
  const [, bookId, n, section] = m;
  const ed = textOf(bookId) && textOf(bookId)!.lang === lang ? textOf(bookId) : textOf(`${bookId}.${lang}`);
  const chapter = ed?.chapters[Number(n) - 1];
  return ed && chapter ? { bookId, key: ed.key, chapter, section } : undefined;
}

// An answer drawn from a book is the book's own words: every passage of the
// short and the full answer (passages joined by " … ") must stand in the
// chapters it cites, letter for letter. The build stops on any that does not,
// so an answer can never say what the book does not.
const flat = (x: string) => x.replace(/[\s\u00a0]+/g, ' ').trim();
for (const q of QUESTIONS) {
  const books = (q.sources ?? []).filter((x) => x.kind === 'book');
  if (!books.length) continue;
  const refs = books.map((x) => bookRef(x, q.lang));
  const bad = books.find((_, i) => !refs[i]);
  if (bad) throw new Error(`qa/${q.slug}: no ${q.lang} chapter for book source "${bad.ref}"`);
  const text = flat(refs.map((r) => r!.chapter.text).join(' '));
  const passages = [q.short, ...(q.answer ?? '').split(/\n\s*\n/)]
    .flatMap((p) => p.split(/\s*…\s*/))
    .map((p) => flat(p).replace(/^[«"]|[»"]$/g, ''))
    .filter((p) => p.length > 1);
  const missing = passages.filter((p) => !text.includes(p));
  if (missing.length) throw new Error(`qa/${q.slug}: not in the cited chapters, word for word:\n${missing.map((m) => `  - ${m.slice(0, 120)}`).join('\n')}`);
}

/** Questions answered from one book (in any language), for its pages. */
export const questionsFromBook = (bookId: string, lang: Locale, chapter?: number) =>
  QUESTIONS.filter(
    (q) =>
      q.lang === lang &&
      (q.sources ?? []).some((x) => {
        if (x.kind !== 'book') return false;
        const r = bookRef(x, lang);
        return r?.bookId === bookId && (chapter === undefined || r.chapter.n === chapter);
      }),
  );
export const PATHS = load<ReadingPath>('paths')
  .filter((p) => !p.draft && p.steps?.length)
  .sort((a, b) => (a.order ?? 99) - (b.order ?? 99));

export const questionsIn = (locale: Locale) => QUESTIONS.filter((q) => q.lang === locale);
export const pathsIn = (locale: Locale) => PATHS.filter((p) => p.lang === locale);

/** Site path (or URL) of a cited source; a book chapter is read in `lang`. */
export function sourceHref(s: Source, lang: Locale = 'fa'): string {
  if (s.kind === 'book') {
    const r = bookRef(s, lang);
    return r ? `/${lang}/${chapterPath(r.bookId, r.chapter.n)}/${r.section ? `#${encodeURIComponent(r.section)}` : ''}` : '';
  }
  if (s.kind === 'verse') {
    const [surah, ayah] = s.ref.split(':');
    return `/fa/quran/${surah}/${ayah}/`;
  }
  if (s.kind === 'note') return `/fa/notes/${s.ref}/`;
  if (s.kind === 'article') return `/fa/articles/${s.ref}/`;
  if (s.kind === 'video') return /^\d+$/.test(s.ref) ? `/fa/videos/${s.ref}/` : s.ref;
  return s.ref;
}
