import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then(() => {
        // Ensure built script/style assets on the current page are cached immediately on first visit
        if (typeof caches !== 'undefined' && navigator.onLine) {
          const assetUrls: string[] = [];
          document
            .querySelectorAll<HTMLScriptElement>('script[src^="/assets/"]')
            .forEach((el) => assetUrls.push(el.getAttribute('src') || ''));
          document
            .querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"][href^="/assets/"]')
            .forEach((el) => assetUrls.push(el.getAttribute('href') || ''));
          const validUrls = assetUrls.filter(Boolean);
          if (validUrls.length > 0) {
            caches
              .open('hadith-sharif-offline-v3')
              .then((cache) => cache.addAll(validUrls))
              .catch(() => undefined);
          }
        }
      })
      .catch(() => undefined);
  });
}

createRoot(document.getElementById('root')!).render(<App />);
