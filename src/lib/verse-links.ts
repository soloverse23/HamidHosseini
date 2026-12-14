// Quran references in a passage of prose (a book quoted in an answer, an
// article), turned into links to the verse on this site.
//
// Two kinds of reference are found:
//   - the Persian forms of lib/quran-refs: آیهٔ ۲۵۶ سورهٔ بقره, (انعام: ۱۰۸) …
//   - the Arabic citation after a quoted verse: (الحج: ۳۷) · ﴿آل عمران: ٥٢﴾ ·
//     (المائدة: ۳) · (یوسف: ۹۷ و ۹۸), surah named the Arabic or Persian way.
//
// When the verse itself is quoted right before its citation (﴿…﴾ or a line of
// Arabic), the quote is checked against the verse it cites. A book can have a
// wrong number; then the link goes to the verse of that surah the quote is
// really from, and the text stays as the book printed it.

import arabicJson from '../data/quran/arabic.json';
import surahsJson from '../data/quran/surahs.json';
import { skel } from './arabic';
import { findRefs, verseHref, type VerseRef } from './quran-refs';
import { toAsciiDigits } from './text';

const ARABIC = arabicJson as Record<string, string[]>;
const SURAHS = surahsJson as { n: number; ar: string; fa: string; ayahs: number }[];

// Surah names, Arabic (without its article) and Persian, letters only.
const key = (name: string) => skel(name).replace(/^ال/, '').replace(/^ل(?=ل)/, '');
const BY_NAME = new Map<string, number>();
for (const s of SURAHS) {
  BY_NAME.set(key(s.ar), s.n);
  BY_NAME.set(key(s.fa), s.n);
}
for (const [alias, n] of [
  ['فاتحه', 1], ['حمد', 1], ['آل عمران', 3], ['آل‌عمران', 3], ['بنی اسرائیل', 17], ['اسراء', 17], ['انسان', 76], ['دهر', 76], ['ممتحنه', 60],
] as const)
  BY_NAME.set(key(alias), n);

// (الحج: ۳۷) · ﴿آل عمران: ٥٢﴾ · (یوسف: ۹۷ و ۹۸) · (محمد: 7)
const CITE = /([(﴿])\s*([\p{L}ً-ٰٟ‌ ]{2,24}?)\s*[:،]\s*([0-9۰-۹٠-٩]{1,3})(?:\s*(?:و|-|–|تا)\s*([0-9۰-۹٠-٩]{1,3}))?\s*([)﴾])/gu;

interface Found {
  start: number;
  end: number;
  ref: VerseRef;
}

const valid = (surah: number, ayah: number, to?: number): VerseRef | undefined => {
  const s = SURAHS[surah - 1];
  if (!s || ayah < 1 || ayah > s.ayahs) return undefined;
  return { surah, ayah, ...(to && to > ayah && to <= s.ayahs ? { to } : {}) };
};

/**
 * The verse a quote is from. `quote` is checked against the cited verse
 * first; if it is not there, against every verse of the same surah.
 */
function checked(ref: VerseRef, quote: string | undefined): VerseRef {
  if (!quote) return ref;
  // The longest stretch of the quote between ellipses.
  const piece = quote
    .split(/\.\.\.|…/)
    .map(skel)
    .sort((a, b) => b.length - a.length)[0];
  if (!piece || piece.length < 8) return ref;
  const verses = ARABIC[ref.surah] ?? [];
  const span = verses.slice(ref.ayah - 1, ref.to ?? ref.ayah).map(skel).join('');
  if (span.includes(piece) || piece.includes(span)) return ref;
  const at = verses.findIndex((v) => skel(v).includes(piece) || (piece.length > 20 && piece.includes(skel(v))));
  return at >= 0 ? { surah: ref.surah, ayah: at + 1 } : ref;
}

/** The Arabic quoted just before `at`: a ﴿…﴾ block, or the line before. */
function quoteBefore(text: string, at: number): string | undefined {
  const head = text.slice(Math.max(0, at - 1200), at);
  const block = head.match(/﴿([^﴿﴾]+)﴾\s*$/);
  if (block) return block[1];
  const line = head.split('\n').at(-1)?.trim() ?? '';
  // A line that is mostly Arabic letters with marks.
  return /[ً-ْ]/.test(line) ? line : undefined;
}

/** Every Quran reference in `text`, in order. */
export function verseRefs(text: string): Found[] {
  const out: Found[] = findRefs(text).map((m) => ({ start: m.start, end: m.end, ref: m.ref }));
  for (const m of text.matchAll(CITE)) {
    const start = m.index!;
    const end = start + m[0].length;
    if (out.some((o) => start < o.end && end > o.start)) continue;
    const surah = BY_NAME.get(key(m[2]));
    const ref = surah && valid(surah, Number(toAsciiDigits(m[3])), m[4] ? Number(toAsciiDigits(m[4])) : undefined);
    if (!ref) continue;
    // The citation itself: inside the brackets, so the brackets stay plain text.
    const inner = m[0].slice(1, -1).trim();
    const innerStart = start + m[0].indexOf(inner);
    out.push({ start: innerStart, end: innerStart + inner.length, ref: checked(ref, quoteBefore(text, start)) });
  }
  return out.sort((a, b) => a.start - b.start);
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ESC[c]);

/** `text` as HTML, each Quran reference a link to the verse on this site. */
export function linkVerses(text: string): string {
  let html = '';
  let at = 0;
  for (const m of verseRefs(text)) {
    html += esc(text.slice(at, m.start)) + `<a class="verse-ref" href="${verseHref(m.ref)}">${esc(text.slice(m.start, m.end))}</a>`;
    at = m.end;
  }
  return html + esc(text.slice(at));
}
