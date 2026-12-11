import { env, pipeline } from '@huggingface/transformers';

type AsrPipeline = (
  audio: Float32Array,
  options?: { language?: string; task?: string; chunk_length_s?: number }
) => Promise<{ text?: string } | Array<{ text?: string }>>;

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
    const match = await caches.match('/models/whisper-tiny/onnx/decoder_model_merged_quantized.onnx');
    return Boolean(match);
  } catch {
    return false;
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
    onProgress?.(5, 'অফলাইন ভয়েস মডেল লোড হচ্ছে...');
    const asr = (await pipeline('automatic-speech-recognition', 'whisper-tiny', {
      dtype: 'q8',
      device: 'wasm',
      progress_callback: (info: { status?: string; file?: string; progress?: number }) => {
        if (info?.file && typeof info.progress === 'number') {
          fileProgressMap.set(info.file, info.progress);
          const vals = Array.from(fileProgressMap.values());
          const avg = vals.reduce((a, b) => a + b, 0) / Math.max(vals.length, 1);
          onProgress?.(
            Math.min(98, Math.max(5, Math.round(avg))),
            'অফলাইন ভয়েস ফাইল ক্যাশ করা হচ্ছে...'
          );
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
 * Converts recorded audio Blob/Float32 PCM to 16,000 Hz mono Float32Array required by Whisper.
 */
async function resampleTo16kHz(audioBuffer: AudioBuffer): Promise<Float32Array> {
  const targetRate = 16000;
  const targetLength = Math.max(1, Math.ceil(audioBuffer.duration * targetRate));
  const offlineCtx = new OfflineAudioContext(1, targetLength, targetRate);
  const source = offlineCtx.createBufferSource();
  source.buffer = audioBuffer;
  source.connect(offlineCtx.destination);
  source.start(0);
  const rendered = await offlineCtx.startRendering();
  return rendered.getChannelData(0);
}

export interface OfflineRecordingHandle {
  stop: () => void;
  abort: () => void;
}

export interface RecordWithSilenceDetectionOptions {
  silenceTimeoutMs?: number;
  maxDurationMs?: number;
  onSpeechDetected?: () => void;
  onComplete: (audio16k: Float32Array) => void;
  onEmpty: () => void;
  onError: (message: string) => void;
}

export async function startOfflineMicRecording(
  options: RecordWithSilenceDetectionOptions
): Promise<OfflineRecordingHandle> {
  const {
    silenceTimeoutMs = 1150,
    maxDurationMs = 12000,
    onSpeechDetected,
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
    },
  });

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const audioCtx = new AudioCtx();
  const source = audioCtx.createMediaStreamSource(stream);
  const analyser = audioCtx.createAnalyser();
  analyser.fftSize = 1024;
  source.connect(analyser);

  const chunks: Float32Array[] = [];
  const processor = audioCtx.createScriptProcessor(4096, 1, 1);
  source.connect(processor);
  processor.connect(audioCtx.destination);

  let hasSpoken = false;
  let lastSoundTime = performance.now();
  const startTime = performance.now();
  let stopped = false;
  let aborted = false;

  processor.onaudioprocess = (e) => {
    if (stopped) return;
    const input = e.inputBuffer.getChannelData(0);
    chunks.push(new Float32Array(input));

    // Calculate RMS volume for lightweight Voice Activity Detection
    let sumSq = 0;
    for (let i = 0; i < input.length; i++) {
      sumSq += input[i] * input[i];
    }
    const rms = Math.sqrt(sumSq / input.length);
    const now = performance.now();

    if (rms > 0.015) {
      if (!hasSpoken) {
        hasSpoken = true;
        onSpeechDetected?.();
      }
      lastSoundTime = now;
    }

    if (hasSpoken && now - lastSoundTime >= silenceTimeoutMs) {
      finish(false);
    } else if (now - startTime >= maxDurationMs) {
      finish(false);
    }
  };

  const cleanup = () => {
    try {
      processor.disconnect();
      source.disconnect();
      analyser.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    stream.getTracks().forEach((t) => t.stop());
    void audioCtx.close().catch(() => undefined);
  };

  const finish = async (wasAborted: boolean) => {
    if (stopped) return;
    stopped = true;
    aborted = wasAborted;

    const sampleRate = audioCtx.sampleRate;
    cleanup();

    if (aborted) return;

    if (!hasSpoken || chunks.length === 0) {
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

      const buffer = new AudioBuffer({
        length: merged.length,
        numberOfChannels: 1,
        sampleRate,
      });
      buffer.copyToChannel(merged, 0);

      const audio16k = await resampleTo16kHz(buffer);
      onComplete(audio16k);
    } catch {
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

  if (Array.isArray(result)) {
    return result.map((r) => r.text ?? '').join(' ').trim();
  }
  return (result?.text ?? '').trim();
}
