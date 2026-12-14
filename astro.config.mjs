import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import pdfjs from './scripts/pdfjs/integration.ts';
import search from './scripts/search/integration.ts';
import { closeSync, openSync, readdirSync, readFileSync, readSync, renameSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PRODUCTION_URL } from './src/lib/site.ts';
import { isThin } from './src/lib/text.ts';

const telegramItems = JSON.parse(readFileSync(new URL('./src/data/feeds/telegram.json', import.meta.url), 'utf8')).items;
const postDates = new Map(telegramItems.map((i) => [i.id, i.date]));
// Posts with nothing to read are noindex on their page; keep them out of the sitemap too.
const thinPosts = new Set(telegramItems.filter(isThin).map((i) => i.id));

// Episode pages are indexed only in languages that have that episode.
const episodeLangs = new Set(
  JSON.parse(readFileSync(new URL('./src/data/feeds/youtube.json', import.meta.url), 'utf8'))
    .items.filter((i) => i.episode && i.channel && i.kind === 'video')
    .map((i) => `${i.channel}/${i.episode}`),
);

// Quran verse pages: the date of the post that proposed the verse.
const verseDates = new Map(
  Object.entries(JSON.parse(readFileSync(new URL('./src/data/quran/fa.json', import.meta.url), 'utf8')).surahs).flatMap(
    ([s, ayahs]) => Object.entries(ayahs).map(([a, v]) => [`${s}/${a}`, v.date]),
  ),
);

// kalaam.ir articles: last edit on the blog (stored as Tehran local time).
// Questions and answers (src/data/content/qa): the date each was written.
const QA_DIR = new URL('./src/data/content/qa/', import.meta.url);
const qaDates = new Map(
  readdirSync(QA_DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(new URL(f, QA_DIR), 'utf8')))
    .filter((q) => q.date && !q.draft)
    .map((q) => [`${q.lang}/${q.slug}`, q.date]),
);
const articleDates = new Map(
  JSON.parse(readFileSync(new URL('./src/data/kalaam.json', import.meta.url), 'utf8')).items.map((i) => [
    String(i.id),
    `${i.modified}+03:30`,
  ]),
);

// The sitemap lists only pages that say they are canonical and indexable, read
// from the built page itself: copies of a text published elsewhere on the site
// (lib/duplicates) and articles that are only a picture drop out on their own.
// Reading the page keeps the feed data out of the config, which is loaded
// alongside the build and must stay small.
const DIST = new URL('./dist/', import.meta.url);
const head = Buffer.alloc(16384);
/** The start of a built page (its <head>), or undefined when there is none. */
const builtHead = (pathname) => {
  let fd;
  try {
    fd = openSync(fileURLToPath(new URL(`.${pathname}index.html`, DIST)), 'r');
  } catch {
    return undefined;
  }
  const html = head.toString('utf8', 0, readSync(fd, head, 0, head.length, 0));
  closeSync(fd);
  return html;
};
const notCanonical = (page) => {
  const { pathname } = new URL(page);
  const html = builtHead(pathname);
  if (html === undefined) return false;
  const canonical = html.match(/<link rel="canonical" href="([^"]*)"/)?.[1];
  return /<meta name="robots" content="[^"]*noindex/.test(html) || (!!canonical && new URL(canonical).pathname !== pathname);
};

const SITE = process.env.SITE_URL ?? PRODUCTION_URL;

// One sitemap file per section, so Search Console reports each on its own and a
// problem in one does not hold back the rest. Anything unmatched lands in "pages".
const section = (pattern) => (item) => (pattern.test(new URL(item.url).pathname) ? item : undefined);
const SITEMAP_SECTIONS = {
  quran: section(/^\/\w\w\/quran\//),
  notes: section(/^\/\w\w\/notes\//),
  articles: section(/^\/\w\w\/articles\//),
  videos: section(/^\/\w\w\/(videos|series|shorts)\//),
  books: section(/^\/\w\w\/books\//),
  qa: section(/^\/\w\w\/qa\//),
};

// The index is served at the conventional /sitemap.xml (the plugin can only name
// it <base>-index.xml). Must come after sitemap() in the integrations list.
const sitemapIndexName = () => ({
  name: 'sitemap-index-name',
  hooks: {
    'astro:build:done': ({ dir }) => renameSync(new URL('sitemap-index.xml', dir), new URL('sitemap.xml', dir)),
  },
});

export default defineConfig({
  site: SITE,
  trailingSlash: 'always',
  devToolbar: { enabled: false },
  build: { format: 'directory' },
  i18n: {
    locales: ['en', 'ro', 'ar', 'fa', 'ur'],
    defaultLocale: 'en',
    routing: { prefixDefaultLocale: true, redirectToDefaultLocale: false },
  },
  integrations: [
    search(),
    pdfjs(),
    sitemap({
      chunks: SITEMAP_SECTIONS,
      // Only hreflang links are used; leave the news, image and video schemas out.
      namespaces: { news: false, image: false, video: false },
      // Telegram posts are Persian and mirrored in five UIs; keep the sitemap to
      // the Persian copy (posts, the list and its topics) and skip pagination.
      filter: (page) =>
        new URL(page).pathname !== '/' &&
        // Only the site's own 404 page: content can have id 404 too (/fa/notes/404/).
        new URL(page).pathname !== '/404/' &&
        !/\/(en|ro|ar|ur)\/notes\//.test(page) &&
        // The Quran is indexed only in Persian; the other locales' copies are noindex.
        !/\/(en|ro|ar|ur)\/quran\//.test(page) &&
        !notCanonical(page) &&
        !thinPosts.has(page.match(/\/fa\/notes\/(\d+)\/$/)?.[1]) &&
        !/\/notes\/(.+\/)?page\//.test(page) &&
        !/\/search\/$/.test(page) &&
        !(/\/videos\/\d+\/$/.test(page) && !episodeLangs.has(page.match(/\/(\w\w)\/videos\/(\d+)\/$/).slice(1).join('/'))) &&
        !/\/timeline\//.test(page),
      serialize(item) {
        // Persian-only content has no translated twins; drop the hreflang links.
        if (/\/fa\/notes\//.test(item.url)) delete item.links;
        if (/\/fa\/quran\//.test(item.url)) delete item.links;
        const post = item.url.match(/\/fa\/notes\/(\d+)\/$/);
        if (post) item.lastmod = postDates.get(post[1]);
        const verse = item.url.match(/\/fa\/quran\/(\d+\/\d+)\/$/);
        if (verse) {
          delete item.links;
          item.lastmod = verseDates.get(verse[1]);
        }
        const article = item.url.match(/\/fa\/articles\/(\d+)\/$/);
        if (article) {
          delete item.links;
          item.lastmod = articleDates.get(article[1]);
        }
        // A question lives in its own language only; its date is when it was answered.
        const qa = item.url.match(/\/(\w\w)\/qa\/([^/]+)\/$/);
        if (qa) {
          delete item.links;
          item.lastmod = qaDates.get(`${qa[1]}/${qa[2]}`);
        }
        // Episodes that exist in only one language: keep self, drop empty twins.
        const ep = item.url.match(/\/(\w\w)\/videos\/(\d+)\/$/);
        if (ep && item.links) {
          item.links = item.links.filter((l) => episodeLangs.has(`${l.lang}/${ep[2]}`) || l.lang === ep[1]);
          if (item.links.length <= 1) delete item.links;
        }
        return item;
      },
      i18n: { defaultLocale: 'en', locales: { en: 'en', ro: 'ro', ar: 'ar', fa: 'fa', ur: 'ur' } },
    }),
    sitemapIndexName(),
  ],
  vite: {
    build: { assetsInlineLimit: 0 },
  },
});
