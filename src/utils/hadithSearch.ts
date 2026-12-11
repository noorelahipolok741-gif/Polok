import type { Hadith } from '../types/hadith';

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
const AR_INDIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

export function toBengaliDigits(value: number | string): string {
  return String(value).replace(/\d/g, (digit) => BN_DIGITS[Number(digit)] ?? digit);
}

export function toEnglishDigits(input: string): string {
  let out = '';
  for (const ch of input) {
    const bnIdx = BN_DIGITS.indexOf(ch);
    if (bnIdx !== -1) {
      out += String(bnIdx);
      continue;
    }
    const arIdx = AR_INDIC_DIGITS.indexOf(ch);
    if (arIdx !== -1) {
      out += String(arIdx);
      continue;
    }
    out += ch;
  }
  return out;
}

export function normalizeArabic(text: string): string {
  return text
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '') // remove harakat/tashkeel
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseHadithNumberQuery(query: string): number | null {
  const normalized = toEnglishDigits(query).trim();
  if (!normalized) return null;

  const match = normalized.match(/^(?:হাদিস[\s\-:]*)?#?(\d+)$/i);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isFinite(num) && num > 0 ? Math.trunc(num) : null;
}

export interface IndexedHadith {
  hadith: Hadith;
  numStr: string;
  chapterLower: string;
  bengaliLower: string;
  arabicNorm: string;
  labelLower: string;
  arabicRawLower: string;
}

export function buildSearchIndex(hadiths: Hadith[]): IndexedHadith[] {
  return hadiths.map((hadith) => ({
    hadith,
    numStr: String(hadith.hadith_number),
    chapterLower: hadith.chapter_name.toLowerCase(),
    bengaliLower: hadith.bengali_meaning.toLowerCase(),
    arabicNorm: normalizeArabic(hadith.arabic_text),
    labelLower: hadith.hadith_label.toLowerCase(),
    arabicRawLower: hadith.arabic_text.toLowerCase(),
  }));
}

export interface ChapterOption {
  name: string;
  count: number;
  firstHadithNumber: number;
}

export function extractChapters(hadiths: Hadith[]): ChapterOption[] {
  const map = new Map<string, { count: number; first: number }>();
  for (const h of hadiths) {
    const existing = map.get(h.chapter_name);
    if (existing) {
      existing.count += 1;
      if (h.hadith_number < existing.first) {
        existing.first = h.hadith_number;
      }
    } else {
      map.set(h.chapter_name, { count: 1, first: h.hadith_number });
    }
  }
  return Array.from(map.entries())
    .map(([name, info]) => ({
      name,
      count: info.count,
      firstHadithNumber: info.first,
    }))
    .sort((a, b) => a.firstHadithNumber - b.firstHadithNumber);
}

export function searchIndexedHadiths(
  index: IndexedHadith[],
  rawQuery: string,
  selectedChapter: string
): Hadith[] {
  const trimmed = rawQuery.trim();
  const hasChapterFilter = selectedChapter !== 'ALL';

  if (!trimmed) {
    if (!hasChapterFilter) {
      return index.map((item) => item.hadith);
    }
    const results: Hadith[] = [];
    for (const item of index) {
      if (item.hadith.chapter_name === selectedChapter) {
        results.push(item.hadith);
      }
    }
    return results;
  }

  const parsedNum = parseHadithNumberQuery(trimmed);
  const queryEn = toEnglishDigits(trimmed).toLowerCase();
  const queryLower = trimmed.toLowerCase();
  const queryArabicNorm = normalizeArabic(trimmed);

  const exactNumMatches: Hadith[] = [];
  const prefixNumMatches: Hadith[] = [];
  const textMatches: Hadith[] = [];

  for (const item of index) {
    if (hasChapterFilter && item.hadith.chapter_name !== selectedChapter) {
      continue;
    }

    if (parsedNum !== null) {
      if (item.hadith.hadith_number === parsedNum) {
        exactNumMatches.push(item.hadith);
        continue;
      }
      if (item.numStr.startsWith(String(parsedNum))) {
        prefixNumMatches.push(item.hadith);
        continue;
      }
      if (
        item.bengaliLower.includes(queryLower) ||
        item.bengaliLower.includes(queryEn)
      ) {
        textMatches.push(item.hadith);
      }
      continue;
    }

    const matchesBengali =
      item.bengaliLower.includes(queryLower) ||
      item.chapterLower.includes(queryLower) ||
      item.labelLower.includes(queryLower);

    const matchesArabic =
      queryArabicNorm.length > 0 &&
      (item.arabicNorm.includes(queryArabicNorm) ||
        item.arabicRawLower.includes(queryLower));

    if (matchesBengali || matchesArabic) {
      textMatches.push(item.hadith);
    }
  }

  return [...exactNumMatches, ...prefixNumMatches, ...textMatches];
}
