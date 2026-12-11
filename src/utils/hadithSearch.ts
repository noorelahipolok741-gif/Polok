import type { Hadith } from '../types/hadith';
import {
  matchTokenAgainstWords,
  normalizeArabicText,
  normalizePlainText,
  toBengaliDigits,
  toBengaliPhonetic,
  toEnglishDigits,
  toPhoneticSkeleton,
  extractUniqueWords,
} from './fuzzySearch';

export { toBengaliDigits, toEnglishDigits, normalizeArabicText as normalizeArabic };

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
  arabicNorm: string;
  plainNorm: string;
  phoneticNorm: string;
  phoneticNoSpace: string;
  skeletonNorm: string;
  phoneticWords: string[];
  skeletonWords: string[];
}

export function buildSearchIndex(hadiths: Hadith[]): IndexedHadith[] {
  return hadiths.map((hadith) => {
    const combinedText = `${hadith.hadith_label} ${hadith.chapter_name} ${hadith.bengali_meaning}`;
    const plainNorm = normalizePlainText(combinedText);
    const phoneticNorm = toBengaliPhonetic(combinedText);
    const skeletonNorm = toPhoneticSkeleton(combinedText);

    return {
      hadith,
      numStr: String(hadith.hadith_number),
      arabicNorm: normalizeArabicText(hadith.arabic_text),
      plainNorm,
      phoneticNorm,
      phoneticNoSpace: phoneticNorm.replace(/\s+/g, ''),
      skeletonNorm,
      phoneticWords: extractUniqueWords(phoneticNorm),
      skeletonWords: extractUniqueWords(skeletonNorm),
    };
  });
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
    return index
      .filter((item) => item.hadith.chapter_name === selectedChapter)
      .map((item) => item.hadith);
  }

  const parsedNum = parseHadithNumberQuery(trimmed);
  const queryArabic = normalizeArabicText(trimmed);
  const queryPlain = normalizePlainText(trimmed);
  const queryPhonetic = toBengaliPhonetic(trimmed);
  const queryPhoneticNoSpace = queryPhonetic.replace(/\s+/g, '');
  const querySkeleton = toPhoneticSkeleton(trimmed);

  const phoneticTokens = queryPhonetic.split(' ').filter((t) => t.length >= 2);
  const skeletonTokens = querySkeleton.split(' ').filter((t) => t.length >= 2);

  const scored: Array<{ hadith: Hadith; score: number }> = [];

  for (const item of index) {
    if (hasChapterFilter && item.hadith.chapter_name !== selectedChapter) {
      continue;
    }

    if (parsedNum !== null) {
      if (item.hadith.hadith_number === parsedNum) {
        scored.push({ hadith: item.hadith, score: 1000 });
        continue;
      }
      if (item.numStr.startsWith(String(parsedNum))) {
        scored.push({ hadith: item.hadith, score: 800 });
        continue;
      }
      if (item.plainNorm.includes(String(parsedNum))) {
        scored.push({ hadith: item.hadith, score: 400 });
      }
      continue;
    }

    // 1. Direct Arabic or exact Bengali phrase match
    if (queryArabic.length > 0 && item.arabicNorm.includes(queryArabic)) {
      scored.push({ hadith: item.hadith, score: 950 });
      continue;
    }
    if (queryPlain.length > 0 && item.plainNorm.includes(queryPlain)) {
      scored.push({ hadith: item.hadith, score: 900 });
      continue;
    }

    // 2. Phonetic phrase or merged-space phrase match
    if (
      (queryPhonetic.length > 0 && item.phoneticNorm.includes(queryPhonetic)) ||
      (queryPhoneticNoSpace.length >= 3 && item.phoneticNoSpace.includes(queryPhoneticNoSpace))
    ) {
      scored.push({ hadith: item.hadith, score: 800 });
      continue;
    }

    // 3. Phonetic skeleton phrase match (vowel-mark tolerant)
    if (querySkeleton.length >= 3 && item.skeletonNorm.includes(querySkeleton)) {
      scored.push({ hadith: item.hadith, score: 700 });
      continue;
    }

    // 4. Token-level fuzzy matching (handles typos & minor spelling mistakes)
    if (phoneticTokens.length > 0) {
      let matchedTokens = 0;
      let totalPenalty = 0;

      for (let i = 0; i < phoneticTokens.length; i++) {
        const pTok = phoneticTokens[i];
        const sTok = skeletonTokens[i] ?? pTok;

        const pRes = matchTokenAgainstWords(pTok, item.phoneticWords);
        if (pRes.matched) {
          matchedTokens += 1;
          totalPenalty += pRes.distance;
          continue;
        }

        const sRes = matchTokenAgainstWords(sTok, item.skeletonWords);
        if (sRes.matched) {
          matchedTokens += 1;
          totalPenalty += sRes.distance + 0.5;
        }
      }

      const requiredCount =
        phoneticTokens.length <= 2
          ? phoneticTokens.length
          : Math.ceil(phoneticTokens.length * 0.65);

      if (matchedTokens >= requiredCount && matchedTokens > 0) {
        const score = 500 + matchedTokens * 30 - totalPenalty * 10;
        scored.push({ hadith: item.hadith, score });
      }
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.hadith.hadith_number - b.hadith.hadith_number;
  });

  return scored.map((s) => s.hadith);
}
