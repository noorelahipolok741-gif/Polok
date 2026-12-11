import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardPaste,
  Download,
  FileText,
  FileUp,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import type { PDFDocument } from 'pdf-lib';
import type { ExtractionProgress, Hadith } from '../types/hadith';
import { normalizeHadithRecord } from '../utils/db';
import { toBengaliDigits, toEnglishDigits } from '../utils/hadithSearch';
import { extractChunkAsBase64, loadPdfDocument, PDF_CHUNK_SIZE } from '../utils/pdfChunker';

interface ImportTabProps {
  hadiths: Hadith[];
  onUpsertHadiths: (items: Hadith[]) => Promise<{ added: number; updated: number }>;
  onClearAll: () => Promise<void>;
  onReloadSeed: () => Promise<{ added: number; updated: number }>;
}

const INITIAL_PROGRESS: ExtractionProgress = {
  status: 'idle',
  fileName: '',
  totalPages: 0,
  startPage: 1,
  endPage: 0,
  currentChunkStart: 0,
  currentChunkEnd: 0,
  totalChunks: 0,
  completedChunks: 0,
  extractedCount: 0,
  lastChunkFoundCount: 0,
};

export const ImportTab: React.FC<ImportTabProps> = ({
  hadiths,
  onUpsertHadiths,
  onClearAll,
  onReloadSeed,
}) => {
  // PDF Extraction State
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [loadedPdf, setLoadedPdf] = useState<PDFDocument | null>(null);
  const [totalPdfPages, setTotalPdfPages] = useState<number>(0);
  const [rangeStartInput, setRangeStartInput] = useState<string>('1');
  const [rangeEndInput, setRangeEndInput] = useState<string>('');
  const [progress, setProgress] = useState<ExtractionProgress>(INITIAL_PROGRESS);
  const [chunkLogs, setChunkLogs] = useState<string[]>([]);

  const isPausedRef = useRef<boolean>(false);
  const isCancelledRef = useRef<boolean>(false);
  const resumeResolverRef = useRef<(() => void) | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const nextChunkIndexRef = useRef<number>(0);
  const lastChapterRef = useRef<string>('');
  const pdfInputRef = useRef<HTMLInputElement | null>(null);

  // JSON Import / Export State
  const [jsonPasteText, setJsonPasteText] = useState<string>('');
  const [jsonStatus, setJsonStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [confirmClear, setConfirmClear] = useState<boolean>(false);
  const [isBusyJson, setIsBusyJson] = useState<boolean>(false);
  const jsonFileInputRef = useRef<HTMLInputElement | null>(null);

  const appendLog = (line: string) => {
    setChunkLogs((prev) => [line, ...prev].slice(0, 30));
  };

  const handleSelectPdfFile = async (file: File | undefined) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      setProgress({
        ...INITIAL_PROGRESS,
        status: 'error',
        errorMessage: 'অনুগ্রহ করে একটি সঠিক PDF ফাইল নির্বাচন করুন।',
      });
      return;
    }

    setProgress({
      ...INITIAL_PROGRESS,
      status: 'splitting',
      fileName: file.name,
    });
    setChunkLogs([]);

    try {
      const { pdfDoc, totalPages } = await loadPdfDocument(file);
      setSelectedFile(file);
      setLoadedPdf(pdfDoc);
      setTotalPdfPages(totalPages);
      setRangeStartInput('1');
      setRangeEndInput(String(totalPages));
      nextChunkIndexRef.current = 0;
      lastChapterRef.current = '';
      setProgress({
        ...INITIAL_PROGRESS,
        status: 'idle',
        fileName: file.name,
        totalPages,
        startPage: 1,
        endPage: totalPages,
      });
    } catch (err) {
      setLoadedPdf(null);
      setSelectedFile(null);
      setProgress({
        ...INITIAL_PROGRESS,
        status: 'error',
        fileName: file.name,
        errorMessage:
          err instanceof Error
            ? `পিডিএফ লোড করা যায়নি: ${err.message}`
            : 'পিডিএফ ফাইল পড়তে সমস্যা হয়েছে।',
      });
    }
  };

  const waitWhilePaused = async () => {
    if (!isPausedRef.current) return;
    await new Promise<void>((resolve) => {
      resumeResolverRef.current = resolve;
    });
  };

  const runExtractionFromChunk = async (fromChunkIndex: number) => {
    if (!loadedPdf || !selectedFile) return;

    const parsedStart = Math.max(1, Number(toEnglishDigits(rangeStartInput)) || 1);
    const parsedEnd = Math.min(
      totalPdfPages,
      Math.max(parsedStart, Number(toEnglishDigits(rangeEndInput)) || totalPdfPages)
    );

    const chunks: Array<{ start: number; end: number }> = [];
    for (let p = parsedStart; p <= parsedEnd; p += PDF_CHUNK_SIZE) {
      chunks.push({
        start: p,
        end: Math.min(p + PDF_CHUNK_SIZE - 1, parsedEnd),
      });
    }

    isPausedRef.current = false;
    isCancelledRef.current = false;

    setProgress((prev) => ({
      ...prev,
      status: 'processing',
      fileName: selectedFile.name,
      totalPages: totalPdfPages,
      startPage: parsedStart,
      endPage: parsedEnd,
      totalChunks: chunks.length,
      completedChunks: fromChunkIndex,
      extractedCount: fromChunkIndex === 0 ? 0 : prev.extractedCount,
      errorMessage: undefined,
    }));

    for (let i = fromChunkIndex; i < chunks.length; i++) {
      if (isCancelledRef.current) {
        setProgress((prev) => ({ ...prev, status: 'cancelled' }));
        return;
      }

      if (isPausedRef.current) {
        setProgress((prev) => ({ ...prev, status: 'paused' }));
        await waitWhilePaused();
        if (isCancelledRef.current) {
          setProgress((prev) => ({ ...prev, status: 'cancelled' }));
          return;
        }
        setProgress((prev) => ({ ...prev, status: 'processing' }));
      }

      nextChunkIndexRef.current = i;
      const chunk = chunks[i];

      setProgress((prev) => ({
        ...prev,
        status: 'processing',
        currentChunkStart: chunk.start,
        currentChunkEnd: chunk.end,
      }));

      try {
        const pdfBase64 = await extractChunkAsBase64(loadedPdf, chunk.start, chunk.end);
        const controller = new AbortController();
        abortControllerRef.current = controller;

        const response = await fetch('/api/extract-hadiths', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            pdfBase64,
            previousChapter: lastChapterRef.current || undefined,
            chunkStart: chunk.start,
            chunkEnd: chunk.end,
          }),
        });

        const payload = await response.json();
        if (!response.ok) {
          throw new Error(payload?.error || 'সার্ভার থেকে হাদিস এক্সট্র্যাক্ট করতে ব্যর্থ হয়েছে।');
        }

        const extractedList: Hadith[] = Array.isArray(payload?.hadiths) ? payload.hadiths : [];
        if (extractedList.length > 0) {
          await onUpsertHadiths(extractedList);
          const lastItem = extractedList[extractedList.length - 1];
          if (lastItem?.chapter_name) {
            lastChapterRef.current = lastItem.chapter_name;
          }
        }

        nextChunkIndexRef.current = i + 1;

        setProgress((prev) => ({
          ...prev,
          completedChunks: i + 1,
          lastChunkFoundCount: extractedList.length,
          extractedCount: prev.extractedCount + extractedList.length,
        }));

        appendLog(
          `পৃষ্ঠা ${toBengaliDigits(chunk.start)}–${toBengaliDigits(chunk.end)}: ${toBengaliDigits(extractedList.length)}টি হাদিস সংরক্ষিত হয়েছে`
        );
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          setProgress((prev) => ({ ...prev, status: 'cancelled' }));
          return;
        }
        const message =
          err instanceof Error ? err.message : 'অজানা ত্রুটি ঘটেছে।';
        setProgress((prev) => ({
          ...prev,
          status: 'error',
          errorMessage: `পৃষ্ঠা ${toBengaliDigits(chunk.start)}–${toBengaliDigits(chunk.end)} প্রসেস করতে ত্রুটি: ${message}`,
        }));
        appendLog(
          `ত্রুটি (পৃষ্ঠা ${toBengaliDigits(chunk.start)}–${toBengaliDigits(chunk.end)}): ${message}`
        );
        return;
      }
    }

    setProgress((prev) => ({
      ...prev,
      status: 'completed',
    }));
  };

  const handlePause = () => {
    isPausedRef.current = true;
    setProgress((prev) => ({ ...prev, status: 'paused' }));
  };

  const handleResume = () => {
    if (progress.status === 'error') {
      void runExtractionFromChunk(nextChunkIndexRef.current);
      return;
    }
    isPausedRef.current = false;
    setProgress((prev) => ({ ...prev, status: 'processing' }));
    if (resumeResolverRef.current) {
      resumeResolverRef.current();
      resumeResolverRef.current = null;
    }
  };

  const handleCancel = () => {
    isCancelledRef.current = true;
    isPausedRef.current = false;
    abortControllerRef.current?.abort();
    if (resumeResolverRef.current) {
      resumeResolverRef.current();
      resumeResolverRef.current = null;
    }
    setProgress((prev) => ({ ...prev, status: 'cancelled' }));
  };

  // Option B: Export & Import JSON
  const handleExportJson = () => {
    if (hadiths.length === 0) {
      setJsonStatus({
        type: 'error',
        message: 'ডাউনলোড করার মতো কোনো হাদিস সংরক্ষিত নেই।',
      });
      return;
    }
    const sorted = [...hadiths].sort((a, b) => a.hadith_number - b.hadith_number);
    const blob = new Blob([JSON.stringify(sorted, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const dateStr = new Date().toISOString().slice(0, 10);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hadiths-backup-${dateStr}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    setJsonStatus({
      type: 'success',
      message: `${toBengaliDigits(sorted.length)}টি হাদিসের JSON ব্যাকআপ ডাউনলোড শুরু হয়েছে।`,
    });
  };

  const processImportedJsonString = async (raw: string) => {
    setIsBusyJson(true);
    setJsonStatus(null);
    try {
      const parsed = JSON.parse(raw);
      const list: unknown[] | null = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { hadiths?: unknown }).hadiths)
          ? (parsed as { hadiths: unknown[] }).hadiths
          : null;

      if (!list) {
        throw new Error('JSON ডেটা অবশ্যই হাদিসের একটি অ্যারে ([...]) হতে হবে।');
      }

      const valid = list
        .map((item) => normalizeHadithRecord(item))
        .filter((h): h is Hadith => h !== null);

      if (valid.length === 0) {
        throw new Error('প্রদত্ত JSON-এ কোনো বৈধ হাদিস পাওয়া যায়নি।');
      }

      const { added, updated } = await onUpsertHadiths(valid);
      setJsonStatus({
        type: 'success',
        message: `সফলভাবে ইমপোর্ট হয়েছে: নতুন ${toBengaliDigits(added)}টি ও আপডেট ${toBengaliDigits(updated)}টি হাদিস IndexedDB-তে সংরক্ষিত হয়েছে।`,
      });
      setJsonPasteText('');
    } catch (err) {
      setJsonStatus({
        type: 'error',
        message:
          err instanceof Error
            ? `JSON ইমপোর্ট ব্যর্থ: ${err.message}`
            : 'সঠিক JSON ফরম্যাট নয়।',
      });
    } finally {
      setIsBusyJson(false);
    }
  };

  const handleJsonFileUpload = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      await processImportedJsonString(text);
    } catch {
      setJsonStatus({
        type: 'error',
        message: 'ফাইলটি পড়া যায়নি। অনুগ্রহ করে একটি সঠিক .json ফাইল নির্বাচন করুন।',
      });
    }
  };

  const handleReloadSeed = async () => {
    setIsBusyJson(true);
    setJsonStatus(null);
    try {
      const { added, updated } = await onReloadSeed();
      setJsonStatus({
        type: 'success',
        message: `ডিফল্ট বইয়ের ডেটা রিলোড হয়েছে (নতুন ${toBengaliDigits(added)}টি, আপডেট ${toBengaliDigits(updated)}টি)।`,
      });
    } catch (err) {
      setJsonStatus({
        type: 'error',
        message: err instanceof Error ? err.message : 'রিলোড করতে সমস্যা হয়েছে।',
      });
    } finally {
      setIsBusyJson(false);
    }
  };

  const handleConfirmClear = async () => {
    setIsBusyJson(true);
    try {
      await onClearAll();
      setConfirmClear(false);
      setJsonStatus({
        type: 'success',
        message: 'সব সংরক্ষিত হাদিস IndexedDB থেকে মুছে ফেলা হয়েছে।',
      });
    } finally {
      setIsBusyJson(false);
    }
  };

  const isRunning = progress.status === 'processing' || progress.status === 'paused';
  const progressPercent =
    progress.totalChunks > 0
      ? Math.round((progress.completedChunks / progress.totalChunks) * 100)
      : 0;

  return (
    <section className="space-y-6">
      {/* Option A: Smart PDF Chunk Extractor */}
      <div className="bg-white border border-stone-200/90 rounded-2xl p-5 sm:p-7 space-y-6">
        <div className="space-y-1.5">
          <h2 className="text-lg sm:text-xl font-bold text-stone-900">
            অপশন ক: পিডিএফ বই আপলোড ও স্মার্ট এক্সট্র্যাক্টর
          </h2>
          <p className="text-sm text-stone-600 leading-relaxed">
            যেকোনো বড় হাদিস গ্রন্থের PDF (যেমন ৩৭০+ পৃষ্ঠা) আপলোড করলে ব্রাউজারেই স্বয়ংক্রিয়ভাবে ৮ পৃষ্ঠা করে ছোট অংশে ভাগ হয়ে এআই-এর মাধ্যমে হাদিস, আরবি মতন, বাংলা অনুবাদ ও ছাপানো পৃষ্ঠা নম্বরসহ অফলাইন ডেটাবেজে সংরক্ষিত হবে।
          </p>
        </div>

        {/* File Drop / Pick Area */}
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (!isRunning) {
              void handleSelectPdfFile(e.dataTransfer.files?.[0]);
            }
          }}
          className="border-2 border-dashed border-emerald-800/25 hover:border-emerald-700/50 bg-[#F7FAF7] rounded-xl p-6 sm:p-8 text-center transition-colors"
        >
          <input
            ref={pdfInputRef}
            type="file"
            accept="application/pdf,.pdf"
            disabled={isRunning}
            onChange={(e) => {
              void handleSelectPdfFile(e.target.files?.[0]);
              e.target.value = '';
            }}
            className="hidden"
          />

          <div className="w-12 h-12 rounded-xl bg-emerald-800/10 text-emerald-800 flex items-center justify-center mx-auto mb-3">
            <FileUp className="w-6 h-6" />
          </div>

          {selectedFile && totalPdfPages > 0 ? (
            <div className="space-y-2">
              <p className="text-base font-semibold text-stone-900 break-all">
                {selectedFile.name}
              </p>
              <p className="text-sm text-emerald-900 tabular-nums-bn">
                মোট পৃষ্ঠা: <strong>{toBengaliDigits(totalPdfPages)}টি</strong> · প্রতি চাঙ্কে{' '}
                {toBengaliDigits(PDF_CHUNK_SIZE)} পৃষ্ঠা
              </p>
              {!isRunning && (
                <button
                  type="button"
                  onClick={() => pdfInputRef.current?.click()}
                  className="mt-2 inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-lg border border-stone-300 bg-white text-xs sm:text-sm font-medium text-stone-700 hover:bg-stone-50 cursor-pointer"
                >
                  <FileText className="w-4 h-4" />
                  অন্য PDF নির্বাচন করুন
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-sm sm:text-base font-medium text-stone-800">
                এখানে PDF ফাইল টেনে আনুন অথবা ফাইল নির্বাচন করুন
              </p>
              <button
                type="button"
                disabled={progress.status === 'splitting'}
                onClick={() => pdfInputRef.current?.click()}
                className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-800 text-white text-sm font-medium hover:bg-emerald-900 transition-colors cursor-pointer disabled:opacity-60"
              >
                <Upload className="w-4 h-4" />
                {progress.status === 'splitting' ? 'পিডিএফ পড়া হচ্ছে...' : 'PDF ফাইল নির্বাচন করুন'}
              </button>
            </div>
          )}
        </div>

        {/* Page Range & Start / Pause / Resume Controls */}
        {loadedPdf && totalPdfPages > 0 && (
          <div className="p-4 sm:p-5 rounded-xl bg-stone-50 border border-stone-200/80 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
              <div>
                <label
                  htmlFor="pdf-start-page"
                  className="block text-xs font-semibold text-stone-700 mb-1.5"
                >
                  শুরুর PDF পৃষ্ঠা
                </label>
                <input
                  id="pdf-start-page"
                  type="text"
                  disabled={isRunning}
                  value={rangeStartInput}
                  onChange={(e) => setRangeStartInput(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-lg border border-stone-200 bg-white text-sm text-stone-900 tabular-nums-bn focus:outline-none focus:border-emerald-700 disabled:opacity-60"
                />
              </div>
              <div>
                <label
                  htmlFor="pdf-end-page"
                  className="block text-xs font-semibold text-stone-700 mb-1.5"
                >
                  শেষ PDF পৃষ্ঠা (মোট {toBengaliDigits(totalPdfPages)})
                </label>
                <input
                  id="pdf-end-page"
                  type="text"
                  disabled={isRunning}
                  value={rangeEndInput}
                  onChange={(e) => setRangeEndInput(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-lg border border-stone-200 bg-white text-sm text-stone-900 tabular-nums-bn focus:outline-none focus:border-emerald-700 disabled:opacity-60"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                {!isRunning ? (
                  <button
                    type="button"
                    onClick={() => void runExtractionFromChunk(0)}
                    className="w-full sm:w-auto flex-1 inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-800 text-white text-sm font-semibold hover:bg-emerald-900 transition-colors cursor-pointer"
                  >
                    <Play className="w-4 h-4" />
                    এক্সট্র্যাক্ট শুরু করুন
                  </button>
                ) : (
                  <>
                    {progress.status === 'processing' ? (
                      <button
                        type="button"
                        onClick={handlePause}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl bg-amber-600 text-white text-sm font-semibold hover:bg-amber-700 transition-colors cursor-pointer"
                      >
                        <Pause className="w-4 h-4" />
                        বিরতি
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleResume}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl bg-emerald-800 text-white text-sm font-semibold hover:bg-emerald-900 transition-colors cursor-pointer"
                      >
                        <Play className="w-4 h-4" />
                        চালিয়ে যান
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleCancel}
                      className="inline-flex items-center justify-center min-h-[44px] px-4 py-2 rounded-xl border border-stone-300 bg-white text-sm font-medium text-stone-700 hover:bg-stone-100 transition-colors cursor-pointer"
                    >
                      বাতিল
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Live Progress Bar */}
            {progress.status !== 'idle' && (
              <div className="pt-2 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm tabular-nums-bn">
                  <span className="font-semibold text-stone-900">
                    {progress.status === 'processing' &&
                      `পৃষ্ঠা ${toBengaliDigits(progress.currentChunkStart)}–${toBengaliDigits(progress.currentChunkEnd)} প্রসেস হচ্ছে... পাওয়া গেছে ${toBengaliDigits(progress.extractedCount)}টি হাদিস`}
                    {progress.status === 'paused' &&
                      `বিরতিতে আছে (পৃষ্ঠা ${toBengaliDigits(progress.currentChunkStart)}–${toBengaliDigits(progress.currentChunkEnd)}) · এ পর্যন্ত পাওয়া গেছে ${toBengaliDigits(progress.extractedCount)}টি হাদিস`}
                    {progress.status === 'completed' &&
                      `সম্পন্ন হয়েছে! মোট ${toBengaliDigits(progress.extractedCount)}টি হাদিস IndexedDB-তে সংরক্ষিত হয়েছে।`}
                    {progress.status === 'cancelled' &&
                      `প্রক্রিয়া বাতিল করা হয়েছে (ইতিমধ্যে সংরক্ষিত ${toBengaliDigits(progress.extractedCount)}টি হাদিস সুরক্ষিত আছে)।`}
                    {progress.status === 'error' &&
                      `বিরতি/ত্রুটি ঘটেছে (এ পর্যন্ত সংরক্ষিত ${toBengaliDigits(progress.extractedCount)}টি হাদিস)`}
                  </span>
                  <span className="font-semibold text-emerald-800">
                    {toBengaliDigits(progressPercent)}% ({toBengaliDigits(progress.completedChunks)}/
                    {toBengaliDigits(progress.totalChunks)})
                  </span>
                </div>

                <div className="w-full h-3 rounded-full bg-stone-200 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-300 ${
                      progress.status === 'error'
                        ? 'bg-red-600'
                        : progress.status === 'paused'
                          ? 'bg-amber-500'
                          : 'bg-emerald-700'
                    }`}
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>

                {progress.status === 'error' && progress.errorMessage && (
                  <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-start gap-2 text-sm text-red-800">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{progress.errorMessage}</span>
                    </div>
                    <button
                      type="button"
                      onClick={handleResume}
                      className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-1.5 rounded-lg bg-red-700 text-white text-xs font-semibold hover:bg-red-800 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      পুনরায় চেষ্টা করুন
                    </button>
                  </div>
                )}

                {chunkLogs.length > 0 && (
                  <div className="max-h-36 overflow-y-auto rounded-lg bg-white border border-stone-200 p-3 space-y-1 text-xs text-stone-600 tabular-nums-bn">
                    {chunkLogs.map((log, idx) => (
                      <div key={idx}>{log}</div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {progress.status === 'error' && !loadedPdf && progress.errorMessage && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 flex items-center gap-2 text-sm text-red-800">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{progress.errorMessage}</span>
          </div>
        )}
      </div>

      {/* Option B: JSON Import & Export Backup */}
      <div className="bg-white border border-stone-200/90 rounded-2xl p-5 sm:p-7 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <h2 className="text-lg sm:text-xl font-bold text-stone-900">
              অপশন খ: JSON ব্যাকআপ ডাউনলোড ও অফলাইন ইমপোর্ট
            </h2>
            <p className="text-sm text-stone-600 leading-relaxed">
              কোনো এপিআই কল ছাড়াই পূর্ব-এক্সট্র্যাক্ট করা JSON ফাইল ইমপোর্ট করুন অথবা সংরক্ষিত সব হাদিস (.json) ব্যাকআপ হিসেবে ডাউনলোড করুন।
            </p>
          </div>

          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-800 text-white text-sm font-semibold hover:bg-emerald-900 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" />
            Export JSON (ব্যাকআপ ডাউনলোড)
          </button>
        </div>

        {/* Upload JSON File or Paste JSON */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 p-4 rounded-xl bg-[#FAFBF9] border border-stone-200 flex flex-col justify-between gap-4">
            <div className="space-y-1.5">
              <h3 className="text-sm font-semibold text-stone-900">JSON ফাইল আপলোড</h3>
              <p className="text-xs text-stone-600 leading-relaxed">
                কম্পিউটার বা মোবাইল থেকে <code className="text-emerald-900 font-semibold">.json</code> ফাইল নির্বাচন করলে সরাসরি IndexedDB-তে যুক্ত হবে (দাগ নম্বর অনুযায়ী ডুপ্লিকেট বাদ দিয়ে)।
              </p>
            </div>
            <div>
              <input
                ref={jsonFileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={(e) => {
                  void handleJsonFileUpload(e.target.files?.[0]);
                  e.target.value = '';
                }}
                className="hidden"
              />
              <button
                type="button"
                disabled={isBusyJson}
                onClick={() => jsonFileInputRef.current?.click()}
                className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl border border-emerald-800/30 bg-white text-emerald-900 text-sm font-semibold hover:bg-emerald-50 transition-colors cursor-pointer disabled:opacity-60"
              >
                <Upload className="w-4 h-4" />
                JSON ফাইল ইমপোর্ট করুন
              </button>
            </div>
          </div>

          <div className="lg:col-span-7 p-4 rounded-xl bg-[#FAFBF9] border border-stone-200 space-y-3">
            <label
              htmlFor="paste-json-textarea"
              className="block text-sm font-semibold text-stone-900"
            >
              অথবা JSON টেক্সট সরাসরি পেস্ট করুন (Paste JSON)
            </label>
            <textarea
              id="paste-json-textarea"
              rows={4}
              value={jsonPasteText}
              onChange={(e) => setJsonPasteText(e.target.value)}
              placeholder='[{"hadith_number": 1, "hadith_label": "হাদিস-১", "chapter_name": "...", "arabic_text": "...", "bengali_meaning": "...", "printed_page": "৩"}]'
              className="w-full rounded-xl border border-stone-200 bg-white p-3 text-xs sm:text-sm text-stone-800 placeholder:text-stone-400 focus:outline-none focus:border-emerald-700"
            />
            <div className="flex justify-end">
              <button
                type="button"
                disabled={isBusyJson || !jsonPasteText.trim()}
                onClick={() => void processImportedJsonString(jsonPasteText)}
                className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2 rounded-xl bg-stone-900 text-white text-sm font-medium hover:bg-stone-800 transition-colors cursor-pointer disabled:opacity-50"
              >
                <ClipboardPaste className="w-4 h-4" />
                পেস্ট করা JSON সংরক্ষণ করুন
              </button>
            </div>
          </div>
        </div>

        {jsonStatus && (
          <div
            className={`p-3.5 rounded-xl border flex items-center gap-2.5 text-sm ${
              jsonStatus.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-800'
            }`}
          >
            {jsonStatus.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 text-red-700" />
            )}
            <span>{jsonStatus.message}</span>
          </div>
        )}

        {/* Database Maintenance Controls */}
        <div className="pt-4 border-t border-stone-100 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs sm:text-sm text-stone-600 tabular-nums-bn">
            বর্তমানে অফলাইন IndexedDB-তে সংরক্ষিত: <strong className="text-stone-900">{toBengaliDigits(hadiths.length)}টি হাদিস</strong>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={isBusyJson}
              onClick={() => void handleReloadSeed()}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-stone-200 bg-white text-xs sm:text-sm font-medium text-stone-700 hover:bg-stone-50 transition-colors cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              ডিফল্ট ৩০৫টি হাদিস রিলোড
            </button>

            {!confirmClear ? (
              <button
                type="button"
                disabled={isBusyJson || hadiths.length === 0}
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-red-200 bg-white text-xs sm:text-sm font-medium text-red-700 hover:bg-red-50 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                সব ডেটা মুছুন
              </button>
            ) : (
              <div className="flex items-center gap-2 bg-red-50 border border-red-200 rounded-xl px-3 py-1.5">
                <span className="text-xs font-medium text-red-900">নিশ্চিত?</span>
                <button
                  type="button"
                  disabled={isBusyJson}
                  onClick={() => void handleConfirmClear()}
                  className="px-2.5 py-1 rounded-lg bg-red-700 text-white text-xs font-semibold hover:bg-red-800 cursor-pointer"
                >
                  হ্যাঁ, মুছুন
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="px-2.5 py-1 rounded-lg bg-white border border-stone-200 text-xs font-medium text-stone-700 hover:bg-stone-50 cursor-pointer"
                >
                  না
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
