import React, { useMemo, useState } from 'react';
import { BookOpen, ChevronDown, Search, X } from 'lucide-react';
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

  const searchIndex = useMemo(() => buildSearchIndex(hadiths), [hadiths]);
  const chapters = useMemo(() => extractChapters(hadiths), [hadiths]);

  const filteredHadiths = useMemo(() => {
    return searchIndexedHadiths(searchIndex, query, selectedChapter);
  }, [searchIndex, query, selectedChapter]);

  const visibleHadiths = useMemo(() => {
    return filteredHadiths.slice(0, visibleLimit);
  }, [filteredHadiths, visibleLimit]);

  const handleQueryChange = (value: string) => {
    setQuery(value);
    setVisibleLimit(PAGE_SIZE);
  };

  const handleChapterChange = (value: string) => {
    setSelectedChapter(value);
    setVisibleLimit(PAGE_SIZE);
  };

  const handleResetFilters = () => {
    setQuery('');
    setSelectedChapter('ALL');
    setVisibleLimit(PAGE_SIZE);
  };

  return (
    <section className="space-y-6">
      {/* Search & Chapter Filter Toolbar */}
      <div className="bg-white border border-stone-200/90 rounded-2xl p-4 sm:p-5">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
          {/* Search Input */}
          <div className="lg:col-span-7 relative">
            <label htmlFor="hadith-search-input" className="sr-only">
              দাগ নম্বর অথবা বাংলা ও আরবি শব্দ দিয়ে খুঁজুন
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
              placeholder="দাগ নম্বর (যেমন: 12 বা ১২) অথবা বাংলা/আরবি শব্দ লিখুন..."
              className="w-full min-h-[48px] pl-11 pr-11 py-2.5 rounded-xl border border-stone-200 bg-[#FAFBF9] text-[15px] text-stone-900 placeholder:text-stone-400 focus:outline-none focus:bg-white focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/15 transition-colors"
            />
            {query && (
              <button
                type="button"
                onClick={() => handleQueryChange('')}
                aria-label="সার্চ মুছুন"
                className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Chapter Filter Dropdown */}
          <div className="lg:col-span-5 relative">
            <label htmlFor="chapter-filter-select" className="sr-only">
              অধ্যায় অনুযায়ী ফিল্টার
            </label>
            <select
              id="chapter-filter-select"
              value={selectedChapter}
              onChange={(e) => handleChapterChange(e.target.value)}
              className="w-full min-h-[48px] appearance-none pl-4 pr-10 py-2.5 rounded-xl border border-stone-200 bg-[#FAFBF9] text-[15px] text-stone-800 font-medium focus:outline-none focus:bg-white focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/15 transition-colors cursor-pointer"
            >
              <option value="ALL">
                সকল অধ্যায় ({toBengaliDigits(hadiths.length)}টি হাদিস)
              </option>
              {chapters.map((ch) => (
                <option key={ch.name} value={ch.name}>
                  {ch.name} ({toBengaliDigits(ch.count)}টি)
                </option>
              ))}
            </select>
            <ChevronDown
              className="w-4 h-4 text-stone-500 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
          </div>
        </div>

        {/* Summary Strip */}
        <div className="mt-3.5 pt-3 border-t border-stone-100 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-stone-600">
          <div className="flex flex-wrap items-center gap-2 tabular-nums-bn">
            <span className="font-semibold text-emerald-900">
              মোট সংরক্ষিত হাদিস: {toBengaliDigits(hadiths.length)}টি
            </span>
            {(query.trim() || selectedChapter !== 'ALL') && (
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

          {(query.trim() || selectedChapter !== 'ALL') && (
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
            আপনার অনুসন্ধানকৃত দাগ নম্বর বা শব্দ অনুযায়ী কোনো হাদিস পাওয়া যায়নি। বানান পরিবর্তন করে অথবা অধ্যায় ফিল্টার সরিয়ে আবার চেষ্টা করুন।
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
