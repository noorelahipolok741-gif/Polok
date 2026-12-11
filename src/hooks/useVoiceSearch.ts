import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getOfflineTranscriber,
  hasOfflineModelCached,
  isOfflineVoiceReady,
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
  silenceTimeoutMs = 1100,
  lang = 'bn-BD',
}: UseVoiceSearchOptions) {
  const [isListening, setIsListening] = useState(false);
  const [isProcessingVoice, setIsProcessingVoice] = useState(false);
  const [offlineModelProgress, setOfflineModelProgress] = useState<number | null>(null);
  const [offlineModelStatus, setOfflineModelStatus] = useState<string>('');
  const [offlineReady, setOfflineReady] = useState<boolean>(() => isOfflineVoiceReady());
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [activeEngineLabel, setActiveEngineLabel] = useState<string>('');

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const offlineHandleRef = useRef<OfflineRecordingHandle | null>(null);
  const silenceTimerRef = useRef<number | null>(null);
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

  const clearSilenceTimer = useCallback(() => {
    if (silenceTimerRef.current !== null) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
  }, []);

  const stopListening = useCallback(() => {
    clearSilenceTimer();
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
  }, [clearSilenceTimer]);

  useEffect(() => {
    return () => {
      clearSilenceTimer();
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
  }, [clearSilenceTimer]);

  const prepareOfflineModel = useCallback(async () => {
    setVoiceError(null);
    try {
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
          ? `অফলাইন ভয়েস মডেল লোড করা যায়নি: ${err.message}`
          : 'অফলাইন ভয়েস মডেল লোড করা যায়নি।'
      );
    }
  }, []);

  const startOfflineVoice = useCallback(async () => {
    setVoiceError(null);
    setActiveEngineLabel('অফলাইন ভয়েস ইঞ্জিন');

    try {
      // Ensure local Whisper model is loaded & cached before recording if not ready
      if (!isOfflineVoiceReady()) {
        setIsProcessingVoice(true);
        await getOfflineTranscriber((pct, msg) => {
          setOfflineModelProgress(pct);
          setOfflineModelStatus(msg);
        });
        setOfflineReady(true);
        setIsProcessingVoice(false);
      }

      setIsListening(true);
      const handle = await startOfflineMicRecording({
        silenceTimeoutMs,
        maxDurationMs: 12000,
        onComplete: async (audio16k) => {
          setIsListening(false);
          setIsProcessingVoice(true);
          try {
            const text = await transcribeOfflineAudio(audio16k, 'bengali');
            if (text) {
              onResultTextRef.current(text);
            } else {
              setVoiceError('কোনো কথা স্পষ্ট শোনা যায়নি, অনুগ্রহ করে আবার বলুন।');
            }
          } catch (err) {
            setVoiceError(
              err instanceof Error
                ? `অফলাইন ভয়েস শনাক্তকরণ ব্যর্থ: ${err.message}`
                : 'অফলাইন ভয়েস শনাক্তকরণ ব্যর্থ হয়েছে।'
            );
          } finally {
            setIsProcessingVoice(false);
            offlineHandleRef.current = null;
          }
        },
        onEmpty: () => {
          setIsListening(false);
          setIsProcessingVoice(false);
          offlineHandleRef.current = null;
          setVoiceError('কোনো কথা শোনা যায়নি। মাইক্রোফোনের কাছে স্পষ্ট করে বলুন।');
        },
        onError: (msg) => {
          setIsListening(false);
          setIsProcessingVoice(false);
          offlineHandleRef.current = null;
          setVoiceError(msg);
        },
      });

      offlineHandleRef.current = handle;
    } catch (err) {
      setIsListening(false);
      setIsProcessingVoice(false);
      setVoiceError(
        err instanceof Error
          ? err.message
          : 'মাইক্রোফোন চালু করা যায়নি। পারমিশন পরীক্ষা করুন।'
      );
    }
  }, [silenceTimeoutMs]);

  const toggleListening = useCallback(() => {
    setVoiceError(null);

    if (isListening) {
      stopListening();
      return;
    }

    const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    // If offline, or offline engine is already preloaded & preferred, or SpeechRecognition missing: use 100% Offline Whisper Engine!
    if (!isOnline || !SpeechRec) {
      void startOfflineVoice();
      return;
    }

    // Online: try native SpeechRecognition, with automatic fallback to Offline Whisper Engine on network error
    try {
      setActiveEngineLabel('ভয়েস সার্চ');
      const recognition = new SpeechRec();
      recognition.lang = lang;
      recognition.interimResults = true;
      recognition.continuous = true;
      recognition.maxAlternatives = 1;

      latestTranscriptRef.current = '';
      let fellBackToOffline = false;

      recognition.onstart = () => {
        setIsListening(true);
      };

      recognition.onresult = (event: SpeechRecognitionEventLike) => {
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

        clearSilenceTimer();
        silenceTimerRef.current = window.setTimeout(() => {
          stopListening();
        }, silenceTimeoutMs);
      };

      recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
        clearSilenceTimer();
        setIsListening(false);
        if (event?.error === 'network' || event?.error === 'service-not-allowed') {
          fellBackToOffline = true;
          void startOfflineVoice();
        }
      };

      recognition.onend = () => {
        clearSilenceTimer();
        if (!fellBackToOffline && latestTranscriptRef.current) {
          onResultTextRef.current(latestTranscriptRef.current);
        }
        setIsListening(false);
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      void startOfflineVoice();
    }
  }, [clearSilenceTimer, isListening, lang, silenceTimeoutMs, startOfflineVoice, stopListening]);

  return {
    isListening,
    isProcessingVoice,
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
