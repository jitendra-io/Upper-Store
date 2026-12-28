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
    return (
      <main className="error-page-container">
        <h1 className="error-heading">Account banned</h1>
        <p>Your account cannot access Upper Store.</p>
        <Link to="/contact" className="error-back-btn">Appeal ban</Link>
        <button type="button" className="error-back-btn" onClick={logout}>Sign out</button>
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

