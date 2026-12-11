import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Loader2,
  Mic,
  MicOff,
  Search,
  Volume2,
  X,
} from 'lucide-react';
import { useVoiceSearch } from '../hooks/useVoiceSearch';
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

  const {
    isListening,
    isProcessingVoice,
    speechHeard,
    micLevel,
    offlineReady,
    offlineModelProgress,
    offlineModelStatus,
    voiceError,
    clearVoiceError,
    toggleListening,
    prepareOfflineModel,
    stopListening,
  } = useVoiceSearch({
    onResultText: (text) => {
      handleQueryChange(text);
    },
    silenceTimeoutMs: 1100,
    lang: 'bn-BD',
  });

  return (
    <section className="space-y-6">
      {/* Lightweight 100% Offline Search & Chapter Filter Toolbar */}
      <div className="bg-white border border-stone-200/90 rounded-2xl p-4 sm:p-5 space-y-3.5 shadow-xs">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
          {/* Search Input + Voice Button */}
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
              onChange={(e) => {
                clearVoiceError();
                handleQueryChange(e.target.value);
              }}
              placeholder="দাগ নম্বর (12 বা ১২), বাংলা বা আরবি শব্দ লিখুন বা বলুন..."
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
                disabled={isProcessingVoice}
                onClick={toggleListening}
                title={isListening ? 'শোনা বন্ধ করুন' : 'মুখে বলে সার্চ করুন (অনলাইন/অফলাইন)'}
                aria-label={isListening ? 'শোনা বন্ধ করুন' : 'মুখে বলে সার্চ করুন'}
                className={`min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg transition-colors cursor-pointer disabled:opacity-60 ${
                  isListening
                    ? 'bg-red-600 text-white'
                    : 'bg-emerald-100 text-emerald-900 hover:bg-emerald-200'
                }`}
              >
                {isProcessingVoice ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : isListening ? (
                  <MicOff className="w-4 h-4" />
                ) : (
                  <Mic className="w-4 h-4" />
                )}
              </button>
            </div>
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

        {/* Voice Feedback & Offline Model Progress */}
        {isListening && (
          <div className="px-3.5 py-3 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-emerald-950 font-medium">
              <span>
                {speechHeard
                  ? 'কথা শোনা যাচ্ছে... একটু থামলেই স্বয়ংক্রিয়ভাবে সার্চ হবে।'
                  : 'শুনছি... এখনই বলুন, কথা থামলে স্বয়ংক্রিয়ভাবে সার্চ হবে।'}
              </span>
              <button
                type="button"
                onClick={stopListening}
                className="px-3 py-1 rounded-lg bg-emerald-800 text-white text-xs font-semibold hover:bg-emerald-900 transition-colors cursor-pointer"
              >
                বলা শেষ / সার্চ করুন
              </button>
            </div>
            <div className="w-full h-1.5 rounded-full bg-emerald-200/70 overflow-hidden">
              <div
                className="h-full bg-emerald-700 transition-all duration-75"
                style={{ width: `${Math.max(6, micLevel)}%` }}
              />
            </div>
          </div>
        )}

        {isProcessingVoice && (
          <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs sm:text-sm text-emerald-900 font-medium flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            <span>{offlineModelStatus || 'অফলাইন ভয়েস প্রসেস হচ্ছে...'}</span>
          </div>
        )}

        {offlineModelProgress !== null && offlineModelProgress < 100 && !isProcessingVoice && (
          <div className="px-3.5 py-2.5 rounded-xl bg-stone-50 border border-stone-200 space-y-1.5 text-xs text-stone-700 tabular-nums-bn">
            <div className="flex items-center justify-between">
              <span>{offlineModelStatus}</span>
              <span className="font-semibold text-emerald-800">
                {toBengaliDigits(offlineModelProgress)}%
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-stone-200 overflow-hidden">
              <div
                className="h-full bg-emerald-700 transition-all duration-200"
                style={{ width: `${offlineModelProgress}%` }}
              />
            </div>
          </div>
        )}

        {voiceError && (
          <div className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200 text-xs sm:text-sm text-red-800">
            {voiceError}
          </div>
        )}

        {/* Summary Strip & Offline Voice Preload Trigger */}
        <div className="pt-3 border-t border-stone-100 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-stone-600">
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
                  ফলাফল পাওয়া গেছে:{' '}
                  <strong className="text-stone-900">{toBengaliDigits(filteredHadiths.length)}টি</strong>
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {!offlineReady ? (
              <button
                type="button"
                disabled={offlineModelProgress !== null && offlineModelProgress < 100}
                onClick={() => void prepareOfflineModel()}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 hover:underline cursor-pointer disabled:opacity-60"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>অফলাইন ভয়েস ক্যাশ করুন</span>
              </button>
            ) : (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-800">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>অফলাইন ভয়েস প্রস্তুত</span>
              </span>
            )}

            {(query.trim() || selectedChapter !== 'ALL') && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="text-xs font-medium text-stone-600 hover:text-stone-900 hover:underline cursor-pointer"
              >
                ফিল্টার রিসেট
              </button>
            )}
          </div>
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
