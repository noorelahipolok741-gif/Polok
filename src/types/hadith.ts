export interface Hadith {
  hadith_number: number;
  hadith_label: string;
  chapter_name: string;
  arabic_text: string;
  bengali_meaning: string;
  printed_page: string;
}

export interface ChunkExtractionResult {
  hadiths: Hadith[];
  last_chapter_name?: string;
}

export interface ExtractionProgress {
  status: 'idle' | 'splitting' | 'processing' | 'paused' | 'completed' | 'cancelled' | 'error';
  fileName: string;
  totalPages: number;
  startPage: number;
  endPage: number;
  currentChunkStart: number;
  currentChunkEnd: number;
  totalChunks: number;
  completedChunks: number;
  extractedCount: number;
  lastChunkFoundCount: number;
  errorMessage?: string;
}
