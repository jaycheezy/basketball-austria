import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';
import { I18nProvider } from './i18n.tsx';

function isDevGalleryPath(): boolean {
  const path = window.location.pathname.replace(/\/+$/, '');
  return (
    path === '/__dev/viz' ||
    path === '/__dev/cards' ||
    path === '/dev/viz' ||
    path === '/dev/cards'
  );
}

const DevGallery = import.meta.env.DEV
  ? lazy(() => import('./dev/ShareCardGalleryDev.tsx'))
  : null;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider>
      {import.meta.env.DEV && DevGallery && isDevGalleryPath() ? (
        <Suspense
          fallback={
            <div style={{ padding: 24, color: '#94a3b8', fontSize: 13 }}>
              Loading dev visualization gallery…
            </div>
          }
        >
          <DevGallery />
        </Suspense>
      ) : (
        <App />
      )}
    </I18nProvider>
  </StrictMode>
);
