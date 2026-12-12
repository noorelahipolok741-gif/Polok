import { useEffect, useState } from 'react';
import { BookMarked, BookOpenText, Search } from 'lucide-react';
import { SearchTab } from './components/SearchTab';
import { SurahImranTab } from './components/SurahImranTab';
import surahBaqarahJson from './data/surah_al_baqarah.json';
import surahImranJson from './data/surah_al_imran.json';
import type { Hadith } from './types/hadith';
import type { SurahAyah } from './types/surah';
import { initAndLoadHadiths } from './utils/db';
import { toBengaliDigits } from './utils/hadithSearch';

type ActiveTab = 'search' | 'surah-baqarah' | 'surah-imran';

const SURAH_BAQARAH_AYAHS: SurahAyah[] = surahBaqarahJson as SurahAyah[];
const SURAH_IMRAN_AYAHS: SurahAyah[] = surahImranJson as SurahAyah[];

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('search');
  const [hadiths, setHadiths] = useState<Hadith[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isOffline, setIsOffline] = useState<boolean>(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  useEffect(() => {
    let active = true;
    initAndLoadHadiths()
      .then((items) => {
        if (active) {
          setHadiths(items);
          setIsLoading(false);
        }
      })
      .catch(() => {
        if (active) {
          setIsLoading(false);
        }
      });

    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      active = false;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAF8] text-stone-900">
      {/* Compact Sticky Top Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-stone-200/90">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-800 text-white flex items-center justify-center shrink-0">
              <BookMarked className="w-5 h-5" />
            </div>
            <h1 className="text-base sm:text-lg font-bold text-stone-900 truncate">
              হাদিস শরিফ সার্চ অ্যাপ
            </h1>
          </div>

          <div className="text-xs sm:text-sm font-semibold text-emerald-900 tabular-nums-bn whitespace-nowrap shrink-0">
            {activeTab === 'surah-baqarah'
              ? `সূরা আল বাকারা: ${toBengaliDigits(SURAH_BAQARAH_AYAHS.length)} আয়াত`
              : activeTab === 'surah-imran'
                ? `সূরা আল ইমরান: ${toBengaliDigits(SURAH_IMRAN_AYAHS.length)} আয়াত`
                : `মোট সংরক্ষিত হাদিস: ${toBengaliDigits(hadiths.length)}টি`}
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-5 sm:py-7 space-y-5">
        {isOffline && (
          <div className="px-4 py-2.5 rounded-xl bg-emerald-900 text-emerald-50 text-xs sm:text-sm font-medium flex items-center justify-between">
            <span>আপনি অফলাইনে আছেন — সংরক্ষিত হাদিস ও সূরা সার্চ সম্পূর্ণ সচল রয়েছে।</span>
          </div>
        )}

        {/* Three Navigation Tabs */}
        <div
          role="tablist"
          aria-label="প্রধান নেভিগেশন"
          className="grid grid-cols-3 gap-1.5 p-1.5 bg-stone-200/70 rounded-2xl border border-stone-200/80"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'search'}
            onClick={() => setActiveTab('search')}
            className={`min-h-[44px] px-2 sm:px-4 py-2.5 rounded-xl text-xs sm:text-[15px] font-semibold flex items-center justify-center gap-1.5 sm:gap-2 transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'search'
                ? 'bg-emerald-800 text-white shadow-xs'
                : 'text-stone-700 hover:text-stone-950 hover:bg-white/60'
            }`}
          >
            <Search className="w-4 h-4 shrink-0" />
            <span>হাদিস সার্চ</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'surah-baqarah'}
            onClick={() => setActiveTab('surah-baqarah')}
            className={`min-h-[44px] px-2 sm:px-4 py-2.5 rounded-xl text-xs sm:text-[15px] font-semibold flex items-center justify-center gap-1.5 sm:gap-2 transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'surah-baqarah'
                ? 'bg-emerald-800 text-white shadow-xs'
                : 'text-stone-700 hover:text-stone-950 hover:bg-white/60'
            }`}
          >
            <BookOpenText className="w-4 h-4 shrink-0" />
            <span>সূরা আল বাকারা</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'surah-imran'}
            onClick={() => setActiveTab('surah-imran')}
            className={`min-h-[44px] px-2 sm:px-4 py-2.5 rounded-xl text-xs sm:text-[15px] font-semibold flex items-center justify-center gap-1.5 sm:gap-2 transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'surah-imran'
                ? 'bg-emerald-800 text-white shadow-xs'
                : 'text-stone-700 hover:text-stone-950 hover:bg-white/60'
            }`}
          >
            <BookOpenText className="w-4 h-4 shrink-0" />
            <span>সূরা আল ইমরান</span>
          </button>
        </div>

        {/* Active Tab View */}
        {activeTab === 'search' ? (
          <SearchTab hadiths={hadiths} isLoading={isLoading} />
        ) : activeTab === 'surah-baqarah' ? (
          <SurahImranTab
            key="surah-baqarah"
            ayahs={SURAH_BAQARAH_AYAHS}
            isLoading={false}
            loadError={null}
            title="সূরা আল বাকারা (আয়াত ১–২৮৬)"
            searchPlaceholder="আয়াত নম্বর (যেমন: 255 বা ২৫৫), উচ্চারণ বা অনুবাদ লিখুন..."
            loadingLabel="সূরা আল বাকারা লোড হচ্ছে..."
          />
        ) : (
          <SurahImranTab
            key="surah-imran"
            ayahs={SURAH_IMRAN_AYAHS}
            isLoading={false}
            loadError={null}
            title="সূরা আল ইমরান (আয়াত ১–২০০)"
            searchPlaceholder="আয়াত নম্বর (যেমন: 2 বা ২), উচ্চারণ (যেমন: আলিফ লাম মিম) বা অনুবাদ লিখুন..."
            loadingLabel="সূরা আল ইমরান লোড হচ্ছে..."
          />
        )}
      </main>

      <footer className="border-t border-stone-200/80 bg-white py-4 px-4 text-center text-xs text-stone-500">
        হাদিস শরিফ সার্চ অ্যাপ · অফলাইন হাদিস, সূরা আল বাকারা ও সূরা আল ইমরান সার্চ
      </footer>
    </div>
  );
}
