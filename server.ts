import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

function createGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY_MISSING');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const hadithExtractionSchema = {
  type: Type.ARRAY,
  description: 'List of numbered hadiths extracted from the PDF pages.',
  items: {
    type: Type.OBJECT,
    properties: {
      hadith_number: {
        type: Type.INTEGER,
        description: 'Integer hadith number converted from Bengali or Arabic digits (e.g. হাদিস-১২ -> 12).',
      },
      hadith_label: {
        type: Type.STRING,
        description: 'Exact Bengali label for the hadith, e.g. "হাদিস-১", "হাদিস-১২".',
      },
      chapter_name: {
        type: Type.STRING,
        description: 'Bengali chapter title active for this hadith, e.g. "দ্বিতীয় অধ্যায়: সালাম অধ্যায়" or "সালাম অধ্যায়".',
      },
      arabic_text: {
        type: Type.STRING,
        description: 'Full Arabic text of the hadith with all diacritics/harakat preserved accurately.',
      },
      bengali_meaning: {
        type: Type.STRING,
        description: 'Full Bengali translation/meaning found under অনুবাদ: or following the Arabic text.',
      },
      printed_page: {
        type: Type.STRING,
        description: 'The Bengali page number printed on the corner of the book page (NOT the PDF file page index), e.g. "২৭".',
      },
    },
    required: [
      'hadith_number',
      'hadith_label',
      'chapter_name',
      'arabic_text',
      'bengali_meaning',
      'printed_page',
    ],
  },
};

const smartSearchMatchSchema = {
  type: Type.OBJECT,
  description: 'Matched hadith numbers and explanation for test paper query.',
  properties: {
    matched_hadith_numbers: {
      type: Type.ARRAY,
      items: { type: Type.INTEGER },
      description: 'List of hadith numbers (integers) that best match the test paper query.',
    },
    reasoning: {
      type: Type.STRING,
      description: 'Brief explanation in Bengali of why these hadiths matched.',
    },
  },
  required: ['matched_hadith_numbers', 'reasoning'],
};

function buildExtractionPrompt(previousChapter?: string, chunkStart?: number, chunkEnd?: number): string {
  const chapterContext = previousChapter
    ? `If the first hadiths on the opening page appear before a new chapter heading, use this ongoing chapter title: "${previousChapter}". Whenever a new Bengali chapter heading appears (e.g., "তৃতীয় অধ্যায়: ..." or "... অধ্যায়"), switch chapter_name to that new heading for subsequent hadiths.`
    : `Determine the Bengali chapter title from chapter headings visible in these pages (e.g. "দ্বিতীয় অধ্যায়: সালাম অধ্যায়").`;

  return [
    `You are an expert Islamic scholar and Bengali-Arabic book digitization engine.`,
    `Analyze the attached PDF chunk (PDF pages ${chunkStart ?? '?'} to ${chunkEnd ?? '?'}) and extract every complete or clearly numbered hadith.`,
    ``,
    `STRICT EXTRACTION RULES:`,
    `1. Look for numbered hadiths formatted like "হাদিস-১:", "হাদিস-২:", "হাদিস-১২:", etc. (or numbered Arabic/Bengali hadith entries).`,
    `2. hadith_number: Return the integer hadith number (e.g., 1, 2, 12).`,
    `3. hadith_label: Format cleanly as "হাদিস-<বাংলা সংখ্যা>" (e.g., "হাদিস-১", "হাদিস-১২").`,
    `4. chapter_name: Extract the Bengali chapter title (e.g., "সালাম অধ্যায়" or "দ্বিতীয় অধ্যায়: সালাম অধ্যায়"). ${chapterContext}`,
    `5. arabic_text: Extract the FULL Arabic matn and sanad text with all Arabic diacritics (tashkeel/harakat) preserved accurately.`,
    `6. bengali_meaning: Extract the FULL Bengali translation under "অনুবাদ:" (including narrator and source references in parentheses). Do not summarize or truncate.`,
    `7. printed_page: Extract the Bengali page number printed on the corner/header/footer of the book page (e.g., "৩", "২৭", "১০২"). Do NOT use the PDF file page index; read the printed Bengali book page number from the page artwork/corner.`,
    `8. If a page contains only table of contents, cover, preface, or no numbered hadiths, return an empty array [] without fabricating any hadiths.`,
  ].join('\n');
}

async function callGeminiWithRetry(
  ai: GoogleGenAI,
  pdfBase64: string,
  prompt: string,
  maxRetries = 3
) {
  let lastError: unknown;
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: 'application/pdf',
                data: pdfBase64,
              },
            },
            { text: prompt },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: hadithExtractionSchema,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });
      return response;
    } catch (err: unknown) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isRetryable =
        msg.includes('429') ||
        msg.includes('503') ||
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('timeout');
      if (!isRetryable || attempt === maxRetries - 1) {
        throw err;
      }
      const delayMs = 1500 * Math.pow(2, attempt);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '35mb' }));

  app.post('/api/extract-hadiths', async (req, res) => {
    try {
      const { pdfBase64, previousChapter, chunkStart, chunkEnd } = req.body ?? {};
      if (!pdfBase64 || typeof pdfBase64 !== 'string') {
        return res.status(400).json({ error: 'পিডিএফ চাঙ্ক ডেটা পাওয়া যায়নি।' });
      }

      const ai = createGeminiClient();
      const prompt = buildExtractionPrompt(previousChapter, chunkStart, chunkEnd);
      const response = await callGeminiWithRetry(ai, pdfBase64, prompt);

      const rawText = (response.text ?? '[]').trim();
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        return res.status(502).json({
          error: 'এআই থেকে প্রাপ্ত ডেটা সঠিক JSON ফরম্যাটে ছিল না। অনুগ্রহ করে এই অংশটি পুনরায় চেষ্টা করুন।',
        });
      }

      if (!Array.isArray(parsed)) {
        return res.json({ hadiths: [] });
      }

      const cleaned = parsed
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item) => {
          const num = Number(item.hadith_number);
          return {
            hadith_number: Number.isFinite(num) ? Math.trunc(num) : 0,
            hadith_label: String(item.hadith_label ?? '').trim(),
            chapter_name: String(item.chapter_name ?? previousChapter ?? 'অনির্ধারিত অধ্যায়').trim(),
            arabic_text: String(item.arabic_text ?? '').trim(),
            bengali_meaning: String(item.bengali_meaning ?? '').trim(),
            printed_page: String(item.printed_page ?? '').trim(),
          };
        })
        .filter((h) => h.hadith_number > 0 && (h.arabic_text.length > 0 || h.bengali_meaning.length > 0));

      return res.json({ hadiths: cleaned });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      if (message === 'GEMINI_API_KEY_MISSING') {
        return res.status(500).json({
          error: 'সার্ভারে GEMINI_API_KEY কনফিগার করা নেই। Settings > Secrets প্যানেলে API কী সেট করুন।',
        });
      }
      if (message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID') || message.includes('403')) {
        return res.status(403).json({
          error: 'Gemini API কী সঠিক নয় বা অনুমতি নেই। Settings > Secrets প্যানেল পরীক্ষা করুন।',
        });
      }
      if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
        return res.status(429).json({
          error: 'API কোটা সীমা অতিক্রম করেছে। কিছুক্ষণ পর "চালিয়ে যান" বাটনে ক্লিক করে পুনরায় শুরু করুন।',
        });
      }
      return res.status(500).json({
        error: `পিডিএফ প্রসেস করতে সমস্যা হয়েছে: ${message}`,
      });
    }
  });

  // AI Semantic Test Paper Matcher
  app.post('/api/smart-match-hadith', async (req, res) => {
    try {
      const { queryText, hadithsSummary } = req.body ?? {};
      if (!queryText || typeof queryText !== 'string' || !queryText.trim()) {
        return res.status(400).json({ error: 'অনুসন্ধানের জন্য কোনো টেক্সট পাওয়া যায়নি।' });
      }

      const ai = createGeminiClient();
      const prompt = [
        `You are an expert Islamic hadith scholar and semantic search assistant.`,
        `The user is studying from a test paper and has provided a fragment of a hadith (either spoken phonetically in Bengali letters like "আসসালামু আলা মান ইত্তাবা আল হুদা" or typed Arabic/Bengali text from memory or exam questions).`,
        `Given the following list of available hadiths in the database with their numbers, Arabic texts, and Bengali meanings, find which hadith(s) match this query semantically or phonetically (even if spelling/pronunciation varies or has typos).`,
        ``,
        `AVAILABLE HADITHS SUMMARY:`,
        JSON.stringify(hadithsSummary ?? []),
        ``,
        `USER TEST PAPER QUERY / SPOKEN FRAGMENT:`,
        `"${queryText.trim()}"`,
        ``,
        `Return matching hadith numbers (integers) and a helpful reasoning in Bengali.`,
      ].join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: smartSearchMatchSchema,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      const rawText = (response.text ?? '{}').trim();
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        return res.json({ matched_hadith_numbers: [], reasoning: 'সঠিক ফরম্যাটে ফলাফল পাওয়া যায়নি।' });
      }

      const result = parsed as { matched_hadith_numbers?: number[]; reasoning?: string };
      const numbers = Array.isArray(result?.matched_hadith_numbers)
        ? result.matched_hadith_numbers.map(Number).filter((n) => Number.isFinite(n) && n > 0)
        : [];
      const reasoning = typeof result?.reasoning === 'string' ? result.reasoning : '';

      return res.json({ matched_hadith_numbers: numbers, reasoning });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return res.status(500).json({ error: `এআই সার্চ করতে সমস্যা হয়েছে: ${message}` });
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
