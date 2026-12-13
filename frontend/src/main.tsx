import { MotionConfig } from 'motion/react';
import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router';
import { LandingPage } from './pages/landing';
import './styles.css';

const AccountRoutes = lazy(() => import('./auth/account-routes'));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <BrowserRouter>
        <Suspense fallback={<p className="p-8" role="status">Loading account?</p>}>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/*" element={<AccountRoutes />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </MotionConfig>
  </StrictMode>,
);
