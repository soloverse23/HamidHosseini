// "Copy the verse with its translation" (components/CopyVerse): puts the
// verse on the clipboard ready to paste into Word, Google Docs, a message or
// a note: the Arabic in ornate brackets, its address in plain ones, and the
// translation on the line below:
//
//   ﴿قُل لِّمَن مَّا فِي السَّمَٰوَٰتِ ...﴾ (الأنعام: ١٢)
//   بگو: «آنچه در آسمان‌ها و زمین است از آنِ کیست؟» ...
//
// Two forms are written. Rich text (HTML) for word processors: right-to-left,
// the Arabic and the translation each in a face Word has, and the
// address a link to the verse's own page. Plain text for everything else.
//
// The texts are read from the nearest [data-verse]: its [data-ar] and [data-tr].
import { track } from '../lib/analytics';

// Word takes only the first font of a list, and sets Arabic in its "complex
// script" font (mso-bidi-*). So one font that ships with Word: Traditional
// Arabic. The Persian translation keeps B Nazanin, Word's usual Persian face.
const AR_FONT = "'Traditional Arabic'";
const FA_FONT = "'B Nazanin'";
const font = (f: string, pt: number) => `font-family:${f};mso-bidi-font-family:${f};font-size:${pt}pt;mso-bidi-font-size:${pt}pt`;
const P = 'direction:rtl;unicode-bidi:embed;text-align:right;margin:0';
const AR_STYLE = `${P} 0 6pt;${font(AR_FONT, 18)};line-height:1.8`;
const FA_STYLE = `${P};${font(FA_FONT, 14)};line-height:1.7`;
const REF_STYLE = font(AR_FONT, 14);

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

// The site's Arabic is the KFGQPC Hafs text, written for the KFGQPC font.
// Elsewhere it is made plain enough for any Arabic font: the Hafs-only signs
// become their usual forms, and the pause (waqf) marks and the other small
// reading marks are dropped.
const PLAIN: Record<string, string> = {
  '\u06E1': '\u0652', // ۡ  sukun, Hafs shape → ْ
  '\u08F0': '\u064B', // open fathatan → ً
  '\u08F1': '\u064C', // open dammatan → ٌ
  '\u08F2': '\u064D', // open kasratan → ٍ
  '\u06E4': '\u0653', // small high madda → ٓ
  '\u0671': '\u0627', // ٱ alef wasla → ا
};
const plainArabic = (s: string) =>
  s
    .replace(/[\u06E1\u08F0-\u08F2\u06E4\u0671]/g, (c) => PLAIN[c])
    // waqf marks ۖ ۗ ۘ ۙ ۚ ۛ ۜ, ۞ ۩, and the small letters and signs (ۢ ۣ ۥ ۦ ۧ ۨ ۬ ۭ ۠ ٜ)
    .replace(/[\u06D6-\u06DE\u06DF\u06E0\u06E2\u06E3\u06E5-\u06ED\u065C]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

function forms(arabic: string, tr: string, ref: string, url: string) {
  const ar = plainArabic(arabic);
  const link = url ? `<a href="${esc(url)}">${esc(ref)}</a>` : esc(ref);
  const text = `﴿${ar}﴾ (${ref})\n${tr}`;
  const html =
    `<div dir="rtl">` +
    `<p dir="rtl" lang="ar-SA" style="${AR_STYLE}">﴿${esc(ar)}﴾ <span style="${REF_STYLE}">(${link})</span></p>` +
    `<p dir="rtl" lang="fa-IR" style="${FA_STYLE}">${esc(tr)}</p>` +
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
  const box = b.closest<HTMLElement>('[data-verse]');
  const ar = clean(box?.querySelector('[data-ar]')?.textContent);
  const tr = clean(box?.querySelector('[data-tr]')?.textContent);
  const ref = b.dataset.ref ?? '';
  if (!ar || !tr) return;
  const { text, html } = forms(ar, tr, ref, b.dataset.url ?? '');
  if (!(await write(text, html))) return;
  track('verse_copy', { ref });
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
