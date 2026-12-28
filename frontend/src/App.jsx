import StoreLoader, { RouteLoading } from './components/StoreLoader';
import { useState, useEffect, useRef, useCallback } from 'react';
import { BrowserRouter as Router, Link, Routes, Route, useNavigate, useLocation } from 'react-router-dom';
import BackgroundAnimation from './BackgroundAnimation';
import Navbar from './components/Navbar';
import Home from './pages/Home';
import Products from './pages/Products';
import ProductDetail from './pages/ProductDetail';
import About from './pages/About';
import Contact from './pages/Contact';
import Faq from './pages/Faq';
import Blog from './pages/Blog';
import Press from './pages/Press';
import Policies from './pages/Policies';
import AdminLogin from './pages/AdminLogin';
import AdminDashboard from './pages/AdminDashboard';
import VipClub from './pages/VipClub';
import DeveloperProfile from './pages/DeveloperProfile';
import DeveloperStudio from './pages/DeveloperStudio';
import NotFound from './pages/NotFound';
import Forbidden from './pages/Forbidden';
import Offline from './pages/Offline';
import MaintenanceBreak from './components/MaintenanceBreak';
import OfflineBanner from './components/OfflineBanner';
import Footer from './components/Footer';
import { AuthProvider, useAuth } from './context/AuthContext';
import AuthModal from './components/AuthModal';
import GlobalSearchModal from './components/GlobalSearchModal';
import './storefront.css';
import './App.css';
import './pages/ErrorPage.css';

function AppContent() {
  const location = useLocation();
  const navigate = useNavigate();
  const [modalOpen, setModalOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(() => {
    if (typeof window !== 'undefined') {
      return new URLSearchParams(window.location.search).get('search') === '1';
    }
    return false;
  });

  const [isMaintenance, setIsMaintenance] = useState(false);
  const resumeStore = useCallback(() => setIsMaintenance(false), []);

  // Listen for global maintenance events (Firestore Quota Exhaustion / 503)
  useEffect(() => {
    const handleMaintenance = (e) => {
      setIsMaintenance(Boolean(e.detail));
    };
    window.addEventListener('upperMaintenanceMode', handleMaintenance);
    return () => {
      window.removeEventListener('upperMaintenanceMode', handleMaintenance);
    };
  }, []);

  // History tracking refs for phone & browser Back button support
  const searchHistoryPushedRef = useRef(false);
  const isHandlingPopStateRef = useRef(false);

  const isSwissThemeRoute =
    location.pathname === '/' ||
    location.pathname === '/products' ||
    location.pathname === '/about' ||
    location.pathname === '/faq' ||
    location.pathname === '/contact' ||
    location.pathname.startsWith('/developer') ||
    location.pathname.startsWith('/dev/') ||
    location.pathname.startsWith('/admin') ||
    location.pathname === '/studio';

  // Apply Swiss-Industrial dark theme body class on core storefront routes
  useEffect(() => {
    if (isSwissThemeRoute) {
      document.body.classList.add('swiss-theme-active');
      document.documentElement.setAttribute('data-theme', 'dark');
    } else {
      document.body.classList.remove('swiss-theme-active');
      document.documentElement.removeAttribute('data-theme');
    }
    return () => {
      document.body.classList.remove('swiss-theme-active');
    };
  }, [isSwissThemeRoute]);

  // Auto scroll to top on every navigation route, hash, or search change
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname, location.hash, location.search]);

  // Disable right-click context menu globally across all devices
  useEffect(() => {
    const handleContextMenu = (e) => {
      e.preventDefault();
    };
    document.addEventListener('contextmenu', handleContextMenu);
    return () => document.removeEventListener('contextmenu', handleContextMenu);
  }, []);

  useEffect(() => {
    const handleModalToggle = (e) => {
      setModalOpen(!!e.detail);
    };
    window.addEventListener('modalToggle', handleModalToggle);
    return () => window.removeEventListener('modalToggle', handleModalToggle);
  }, []);

  // Open search and push a history state so phone/browser Back button closes it
  const openSearch = useCallback(() => {
    setIsSearchOpen(true);
    if (!searchHistoryPushedRef.current) {
      window.history.pushState({ upperSearchModal: true }, '');
      searchHistoryPushedRef.current = true;
    }
  }, []);

  // Close search and clean up pushed history state if closed manually
  const closeSearch = useCallback((navigatingOrPopped = false) => {
    setIsSearchOpen(false);
    if (!navigatingOrPopped && searchHistoryPushedRef.current) {
      searchHistoryPushedRef.current = false;
      isHandlingPopStateRef.current = true;
      window.history.back();
      setTimeout(() => {
        isHandlingPopStateRef.current = false;
      }, 120);
    } else {
      searchHistoryPushedRef.current = false;
    }
  }, []);

  // Phone & Browser Back button listener (popstate)
  useEffect(() => {
    const handlePopState = () => {
      if (window.__upperIgnoreNextPopState) {
        return;
      }
      if (isHandlingPopStateRef.current) {
        isHandlingPopStateRef.current = false;
        return;
      }

      if (isSearchOpen) {
        closeSearch(true);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [isSearchOpen, closeSearch]);

  // Global Ctrl+K / Cmd+K listener to open global search from anywhere
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (isSearchOpen) {
          closeSearch();
        } else {
          openSearch();
        }
      }
    };

    const handleOpenSearchEvent = () => openSearch();

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('openGlobalSearch', handleOpenSearchEvent);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('openGlobalSearch', handleOpenSearchEvent);
    };
  }, [isSearchOpen, openSearch, closeSearch]);

  const isAdmin = location.pathname.startsWith('/admin');

  // Track daily site visit (IP + device + visits/day, skips admin routes)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.location.pathname.startsWith('/admin')) return;
    const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:5000').replace(/\/$/, '');

    const sendVisitTrack = async () => {
      let deviceModel = '';
      let platform = '';
      try {
        if (navigator.userAgentData && typeof navigator.userAgentData.getHighEntropyValues === 'function') {
          const hints = await navigator.userAgentData.getHighEntropyValues(['model', 'platform']);
          deviceModel = hints?.model || '';
          platform = hints?.platform || navigator.userAgentData.platform || '';
        }
      } catch (_) {}

      fetch(`${API_BASE}/api/visitors/track`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deviceModel,
          platform: platform || navigator.platform || '',
          userAgent: navigator.userAgent || '',
        }),
        keepalive: true,
      }).catch(() => {});
    };

    sendVisitTrack();
  }, []);
  const exactKnownPaths = [
    '/',
    '/about',
    '/contact',
    '/faq',
    '/blog',
    '/press',
    '/policies',
    '/vip',
    '/vip-club',
    '/developer-studio',
    '/studio',
    '/offline',
  ];
  const isKnownRoute =
    exactKnownPaths.includes(location.pathname) ||
    location.pathname === '/products' ||
    location.pathname.startsWith('/products/') ||
    location.pathname.startsWith('/admin') ||
    location.pathname.startsWith('/developer/') ||
    location.pathname.startsWith('/developers/') ||
    location.pathname.startsWith('/dev/');

  const isErrorRoute =
    !isKnownRoute ||
    location.pathname === '/404' ||
    location.pathname === '/403' ||
    location.pathname === '/forbidden' ||
    location.pathname === '/offline';

  const showFullFooter = !isMaintenance && !isAdmin && !modalOpen && !isErrorRoute;

  return (
    <div className="app-container">
      <OfflineBanner />
      <BackgroundAnimation />
      {!isMaintenance && <Navbar onOpenSearch={openSearch} />}

      {isMaintenance ? (
        <MaintenanceBreak onRecover={resumeStore} />
      ) : (
        <RouteLoading pathname={location.pathname}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/products" element={<Products />} />
            <Route path="/products/:id" element={<ProductDetail />} />
            <Route path="/about" element={<About />} />
            <Route path="/contact" element={<Contact />} />
            <Route path="/faq" element={<Faq />} />
            <Route path="/blog" element={<Blog />} />
            <Route path="/press" element={<Press />} />
            <Route path="/policies" element={<Policies />} />
            <Route path="/admin" element={<AdminLogin />} />
            <Route path="/admin/dashboard" element={<AdminDashboard />} />
            <Route path="/vip" element={<VipClub />} />
            <Route path="/vip-club" element={<VipClub />} />
            <Route path="/developer-studio" element={<DeveloperStudio />} />
            <Route path="/studio" element={<DeveloperStudio />} />
            <Route path="/developer/studio" element={<DeveloperStudio />} />
            <Route path="/dev/studio" element={<DeveloperStudio />} />
            <Route path="/developer/:username" element={<DeveloperProfile />} />
            <Route path="/developers/:username" element={<DeveloperProfile />} />
            <Route path="/dev/:username" element={<DeveloperProfile />} />
            <Route path="/404" element={<NotFound />} />
            <Route path="/403" element={<Forbidden />} />
            <Route path="/forbidden" element={<Forbidden />} />
            <Route path="/offline" element={<Offline />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </RouteLoading>
      )}

      {showFullFooter && <Footer />}
      {!isMaintenance && (
        <>
          <AuthModal />
          <GlobalSearchModal
            isOpen={isSearchOpen}
            onClose={closeSearch}
            onSelectProduct={product => navigate('/products/' + encodeURIComponent(product.id), { replace: true, state: { fromStore: true } })}
          />

        </>
      )}
    </div>
  );
}

function StoreAccess() {
  const { user, sessionReady, logout } = useAuth();
  const { pathname } = useLocation();

  if (!sessionReady) return <StoreLoader label="Checking session" />;
  if (user?.isBanned) {
    if (pathname === '/contact') return <Contact appealOnly />;
    const reason = user.banReason || 'Violation of Upper Store Terms of Service or security policy.';
    return (
      <main
        style={{
          minHeight: '100dvh',
          display: 'grid',
          placeItems: 'center',
          padding: '24px',
          background: '#09090b',
          color: '#fafafa',
          fontFamily: 'var(--font-body)',
        }}
      >
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="restricted-title"
          style={{
            width: '100%',
            maxWidth: '460px',
            background: '#141418',
            border: '1px solid rgba(255, 87, 92, 0.35)',
            borderRadius: '20px',
            padding: '28px',
            boxShadow: '0 24px 64px rgba(0, 0, 0, 0.6)',
            textAlign: 'center',
          }}
        >
          <div
            aria-hidden="true"
            style={{
              width: '48px',
              height: '48px',
              margin: '0 auto 14px',
              borderRadius: '50%',
              display: 'grid',
              placeItems: 'center',
              background: 'rgba(255, 87, 92, 0.12)',
              border: '1px solid rgba(255, 87, 92, 0.35)',
              color: '#ff575c',
            }}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
              <line x1="12" y1="9" x2="12" y2="13" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
          </div>
          <h1 id="restricted-title" style={{ margin: '0 0 8px', fontSize: '24px', fontWeight: 700, letterSpacing: '-0.02em' }}>
            Account Restricted
          </h1>
          <p style={{ margin: '0 0 16px', color: '#b4b4c0', fontSize: '14px', lineHeight: 1.55 }}>
            You cannot access Upper Store pages while your account is restricted.
          </p>
          <div
            style={{
              textAlign: 'left',
              padding: '12px 14px',
              borderRadius: '12px',
              background: 'rgba(255, 87, 92, 0.08)',
              border: '1px solid rgba(255, 87, 92, 0.25)',
              marginBottom: '20px',
            }}
          >
            <div style={{ fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.06em', color: '#ff9a9d', fontWeight: 600, marginBottom: '4px' }}>
              Reason
            </div>
            <div style={{ fontSize: '13.5px', color: '#fafafa', lineHeight: 1.5, overflowWrap: 'anywhere' }}>
              {reason}
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <Link
              to="/contact"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                minHeight: '44px',
                borderRadius: '12px',
                background: 'linear-gradient(135deg, #ff4b52, #d41c28)',
                color: '#ffffff',
                fontWeight: 600,
                fontSize: '14px',
                textDecoration: 'none',
              }}
            >
              Submit an Appeal
            </Link>
            <a
              href="mailto:support@upperstore.dev?subject=Account%20Restriction%20Appeal"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                minHeight: '42px',
                borderRadius: '12px',
                border: '1px solid #30303a',
                background: '#1a1a20',
                color: '#e4e4ec',
                fontWeight: 500,
                fontSize: '13.5px',
                textDecoration: 'none',
              }}
            >
              Email Support: support@upperstore.dev
            </a>
            <button
              type="button"
              onClick={logout}
              style={{
                minHeight: '40px',
                borderRadius: '12px',
                border: 'none',
                background: 'transparent',
                color: '#9e9eaa',
                fontSize: '13px',
                cursor: 'pointer',
              }}
            >
              Sign out
            </button>
          </div>
        </div>
      </main>
    );
  }
  return <AppContent />;
}

function App() {
  return (
    <Router basename={import.meta.env.BASE_URL}>
      <AuthProvider>
        <StoreAccess />
      </AuthProvider>
    </Router>
  );
}

export default App;

