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

// Word reads the HTML on the clipboard much as it reads its own: it takes the
// first font of a list, and keeps a font per "slot", the Latin one (ascii,
// hansi), the complex-script one for Arabic and Persian letters (bidi) and the
// East Asian one. Neutral marks such as the ornate brackets ﴿ ﴾ go in the Latin
// slot, which is the document's Calibri unless set; Calibri has no ornate
// brackets, so Word drew plain ones. Each run therefore names its font in all
// the slots, written the way Word writes them itself: style='…' with the font
// name in double quotes. The fonts ship with Word: Traditional Arabic, which
// has the ornate brackets, and B Nazanin, Word's usual Persian face.
const AR_FONT = 'Traditional Arabic';
const FA_FONT = 'B Nazanin';
const runStyle = (f: string, pt: number, lang: string) =>
  [
    `font-size:${pt}.0pt`,
    `font-family:"${f}",serif`,
    `mso-ascii-font-family:"${f}"`,
    `mso-hansi-font-family:"${f}"`,
    `mso-bidi-font-family:"${f}"`,
    `mso-fareast-font-family:"${f}"`,
    `mso-bidi-font-size:${pt}.0pt`,
    `mso-bidi-language:${lang}`,
  ].join(';');
/** A run of right-to-left text, as Word marks one. */
const run = (body: string, f: string, pt: number, lang: string) =>
  `<span lang=${lang} dir=RTL style='${runStyle(f, pt, lang)}'>${body}</span>`;
const para = (body: string, after: number) =>
  `<p class=MsoNormal dir=RTL style='margin:0;margin-bottom:${after}.0pt;text-align:right;direction:rtl;unicode-bidi:embed;line-height:150%'>${body}</p>`;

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
  '\u0671': '\u0627', // ٱ alef wasla → ا
};
// A hamza the Hafs text writes on a tatweel (ـٔ) gets the seat ordinary
// spelling gives it, by its own vowel and the one before it:
//   ئ after i or y, or with i:  سَيِّـَٔاتِ → سَيِّئَاتِ · شَيۡـًٔا → شَيْئًا · خَٰسِـِٔينَ → خَٰسِئِينَ
//   آ for a long a:             بِـَٔايَٰتِ → بِآيَٰتِ · ٱلۡـَٰٔنَ → الْآنَ · مَـَٔابِ → مَآبِ
//   أ with a, or silent after a: تَسۡـَٔلُواْ → تَسْأَلُواْ · خَطَـࣰٔا → خَطَأً · يَسۡتَـٔۡذِنُ → يَسْتَأْذِنُ
//   ؤ silent after u, else ئ:   يَـُٔودُهُۥ → يَئُودُهُ
// After a one-letter prefix (بِ لِ فَ وَ) the hamza opens the word, as in بِآيَٰتِ.
const HAMZA = /([\u0621-\u064A])([\u064B-\u0653\u0670]*)\u0640([\u064B-\u0652\u0670]*)\u0654([\u064B-\u0652\u0670]*)(\u0627)?/g;
const has = (s: string, c: string) => s.includes(c);
function seat(m: string, prev: string, before: string, m1: string, m2: string, alef: string | undefined, at: number, all: string) {
  const marks = m1 + m2;
  const head = prev + before;
  const word = all.slice(all.lastIndexOf(' ', at) + 1, at) + prev;
  const opens = /^[وف]?[بلفوك]$/.test(word.replace(/[\u064B-\u0670]/g, ''));
  const i = !opens && (has(before, '\u0650') || (prev === '\u064A' && !has(before, '\u064E') && !has(before, '\u0670')) || has(marks, '\u0650'));
  if (i) return head + '\u0626' + marks + (alef ?? '');
  if (has(marks, '\u0670') || (alef && !has(marks, '\u064B'))) return head + '\u0622' + marks.replace(/[\u064E\u0670]/g, '');
  if (has(marks, '\u064E') || has(marks, '\u064B')) return head + '\u0623' + marks; // a trailing alef after -an is dropped: خَطَأً
  if (has(marks, '\u0652')) return head + (has(before, '\u064F') ? '\u0624' : '\u0623') + marks;
  return head + '\u0626' + marks + (alef ?? '');
}
const plainArabic = (s: string) =>
  s
    .replace(/[\u06E1\u08F0-\u08F2\u0671]/g, (c) => PLAIN[c])
    // Word's fonts cannot draw a separate madda (ٓ) or hamza (ٔ ٕ) over a letter:
    // alef + madda is the one letter آ, a hamza on a tatweel takes a seat, and
    // the madda over any other letter (a sign of prolongation, like the waqf
    // marks) is dropped.
    .replace(/\u0627([\u064B-\u0652]*)[\u0653\u06E4]/g, '\u0622$1')
    .replace(HAMZA, seat)
    .replace(/\u064A([\u064B-\u0652]*)[\u0654\u0655]/g, '\u0626$1') // تِلۡقَآيِٕ → تِلْقَآئِ
    .replace(/[\u0653\u06E4\u0654\u0655]/g, '')
    // a small waw or yeh with its own vowel is a full letter: ءَاتَىٰنِۦَ → ءَاتَىٰنِيَ
    .replace(/\u06E5(?=[\u064B-\u0652])/g, '\u0648')
    .replace(/\u06E6(?=[\u064B-\u0652])/g, '\u064A')
    // waqf marks ۖ ۗ ۘ ۙ ۚ ۛ ۜ, ۞ ۩, and the small letters and signs (ۢ ۣ ۥ ۦ ۧ ۨ ۬ ۭ ۠ ٜ)
    .replace(/[\u06D6-\u06DE\u06DF\u06E0\u06E2\u06E3\u06E5-\u06ED\u065C]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

function forms(arabic: string, tr: string, ref: string, url: string) {
  const ar = plainArabic(arabic);
  const text = `﴿${ar}﴾ (${ref})\n${tr}`;
  const address = run(`(${url ? `<a href="${esc(url)}">${esc(ref)}</a>` : esc(ref)})`, AR_FONT, 14, 'AR-SA');
  const html =
    para(run(`﴿${esc(ar)}﴾`, AR_FONT, 18, 'AR-SA') + run(' ', AR_FONT, 18, 'AR-SA') + address, 6) +
    para(run(esc(tr), FA_FONT, 14, 'FA'), 0);
  return { text, html };
}

// The copy event comes first: what it sets goes on the clipboard exactly as
// written. The async clipboard API is the fallback; some browsers rewrite the
// HTML given to it and drop the properties only Word reads (mso-…).
async function write(text: string, html: string) {
  let ok = false;
  const onCopy = (e: ClipboardEvent) => {
    if (!e.clipboardData) return;
    e.clipboardData.setData('text/plain', text);
    e.clipboardData.setData('text/html', html);
    e.preventDefault();
    ok = true;
  };
  document.addEventListener('copy', onCopy, { once: true });
  try {
    ok = document.execCommand('copy') && ok;
  } catch {
    ok = false;
  }
  document.removeEventListener('copy', onCopy);
  if (ok) return true;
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
