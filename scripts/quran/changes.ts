/**
 * What changed in the Quran translation between two syncs, for the home
 * timeline: verses whose translation was revised, and تبیین essays that were
 * added or rewritten. Each sync that changes something appends events to
 * src/data/quran/changes.json with the time it noticed them; the timeline
 * (src/lib/feed.ts) groups them by day like every other post.
 *
 * Newly translated verses are left out: they arrive with their Telegram post,
 * which the timeline already shows with its verse range.
 */
import type { TabyinBlock, TranslatedAyah } from './from-telegram';

type Surahs = Record<string, Record<string, TranslatedAyah>>;

export interface QuranChangeVerse {
  s: number;
  a: number;
  /** The translation before the revision (translation events only) */
  before?: string;
}
export interface QuranChange {
  /** ISO time the sync noticed the change */
  date: string;
  kind: 'translation' | 'tabyin';
  verses: QuranChangeVerse[];
  /** تبیین: its title, and whether it is new (rather than rewritten) */
  title?: string;
  isNew?: boolean;
}
export interface QuranChangeLog {
  events: QuranChange[];
}

/** Half-spaces and spacing are typography, not a revision a reader would notice. */
const same = (a: string, b: string) => a.replace(/[‌\s]+/g, ' ').trim() === b.replace(/[‌\s]+/g, ' ').trim();
const key = (t?: TabyinBlock[]) => JSON.stringify(t ?? []);

export function diffTranslation(prev: Surahs | undefined, next: Surahs, date: string): QuranChange[] {
  if (!prev) return [];
  const revised: QuranChangeVerse[] = [];
  const essays = new Map<string, QuranChange>();
  for (const [s, ayahs] of Object.entries(next)) {
    for (const [a, v] of Object.entries(ayahs)) {
      const old = prev[s]?.[a];
      if (!old) continue;
      if (!same(old.text, v.text)) revised.push({ s: Number(s), a: Number(a), before: old.text });
      if (v.tabyin?.length && key(old.tabyin) !== key(v.tabyin)) {
        // One essay shared by several verses is one event.
        const k = key(v.tabyin);
        const title = 'h' in v.tabyin[0] ? v.tabyin[0].h : undefined;
        const e = essays.get(k) ?? { date, kind: 'tabyin' as const, verses: [], title, isNew: true };
        e.verses.push({ s: Number(s), a: Number(a) });
        if (old.tabyin?.length) e.isNew = false;
        essays.set(k, e);
      }
    }
  }
  const order = (x: QuranChangeVerse, y: QuranChangeVerse) => x.s - y.s || x.a - y.a;
  const out: QuranChange[] = [...essays.values()].map((e) => ({ ...e, verses: e.verses.sort(order) }));
  if (revised.length) out.push({ date, kind: 'translation', verses: revised.sort(order) });
  return out;
}

/** Newest first; a cap keeps the file small (the timeline reaches back 50 days). */
export function appendChanges(log: QuranChangeLog | undefined, events: QuranChange[], cap = 2000): QuranChangeLog {
  const all = [...events, ...(log?.events ?? [])].sort((x, y) => y.date.localeCompare(x.date));
  return { events: all.slice(0, cap) };
}
