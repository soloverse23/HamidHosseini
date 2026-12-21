/**
 * Build src/data/quran/arabic.json from the KFGQPC Hafs v30 text
 * (vendor/kfgqpc/quran_hafs_v30.json, taken from the King Fahd Complex's
 * "KFGQPC Hafs V30" package). The text is encoded for the KFGQPC Hafs font
 * the site uses for the Quran (src/assets/fonts/kfgqpc-hafs-v30.ttf): open
 * tanween (U+08F0–08F2), the Madani sukun (U+06E1), pause marks attached to
 * their word. Shown with any other font it loses some of its marks.
 *
 * Verse 1 of al-Fatiha is the basmala; no other verse carries it.
 *
 *   tsx scripts/quran/import-hafs.ts
 */
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ROOT } from '../fetch/lib/store';

interface Hafs {
  surahs: { id: number; total_ayahs: number; ayahs: { id: number; text: string }[] }[];
}

const src: Hafs = JSON.parse(await readFile(join(ROOT, 'vendor/kfgqpc/quran_hafs_v30.json'), 'utf8'));
const surahs: { n: number; ayahs: number }[] = JSON.parse(await readFile(join(ROOT, 'src/data/quran/surahs.json'), 'utf8'));

const arabic: Record<string, string[]> = {};
for (const s of src.surahs) {
  const meta = surahs[s.id - 1];
  if (!meta || meta.ayahs !== s.ayahs.length) throw new Error(`surah ${s.id}: ${s.ayahs.length} verses, expected ${meta?.ayahs}`);
  s.ayahs.forEach((a, i) => {
    if (a.id !== i + 1) throw new Error(`surah ${s.id}: verse ${a.id} out of order`);
  });
  arabic[s.id] = s.ayahs.map((a) => a.text.trim());
}
if (Object.keys(arabic).length !== 114) throw new Error(`${Object.keys(arabic).length} surahs, expected 114`);

await writeFile(join(ROOT, 'src/data/quran/arabic.json'), JSON.stringify(arabic) + '\n');
console.log(`surahs: 114, ayahs: ${Object.values(arabic).flat().length}`);
