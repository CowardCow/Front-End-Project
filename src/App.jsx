
import React, { useEffect } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useDispatch } from 'react-redux';
import { fetchFavorites, resetFavorites } from './redux/favoritesSlice';
import { useAuth } from './context/AuthContext';
import { useWeather } from './context/WeatherContext';

import Navbar from './components/Navbar';
import PortalPage from './pages/PortalPage';
import LocationsPage from './pages/LocationsPage';
import AnalyticsPage from './pages/AnalyticsPage';
import QuickSearchPage from './pages/QuickSearchPage';
import FeedbackPage from './pages/FeedbackPage';
import LoginPage from './pages/LoginPage';
import NotFoundPage from './pages/NotFoundPage';

import ProtectedRoute from './components/ProtectedRoute';
import DbmsModal from './components/DbmsModal';
import ToastContainer from './components/ToastContainer';

export default function App() {
  const dispatch = useDispatch();
  const { currentUserId, authLoading } = useAuth();
  const { serverOnline } = useWeather();

  // Single place that keeps Redux favourites in sync with the logged-in user:
  // load that user's favourites from MySQL on login, clear them on logout.
  useEffect(() => {
    if (authLoading) return;

    if (currentUserId) {
      dispatch(fetchFavorites());
    } else {
      dispatch(resetFavorites());
    }
  }, [currentUserId, authLoading, dispatch]);

  return (
    <div
      style={{
        position: 'relative',
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <div className="circle1" />
      <div className="circle2" />

      <Navbar />

      {!serverOnline && (
        <div
          role="alert"
          style={{
            background: 'rgba(239, 68, 68, 0.15)',
            borderBottom: '1px solid rgba(239, 68, 68, 0.4)',
            color: '#fca5a5',
            textAlign: 'center',
            padding: '8px 16px',
            fontSize: '0.85rem',
            position: 'relative',
            zIndex: 1
          }}
        >
          ⚠️ Cannot reach the database server. Showing cached read-only data — start it with <code>npm run server</code>.
        </div>
      )}

      <main
        style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          position: 'relative',
          zIndex: 1,
        }}
      >
        <Routes>
          <Route path="/" element={<Navigate to="/portal" replace />} />

          <Route
            path="/portal"
            element={
              <ProtectedRoute>
                <PortalPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/locations"
            element={
              <ProtectedRoute>
                <LocationsPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/analytics"
            element={
              <ProtectedRoute>
                <AnalyticsPage />
              </ProtectedRoute>
            }
          />

          <Route path="/quick-search" element={<QuickSearchPage />} />
          <Route
            path="/report"
            element={
              <ProtectedRoute>
                <FeedbackPage />
              </ProtectedRoute>
            }
          />
          <Route path="/login" element={<LoginPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </main>

      <footer
        style={{
          textAlign: 'center',
          padding: '20px 24px',
          color: 'var(--text-sub)',
          fontSize: '0.84rem',
          borderTop: '1px solid var(--card-border)',
          marginTop: 'auto',
          background: 'var(--nav-bg)',
          backdropFilter: 'blur(10px)',
          position: 'relative',
          zIndex: 1,
        }}
      >
        © 2026 Desh Dekho • Chitkara University (25CSE0203 - FEE-II)
      </footer>

      <DbmsModal />
      <ToastContainer />
    </div>
  );
}
