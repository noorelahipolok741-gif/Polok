import type { SurahAyah } from '../types/surah';
import {
  extractUniqueWords,
  matchTokenAgainstWords,
  normalizeArabicText,
  normalizePlainText,
  toBengaliPhonetic,
  toEnglishDigits,
  toPhoneticSkeleton,
} from './fuzzySearch';

export function parseAyahNumberQuery(query: string): number | null {
  const normalized = toEnglishDigits(query).trim();
  if (!normalized) return null;
  const match = normalized.match(/^(?:আয়াত[\s\-:]*|\d+[\s\-:]+)?#?(\d+)$/i);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isFinite(num) && num > 0 ? Math.trunc(num) : null;
}

export interface IndexedSurahAyah {
  ayah: SurahAyah;
  numStr: string;
  arabicNorm: string;
  plainNorm: string;
  phoneticNorm: string;
  phoneticNoSpace: string;
  skeletonNorm: string;
  phoneticWords: string[];
  skeletonWords: string[];
}

export function buildSurahSearchIndex(ayahs: SurahAyah[]): IndexedSurahAyah[] {
  return ayahs.map((ayah) => {
    const keywordsJoined = Array.isArray(ayah.search_keywords)
      ? ayah.search_keywords.join(' ')
      : String(ayah.search_keywords ?? '');

    const combinedText = `${ayah.ayah_number} ${ayah.bangla_pronunciation} ${ayah.bangla_meaning} ${keywordsJoined}`;
    const plainNorm = normalizePlainText(combinedText);
    const phoneticNorm = toBengaliPhonetic(combinedText);
    const skeletonNorm = toPhoneticSkeleton(combinedText);

    return {
      ayah,
      numStr: String(ayah.ayah_number),
      arabicNorm: normalizeArabicText(ayah.arabic),
      plainNorm,
      phoneticNorm,
      phoneticNoSpace: phoneticNorm.replace(/\s+/g, ''),
      skeletonNorm,
      phoneticWords: extractUniqueWords(phoneticNorm),
      skeletonWords: extractUniqueWords(skeletonNorm),
    };
  });
}

export function searchSurahAyahs(
  index: IndexedSurahAyah[],
  rawQuery: string
): SurahAyah[] {
  const trimmed = rawQuery.trim();
  if (!trimmed) {
    return index.map((item) => item.ayah);
  }

  const parsedNum = parseAyahNumberQuery(trimmed);
  const queryArabic = normalizeArabicText(trimmed);
  const queryPlain = normalizePlainText(trimmed);
  const queryPhonetic = toBengaliPhonetic(trimmed);
  const queryPhoneticNoSpace = queryPhonetic.replace(/\s+/g, '');
  const querySkeleton = toPhoneticSkeleton(trimmed);

  const phoneticTokens = queryPhonetic.split(' ').filter((t) => t.length >= 2);
  const skeletonTokens = querySkeleton.split(' ').filter((t) => t.length >= 2);

  const scored: Array<{ ayah: SurahAyah; score: number }> = [];

  for (const item of index) {
    if (parsedNum !== null) {
      if (item.ayah.ayah_number === parsedNum) {
        scored.push({ ayah: item.ayah, score: 1000 });
        continue;
      }
      if (item.numStr.startsWith(String(parsedNum))) {
        scored.push({ ayah: item.ayah, score: 750 });
        continue;
      }
    }

    // 1. Direct Arabic or plain normalized phrase match
    if (queryArabic.length > 0 && item.arabicNorm.includes(queryArabic)) {
      scored.push({ ayah: item.ayah, score: 950 });
      continue;
    }
    if (queryPlain.length > 0 && item.plainNorm.includes(queryPlain)) {
      scored.push({ ayah: item.ayah, score: 900 });
      continue;
    }

    // 2. Bengali phonetic phrase or space-merged phrase match
    if (
      (queryPhonetic.length > 0 && item.phoneticNorm.includes(queryPhonetic)) ||
      (queryPhoneticNoSpace.length >= 3 && item.phoneticNoSpace.includes(queryPhoneticNoSpace))
    ) {
      scored.push({ ayah: item.ayah, score: 800 });
      continue;
    }

    // 3. Phonetic skeleton phrase match (vowel-mark tolerant)
    if (querySkeleton.length >= 3 && item.skeletonNorm.includes(querySkeleton)) {
      scored.push({ ayah: item.ayah, score: 700 });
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
        scored.push({ ayah: item.ayah, score });
      }
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.ayah.ayah_number - b.ayah.ayah_number;
  });

  return scored.map((s) => s.ayah);
}
