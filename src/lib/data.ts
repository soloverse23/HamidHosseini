// Build-time access to everything the fetchers wrote. Pages import from here
// rather than reading JSON directly so derived views stay in one place.

import telegramFeed from '../data/feeds/telegram.json';
import youtubeFeed from '../data/feeds/youtube.json';
import tiktokFeed from '../data/feeds/tiktok.json';
import instagramFeed from '../data/feeds/instagram.json';
import instagramManual from '../data/instagram-manual.json';
import surahsJson from '../data/quran/surahs.json';
import arabicJson from '../data/quran/arabic.json';
import faTranslation from '../data/quran/fa.json';
import quranChangesJson from '../data/quran/changes.json';
import { LECTURES } from '../data/writings';
import type { Locale } from '../i18n/locales';
import type { FeedFile, FeedItem } from './feed-types';
import { withOverride } from './overrides';
import { cleanDisplay, cleanDisplayHtml, itemTitle } from './text';

/**
 * Items as the site shows them: decorative emoji removed from text and HTML,
 * then the hand-made corrections applied (hidden items dropped).
 */
const shown = (feed: unknown): FeedFile => {
  const f = feed as FeedFile;
  return {
    ...f,
    items: f.items.flatMap((i) => {
      const item = withOverride({
        ...i,
        text: cleanDisplay(i.text),
        ...(i.title ? { title: cleanDisplay(i.title) } : {}),
        ...(i.html ? { html: cleanDisplayHtml(i.html) } : {}),
      });
      return item ? [item] : [];
    }),
  };
};

export const telegram = shown(telegramFeed);
export const youtube = shown(youtubeFeed);
export const tiktok = shown(tiktokFeed);
export const instagram = shown(instagramFeed);
export const instagramManualPosts = (instagramManual as { posts: string[] }).posts;

export const CHANNEL_URLS = {
  telegram: 'https://t.me/hamidhossaini',
  telegramPersonal: 'https://t.me/hamidhosseiniii',
  youtubeFa: 'https://www.youtube.com/@kalam-hamidhossaini',
  youtubeRo: 'https://www.youtube.com/@Islamdece%C8%99icum',
  youtubeAr: 'https://www.youtube.com/@%D8%A7%D9%84%D8%A5%D8%B3%D9%84%D8%A7%D9%85%D9%84%D9%85%D8%A7%D8%B0%D8%A7%D9%88%D9%83%D9%8A%D9%81',
  youtubeUr: 'https://www.youtube.com/@%D8%A7%D8%B3%D9%84%D8%A7%D9%85%DA%A9%DB%8C%D9%88%DA%BA%D8%A7%D9%88%D8%B1%DA%A9%DB%8C%D8%B3%DB%92',
  youtubeEn: 'https://www.youtube.com/@IslamWhyandHow',
  tiktok: 'https://www.tiktok.com/@islam.de.ce.si.cum',
  instagram: 'https://www.instagram.com/kalam_hamidhosseini/',
} as const;

/* ---------- Telegram ---------- */

export const notes: FeedItem[] = telegram.items;
export const noteById = new Map(notes.map((n) => [n.id, n]));
/** How many posts share each generated title (multi-part posts repeat theirs). */
export const noteTitleCount = notes.reduce((m, n) => {
  const k = itemTitle(n, 90);
  if (k) m.set(k, (m.get(k) ?? 0) + 1);
  return m;
}, new Map<string, number>());

/* ---------- YouTube ---------- */

/** One YouTube channel per language, all publishing the same numbered series. */
export const YT_LANGS = ['fa', 'ro', 'ar', 'ur', 'en'] as const;
export type YtLang = (typeof YT_LANGS)[number];
export const isYtLang = (v?: string): v is YtLang => !!v && (YT_LANGS as readonly string[]).includes(v);

export type Episode = { n: number; date: string } & Partial<Record<YtLang, FeedItem>>;

const ytVideos = youtube.items.filter((i) => i.kind === 'video');

export const episodes: Episode[] = (() => {
  const map = new Map<number, Episode>();
  for (const v of ytVideos) {
    if (!v.episode) continue;
    const ep: Episode = map.get(v.episode) ?? { n: v.episode, date: v.date };
    if (isYtLang(v.channel)) ep[v.channel] ??= v;
    if (v.date < ep.date) ep.date = v.date;
    map.set(v.episode, ep);
  }
  return [...map.values()].sort((a, b) => b.n - a.n);
})();

/** Episodes that have a version in the reader's language — never fall back to another tongue. */
export const episodesIn = (locale: Locale) =>
  isYtLang(locale) ? episodes.filter((ep) => ep[locale]) : [];

export const otherTalks = ytVideos.filter((v) => !v.episode);

/** The reader's own language first, then the ones they most likely also read. */
const YT_ORDER: Record<Locale, YtLang[]> = {
  en: ['en', 'ro', 'fa', 'ar', 'ur'],
  ro: ['ro', 'en', 'fa', 'ar', 'ur'],
  ar: ['ar', 'fa', 'ur', 'en', 'ro'],
  fa: ['fa', 'ur', 'ar', 'en', 'ro'],
  ur: ['ur', 'fa', 'ar', 'en', 'ro'],
};
export const ytOrder = (locale: Locale) => YT_ORDER[locale];

/** Language versions of one upload, ordered for a reader of `locale`. */
export function forReader(versions: FeedItem[], locale: Locale): FeedItem[] {
  const rank = (v: FeedItem) => {
    const i = YT_ORDER[locale].indexOf(v.channel as YtLang);
    return i < 0 ? YT_ORDER[locale].length : i;
  };
  return [...versions].sort((a, b) => rank(a) - rank(b));
}

/**
 * Talks outside the numbered series carry no number to pair them by, but each
 * one goes up on every channel within minutes. Uploads from different
 * channels less than an hour apart are treated as the same talk.
 */
export const talks: FeedItem[][] = (() => {
  const groups: FeedItem[][] = [];
  for (const v of otherTalks) {
    const near = (g: FeedItem[]) =>
      Math.abs(Date.parse(g[0].date) - Date.parse(v.date)) < 3600_000 && !g.some((x) => x.channel === v.channel);
    const g = groups.find(near);
    if (g) g.push(v);
    else groups.push([v]);
  }
  return groups;
})();

/** Talk groups that include a version in the reader's language. */
export const talksIn = (locale: Locale) =>
  isYtLang(locale) ? talks.filter((g) => g.some((v) => v.channel === locale)) : [];

/** Same key = same upload in another language: the episode number, or the talk group. */
export const uploadKey = new Map<string, string>([
  ...ytVideos.filter((v) => v.episode).map((v) => [v.id, `ep:${v.episode}`] as const),
  ...talks.flatMap((g, i) => g.map((v) => [v.id, `talk:${i}`] as const)),
]);
export const shorts = youtube.items.filter((i) => i.kind === 'short');

/* ---------- Quran ---------- */

export interface SurahMeta {
  n: number;
  ar: string;
  fa: string;
  translit: string;
  en: string;
  ayahs: number;
  place: 'mecca' | 'medina';
}
/** A block of a verse's تبیین: a heading, or a paragraph (lines split by \n). */
export type TabyinBlock = { h: string } | { p: string };
/** Minutes to read a تبیین, at 200 words a minute (at least one). */
export const tabyinMinutes = (blocks: TabyinBlock[]) =>
  Math.max(1, Math.round(blocks.reduce((n, b) => n + ('h' in b ? b.h : b.p).split(/\s+/).length, 0) / 200));
export interface TranslatedAyah {
  text: string;
  notes?: string[];
  /** The تبیین: a longer essay on the verse; its first block is usually its title. */
  tabyin?: TabyinBlock[];
  /** Telegram post that proposed it; absent for verses only in the translation database */
  post?: number;
  date?: string;
}

export const surahs = surahsJson as SurahMeta[];
export const arabic = arabicJson as Record<string, string[]>;
export const quranFa = faTranslation as unknown as {
  title: string;
  updatedAt: string;
  surahs: Record<string, Record<string, TranslatedAyah>>;
};

/** Revisions of the translation and new or rewritten تبیین, newest first (scripts/quran/changes.ts). */
export interface QuranChange {
  date: string;
  kind: 'translation' | 'tabyin';
  verses: { s: number; a: number; before?: string }[];
  title?: string;
  isNew?: boolean;
}
export const quranChanges = (quranChangesJson as { events: QuranChange[] }).events;

export const translatedCount = (n: number) => Object.keys(quranFa.surahs[n] ?? {}).length;
export const totalTranslated = surahs.reduce((sum, s) => sum + translatedCount(s.n), 0);
export const surahsStarted = surahs.filter((s) => translatedCount(s.n) > 0).length;
/** Every verse with a تبیین, in Quran order, with its title (the first heading) when it has one. */
export const tabyins = surahs.flatMap((m) =>
  Object.entries(quranFa.surahs[m.n] ?? {})
    .filter(([, v]) => v.tabyin?.length)
    .map(([a, v]) => ({
      surah: m.n,
      ayah: Number(a),
      title: 'h' in v.tabyin![0] ? v.tabyin![0].h : undefined,
      minutes: tabyinMinutes(v.tabyin!),
    }))
    .sort((x, y) => x.ayah - y.ayah),
);
export const surahsDone = surahs.filter((s) => translatedCount(s.n) >= s.ayahs).length;

/** The surah and highest verse from the most recent translation post. */
export const quranNow = (() => {
  let best: { surah: number; ayah: number; date: string } | undefined;
  for (const [s, ayahs] of Object.entries(quranFa.surahs)) {
    for (const [a, v] of Object.entries(ayahs)) {
      if (!v.date) continue;
      if (!best || v.date > best.date || (v.date === best.date && Number(a) > best.ayah))
        best = { surah: Number(s), ayah: Number(a), date: v.date };
    }
  }
  return best;
})();

/* ---------- Lecture series (PDF sessions on Telegram) ---------- */

export const lectureSessions = Object.fromEntries(
  LECTURES.map((series) => {
    const sessions = notes
      .filter((n) => n.media.some((m) => m.kind === 'document' && m.title && series.match.test(m.title)))
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((n) => ({ item: n, title: n.media.find((m) => m.kind === 'document')!.title!.replace(/\.pdf$/i, '') }));
    return [series.id, sessions];
  }),
) as Record<string, { item: FeedItem; title: string }[]>;

/* ---------- Everything ---------- */

/**
 * Latest items across sources, newest first. Short clips (TikTok, Shorts)
 * have their own pages; their captions are mostly hashtags, so they are left
 * out of the mixed timeline.
 */
export function latest(limit: number): FeedItem[] {
  const pool = [
    ...notes.slice(0, limit),
    ...youtube.items.filter((i) => i.kind === 'video').slice(0, limit),
    ...instagram.items.slice(0, limit),
  ];
  return pool.sort((a, b) => b.date.localeCompare(a.date)).slice(0, limit);
}

export const lastUpdated = [telegram, youtube, tiktok, instagram]
  .map((f) => f.items[0]?.date ?? f.updatedAt)
  .sort()
  .at(-1)!;

/** Verse range produced by each Quran-translation post. */
export const quranByPost = (() => {
  const map = new Map<string, { surah: number; from: number; to: number }>();
  for (const [surah, ayahs] of Object.entries(quranFa.surahs)) {
    for (const [a, v] of Object.entries(ayahs)) {
      if (!v.post) continue;
      const key = String(v.post);
      const n = Number(a);
      const prev = map.get(key);
      if (!prev) map.set(key, { surah: Number(surah), from: n, to: n });
      else if (prev.surah === Number(surah)) {
        prev.from = Math.min(prev.from, n);
        prev.to = Math.max(prev.to, n);
      }
    }
  }
  return map;
})();
