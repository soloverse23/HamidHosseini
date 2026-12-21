// "Copy verse": puts a verse on the clipboard ready to paste into Word, Google
// Docs, a message or a note. The Arabic comes first, with its full address at
// its end, then the Persian translation on the line below:
//
//   بِسْمِ ٱللَّهِ ... (سورهٔ فاتحه، آیهٔ ۱)
//   به نام خدا ...
//
// Two forms are written. Rich text (HTML) for word processors: right-to-left,
// the Arabic in a Quran face and the translation in a Persian one. Plain text
// for everything else.
//
// In the rich text the address is a link to the verse's own page.
//
// A button opts in with data-copy-verse, data-ref (the address, without
// brackets) and data-url (the verse's page); the texts are read from the
// nearest [data-verse]: its [data-ar] and [data-tr].
import { track } from '../lib/analytics';

// KFGQPC Hafs v30 registers as "KFGQPC Hafs V3"; older KFGQPC fonts as "KFGQPC HAFS Uthmanic Script".
const AR_FONT = "'KFGQPC Hafs V3', 'KFGQPC HAFS Uthmanic Script', 'Amiri Quran', 'Traditional Arabic', 'Scheherazade New', serif";
const FA_FONT = "'B Nazanin', 'IRANSans', 'Vazirmatn', Tahoma, sans-serif";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

function forms(ar: string, tr: string, ref: string, url: string) {
  const text = `${ar} (${ref})\n${tr}`;
  const link = url ? `<a href="${esc(url)}">${esc(ref)}</a>` : esc(ref);
  const html =
    `<div dir="rtl">` +
    `<p dir="rtl" lang="ar" style="direction:rtl;text-align:right;margin:0 0 6pt;font-family:${AR_FONT};font-size:18pt;line-height:1.8">` +
    `${esc(ar)} <span lang="fa" style="font-family:${FA_FONT};font-size:12pt">(${link})</span></p>` +
    `<p dir="rtl" lang="fa" style="direction:rtl;text-align:right;margin:0;font-family:${FA_FONT};font-size:13pt;line-height:1.7">${esc(tr)}</p>` +
    `</div>`;
  return { text, html };
}

async function write(text: string, html: string) {
  if (navigator.clipboard && 'ClipboardItem' in window) {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/plain': new Blob([text], { type: 'text/plain' }),
          'text/html': new Blob([html], { type: 'text/html' }),
        }),
      ]);
      return true;
    } catch {}
  }
  // Older browsers: a copy event lets us set both forms too.
  let ok = false;
  const onCopy = (e: ClipboardEvent) => {
    e.clipboardData?.setData('text/plain', text);
    e.clipboardData?.setData('text/html', html);
    e.preventDefault();
    ok = true;
  };
  document.addEventListener('copy', onCopy, { once: true });
  try {
    document.execCommand('copy');
  } catch {}
  document.removeEventListener('copy', onCopy);
  if (ok) return true;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

const timers = new WeakMap<HTMLElement, number>();

document.addEventListener('click', async (e) => {
  const b = (e.target as Element | null)?.closest<HTMLButtonElement>('[data-copy-verse]');
  if (!b) return;
  const box = b.closest<HTMLElement>('[data-verse]');
  const ar = clean(box?.querySelector('[data-ar]')?.textContent);
  const tr = clean(box?.querySelector('[data-tr]')?.textContent);
  const ref = b.dataset.ref ?? '';
  const url = b.dataset.url ?? '';
  if (!ar || !tr) return;
  const { text, html } = forms(ar, tr, ref, url);
  if (!(await write(text, html))) return;
  track('verse_copy', { ref });
  b.classList.add('is-copied');
  const label = b.querySelector<HTMLElement>('.copy__label');
  if (label) label.textContent = b.dataset.done ?? '';
  clearTimeout(timers.get(b));
  timers.set(
    b,
    window.setTimeout(() => {
      b.classList.remove('is-copied');
      if (label) label.textContent = b.dataset.label ?? '';
    }, 2000),
  );
});
