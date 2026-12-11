import React, { useMemo, useState } from 'react';
import { BookOpen, ChevronDown, Mic, MicOff, Search, Sparkles, X } from 'lucide-react';
import type { Hadith } from '../types/hadith';
import {
  buildSearchIndex,
  extractChapters,
  searchIndexedHadiths,
  toBengaliDigits,
} from '../utils/hadithSearch';
import { HadithCard } from './HadithCard';

interface SearchTabProps {
  hadiths: Hadith[];
  isLoading: boolean;
  onGoToImport: () => void;
}

const PAGE_SIZE = 25;

export const SearchTab: React.FC<SearchTabProps> = ({ hadiths, isLoading, onGoToImport }) => {
  const [query, setQuery] = useState('');
  const [selectedChapter, setSelectedChapter] = useState<string>('ALL');
  const [visibleLimit, setVisibleLimit] = useState<number>(PAGE_SIZE);

  // AI Smart Test Paper & Voice Search State
  const [isListening, setIsListening] = useState<boolean>(false);
  const [isAiSearching, setIsAiSearching] = useState<boolean>(false);
  const [aiReasoning, setAiReasoning] = useState<string>('');
  const [aiMatchedNumbers, setAiMatchedNumbers] = useState<number[] | null>(null);

  const searchIndex = useMemo(() => buildSearchIndex(hadiths), [hadiths]);
  const chapters = useMemo(() => extractChapters(hadiths), [hadiths]);

  // Combined filtering: local keyword search OR AI semantic search
  const filteredHadiths = useMemo(() => {
    if (aiMatchedNumbers !== null) {
      const matchSet = new Set(aiMatchedNumbers);
      const list = hadiths.filter((h) => matchSet.has(h.hadith_number));
      if (selectedChapter !== 'ALL') {
        return list.filter((h) => h.chapter_name === selectedChapter);
      }
      return list;
    }
    return searchIndexedHadiths(searchIndex, query, selectedChapter);
  }, [hadiths, searchIndex, query, selectedChapter, aiMatchedNumbers]);

  const visibleHadiths = useMemo(() => {
    return filteredHadiths.slice(0, visibleLimit);
  }, [filteredHadiths, visibleLimit]);

  const handleQueryChange = (value: string) => {
    setQuery(value);
    setAiMatchedNumbers(null);
    setAiReasoning('');
    setVisibleLimit(PAGE_SIZE);
  };

  const handleChapterChange = (value: string) => {
    setSelectedChapter(value);
    setVisibleLimit(PAGE_SIZE);
  };

  const handleResetFilters = () => {
    setQuery('');
    setSelectedChapter('ALL');
    setAiMatchedNumbers(null);
    setAiReasoning('');
    setVisibleLimit(PAGE_SIZE);
  };

  // Browser Speech Recognition for Voice Input (test paper recitation)
  const handleToggleVoice = () => {
    const win = window as unknown as {
      SpeechRecognition?: unknown;
      webkitSpeechRecognition?: unknown;
    };
    const SpeechRec = (win.SpeechRecognition || win.webkitSpeechRecognition) as (new () => {
      lang: string;
      interimResults: boolean;
      maxAlternatives: number;
      onstart: () => void;
      onresult: (e: SpeechRecognitionEvent) => void;
      onerror: () => void;
      onend: () => void;
      start: () => void;
    }) | undefined;

    if (!SpeechRec) {
      alert('আপনার ব্রাউজার ভয়েস রিকগনিশন সমর্থন করে না। অনুগ্রহ করে টেক্সট লিখে সার্চ করুন।');
      return;
    }

    if (isListening) {
      setIsListening(false);
      return;
    }

    try {
      const recognition = new SpeechRec();
      recognition.lang = 'bn-BD';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        setIsListening(true);
      };

      recognition.onresult = (event: SpeechRecognitionEvent) => {
        const transcript = event.results[0][0].transcript;
        if (transcript) {
          setQuery(transcript);
          void handleAiSmartMatch(transcript);
        }
        setIsListening(false);
      };

      recognition.onerror = () => {
        setIsListening(false);
      };

      recognition.onend = () => {
        setIsListening(false);
      };

      recognition.start();
    } catch {
      setIsListening(false);
    }
  };

  // AI Semantic & Phonetic Test Paper Matcher
  const handleAiSmartMatch = async (textToMatch?: string) => {
    const targetQuery = textToMatch ?? query;
    if (!targetQuery.trim()) return;

    setIsAiSearching(true);
    setAiReasoning('');
    setAiMatchedNumbers(null);

    try {
      // Summarize loaded hadiths for compact payload
      const hadithsSummary = hadiths.map((h) => ({
        hadith_number: h.hadith_number,
        hadith_label: h.hadith_label,
        chapter_name: h.chapter_name,
        arabic_preview: h.arabic_text.slice(0, 120),
        bengali_preview: h.bengali_meaning.slice(0, 180),
      }));

      const response = await fetch('/api/smart-match-hadith', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          queryText: targetQuery,
          hadithsSummary,
        }),
      });

      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload?.error || 'এআই সার্চ করতে সমস্যা হয়েছে।');
      }

      const numbers = Array.isArray(payload?.matched_hadith_numbers) ? payload.matched_hadith_numbers : [];
      const reasoning = typeof payload?.reasoning === 'string' ? payload.reasoning : '';

      setAiMatchedNumbers(numbers);
      setAiReasoning(reasoning);
      setVisibleLimit(PAGE_SIZE);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'ত্রুটি ঘটেছে।';
      setAiReasoning(`এআই সার্চ ব্যর্থ হয়েছে: ${msg}`);
      setAiMatchedNumbers([]);
    } finally {
      setIsAiSearching(false);
    }
  };

  return (
    <section className="space-y-6">
      {/* Search & AI Smart Match Toolbar */}
      <div className="bg-white border border-stone-200/90 rounded-2xl p-4 sm:p-6 space-y-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-emerald-700" />
            <h2 className="text-base sm:text-lg font-bold text-stone-900">
              টেস্ট পেপার বা মুখস্থ হাদিস অংশ থেকে এআই দিয়ে খুঁজুন
            </h2>
          </div>
          <span className="text-xs text-stone-500 bg-emerald-50 text-emerald-900 px-2.5 py-1 rounded-full font-medium">
            বানান বা উচ্চারণ ভুল হলেও এআই খুঁজে দেবে
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
          {/* Search Input */}
          <div className="lg:col-span-7 relative">
            <label htmlFor="hadith-search-input" className="sr-only">
              টেস্ট পেপারের হাদিস অংশ বা বাংলায় উচ্চারণ লিখে খুঁজুন
            </label>
            <Search
              className="w-5 h-5 text-emerald-700/70 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="hadith-search-input"
              type="text"
              value={query}
              onChange={(e) => handleQueryChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  void handleAiSmartMatch();
                }
              }}
              placeholder="যেমন: আসসালামু আলা মান ইত্তাবা বা সালামের গুরুত্ব..."
              className="w-full min-h-[48px] pl-11 pr-24 py-2.5 rounded-xl border border-stone-200 bg-[#FAFBF9] text-[15px] text-stone-900 placeholder:text-stone-400 focus:outline-none focus:bg-white focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/15 transition-colors"
            />

            <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
              {query && (
                <button
                  type="button"
                  onClick={() => handleQueryChange('')}
                  aria-label="সার্চ মুছুন"
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={handleToggleVoice}
                title="মুখে বলে বা পড়ে শোনান"
                aria-label="মুখে বলে বা পড়ে শোনান"
                className={`min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
                  isListening
                    ? 'bg-red-600 text-white animate-pulse'
                    : 'bg-emerald-100 text-emerald-900 hover:bg-emerald-200'
                }`}
              >
                {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Chapter Filter & AI Search Button */}
          <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="relative">
              <label htmlFor="chapter-filter-select" className="sr-only">
                অধ্যায় অনুযায়ী ফিল্টার
              </label>
              <select
                id="chapter-filter-select"
                value={selectedChapter}
                onChange={(e) => handleChapterChange(e.target.value)}
                className="w-full min-h-[48px] appearance-none pl-3 pr-8 py-2.5 rounded-xl border border-stone-200 bg-[#FAFBF9] text-xs sm:text-sm text-stone-800 font-medium focus:outline-none focus:bg-white focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/15 transition-colors cursor-pointer"
              >
                <option value="ALL">সকল অধ্যায়</option>
                {chapters.map((ch) => (
                  <option key={ch.name} value={ch.name}>
                    {ch.name} ({toBengaliDigits(ch.count)})
                  </option>
                ))}
              </select>
              <ChevronDown
                className="w-4 h-4 text-stone-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
            </div>

            <button
              type="button"
              disabled={isAiSearching || !query.trim()}
              onClick={() => void handleAiSmartMatch()}
              className="w-full min-h-[48px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-800 text-white text-sm font-semibold hover:bg-emerald-900 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shadow-xs"
            >
              <Sparkles className="w-4 h-4" />
              {isAiSearching ? 'খুঁজছে...' : 'এআই দিয়ে খুঁজুন'}
            </button>
          </div>
        </div>

        {/* AI Reasoning / Match Banner */}
        {aiReasoning && (
          <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1.5 text-xs sm:text-sm text-emerald-950">
            <div className="flex items-center gap-2 font-semibold">
              <Sparkles className="w-4 h-4 text-emerald-700" />
              <span>এআই অ্যানালিসিস ও ফলাফল:</span>
            </div>
            <p className="leading-relaxed">{aiReasoning}</p>
          </div>
        )}

        {/* Summary Strip */}
        <div className="pt-2 border-t border-stone-100 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-stone-600">
          <div className="flex flex-wrap items-center gap-2 tabular-nums-bn">
            <span className="font-semibold text-emerald-900">
              মোট সংরক্ষিত হাদিস: {toBengaliDigits(hadiths.length)}টি
            </span>
            {(query.trim() || selectedChapter !== 'ALL' || aiMatchedNumbers !== null) && (
              <>
                <span aria-hidden="true" className="text-stone-300">
                  ·
                </span>
                <span>
                  ফলাফল পাওয়া গেছে: <strong className="text-stone-900">{toBengaliDigits(filteredHadiths.length)}টি</strong>
                </span>
              </>
            )}
          </div>

          {(query.trim() || selectedChapter !== 'ALL' || aiMatchedNumbers !== null) && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="text-xs font-medium text-emerald-800 hover:underline cursor-pointer"
            >
              সব ফিল্টার রিসেট করুন
            </button>
          )}
        </div>
      </div>

      {/* Results List */}
      {isLoading ? (
        <div className="bg-white border border-stone-200 rounded-2xl p-10 text-center text-stone-500">
          <p className="text-base font-medium">সংরক্ষিত হাদিস লোড হচ্ছে...</p>
        </div>
      ) : hadiths.length === 0 ? (
        <div className="bg-white border border-stone-200 rounded-2xl p-8 sm:p-12 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-emerald-50 text-emerald-800 flex items-center justify-center mx-auto">
            <BookOpen className="w-6 h-6" />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h2 className="text-lg font-semibold text-stone-900">কোনো হাদিস সংরক্ষিত নেই</h2>
            <p className="text-sm text-stone-600 leading-relaxed">
              সার্চ করতে পিডিএফ বই আপলোড করুন অথবা JSON ফাইল ইমপোর্ট করুন।
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToImport}
            className="inline-flex items-center justify-center min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-800 text-white text-sm font-medium hover:bg-emerald-900 transition-colors cursor-pointer"
          >
            বই আপলোড / ডেটা ইমপোর্ট ট্যাবে যান
          </button>
        </div>
      ) : filteredHadiths.length === 0 ? (
        <div className="bg-white border border-stone-200 rounded-2xl p-8 sm:p-12 text-center space-y-3">
          <h2 className="text-lg font-semibold text-stone-900">কোনো মিল পাওয়া যায়নি</h2>
          <p className="text-sm text-stone-600 max-w-md mx-auto leading-relaxed">
            আপনার অনুসন্ধানকৃত টেস্ট পেপার বা শব্দের সাথে কোনো হাদিস মিলে যায়নি। বানান পরিবর্তন করে আবার চেষ্টা করুন।
          </p>
          <button
            type="button"
            onClick={handleResetFilters}
            className="inline-flex items-center justify-center min-h-[44px] px-4 py-2 rounded-xl border border-stone-200 text-sm font-medium text-stone-700 hover:bg-stone-50 transition-colors cursor-pointer"
          >
            সকল হাদিস দেখুন
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {visibleHadiths.map((hadith) => (
            <HadithCard
              key={hadith.hadith_number}
              hadith={hadith}
              highlightQuery={query}
            />
          ))}

          {filteredHadiths.length > visibleLimit && (
            <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
                className="min-h-[44px] px-6 py-2.5 rounded-xl bg-white border border-stone-200 text-sm font-semibold text-emerald-900 hover:bg-emerald-50/70 hover:border-emerald-700/30 transition-colors cursor-pointer"
              >
                আরও {toBengaliDigits(Math.min(PAGE_SIZE, filteredHadiths.length - visibleLimit))}টি হাদিস দেখুন
              </button>
              <button
                type="button"
                onClick={() => setVisibleLimit(filteredHadiths.length)}
                className="min-h-[44px] px-5 py-2.5 rounded-xl text-sm font-medium text-stone-600 hover:text-stone-900 hover:bg-stone-100 transition-colors cursor-pointer"
              >
                বাকি সব ({toBengaliDigits(filteredHadiths.length - visibleLimit)}টি) একসাথে দেখুন
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
