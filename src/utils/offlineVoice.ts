import { env, pipeline } from '@huggingface/transformers';

type AsrPipeline = (
  audio: Float32Array,
  options?: { language?: string; task?: string; chunk_length_s?: number }
) => Promise<{ text?: string } | Array<{ text?: string }>>;

export const OFFLINE_VOICE_CACHE_NAME = 'offline-voice-assets-v1';

const REQUIRED_MODEL_FILES = [
  '/models/whisper-tiny/config.json',
  '/models/whisper-tiny/generation_config.json',
  '/models/whisper-tiny/preprocessor_config.json',
  '/models/whisper-tiny/tokenizer.json',
  '/models/whisper-tiny/tokenizer_config.json',
  '/models/whisper-tiny/vocab.json',
  '/models/whisper-tiny/merges.txt',
  '/models/whisper-tiny/normalizer.json',
  '/models/whisper-tiny/added_tokens.json',
  '/models/whisper-tiny/special_tokens_map.json',
  '/models/whisper-tiny/quantize_config.json',
  '/models/whisper-tiny/onnx/encoder_model_quantized.onnx',
  '/models/whisper-tiny/onnx/decoder_model_merged_quantized.onnx',
  '/ort/ort-wasm-simd-threaded.jsep.mjs',
  '/ort/ort-wasm-simd-threaded.jsep.wasm',
];

const CRITICAL_CHECK_FILES = [
  '/models/whisper-tiny/config.json',
  '/models/whisper-tiny/tokenizer.json',
  '/models/whisper-tiny/onnx/encoder_model_quantized.onnx',
  '/models/whisper-tiny/onnx/decoder_model_merged_quantized.onnx',
  '/ort/ort-wasm-simd-threaded.jsep.mjs',
  '/ort/ort-wasm-simd-threaded.jsep.wasm',
];

let cachedPipeline: AsrPipeline | null = null;
let loadingPromise: Promise<AsrPipeline> | null = null;
let isEnvConfigured = false;

function configureTransformersEnv() {
  if (isEnvConfigured) return;
  isEnvConfigured = true;

  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.localModelPath = '/models/';
  env.useBrowserCache = true;
  env.useWasmCache = true;

  const wasmBackend = env.backends?.onnx?.wasm;
  if (wasmBackend) {
    wasmBackend.numThreads = 1;
    if (typeof window !== 'undefined') {
      wasmBackend.wasmPaths = {
        mjs: `${window.location.origin}/ort/ort-wasm-simd-threaded.jsep.mjs`,
        wasm: `${window.location.origin}/ort/ort-wasm-simd-threaded.jsep.wasm`,
      };
    }
  }
}

export function isOfflineVoiceReady(): boolean {
  return cachedPipeline !== null;
}

export async function hasOfflineModelCached(): Promise<boolean> {
  if (cachedPipeline !== null) return true;
  if (typeof caches === 'undefined') return false;
  try {
    const matches = await Promise.all(
      CRITICAL_CHECK_FILES.map((url) => caches.match(url))
    );
    return matches.every(Boolean);
  } catch {
    return false;
  }
}

export async function precacheAllOfflineVoiceAssets(
  onProgress?: (percent: number, statusText: string) => void
): Promise<void> {
  if (typeof caches === 'undefined') return;
  const cache = await caches.open(OFFLINE_VOICE_CACHE_NAME);

  let completed = 0;
  const total = REQUIRED_MODEL_FILES.length;

  for (const url of REQUIRED_MODEL_FILES) {
    const existing = await caches.match(url);
    if (!existing) {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`ফাইল ডাউনলোড ব্যর্থ: ${url}`);
      }
      await cache.put(url, response.clone());
    }
    completed++;
    const pct = Math.min(85, Math.max(5, Math.round((completed / total) * 85)));
    onProgress?.(pct, `অফলাইন ফাইল সংরক্ষণ হচ্ছে (${completed}/${total})...`);
  }
}

export async function getOfflineTranscriber(
  onProgress?: (percent: number, statusText: string) => void
): Promise<AsrPipeline> {
  if (cachedPipeline) return cachedPipeline;
  if (loadingPromise) return loadingPromise;

  configureTransformersEnv();

  const fileProgressMap = new Map<string, number>();

  loadingPromise = (async () => {
    // If online and any critical files aren't cached yet, cache them reliably first
    const alreadyCached = await hasOfflineModelCached();
    if (!alreadyCached && (typeof navigator === 'undefined' || navigator.onLine)) {
      await precacheAllOfflineVoiceAssets(onProgress);
    }

    onProgress?.(88, 'অফলাইন ভয়েস ইঞ্জিন চালু হচ্ছে...');
    const asr = (await pipeline('automatic-speech-recognition', 'whisper-tiny', {
      dtype: 'q8',
      device: 'wasm',
      progress_callback: (info: { status?: string; file?: string; progress?: number }) => {
        if (info?.file && typeof info.progress === 'number') {
          fileProgressMap.set(info.file, info.progress);
          const vals = Array.from(fileProgressMap.values());
          const avg = vals.reduce((a, b) => a + b, 0) / Math.max(vals.length, 1);
          const mappedPct = Math.min(99, Math.max(88, Math.round(88 + avg * 0.11)));
          onProgress?.(mappedPct, 'অফলাইন ভয়েস ইঞ্জিন প্রস্তুত হচ্ছে...');
        }
      },
    })) as unknown as AsrPipeline;

    cachedPipeline = asr;
    onProgress?.(100, 'অফলাইন ভয়েস প্রস্তুত');
    return asr;
  })().catch((err) => {
    loadingPromise = null;
    throw err;
  });

  return loadingPromise;
}

/**
 * Must be called synchronously inside user tap/click on mobile browsers
 * so Android Chrome / iOS Safari never leaves AudioContext suspended after async steps.
 */
export function createResumedAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  const ctx = new AudioCtx();
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => undefined);
  }
  return ctx;
}

/**
 * Resamples mono Float32 PCM to 16,000 Hz and gently normalizes quiet speech amplitude.
 */
async function prepareAudioForWhisper(
  merged: Float32Array,
  sampleRate: number,
  audioCtx: AudioContext
): Promise<Float32Array> {
  const targetRate = 16000;
  const buffer = audioCtx.createBuffer(1, merged.length, sampleRate);
  buffer.copyToChannel(new Float32Array(merged), 0);

  const targetLength = Math.max(1, Math.ceil(buffer.duration * targetRate));
  const offlineCtx = new OfflineAudioContext(1, targetLength, targetRate);
  const source = offlineCtx.createBufferSource();
  source.buffer = buffer;
  source.connect(offlineCtx.destination);
  source.start(0);

  const rendered = await offlineCtx.startRendering();
  const pcm16k = new Float32Array(rendered.getChannelData(0));

  // Peak normalize if recording was soft so Whisper Tiny recognizes quiet voices clearly
  let peak = 0;
  for (let i = 0; i < pcm16k.length; i++) {
    const abs = Math.abs(pcm16k[i]);
    if (abs > peak) peak = abs;
  }
  if (peak > 0.002 && peak < 0.55) {
    const gain = Math.min(18, 0.65 / peak);
    for (let i = 0; i < pcm16k.length; i++) {
      pcm16k[i] = Math.max(-1, Math.min(1, pcm16k[i] * gain));
    }
  }

  return pcm16k;
}

export interface OfflineRecordingHandle {
  stop: () => void;
  abort: () => void;
}

export interface RecordWithSilenceDetectionOptions {
  audioContext?: AudioContext | null;
  silenceTimeoutMs?: number;
  noSpeechTimeoutMs?: number;
  maxDurationMs?: number;
  onSpeechDetected?: () => void;
  onVolumeChange?: (level: number) => void;
  onComplete: (audio16k: Float32Array) => void;
  onEmpty: () => void;
  onError: (message: string) => void;
}

export async function startOfflineMicRecording(
  options: RecordWithSilenceDetectionOptions
): Promise<OfflineRecordingHandle> {
  const {
    audioContext,
    silenceTimeoutMs = 1200,
    noSpeechTimeoutMs = 5500,
    maxDurationMs = 10000,
    onSpeechDetected,
    onVolumeChange,
    onComplete,
    onEmpty,
    onError,
  } = options;

  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('এই ব্রাউজারে মাইক্রোফোন অ্যাক্সেস পাওয়া যায়নি।');
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const audioCtx = audioContext && audioContext.state !== 'closed' ? audioContext : new AudioCtx();
  if (audioCtx.state === 'suspended') {
    await audioCtx.resume();
  }

  const source = audioCtx.createMediaStreamSource(stream);
  const analyser = audioCtx.createAnalyser();
  analyser.fftSize = 1024;
  source.connect(analyser);

  const processor = audioCtx.createScriptProcessor(4096, 1, 1);
  // Silent GainNode prevents microphone playback/echo through phone speaker
  const silentGain = audioCtx.createGain();
  silentGain.gain.value = 0;
  source.connect(processor);
  processor.connect(silentGain);
  silentGain.connect(audioCtx.destination);

  const chunks: Float32Array[] = [];
  const timeDomainBuf = new Float32Array(analyser.fftSize);

  let hasSpoken = false;
  let lastSoundTime = performance.now();
  const startTime = performance.now();
  let stopped = false;
  let aborted = false;

  // Adaptive ambient noise floor calibration over first ~350ms
  let noiseSamplesSum = 0;
  let noiseSamplesCount = 0;
  let noiseFloor = 0.008;
  const calibrationEndTime = startTime + 350;

  const updateVadState = (rms: number) => {
    const now = performance.now();
    if (now <= calibrationEndTime) {
      noiseSamplesSum += rms;
      noiseSamplesCount++;
      noiseFloor = noiseSamplesSum / Math.max(noiseSamplesCount, 1);
    }

    const speechThreshold = Math.max(0.012, Math.min(0.055, noiseFloor * 2.2));
    const silenceThreshold = Math.max(0.008, Math.min(0.04, noiseFloor * 1.55));

    // Scale 0..100 visual mic level
    const visualLevel = Math.min(100, Math.round((rms / Math.max(speechThreshold * 2.5, 0.04)) * 100));
    onVolumeChange?.(visualLevel);

    if (!hasSpoken && rms > speechThreshold) {
      hasSpoken = true;
      lastSoundTime = now;
      onSpeechDetected?.();
    } else if (hasSpoken && rms > silenceThreshold) {
      lastSoundTime = now;
    }

    if (hasSpoken && now - lastSoundTime >= silenceTimeoutMs) {
      void finish(false);
    } else if (!hasSpoken && now - startTime >= noSpeechTimeoutMs) {
      void finish(false);
    } else if (now - startTime >= maxDurationMs) {
      void finish(false);
    }
  };

  processor.onaudioprocess = (e) => {
    if (stopped) return;
    const input = e.inputBuffer.getChannelData(0);
    chunks.push(new Float32Array(input));

    let sumSq = 0;
    for (let i = 0; i < input.length; i++) {
      sumSq += input[i] * input[i];
    }
    const rms = Math.sqrt(sumSq / Math.max(input.length, 1));
    updateVadState(rms);
  };

  // Watchdog timer guarantees auto-stop on mobile browsers even if onaudioprocess throttles
  const watchdogId = window.setInterval(() => {
    if (stopped) return;
    analyser.getFloatTimeDomainData(timeDomainBuf);
    let sumSq = 0;
    for (let i = 0; i < timeDomainBuf.length; i++) {
      sumSq += timeDomainBuf[i] * timeDomainBuf[i];
    }
    const rms = Math.sqrt(sumSq / Math.max(timeDomainBuf.length, 1));
    updateVadState(rms);
  }, 80);

  const cleanup = () => {
    window.clearInterval(watchdogId);
    processor.onaudioprocess = null;
    try {
      processor.disconnect();
      silentGain.disconnect();
      source.disconnect();
      analyser.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    stream.getTracks().forEach((t) => t.stop());
  };

  const finish = async (wasAborted: boolean) => {
    if (stopped) return;
    stopped = true;
    aborted = wasAborted;

    const sampleRate = audioCtx.sampleRate;
    cleanup();

    if (aborted) {
      void audioCtx.close().catch(() => undefined);
      return;
    }

    if (chunks.length === 0) {
      void audioCtx.close().catch(() => undefined);
      onEmpty();
      return;
    }

    try {
      const totalLen = chunks.reduce((sum, arr) => sum + arr.length, 0);
      const merged = new Float32Array(totalLen);
      let offset = 0;
      for (const arr of chunks) {
        merged.set(arr, offset);
        offset += arr.length;
      }

      // Check overall audio energy in case manual stop was tapped or adaptive threshold missed soft speech
      let peak = 0;
      for (let i = 0; i < merged.length; i++) {
        const abs = Math.abs(merged[i]);
        if (abs > peak) peak = abs;
      }

      if (!hasSpoken && peak < 0.008) {
        void audioCtx.close().catch(() => undefined);
        onEmpty();
        return;
      }

      const audio16k = await prepareAudioForWhisper(merged, sampleRate, audioCtx);
      void audioCtx.close().catch(() => undefined);
      onComplete(audio16k);
    } catch {
      void audioCtx.close().catch(() => undefined);
      onError('অডিও প্রসেস করতে সমস্যা হয়েছে।');
    }
  };

  return {
    stop: () => {
      void finish(false);
    },
    abort: () => {
      void finish(true);
    },
  };
}

function cleanWhisperTranscript(raw: string): string {
  return raw
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\([^)]*(music|silence|blank|noise|সঙ্গীত|নীরবতা)[^)]*\)/gi, ' ')
    .replace(/[।.…]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function transcribeOfflineAudio(
  audio16k: Float32Array,
  language: 'bengali' | 'arabic' = 'bengali',
  onProgress?: (percent: number, statusText: string) => void
): Promise<string> {
  const transcriber = await getOfflineTranscriber(onProgress);
  const result = await transcriber(audio16k, {
    language,
    task: 'transcribe',
    chunk_length_s: 15,
  });

  const rawText = Array.isArray(result)
    ? result.map((r) => r.text ?? '').join(' ')
    : result?.text ?? '';

  return cleanWhisperTranscript(rawText);
}
