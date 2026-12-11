import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import type { SurahAyah } from '../types/surah';
import { toBengaliDigits } from '../utils/hadithSearch';

interface SurahAyahCardProps {
  ayah: SurahAyah;
  highlightQuery?: string;
}

function renderHighlighted(text: string, query?: string): React.ReactNode {
  const clean = query?.trim();
  if (!clean || clean.length < 2) return text;

  const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escaped})`, 'gi');
  const parts = text.split(regex);
  if (parts.length <= 1) return text;

  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <mark key={idx} className="bg-emerald-100 text-emerald-950 rounded-xs px-0.5">
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

export const SurahAyahCard: React.FC<SurahAyahCardProps> = React.memo(({ ayah, highlightQuery }) => {
  const [copied, setCopied] = useState(false);

  const ayahLabel = `আয়াত-${toBengaliDigits(ayah.ayah_number)}`;

  const handleCopy = async () => {
    const formatted = `${ayah.surah} (${ayahLabel})\n\n${ayah.arabic}\n\nউচ্চারণ: ${ayah.bangla_pronunciation}\n\nঅনুবাদ: ${ayah.bangla_meaning}`;
    try {
      await navigator.clipboard.writeText(formatted);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  return (
    <article className="bg-white border border-stone-200/90 rounded-2xl p-5 sm:p-7 transition-colors hover:border-emerald-700/25 shadow-xs">
      {/* Top Meta Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-stone-100">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <span className="inline-flex items-center px-3 py-1 rounded-md bg-emerald-800 text-white text-xs sm:text-sm font-semibold tabular-nums-bn whitespace-nowrap shrink-0 shadow-xs">
            {ayahLabel}
          </span>
          <span className="text-sm font-medium text-emerald-900/90 leading-snug">
            {ayah.surah} ({toBengaliDigits(ayah.surah_number)}:{toBengaliDigits(ayah.ayah_number)})
          </span>
        </div>

        <button
          type="button"
          onClick={handleCopy}
          aria-label="আয়াত কপি করুন"
          className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-medium text-stone-600 hover:text-emerald-900 hover:bg-emerald-50/70 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-700"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-700" />
              <span className="text-emerald-800">কপি হয়েছে</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              <span>কপি</span>
            </>
          )}
        </button>
      </div>

      {/* Original Arabic Ayah (RTL) */}
      <div
        dir="rtl"
        lang="ar"
        className="mt-5 p-6 sm:p-8 rounded-2xl bg-[#F4F8F4] border border-emerald-900/10 font-arabic text-[22px] sm:text-[26px] leading-[2.25] text-stone-900 text-right select-text shadow-inner"
      >
        {ayah.arabic}
      </div>

      {/* Bangla Pronunciation */}
      <div className="mt-5">
        <span className="text-xs font-semibold text-emerald-800 tracking-wide block mb-1">
          উচ্চারণ:
        </span>
        <p className="text-[1rem] leading-[1.75] text-emerald-950 font-medium whitespace-pre-line">
          {renderHighlighted(ayah.bangla_pronunciation, highlightQuery)}
        </p>
      </div>

      {/* Bangla Meaning */}
      <div className="mt-4 pt-4 border-t border-stone-100">
        <span className="text-xs font-semibold text-stone-500 tracking-wide block mb-1">
          অনুবাদ:
        </span>
        <p className="text-[1rem] sm:text-[1.05rem] leading-[1.75] text-stone-700 whitespace-pre-line">
          {renderHighlighted(ayah.bangla_meaning, highlightQuery)}
        </p>
      </div>
    </article>
  );
});

SurahAyahCard.displayName = 'SurahAyahCard';
