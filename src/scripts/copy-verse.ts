// "Copy verse": puts a verse on the clipboard ready to paste into Word, Google
// Docs, a message or a note. Three buttons (components/CopyVerse):
//
//   all — on the verse page, by Share: the Arabic with its address, the translation below
//     بِسْمِ ٱللَّهِ ... (سورهٔ فاتحه، آیهٔ ۱)
//     به نام خدا ...
//   ar — at the end of the Arabic: the Arabic with its address
//   tr — at the end of the translation: the translation with its address
//
// Two forms are written. Rich text (HTML) for word processors: right-to-left,
// the Arabic in a Quran face and the translation in a Persian one, and the
// address a link to the verse's own page. Plain text for everything else.
//
// The texts are read from the nearest [data-verse]: its [data-ar] and [data-tr].
import { track } from '../lib/analytics';

// KFGQPC Hafs v30 registers as "KFGQPC Hafs V3"; older KFGQPC fonts as "KFGQPC HAFS Uthmanic Script".
const AR_FONT = "'KFGQPC Hafs V3', 'KFGQPC HAFS Uthmanic Script', 'Amiri Quran', 'Traditional Arabic', 'Scheherazade New', serif";
const FA_FONT = "'B Nazanin', 'IRANSans', 'Vazirmatn', Tahoma, sans-serif";
const P = 'direction:rtl;text-align:right;margin:0';
const AR_STYLE = `${P} 0 6pt;font-family:${AR_FONT};font-size:18pt;line-height:1.8`;
const FA_STYLE = `${P};font-family:${FA_FONT};font-size:13pt;line-height:1.7`;
const REF_STYLE = `font-family:${FA_FONT};font-size:12pt`;

type Mode = 'all' | 'ar' | 'tr';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

function forms(mode: Mode, ar: string, tr: string, ref: string, url: string) {
  const link = `(${url ? `<a href="${esc(url)}">${esc(ref)}</a>` : esc(ref)})`;
  const arP = (withRef: boolean) =>
    `<p dir="rtl" lang="ar" style="${AR_STYLE}">${esc(ar)}${withRef ? ` <span lang="fa" style="${REF_STYLE}">${link}</span>` : ''}</p>`;
  const trP = (withRef: boolean) => `<p dir="rtl" lang="fa" style="${FA_STYLE}">${esc(tr)}${withRef ? ` ${link}` : ''}</p>`;
  const wrap = (inner: string) => `<div dir="rtl">${inner}</div>`;
  if (mode === 'ar') return { text: `${ar} (${ref})`, html: wrap(arP(true)) };
  if (mode === 'tr') return { text: `${tr} (${ref})`, html: wrap(trP(true)) };
  return { text: `${ar} (${ref})\n${tr}`, html: wrap(arP(true) + trP(false)) };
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

// One polite live region tells screen readers the copy worked.
let live: HTMLElement | undefined;
function announce(msg: string) {
  if (!live) {
    live = document.createElement('span');
    live.setAttribute('aria-live', 'polite');
    live.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap';
    document.body.append(live);
  }
  live.textContent = '';
  requestAnimationFrame(() => (live!.textContent = msg));
}

const timers = new WeakMap<HTMLElement, number>();

document.addEventListener('click', async (e) => {
  const b = (e.target as Element | null)?.closest<HTMLButtonElement>('[data-copy-verse]');
  if (!b) return;
  const mode = (b.dataset.copyVerse || 'all') as Mode;
  const box = b.closest<HTMLElement>('[data-verse]');
  const ar = clean(box?.querySelector('[data-ar]')?.textContent);
  const tr = clean(box?.querySelector('[data-tr]')?.textContent);
  const ref = b.dataset.ref ?? '';
  if ((mode !== 'tr' && !ar) || (mode !== 'ar' && !tr)) return;
  const { text, html } = forms(mode, ar, tr, ref, b.dataset.url ?? '');
  if (!(await write(text, html))) return;
  track('verse_copy', { ref, mode });
  b.classList.add('is-copied');
  const label = b.querySelector<HTMLElement>('.cv__label');
  if (label && b.dataset.done) label.textContent = b.dataset.done;
  if (b.dataset.done) announce(b.dataset.done);
  clearTimeout(timers.get(b));
  timers.set(
    b,
    window.setTimeout(() => {
      b.classList.remove('is-copied');
      if (label && b.dataset.label) label.textContent = b.dataset.label;
    }, 1800),
  );
});
