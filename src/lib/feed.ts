// The home page's combined feed: every source, newest first, grouped by
// day, with related items folded together so nothing appears twice.
//
//  - Telegram companions of a YouTube episode (the AI clip, the podcast)
//    are attached to that episode instead of listed separately.
//  - The same upload in several languages on one day is one card; each
//    reader sees their own language first.
//  - Consecutive short videos (TikTok, YouTube Shorts) on the same day
//    become one strip.
//  - Quran-translation posts carry the verse range they produced.
//  - Revisions of the translation and new or rewritten تبیین (noticed by the
//    hourly sync, src/data/quran/changes.json) appear on the day they were
//    made: one card for the day's revised verses, one per تبیین.
//  - Persian readers also get the Imam Ali Foundation playlists (Friday
//    sermons and the other series). Those talks are not on the language
//    channels, so nothing else would surface them here.
//
// Each language version shows only what is in its own language, so an
// English reader never lands on a Persian post or a Romanian caption. The
// Persian archive (notes, articles) stays one link away. A reader who wants
// everything can switch the timeline to every language (scope 'all').

import type { Locale } from '../i18n/locales';
import { seriesPages } from './collections';
import { instagram, notes, quranByPost, quranChanges, quranFa, tiktok, uploadKey, youtube } from './data';
import type { FeedItem } from './feed-types';

export type FeedKind = 'note' | 'video' | 'shorts' | 'photo' | 'quran';

/** A verse whose translation was revised: its text before, and now. */
export interface RevisedVerse {
  s: number;
  a: number;
  before: string;
  after: string;
}

/** A foundation-series talk, shown on the Persian timeline beside the channels. */
export interface SeriesMark {
  key: string;
  title: string;
  /** Series index, without the locale prefix */
  path: string;
  /** This episode's page */
  episodePath: string;
  /** Set for a numbered series; absent for gathered single talks */
  n?: number;
  occasion?: string;
}

export type FeedEntry =
  | { kind: 'note'; item: FeedItem; verses?: { surah: number; from: number; to: number } }
  | { kind: 'video'; item: FeedItem; versions: FeedItem[]; companions: FeedItem[]; series?: SeriesMark }
  | { kind: 'shorts'; items: FeedItem[] }
  | { kind: 'photo'; item: FeedItem }
  | { kind: 'quran'; change: 'translation'; date: string; verses: RevisedVerse[] }
  | { kind: 'quran'; change: 'tabyin'; date: string; essays: TabyinEssay[] };

/** A تبیین added or rewritten, with the verses it is attached to. */
export interface TabyinEssay {
  verses: { s: number; a: number }[];
  title?: string;
  isNew: boolean;
  date: string;
}

/** When an entry was published (or, for a Quran change, noticed). */
export const entryDate = (e: FeedEntry) => (e.kind === 'quran' ? e.date : e.kind === 'shorts' ? e.items[0].date : e.item.date);

export interface FeedDay {
  /** YYYY-MM-DD in Tehran time, where he publishes */
  key: string;
  date: string;
  entries: FeedEntry[];
}

const dayKey = (iso: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(iso),
  );

const isShort = (i: FeedItem) => i.source === 'tiktok' || i.kind === 'short';

/**
 * The language an item is written or spoken in. YouTube has one channel per
 * language. The Telegram channel and Instagram are Persian (the few posts
 * that look English are bare links); the TikTok account is Romanian.
 */
export function contentLang(i: FeedItem): string {
  if (i.source === 'youtube') return i.channel ?? i.lang ?? 'fa';
  if (i.source === 'tiktok') return i.lang ?? 'ro';
  return 'fa';
}

// Every item from every source, newest first.
const ALL: FeedItem[] = [...notes, ...youtube.items, ...tiktok.items, ...instagram.items].sort((a, b) =>
  b.date.localeCompare(a.date),
);

interface LocaleFeed {
  pool: FeedItem[];
  /** Telegram posts (AI clip, podcast) shown with an episode's video instead of on their own */
  companions: Map<number, FeedItem[]>;
  folded: Set<string>;
  /** The video of each episode that carries its companions: the newest one in this language */
  carrier: Map<number, string>;
  /** Foundation talks in this pool, keyed by YouTube id */
  seriesOf: Map<string, SeriesMark>;
}

/** Foundation talks, newest or not. A video that lives in two series is kept once. */
const FOUNDATION: { item: FeedItem; mark: SeriesMark }[] = (() => {
  const out: { item: FeedItem; mark: SeriesMark }[] = [];
  const seen = new Set<string>();
  for (const series of seriesPages()) {
    for (const ep of series.episodes) {
      if (seen.has(ep.id)) continue;
      seen.add(ep.id);
      out.push({
        item: {
          source: 'youtube',
          id: ep.id,
          url: ep.url,
          date: ep.date,
          kind: 'video',
          lang: 'fa',
          channel: 'fa',
          title: ep.title,
          text: ep.text ?? '',
          media: [{ kind: 'video', src: `https://i.ytimg.com/vi/${ep.id}/hqdefault.jpg`, width: 480, height: 360, duration: ep.duration }],
        },
        mark: {
          key: series.key,
          title: series.title,
          path: series.path,
          episodePath: ep.path,
          n: series.numbered ? ep.n : undefined,
          occasion: ep.occasion,
        },
      });
    }
  }
  return out;
})();

/** 'own': only the reader's language; 'all': every language */
export type FeedScope = 'own' | 'all';

const FEEDS = new Map<string, LocaleFeed>();
function feedFor(locale: Locale, scope: FeedScope = 'own'): LocaleFeed {
  const cached = FEEDS.get(`${locale}:${scope}`);
  if (cached) return cached;
  // The language channels already carry "Islam: why and how?". The foundation
  // series are Persian talks on another channel, so only Persian readers see them
  // (or anyone who asked for every language), and a video already in the channel
  // feed is not listed twice.
  const base = scope === 'all' ? ALL : ALL.filter((i) => contentLang(i) === locale);
  const own = new Set(base.map((i) => i.id));
  const extra = locale === 'fa' || scope === 'all' ? FOUNDATION.filter((row) => !own.has(row.item.id)) : [];
  const seriesOf = new Map(extra.map((row) => [row.item.id, row.mark]));
  const pool = [...base, ...extra.map((row) => row.item)].sort((a, b) => b.date.localeCompare(a.date));
  // The reader's own language carries an episode's companions when it has that episode.
  const carrier = new Map<number, string>();
  for (const v of pool)
    if (v.source === 'youtube' && v.episode && contentLang(v) === locale && !carrier.has(v.episode)) carrier.set(v.episode, v.id);
  for (const v of pool) if (v.source === 'youtube' && v.episode && !carrier.has(v.episode)) carrier.set(v.episode, v.id);
  const companions = new Map<number, FeedItem[]>();
  const folded = new Set<string>();
  for (const n of pool) {
    if (n.source === 'telegram' && n.series === 'islam-why-how' && n.episode && carrier.has(n.episode)) {
      (companions.get(n.episode) ?? companions.set(n.episode, []).get(n.episode)!).push(n);
      folded.add(n.id);
    }
  }
  const feed = { pool, companions, folded, carrier, seriesOf };
  FEEDS.set(`${locale}:${scope}`, feed);
  return feed;
}

function buildDays(feed: LocaleFeed, pool: FeedItem[], limit = Infinity): FeedDay[] {
  const { folded, companions: COMPANIONS, carrier, seriesOf } = feed;
  const entries: { day: string; date: string; entry: FeedEntry }[] = [];
  let used = 0;
  for (const item of pool) {
    if (used >= limit) break;
    if (item.source === 'telegram' && folded.has(item.id)) continue;
    const day = dayKey(item.date);
    const prev = entries.at(-1);

    if (isShort(item)) {
      if (prev && prev.day === day && prev.entry.kind === 'shorts') {
        prev.entry.items.push(item);
        continue; // a strip counts once
      }
      entries.push({ day, date: item.date, entry: { kind: 'shorts', items: [item] } });
    } else if (item.source === 'youtube') {
      const key = uploadKey.get(item.id);
      const twin = key
        ? entries.find((e) => e.day === day && e.entry.kind === 'video' && uploadKey.get(e.entry.item.id) === key)
        : undefined;
      if (twin?.entry.kind === 'video') {
        twin.entry.versions.push(item);
        continue; // one card per upload
      }
      const companions = item.episode && carrier.get(item.episode) === item.id ? (COMPANIONS.get(item.episode) ?? []) : [];
      entries.push({
        day,
        date: item.date,
        entry: { kind: 'video', item, versions: [item], companions, series: seriesOf.get(item.id) },
      });
    } else if (item.source === 'instagram') {
      entries.push({ day, date: item.date, entry: { kind: 'photo', item } });
    } else {
      entries.push({ day, date: item.date, entry: { kind: 'note', item, verses: quranByPost.get(item.id) } });
    }
    used++;
  }

  const days: FeedDay[] = [];
  for (const e of entries) {
    const last = days.at(-1);
    if (last && last.key === e.day) last.entries.push(e.entry);
    else days.push({ key: e.day, date: e.date, entries: [e.entry] });
  }
  return days;
}

/* ---------- Quran changes ---------- */

/**
 * Changes to the translation as timeline entries, by Tehran day: one card for
 * all verses revised that day (their text at the start of the day, and now),
 * one per تبیین. A verse whose current text is back to what it was is left out.
 */
const QURAN_DAYS: { day: string; entries: FeedEntry[] }[] = (() => {
  const byDay = new Map<string, typeof quranChanges>();
  for (const e of quranChanges) {
    const d = dayKey(e.date);
    (byDay.get(d) ?? byDay.set(d, []).get(d)!).push(e);
  }
  const now = (s: number, a: number) => quranFa.surahs[s]?.[a];
  const out: { day: string; entries: FeedEntry[] }[] = [];
  for (const [day, events] of byDay) {
    const entries: FeedEntry[] = [];
    // Events are newest first, so the oldest "before" of a verse wins.
    const revised = new Map<string, RevisedVerse>();
    let lastRevision = '';
    for (const e of events) {
      if (e.kind !== 'translation') continue;
      lastRevision ||= e.date;
      for (const v of e.verses) {
        const cur = now(v.s, v.a);
        if (cur) revised.set(`${v.s}:${v.a}`, { s: v.s, a: v.a, before: v.before ?? '', after: cur.text });
      }
    }
    const verses = [...revised.values()]
      .filter((v) => v.before.replace(/[\u200c\s]+/g, ' ').trim() !== v.after.replace(/[\u200c\s]+/g, ' ').trim())
      .sort((x, y) => x.s - y.s || x.a - y.a);
    if (verses.length) entries.push({ kind: 'quran', change: 'translation', date: lastRevision, verses });
    // All of a day's تبیین share one card, newest first.
    const essays = new Map<string, TabyinEssay>();
    for (const e of events) {
      if (e.kind !== 'tabyin') continue;
      const live = e.verses.filter((v) => now(v.s, v.a)?.tabyin?.length);
      if (!live.length) continue;
      const k = e.title ?? `${live[0].s}:${live[0].a}`;
      const seen = essays.get(k);
      if (seen) seen.isNew &&= !!e.isNew;
      else essays.set(k, { verses: live, title: e.title, isNew: !!e.isNew, date: e.date });
    }
    if (essays.size) entries.push({ kind: 'quran', change: 'tabyin', date: [...essays.values()][0].date, essays: [...essays.values()] });
    if (entries.length) out.push({ day, entries });
  }
  return out;
})();

/** Fold Quran changes into a window's days, keeping every day newest first. */
function withQuran(days: FeedDay[], from: string, to: string): FeedDay[] {
  const out = days.map((d) => ({ ...d, entries: [...d.entries] }));
  for (const q of QURAN_DAYS) {
    if (q.day > from || q.day < to) continue;
    let day = out.find((d) => d.key === q.day);
    if (!day) {
      day = { key: q.day, date: entryDate(q.entries[0]), entries: [] };
      out.push(day);
    }
    day.entries.push(...q.entries);
    day.entries.sort((x, y) => entryDate(y).localeCompare(entryDate(x)));
  }
  return out.sort((x, y) => y.key.localeCompare(x.key));
}

/* ---------- Timeline in 10-day pages ---------- */

export const TIMELINE_SPAN = 10;
/** How far back "load more" goes before pointing to search. */
const TIMELINE_MAX_DAYS = 50;

export interface TimelineChunk {
  index: number;
  /** Path segment of this window's fragment: "3" for the reader's language, "all-3" for every language */
  slug: string;
  /** Newest and oldest calendar day covered (YYYY-MM-DD) */
  from: string;
  to: string;
  days: FeedDay[];
}

const DAY_MS = 86_400_000;

const TIMELINES = new Map<string, TimelineChunk[]>();

/**
 * The timeline split into windows of ten calendar days, counted back from
 * the newest post. Windows with no posts are skipped, so every "load more"
 * adds something. Index 0 is rendered on the home page; later windows are
 * pre-built fragments fetched on demand.
 */
export function timeline(locale: Locale, scope: FeedScope = 'own'): TimelineChunk[] {
  const cached = TIMELINES.get(`${locale}:${scope}`);
  if (cached) return cached;
  const feed = feedFor(locale, scope);
  const ALL = feed.pool;
  // The translation is Persian: its changes are on the Persian timeline and on "every language".
  const quran = locale === 'fa' || scope === 'all';
  const newestDay = [ALL[0] ? dayKey(ALL[0].date) : '', quran ? (QURAN_DAYS[0]?.day ?? '') : ''].sort().at(-1);
  const newest = newestDay ? Date.parse(newestDay) : Date.now();
  const chunks: TimelineChunk[] = [];
  for (let k = 0; k * TIMELINE_SPAN < TIMELINE_MAX_DAYS; k++) {
    const fromMs = newest - k * TIMELINE_SPAN * DAY_MS;
    const toMs = fromMs - (TIMELINE_SPAN - 1) * DAY_MS;
    const from = new Date(fromMs).toISOString().slice(0, 10);
    const to = new Date(toMs).toISOString().slice(0, 10);
    const pool = ALL.filter((i) => {
      const d = dayKey(i.date);
      return d <= from && d >= to;
    });
    const days = quran ? withQuran(buildDays(feed, pool), from, to) : buildDays(feed, pool);
    const index = chunks.length;
    if (days.length) chunks.push({ index, slug: scope === 'all' ? `all-${index}` : String(index), from, to, days });
  }
  TIMELINES.set(`${locale}:${scope}`, chunks);
  return chunks;
}

/**
 * The channel's newest post, whatever it is: a note, a video, or a forward he
 * chose to share (only the AI clip and podcast companions are skipped). Posts
 * are Persian, so other languages get the newest long-form item in their own
 * language (a video with its description), and the Persian post only when
 * there is none.
 */
export function featuredNote(locale: Locale): FeedItem | undefined {
  const note =
    notes.find((n) => n.pinned) ??
    notes.find(
      (n) => n.text.trim() && !(n.tags ?? []).some((t) => t === '#پادکست' || t === '#کلیپ_آموزشی'),
    );
  if (locale === 'fa') return note;
  const pool = feedFor(locale).pool.filter((i) => !isShort(i) && i.text.trim());
  return pool.find((i) => i.text.length > 400) ?? pool[0] ?? note;
}

/** Group Telegram posts by day for the Notes listing, same shape as the home feed. */
export function notesByDay(items: FeedItem[]): FeedDay[] {
  const days: FeedDay[] = [];
  for (const item of items) {
    const key = dayKey(item.date);
    const entry: FeedEntry = { kind: 'note', item, verses: quranByPost.get(item.id) };
    const last = days.at(-1);
    if (last && last.key === key) last.entries.push(entry);
    else days.push({ key, date: item.date, entries: [entry] });
  }
  return days;
}
