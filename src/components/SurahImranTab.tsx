import React, { useMemo, useState } from 'react';
import {
  BookOpenText,
  CheckCircle2,
  Loader2,
  Mic,
  MicOff,
  Search,
  Volume2,
  X,
} from 'lucide-react';
import { useVoiceSearch } from '../hooks/useVoiceSearch';
import type { SurahAyah } from '../types/surah';
import { toBengaliDigits } from '../utils/hadithSearch';
import { buildSurahSearchIndex, searchSurahAyahs } from '../utils/surahSearch';
import { SurahAyahCard } from './SurahAyahCard';

interface SurahImranTabProps {
  ayahs: SurahAyah[];
  isLoading: boolean;
  loadError: string | null;
  title?: string;
  searchPlaceholder?: string;
  loadingLabel?: string;
}

const PAGE_SIZE = 25;

export const SurahImranTab: React.FC<SurahImranTabProps> = ({
  ayahs,
  isLoading,
  loadError,
  title = 'সূরা আল ইমরান (আয়াত ১–২০০)',
  searchPlaceholder = 'আয়াত নম্বর (যেমন: 2 বা ২), উচ্চারণ (যেমন: আলিফ লাম মিম) বা অনুবাদ লিখুন...',
  loadingLabel = 'সূরা লোড হচ্ছে...',
}) => {
  const [query, setQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState<number>(PAGE_SIZE);

  const searchIndex = useMemo(() => buildSurahSearchIndex(ayahs), [ayahs]);

  const filteredAyahs = useMemo(() => {
    return searchSurahAyahs(searchIndex, query);
  }, [searchIndex, query]);

  const visibleAyahs = useMemo(() => {
    return filteredAyahs.slice(0, visibleLimit);
  }, [filteredAyahs, visibleLimit]);

  const handleQueryChange = (value: string) => {
    setQuery(value);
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
      {/* Search Toolbar */}
      <div className="bg-white border border-stone-200/90 rounded-2xl p-4 sm:p-6 space-y-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BookOpenText className="w-5 h-5 text-emerald-700" />
            <h2 className="text-base sm:text-lg font-bold text-stone-900">
              {title}
            </h2>
          </div>
          <span className="text-xs text-emerald-900 font-medium">
            আরবি · বাংলা উচ্চারণ · অনুবাদ · অফলাইন ভয়েস সার্চ
          </span>
        </div>

        {/* Search Bar + Voice Button */}
        <div className="relative">
          <label htmlFor="surah-search-input" className="sr-only">
            আয়াত নম্বর, বাংলা উচ্চারণ, অনুবাদ বা আরবি লিখে বা বলে খুঁজুন
          </label>
          <Search
            className="w-5 h-5 text-emerald-700/70 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            id="surah-search-input"
            type="text"
            value={query}
            onChange={(e) => {
              clearVoiceError();
              handleQueryChange(e.target.value);
            }}
            placeholder={searchPlaceholder}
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

        {isListening && (
          <div className="px-3.5 py-3 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-emerald-950 font-medium">
              <span>
                {speechHeard
                  ? 'কথা শোনা যাচ্ছে... একটু থামলেই স্বয়ংক্রিয়ভাবে সার্চ হবে।'
                  : 'শুনছি... আয়াতের অংশ বা শব্দ বলুন, থামলেই সার্চ হবে।'}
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

        {/* Summary Strip */}
        <div className="pt-2 border-t border-stone-100 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-stone-600">
          <div className="flex flex-wrap items-center gap-2 tabular-nums-bn">
            <span className="font-semibold text-emerald-900">
              মোট আয়াত: {toBengaliDigits(ayahs.length)}টি
            </span>
            {query.trim() && (
              <>
                <span aria-hidden="true" className="text-stone-300">
                  ·
                </span>
                <span>
                  পাওয়া গেছে:{' '}
                  <strong className="text-stone-900">{toBengaliDigits(filteredAyahs.length)}টি</strong>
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

            {query.trim() && (
              <button
                type="button"
                onClick={() => handleQueryChange('')}
                className="text-xs font-medium text-stone-600 hover:text-stone-900 hover:underline cursor-pointer"
              >
                সার্চ রিসেট
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Bismillah Header */}
      {!query.trim() && ayahs.length > 0 && (
        <div
          dir="rtl"
          lang="ar"
          className="bg-white border border-stone-200/90 rounded-2xl py-4 px-6 text-center font-arabic text-[22px] sm:text-[26px] text-emerald-950"
        >
          بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ
        </div>
      )}

      {/* Results List */}
      {isLoading ? (
        <div className="bg-white border border-stone-200 rounded-2xl p-10 text-center text-stone-500">
          <p className="text-base font-medium">{loadingLabel}</p>
        </div>
      ) : loadError ? (
        <div className="bg-white border border-red-200 rounded-2xl p-8 text-center text-red-800">
          <p className="text-base font-medium">{loadError}</p>
        </div>
      ) : filteredAyahs.length === 0 ? (
        <div className="bg-white border border-stone-200 rounded-2xl p-8 sm:p-12 text-center space-y-3">
          <h2 className="text-lg font-semibold text-stone-900">কোনো আয়াত পাওয়া যায়নি</h2>
          <p className="text-sm text-stone-600 max-w-md mx-auto leading-relaxed">
            আপনার অনুসন্ধানকৃত শব্দ বা আয়াত নম্বরের সাথে কোনো আয়াত মেলেনি। অন্য বানান বা শব্দ দিয়ে চেষ্টা করুন।
          </p>
          <button
            type="button"
            onClick={() => handleQueryChange('')}
            className="inline-flex items-center justify-center min-h-[44px] px-4 py-2 rounded-xl border border-stone-200 text-sm font-medium text-stone-700 hover:bg-stone-50 transition-colors cursor-pointer"
          >
            সব আয়াত দেখুন
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {visibleAyahs.map((ayah) => (
            <SurahAyahCard key={ayah.id} ayah={ayah} highlightQuery={query} />
          ))}

          {filteredAyahs.length > visibleLimit && (
            <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
                className="min-h-[44px] px-6 py-2.5 rounded-xl bg-white border border-stone-200 text-sm font-semibold text-emerald-900 hover:bg-emerald-50/70 hover:border-emerald-700/30 transition-colors cursor-pointer"
              >
                আরও {toBengaliDigits(Math.min(PAGE_SIZE, filteredAyahs.length - visibleLimit))}টি আয়াত দেখুন
              </button>
              <button
                type="button"
                onClick={() => setVisibleLimit(filteredAyahs.length)}
                className="min-h-[44px] px-5 py-2.5 rounded-xl text-sm font-medium text-stone-600 hover:text-stone-900 hover:bg-stone-100 transition-colors cursor-pointer"
              >
                বাকি সব ({toBengaliDigits(filteredAyahs.length - visibleLimit)}টি) একসাথে দেখুন
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
