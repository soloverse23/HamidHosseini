import type { APIContext } from 'astro';
import { allTexts, chapterPath } from '../lib/book-text';
import { href } from '../lib/paths';

// The library (biblioteca.imamali.ro) serves the same chapters as this site.
// This site is meant to be their home in search results, so the library is
// asked to point each of its chapter pages here with
//   <link rel="canonical" href="{canonical}">
// This file tells it where, by the library's own chapter id and address. It
// is rebuilt with the site, so chapters added later are covered too.
export function GET({ site }: APIContext) {
  const chapters = allTexts().flatMap((ed) =>
    ed.chapters.map((c) => ({
      library_chapter_id: c.sourceId,
      library_url: c.source,
      lang: ed.lang,
      canonical: new URL(href(ed.lang, chapterPath(ed.bookId, c.n)), site).toString(),
    })),
  );
  const body = {
    about: 'Canonical addresses for the chapters of Seyyed Hamid Hosseini’s books that the Imam Ali library also serves.',
    count: chapters.length,
    chapters,
  };
  return new Response(JSON.stringify(body, null, 1), {
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}
