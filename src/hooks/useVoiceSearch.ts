import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createResumedAudioContext,
  getOfflineTranscriber,
  hasOfflineModelCached,
  isOfflineVoiceReady,
  precacheAllOfflineVoiceAssets,
  startOfflineMicRecording,
  transcribeOfflineAudio,
  type OfflineRecordingHandle,
} from '../utils/offlineVoice';

interface UseVoiceSearchOptions {
  onResultText: (text: string) => void;
  silenceTimeoutMs?: number;
  lang?: string;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal?: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

export function useVoiceSearch({
  onResultText,
  silenceTimeoutMs = 1200,
  lang = 'bn-BD',
}: UseVoiceSearchOptions) {
  const [isListening, setIsListening] = useState(false);
  const [isProcessingVoice, setIsProcessingVoice] = useState(false);
  const [speechHeard, setSpeechHeard] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [offlineModelProgress, setOfflineModelProgress] = useState<number | null>(null);
  const [offlineModelStatus, setOfflineModelStatus] = useState<string>('');
  const [offlineReady, setOfflineReady] = useState<boolean>(() => isOfflineVoiceReady());
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [activeEngineLabel, setActiveEngineLabel] = useState<string>('');

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const offlineHandleRef = useRef<OfflineRecordingHandle | null>(null);
  const silenceTimerRef = useRef<number | null>(null);
  const onlineWatchdogRef = useRef<number | null>(null);
  const latestTranscriptRef = useRef<string>('');
  const onResultTextRef = useRef(onResultText);

  useEffect(() => {
    onResultTextRef.current = onResultText;
  }, [onResultText]);

  useEffect(() => {
    let active = true;
    void hasOfflineModelCached().then((cached) => {
      if (active && cached) {
        setOfflineReady(true);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const clearTimers = useCallback(() => {
    if (silenceTimerRef.current !== null) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (onlineWatchdogRef.current !== null) {
      window.clearTimeout(onlineWatchdogRef.current);
      onlineWatchdogRef.current = null;
    }
  }, []);

  const stopListening = useCallback(() => {
    clearTimers();
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore
    }
    try {
      offlineHandleRef.current?.stop();
    } catch {
      // Ignore
    }
    setIsListening(false);
    setMicLevel(0);
  }, [clearTimers]);

  useEffect(() => {
    return () => {
      clearTimers();
      try {
        recognitionRef.current?.abort();
      } catch {
        // Ignore
      }
      try {
        offlineHandleRef.current?.abort();
      } catch {
        // Ignore
      }
    };
  }, [clearTimers]);

  const prepareOfflineModel = useCallback(async () => {
    setVoiceError(null);
    try {
      await precacheAllOfflineVoiceAssets((pct, msg) => {
        setOfflineModelProgress(pct);
        setOfflineModelStatus(msg);
      });
      await getOfflineTranscriber((pct, msg) => {
        setOfflineModelProgress(pct);
        setOfflineModelStatus(msg);
      });
      setOfflineReady(true);
      setOfflineModelProgress(100);
      setOfflineModelStatus('অফলাইন ভয়েস প্রস্তুত');
    } catch (err) {
      setOfflineModelProgress(null);
      setOfflineModelStatus('');
      setVoiceError(
        err instanceof Error
          ? `অফলাইন ভয়েস মডেল ক্যাশ করা যায়নি: ${err.message}`
          : 'অফলাইন ভয়েস মডেল ক্যাশ করা যায়নি।'
      );
    }
  }, []);

  const startOfflineVoice = useCallback(
    async (preCreatedAudioCtx?: AudioContext | null) => {
      setVoiceError(null);
      setSpeechHeard(false);
      setMicLevel(0);
      setActiveEngineLabel('অফলাইন ভয়েস ইঞ্জিন');

      try {
        if (!isOfflineVoiceReady()) {
          const cached = await hasOfflineModelCached();
          if (!cached && typeof navigator !== 'undefined' && !navigator.onLine) {
            if (preCreatedAudioCtx && preCreatedAudioCtx.state !== 'closed') {
              void preCreatedAudioCtx.close().catch(() => undefined);
            }
            setVoiceError(
              'অফলাইন ভয়েস ফাইলগুলো এখনো ক্যাশ করা হয়নি। অনলাইনে এসে একবার "অফলাইন ভয়েস ক্যাশ করুন" বাটনে ক্লিক করুন।'
            );
            return;
          }

          setIsProcessingVoice(true);
          setOfflineModelStatus('অফলাইন ভয়েস ইঞ্জিন চালু হচ্ছে...');
          await getOfflineTranscriber((pct, msg) => {
            setOfflineModelProgress(pct);
            setOfflineModelStatus(msg);
          });
          setOfflineReady(true);
          setIsProcessingVoice(false);
        }

        setIsListening(true);
        const handle = await startOfflineMicRecording({
          audioContext: preCreatedAudioCtx,
          silenceTimeoutMs,
          noSpeechTimeoutMs: 5500,
          maxDurationMs: 10000,
          onSpeechDetected: () => {
            setSpeechHeard(true);
          },
          onVolumeChange: (lvl) => {
            setMicLevel(lvl);
          },
          onComplete: async (audio16k) => {
            setIsListening(false);
            setMicLevel(0);
            setIsProcessingVoice(true);
            setOfflineModelStatus('আপনার কথা টেক্সটে রূপান্তর হচ্ছে...');
            try {
              const text = await transcribeOfflineAudio(audio16k, 'bengali');
              if (text) {
                onResultTextRef.current(text);
              } else {
                setVoiceError('কোনো কথা স্পষ্ট শোনা যায়নি, অনুগ্রহ করে মাইক্রোফোনের কাছে পরিষ্কারভাবে বলুন।');
              }
            } catch (err) {
              setVoiceError(
                err instanceof Error
                  ? `অফলাইন ভয়েস শনাক্তকরণ ব্যর্থ: ${err.message}`
                  : 'অফলাইন ভয়েস শনাক্তকরণ ব্যর্থ হয়েছে।'
              );
            } finally {
              setIsProcessingVoice(false);
              setSpeechHeard(false);
              offlineHandleRef.current = null;
            }
          },
          onEmpty: () => {
            setIsListening(false);
            setIsProcessingVoice(false);
            setSpeechHeard(false);
            setMicLevel(0);
            offlineHandleRef.current = null;
            setVoiceError('কোনো কথা শোনা যায়নি। মাইক্রোফোনের কাছে স্পষ্ট করে বলুন।');
          },
          onError: (msg) => {
            setIsListening(false);
            setIsProcessingVoice(false);
            setSpeechHeard(false);
            setMicLevel(0);
            offlineHandleRef.current = null;
            setVoiceError(msg);
          },
        });

        offlineHandleRef.current = handle;
      } catch (err) {
        if (preCreatedAudioCtx && preCreatedAudioCtx.state !== 'closed') {
          void preCreatedAudioCtx.close().catch(() => undefined);
        }
        setIsListening(false);
        setIsProcessingVoice(false);
        setSpeechHeard(false);
        setMicLevel(0);
        setVoiceError(
          err instanceof Error
            ? err.message
            : 'মাইক্রোফোন চালু করা যায়নি। ব্রাউজার পারমিশন পরীক্ষা করুন।'
        );
      }
    },
    [silenceTimeoutMs]
  );

  const toggleListening = useCallback(() => {
    setVoiceError(null);

    if (isListening) {
      stopListening();
      return;
    }

    // Create & resume AudioContext synchronously during user tap so mobile browsers never suspend it
    const audioCtx = createResumedAudioContext();
    const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!isOnline || !SpeechRec) {
      void startOfflineVoice(audioCtx);
      return;
    }

    try {
      setActiveEngineLabel('ভয়েস সার্চ');
      setSpeechHeard(false);
      const recognition = new SpeechRec();
      recognition.lang = lang;
      recognition.interimResults = true;
      recognition.continuous = true;
      recognition.maxAlternatives = 1;

      latestTranscriptRef.current = '';
      let fellBackToOffline = false;
      let gotAnyResult = false;

      recognition.onstart = () => {
        setIsListening(true);
        // If "lie-fi" (navigator.onLine=true but no actual internet) stalls Google Speech API, switch to offline engine
        onlineWatchdogRef.current = window.setTimeout(() => {
          if (!gotAnyResult && !fellBackToOffline) {
            fellBackToOffline = true;
            try {
              recognition.abort();
            } catch {
              // Ignore
            }
            setIsListening(false);
            void startOfflineVoice(audioCtx);
          }
        }, 4500);
      };

      recognition.onresult = (event: SpeechRecognitionEventLike) => {
        gotAnyResult = true;
        setSpeechHeard(true);
        if (onlineWatchdogRef.current !== null) {
          window.clearTimeout(onlineWatchdogRef.current);
          onlineWatchdogRef.current = null;
        }

        let combined = '';
        for (let i = 0; i < event.results.length; i++) {
          const piece = event.results[i]?.[0]?.transcript ?? '';
          if (piece) {
            combined += (combined ? ' ' : '') + piece;
          }
        }
        const cleaned = combined.replace(/\s+/g, ' ').trim();
        if (cleaned) {
          latestTranscriptRef.current = cleaned;
          onResultTextRef.current(cleaned);
        }

        if (silenceTimerRef.current !== null) {
          window.clearTimeout(silenceTimerRef.current);
        }
        silenceTimerRef.current = window.setTimeout(() => {
          stopListening();
        }, silenceTimeoutMs);
      };

      recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
        clearTimers();
        setIsListening(false);
        if (
          event?.error === 'network' ||
          event?.error === 'service-not-allowed' ||
          event?.error === 'no-speech'
        ) {
          fellBackToOffline = true;
          void startOfflineVoice(audioCtx);
        } else {
          if (audioCtx && audioCtx.state !== 'closed') {
            void audioCtx.close().catch(() => undefined);
          }
        }
      };

      recognition.onend = () => {
        clearTimers();
        if (!fellBackToOffline) {
          if (audioCtx && audioCtx.state !== 'closed') {
            void audioCtx.close().catch(() => undefined);
          }
          if (latestTranscriptRef.current) {
            onResultTextRef.current(latestTranscriptRef.current);
          }
          setIsListening(false);
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      void startOfflineVoice(audioCtx);
    }
  }, [clearTimers, isListening, lang, silenceTimeoutMs, startOfflineVoice, stopListening]);

  return {
    isListening,
    isProcessingVoice,
    speechHeard,
    micLevel,
    offlineReady,
    offlineModelProgress,
    offlineModelStatus,
    activeEngineLabel,
    voiceError,
    clearVoiceError: () => setVoiceError(null),
    toggleListening,
    startOfflineVoice,
    prepareOfflineModel,
    stopListening,
  };
}
