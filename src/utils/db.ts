import type { Hadith } from '../types/hadith';

const DB_NAME = 'hadith_sharif_db';
const DB_VERSION = 1;
const STORE_HADITHS = 'hadiths';
const STORE_META = 'app_meta';
const SEED_URL = '/assets/aistudio/hadiths_seed_9ac6608a.json';

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_HADITHS)) {
        const store = db.createObjectStore(STORE_HADITHS, { keyPath: 'hadith_number' });
        store.createIndex('chapter_name', 'chapter_name', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB খোলা যায়নি'));
  });
}

function getMeta(db: IDBDatabase, key: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_META, 'readonly');
    const req = tx.objectStore(STORE_META).get(key);
    req.onsuccess = () => resolve(req.result?.value);
    req.onerror = () => reject(req.error);
  });
}

function setMeta(db: IDBDatabase, key: string, value: unknown): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_META, 'readwrite');
    tx.objectStore(STORE_META).put({ key, value });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function readAllFromStore(db: IDBDatabase): Promise<Hadith[]> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_HADITHS, 'readonly');
    const req = tx.objectStore(STORE_HADITHS).getAll();
    req.onsuccess = () => {
      const items = (req.result as Hadith[]) ?? [];
      items.sort((a, b) => a.hadith_number - b.hadith_number);
      resolve(items);
    };
    req.onerror = () => reject(req.error);
  });
}

export function normalizeHadithRecord(raw: unknown): Hadith | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const num = Number(obj.hadith_number);
  if (!Number.isFinite(num) || num <= 0) return null;
  const hadith_number = Math.trunc(num);

  const bnDigits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  const toBn = (n: number) =>
    String(n)
      .split('')
      .map((d) => bnDigits[Number(d)] ?? d)
      .join('');

  const hadith_label =
    typeof obj.hadith_label === 'string' && obj.hadith_label.trim()
      ? obj.hadith_label.trim()
      : `হাদিস-${toBn(hadith_number)}`;

  const chapter_name =
    typeof obj.chapter_name === 'string' && obj.chapter_name.trim()
      ? obj.chapter_name.trim()
      : 'অনির্ধারিত অধ্যায়';

  const arabic_text = typeof obj.arabic_text === 'string' ? obj.arabic_text.trim() : '';
  const bengali_meaning = typeof obj.bengali_meaning === 'string' ? obj.bengali_meaning.trim() : '';
  const printed_page =
    obj.printed_page !== undefined && obj.printed_page !== null
      ? String(obj.printed_page).trim()
      : '';

  if (!arabic_text && !bengali_meaning) return null;

  return {
    hadith_number,
    hadith_label,
    chapter_name,
    arabic_text,
    bengali_meaning,
    printed_page,
  };
}

export async function upsertHadiths(
  items: Hadith[]
): Promise<{ all: Hadith[]; added: number; updated: number }> {
  const db = await openDB();
  const existing = await readAllFromStore(db);
  const existingSet = new Set(existing.map((h) => h.hadith_number));

  let added = 0;
  let updated = 0;

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_HADITHS, 'readwrite');
    const store = tx.objectStore(STORE_HADITHS);

    for (const item of items) {
      const normalized = normalizeHadithRecord(item);
      if (!normalized) continue;
      if (existingSet.has(normalized.hadith_number)) {
        updated++;
      } else {
        added++;
        existingSet.add(normalized.hadith_number);
      }
      store.put(normalized);
    }

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  const all = await readAllFromStore(db);
  return { all, added, updated };
}

export async function getAllHadiths(): Promise<Hadith[]> {
  const db = await openDB();
  return readAllFromStore(db);
}

export async function initAndLoadHadiths(): Promise<Hadith[]> {
  const db = await openDB();
  const existing = await readAllFromStore(db);
  const seeded = await getMeta(db, 'seeded_v1');

  if (existing.length === 0 && !seeded) {
    try {
      const res = await fetch(SEED_URL);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          const valid = data
            .map(normalizeHadithRecord)
            .filter((h): h is Hadith => h !== null);
          if (valid.length > 0) {
            await new Promise<void>((resolve, reject) => {
              const tx = db.transaction(STORE_HADITHS, 'readwrite');
              const store = tx.objectStore(STORE_HADITHS);
              for (const h of valid) {
                store.put(h);
              }
              tx.oncomplete = () => resolve();
              tx.onerror = () => reject(tx.error);
            });
            await setMeta(db, 'seeded_v1', true);
            return readAllFromStore(db);
          }
        }
      }
    } catch {
      // Offline on first launch without cached seed; return empty safely
    }
  }

  return existing;
}

export async function reloadSeedHadiths(): Promise<{ all: Hadith[]; added: number; updated: number }> {
  const res = await fetch(SEED_URL);
  if (!res.ok) {
    throw new Error('ডিফল্ট হাদিস ফাইল লোড করা যায়নি।');
  }
  const data = await res.json();
  if (!Array.isArray(data)) {
    throw new Error('ডিফল্ট হাদিস ফাইল সঠিক ফরম্যাটে নেই।');
  }
  const valid = data
    .map(normalizeHadithRecord)
    .filter((h): h is Hadith => h !== null);
  const result = await upsertHadiths(valid);
  const db = await openDB();
  await setMeta(db, 'seeded_v1', true);
  return result;
}

export async function clearAllHadiths(): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_HADITHS, 'readwrite');
    tx.objectStore(STORE_HADITHS).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  await setMeta(db, 'seeded_v1', true);
}
