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

export function normalizeArabicText(text: string): string {
  return text
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[،؛؟۔\-—.,:;!?()[\]{}]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizePlainText(text: string): string {
  return toEnglishDigits(text)
    .toLowerCase()
    .replace(/[—–\-।,;:'"!?()[\]{}./\\|_+*=~`’‘“”]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Normalizes Bengali phonetic variations (e.g. স/শ/ষ/ছ, য/জ/ঝ, ি/ী, ু/ূ, ণ/ন, ড়/র, etc.)
 * and collapses hasanta/gemination so spoken or slightly misspelled Arabic-in-Bengali
 * words match reliably.
 */
export function toBengaliPhonetic(text: string): string {
  let s = normalizePlainText(text);

  // Normalize ya-fala & conjuncts first
  s = s
    .replace(/ক্ষ/g, 'খ')
    .replace(/জ্ঞ/g, 'গ')
    .replace(/য়্য/g, 'য়')
    .replace(/্য/g, 'য়')
    .replace(/্ব/g, 'ও')
    .replace(/্র/g, 'র')
    .replace(/র্/g, 'র')
    .replace(/্/g, ''); // remove virama/hasanta to flatten conjuncts vs split letters

  // Normalize Bengali consonants & vowels that sound alike
  s = s
    .replace(/[যঝ]/g, 'জ')
    .replace(/[শষছ]/g, 'স')
    .replace(/[থটঠৎ]/g, 'ত')
    .replace(/[ধডঢ]/g, 'দ')
    .replace(/[ড়ঢ়]/g, 'র')
    .replace(/[ণ]/g, 'ন')
    .replace(/[ভ]/g, 'ব')
    .replace(/[খ]/g, 'ক')
    .replace(/[ঘ]/g, 'গ')
    .replace(/[ফ]/g, 'প')
    .replace(/[ঙং]/g, 'ন')
    .replace(/[ঁঃ]/g, '')
    .replace(/[ঈ]/g, 'ই')
    .replace(/[ী]/g, 'ি')
    .replace(/[ঊ]/g, 'উ')
    .replace(/[ূ]/g, 'ু')
    .replace(/[ঐ]/g, 'এ')
    .replace(/[ৈ]/g, 'ে')
    .replace(/[ঔ]/g, 'ও')
    .replace(/[ৌ]/g, 'ো')
    .replace(/[অ]/g, 'আ')
    .replace(/য়/g, 'ই');

  // Collapse repeated adjacent characters (e.g. ল্ল -> ল, ম্ম -> ম, ন্ন -> ন)
  s = s.replace(/(.)\1+/g, '$1');

  return s.replace(/\s+/g, ' ').trim();
}

/**
 * Ultra-forgiving consonant/vowel skeleton with short vowel signs removed
 * so "কাইয়ুম" / "কায়্যূম" / "কাইউম" or "সালাম" / "ছলাম" match even with missing/wrong vowel signs.
 */
export function toPhoneticSkeleton(text: string): string {
  return toBengaliPhonetic(text)
    .replace(/[ািুেো]/g, '')
    .replace(/আ/g, 'অ')
    .replace(/(.)\1+/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Fast bounded Levenshtein distance. Returns maxDist + 1 if distance exceeds maxDist.
 */
export function boundedEditDistance(a: string, b: string, maxDist: number): number {
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > maxDist) return maxDist + 1;
  if (a === b) return 0;

  let prev = new Array<number>(lenB + 1);
  let curr = new Array<number>(lenB + 1);
  for (let j = 0; j <= lenB; j++) prev[j] = j;

  for (let i = 1; i <= lenA; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    const chA = a[i - 1];
    for (let j = 1; j <= lenB; j++) {
      const cost = chA === b[j - 1] ? 0 : 1;
      const val = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + cost
      );
      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }

  return prev[lenB];
}

export function allowedFuzzyEdits(wordLength: number): number {
  if (wordLength <= 2) return 0;
  if (wordLength <= 5) return 1;
  return 2;
}

export function extractUniqueWords(text: string): string[] {
  const words = text.split(' ').filter((w) => w.length >= 2);
  return Array.from(new Set(words));
}

export function matchTokenAgainstWords(
  token: string,
  words: string[]
): { matched: boolean; exact: boolean; distance: number } {
  if (!token) return { matched: false, exact: false, distance: 99 };

  // Check exact or prefix/substring containment first
  for (const w of words) {
    if (w === token || w.includes(token) || (token.length >= 4 && token.includes(w) && w.length >= 3)) {
      return { matched: true, exact: true, distance: 0 };
    }
  }

  const maxEdits = allowedFuzzyEdits(token.length);
  if (maxEdits === 0) {
    return { matched: false, exact: false, distance: 99 };
  }

  let bestDist = maxEdits + 1;
  for (const w of words) {
    if (Math.abs(w.length - token.length) > maxEdits) continue;
    const d = boundedEditDistance(token, w, maxEdits);
    if (d < bestDist) {
      bestDist = d;
      if (d === 1) break;
    }
  }

  return bestDist <= maxEdits
    ? { matched: true, exact: false, distance: bestDist }
    : { matched: false, exact: false, distance: 99 };
}
