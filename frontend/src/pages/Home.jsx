import { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import ProductDetailModal from '../components/ProductDetailModal';
import { useAuth } from '../context/AuthContext';
import { getProductDownloadCount, formatDownloadCount } from '../utils/downloadTracker';
import logoImg from '../assets/logo.jpg';
import './KageTheme.css';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000';

// Session-cached live telemetry so returning to Home never flashes loading states
let cachedHomeTelemetry = null;

const loadExternalScript = (src) =>
  new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[data-kage-src="${src}"]`);
    if (existing) {
      if (existing.dataset.loaded === 'true') {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', (err) => reject(err), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = false;
    script.dataset.kageSrc = src;
    script.onload = () => {
      script.dataset.loaded = 'true';
      resolve();
    };
    script.onerror = (err) => reject(err);
    document.head.appendChild(script);
  });

const GLOW_PRESETS = [
  '--gx:80.2%; --gy:23.9%; --gr:22%; --gt:6.1s; --gt2:9.7s; --gc1:rgba(255,142,108,.50); --gc2:rgba(212,56,38,.24)',
  '--gx:70.5%; --gy:47.2%; --gr:14%; --gt:3.7s; --gt2:5.3s; --gc1:rgba(255,198,124,.62); --gc2:rgba(226,118,40,.30)',
  '--gx:48.0%; --gy:16.8%; --gr:20%; --gt:7.3s; --gt2:11.2s; --gc1:rgba(255,138,104,.52); --gc2:rgba(208,54,36,.24)',
];

const parseGlowVars = (str) => {
  const obj = {};
  str.split(';').forEach((pair) => {
    const [k, v] = pair.split(':').map((s) => s.trim());
    if (k && v) obj[k] = v;
  });
  return obj;
};

const Home = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const rootRef = useRef(null);
  const engineRef = useRef(null);

  const [products, setProducts] = useState(() => cachedHomeTelemetry?.products || []);
  const [loadingProducts, setLoadingProducts] = useState(() => !Boolean(cachedHomeTelemetry));
  const [healthStatus, setHealthStatus] = useState(() => cachedHomeTelemetry?.healthStatus || 'Checking');
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [showPreloader] = useState(() => typeof window !== 'undefined' && !window.__upperKagePersistent);

  // Embedded contact form state (real POST /api/contact)
  const [contactForm, setContactForm] = useState({
    name: '',
    email: '',
    message: '',
  });
  const [contactSubmitting, setContactSubmitting] = useState(false);
  const [contactError, setContactError] = useState('');
  const [contactSuccess, setContactSuccess] = useState('');

  useEffect(() => {
    if (user) {
      setContactForm((prev) => ({
        ...prev,
        name: prev.name || user.displayName || user.email?.split('@')[0] || '',
        email: prev.email || user.email || '',
      }));
    }
  }, [user]);

  // Fetch 100% real catalog & API health status
  useEffect(() => {
    let active = true;

    const loadLiveData = async () => {
      try {
        const [healthRes, prodRes] = await Promise.allSettled([
          fetch(`${API_BASE}/api/health`),
          fetch(`${API_BASE}/api/products`),
        ]);
        if (!active) return;

        if (healthRes.status === 'fulfilled' && healthRes.value.ok) {
          setHealthStatus('Online');
        } else {
          setHealthStatus('Offline');
        }

        const resolvedHealth =
          (healthRes.status === 'fulfilled' && healthRes.value.ok) ||
          (prodRes.status === 'fulfilled' && prodRes.value.ok)
            ? 'Online'
            : 'Offline';

        if (prodRes.status === 'fulfilled' && prodRes.value.ok) {
          const data = await prodRes.value.json();
          const list = Array.isArray(data) ? data : [];
          setProducts(list);
          setHealthStatus(resolvedHealth);
          cachedHomeTelemetry = { products: list, healthStatus: resolvedHealth };
        } else {
          setProducts([]);
        }
      } catch (_) {
        if (active) {
          setHealthStatus('Offline');
          if (!cachedHomeTelemetry) setProducts([]);
        }
      } finally {
        if (active) setLoadingProducts(false);
      }
    };

    loadLiveData();
    return () => {
      active = false;
    };
  }, []);

  // Mount or instantaneously resume persistent Three.js Kage Sanctuary Engine
  useEffect(() => {
    let cancelled = false;

    const initWorld = async () => {
      try {
        if (window.__upperKagePersistent) {
          engineRef.current = window.__upperKagePersistent;
          engineRef.current.resume(rootRef.current);
          return;
        }

        if (!window.THREE) {
          await loadExternalScript('/landing-pages/secret-pathways-assets/three.min.js');
        }
        if (!window.UpperKageEngine) {
          await loadExternalScript('/kage-upper-engine.js');
        }
        if (cancelled || !rootRef.current || !window.UpperKageEngine) return;

        if (!window.__upperKagePersistent) {
          window.__upperKagePersistent = window.UpperKageEngine.mount({
            word: 'UPPER',
            root: rootRef.current,
            chapterNames: ['Gate', 'Architecture', 'Catalog', 'Ecosystem', 'Contact'],
          });
        } else {
          window.__upperKagePersistent.resume(rootRef.current);
        }
        engineRef.current = window.__upperKagePersistent;
      } catch (err) {
        console.warn('Sanctuary Three.js initialization fallback active:', err);
        rootRef.current?.classList.add('no-webgl');
        const pre = rootRef.current?.querySelector('#pre');
        if (pre) pre.classList.add('done');
        rootRef.current?.querySelectorAll('[data-rv], .mask-line').forEach((el) => el.classList.add('rv-in'));
      }
    };

    initWorld();
    return () => {
      cancelled = true;
      document.body.classList.remove('is-locked');
      if (engineRef.current) {
        engineRef.current.pause();
      }
    };
  }, []);

  // Re-measure scroll camera anchors and attach reveals whenever live products finish loading
  useEffect(() => {
    if (!loadingProducts && engineRef.current) {
      const timer = setTimeout(() => {
        engineRef.current?.remeasure();
        engineRef.current?.refreshReveals?.();
      }, 60);
      return () => clearTimeout(timer);
    }
  }, [loadingProducts, products.length]);

  const scrollToChapter = (id) => {
    const target = document.getElementById(id);
    if (target) {
      window.scrollTo({ top: Math.max(0, target.offsetTop - 68), behavior: 'smooth' });
    }
  };

  const verifiedCount = products.filter((p) =>
    Boolean(p.sha256 || p.fileHash || p.githubReleaseUrl || p.downloadUrl || (p.apkFile && p.apkFile !== '#') || p.apkUrl || p.exeUrl)
  ).length;

  const totalDownloads = products.reduce(
    (sum, p) => sum + getProductDownloadCount(p.id || p._id, p.downloadCount || 0),
    0
  );

  const featuredProducts = products.slice(0, 3);

  const handleContactSubmit = async (e) => {
    e.preventDefault();
    setContactError('');
    setContactSuccess('');

    const cleanName = contactForm.name.trim();
    const cleanEmail = contactForm.email.trim().toLowerCase();
    const cleanMessage = contactForm.message.trim();

    if (cleanName.length < 2 || cleanName.length > 100) {
      setContactError('Name must be between 2 and 100 characters.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setContactError('Please enter a valid email address.');
      return;
    }
    if (cleanMessage.length < 10 || cleanMessage.length > 3000) {
      setContactError('Message must be between 10 and 3000 characters.');
      return;
    }

    setContactSubmitting(true);
    try {
      const res = await fetch(`${API_BASE}/api/contact`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: cleanName,
          email: cleanEmail,
          message: cleanMessage,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || 'Failed to submit form.');
      }
      setContactSuccess(data.message || 'Thank you! Your message has been sent.');
      setContactForm((prev) => ({ ...prev, message: '' }));
    } catch (err) {
      setContactError(err.message || 'Unable to reach backend API right now.');
    } finally {
      setContactSubmitting(false);
    }
  };

  return (
    <div
      ref={rootRef}
      className="kage-upper-root"
      data-layout-hero="b"
      data-layout-story="b"
      data-layout-gallery="b"
      data-layout-curriculum="b"
      data-layout-closing="b"
    >
      <div className="cur-dot" id="cursor" />

      {/* Preloader (plays only once on initial cold visit to Sanctuary) */}
      {showPreloader && (
        <div id="pre">
          <div className="pre-in">
            <div className="pre-mark">
              <svg viewBox="0 0 44 44" fill="none" aria-hidden="true">
                <circle cx="22" cy="24" r="9.5" stroke="#e0231c" strokeWidth="1.2" />
                <path d="M6 12h32M9.5 17h25M22 8v28" stroke="#dfe7e0" strokeWidth="1.2" />
              </svg>
            </div>
            <div className="pre-jp">UPPER STORE</div>
            <div className="pre-bar"><i id="pre-fill" /></div>
            <div className="pre-meta">
              <span>Initializing Sanctuary Engine</span><b><span id="pre-pct">0</span>%</b>
            </div>
          </div>
        </div>
      )}

      <div className="page" id="top">
        {/* ============================================================ HERO (Chapter 00) */}
        <section className="hero" id="hero" data-cam="0">
          <div className="hero-top">
            <div className="eyebrow" data-rv="fade">
              <span className="dot" /> Chapter 00 — Upper Store Platform
            </div>
            <h1 className="display h-hero">
              <span className="mask-line"><span>Where code</span></span>
              <span className="mask-line"><span>reveals its</span></span>
              <span className="mask-line"><span>craft.</span></span>
            </h1>
            <p className="hero-sub body" data-rv="up">
              Curated desktop utilities, verified Android releases, and direct developer distribution with SHA-256 binary integrity.
            </p>
            <div className="hero-cta-row" data-rv="up">
              <Link to="/products" className="hero-btn-primary" data-cursor>
                <span>Explore Catalog</span>
              </Link>
              <Link to="/developer-studio" className="hero-btn-ghost" data-cursor>
                <span>Developer Studio</span>
              </Link>
            </div>
          </div>

          <div className="hero-spacer" />

          <div className="hero-foot">
            <div className="hero-cue" data-rv="fade">
              <span>Scroll to enter</span><span className="track"><i /></span>
            </div>
            <div className="chapters" id="chips">
              <div className="chip" data-chip="0" data-rv="up" data-cursor onClick={() => scrollToChapter('home-about')}>
                <span className="num">01</span>
                <span className="tx">
                  <b>Architecture</b>
                  <p>SHA-256 verification and real system status.</p>
                </span>
              </div>
              <div className="chip" data-chip="1" data-rv="up" data-cursor onClick={() => scrollToChapter('home-products')}>
                <span className="num">02</span>
                <span className="tx">
                  <b>Live Catalog</b>
                  <p>Published applications synced from the database.</p>
                </span>
              </div>
              <div className="chip" data-chip="2" data-rv="up" data-cursor onClick={() => scrollToChapter('home-ecosystem')}>
                <span className="num">03</span>
                <span className="tx">
                  <b>Ecosystem</b>
                  <p>Developer Studio, VIP Club, Blog, Press &amp; FAQ.</p>
                </span>
              </div>
              <div className="chip" data-chip="3" data-rv="up" data-cursor onClick={() => scrollToChapter('home-contact')}>
                <span className="num">04</span>
                <span className="tx">
                  <b>Contact</b>
                  <p>Reach the team directly or submit inquiries.</p>
                </span>
              </div>
            </div>
          </div>

          <a
            className="peek"
            href="#home-products"
            data-view="3"
            data-rv="fade"
            data-cursor
            aria-label="Jump to live catalog releases"
          >
            <span className="peek-fr" data-frame />
            <span className="peek-play">
              <svg viewBox="0 0 22 22" fill="none">
                <path d="M8 5.6 16.4 11 8 16.4z" fill="#dfe7e0" />
              </svg>
            </span>
            <span className="peek-cap">
              <b className="jp">LIVE</b>
              <i>{loadingProducts ? 'Syncing releases' : `${products.length} Published Releases`}</i>
            </span>
          </a>

          <div className="word-fb" aria-hidden="true">UPPER</div>

          <div className="hero-side" data-rv="up">
            <span className="v">UPPER STORE</span>
          </div>
        </section>

        {/* ============================================================ CHAPTER I · ABOUT & REAL TELEMETRY */}
        <section className="sec" id="home-about" data-cam="1">
          <div className="fg" data-fg="gate" aria-hidden="true">
            <span className="fg-el fg-wall" data-fg-in="left">
              <img src="/landing-pages/secret-pathways-assets/foreground/png/temple-wall.webp" alt="" width="1536" height="884" loading="lazy" decoding="async" />
            </span>
            <span className="fg-el fg-pine" data-fg-in="right">
              <img src="/landing-pages/secret-pathways-assets/foreground/png/pine-tree.webp" alt="" width="1024" height="1438" loading="lazy" decoding="async" />
            </span>
            <span className="fg-el fg-grass" data-fg-in="up">
              <img src="/landing-pages/secret-pathways-assets/foreground/png/tall-grass.webp" alt="" width="1717" height="916" loading="lazy" decoding="async" />
            </span>
          </div>

          <div className="sec-head" data-rv="fade">
            <span className="k"><b>01</b> — About Upper Store</span>
            <span className="rule" />
            <span className="k">ARCHITECTURE</span>
          </div>

          <div className="gate-grid">
            <h2 className="display h-sec" data-rv="up">
              Verified binaries, edge speed, one direct store.
            </h2>
            <div className="gate-copy">
              <p className="lead" data-rv="up">
                Upper Store delivers standalone Android packages (.apk), Windows executables (.exe), and developer utilities directly from official GitHub Release mirrors with cryptographic SHA-256 inspection.
              </p>
              <p className="body" data-rv="up">
                Media and screenshots route through global ImageKit edge caching while downloads stream straight from verified releases without bloatware or ad wrappers.
              </p>
              <Link className="arrowlink" to="/about" data-rv="fade" data-cursor>
                <span>About &amp; Architecture</span>
                <span className="ar">
                  <svg viewBox="0 0 14 14" fill="none">
                    <path d="M3 11 11 3M5 3h6v6" stroke="#dfe7e0" strokeWidth="1.3" />
                  </svg>
                </span>
              </Link>
            </div>
          </div>

          <div className="gate-stats" data-rv="up">
            <div>
              <b>{loadingProducts ? '--' : products.length}</b>
              <span>Live Releases</span>
            </div>
            <div>
              <b className={healthStatus === 'Online' ? 'gate-stat-online' : healthStatus === 'Offline' ? 'gate-stat-offline' : ''}>
                {healthStatus}
              </b>
              <span>Backend API</span>
            </div>
            <div>
              <b>{loadingProducts ? '--' : verifiedCount}</b>
              <span>Verified Binaries</span>
            </div>
            <div>
              <b>{loadingProducts ? '--' : formatDownloadCount(totalDownloads)}</b>
              <span>Total Downloads</span>
            </div>
          </div>
        </section>

        {/* ============================================================ CHAPTER II · LIVE PRODUCTS */}
        <section className="sec" id="home-products" data-cam="2">
          <div className="fg" data-fg="pathways" aria-hidden="true">
            <span className="fg-el fg-sakura fg-el--sway" data-fg-in="left">
              <img src="/landing-pages/secret-pathways-assets/foreground/png/sakura-branch.webp" alt="" width="1536" height="1024" loading="lazy" decoding="async" />
            </span>
            <span className="fg-el fg-leaves fg-el--sway" data-fg-in="right">
              <img src="/landing-pages/secret-pathways-assets/foreground/png/maple-leaves.webp" alt="" width="1536" height="1024" loading="lazy" decoding="async" />
            </span>
            <span className="fg-el fg-lantern" data-fg-in="up">
              <img src="/landing-pages/secret-pathways-assets/foreground/png/stone-lantern.webp" alt="" width="1024" height="1499" loading="lazy" decoding="async" />
            </span>
            <span className="fg-el fg-bush" data-fg-in="up">
              <img src="/landing-pages/secret-pathways-assets/foreground/png/garden-bush.webp" alt="" width="1717" height="876" loading="lazy" decoding="async" />
            </span>
          </div>

          <div className="sec-head" data-rv="fade">
            <span className="k"><b>02</b> — Published Releases</span>
            <span className="rule" />
            <span className="k">LIVE CATALOG</span>
          </div>

          {loadingProducts ? (
            <div className="cards-empty" data-rv="up">
              <p>Fetching live published releases from the Upper Store database...</p>
            </div>
          ) : featuredProducts.length === 0 ? (
            <div className="cards-empty" data-rv="up">
              <p>
                {healthStatus === 'Offline'
                  ? 'Backend API is currently unreachable. Start the backend service to display live database releases.'
                  : 'No published products exist in the catalog database yet.'}
              </p>
              <Link className="arrowlink" to="/products" data-cursor>
                <span>Open Products Catalog</span>
                <span className="ar">
                  <svg viewBox="0 0 14 14" fill="none">
                    <path d="M3 11 11 3M5 3h6v6" stroke="#dfe7e0" strokeWidth="1.3" />
                  </svg>
                </span>
              </Link>
            </div>
          ) : (
            <div className="cards" id="cards">
              {featuredProducts.map((product, idx) => {
                const pid = product.id || product._id;
                const imgSrc = product.image || product.logo || logoImg;
                const dlCount = formatDownloadCount(getProductDownloadCount(pid, product.downloadCount || 0));
                const glowStyle = parseGlowVars(GLOW_PRESETS[idx % GLOW_PRESETS.length]);

                return (
                  <article
                    key={pid || idx}
                    className="card"
                    data-rv="up"
                    data-cursor
                    onClick={() => setSelectedProduct(product)}
                  >
                    <div className="card-fr">
                      <img
                        src={imgSrc}
                        alt={product.title}
                        className="card-product-img"
                        referrerPolicy="no-referrer"
                      />
                      <span className="card-product-badge">{product.category || 'Software'}</span>
                      <span className="card-ar">
                        <svg viewBox="0 0 14 14" fill="none">
                          <path d="M3 11 11 3M5 3h6v6" stroke="#dfe7e0" strokeWidth="1.3" />
                        </svg>
                      </span>
                      <i className={`glow ${idx === 1 ? 'glow--flame' : ''}`} style={glowStyle} />
                      <div className="card-lab">
                        <b>{product.title}</b>
                        <span className="jp">{product.version ? `v${product.version}` : 'RELEASE'}</span>
                      </div>
                    </div>
                    <div className="card-meta">
                      <span>{product.price || 'Free'} &bull; {dlCount} downloads</span>
                      <span>0{idx + 1} / 0{featuredProducts.length}</span>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {products.length > 0 && (
            <div style={{ marginTop: '34px' }} data-rv="fade">
              <Link className="arrowlink" to="/products" data-cursor>
                <span>Explore all {products.length} published products</span>
                <span className="ar">
                  <svg viewBox="0 0 14 14" fill="none">
                    <path d="M3 11 11 3M5 3h6v6" stroke="#dfe7e0" strokeWidth="1.3" />
                  </svg>
                </span>
              </Link>
            </div>
          )}
        </section>

        {/* ============================================================ CHAPTER III · ECOSYSTEM */}
        <section className="sec" id="home-ecosystem" data-cam="3">
          <div className="fg" data-fg="lessons" aria-hidden="true">
            <span className="fg-el fg-wall fg-el--flip" data-fg-in="right">
              <img src="/landing-pages/secret-pathways-assets/foreground/png/temple-wall.webp" alt="" width="1536" height="884" loading="lazy" decoding="async" />
            </span>
            <span className="fg-el fg-stones" data-fg-in="up">
              <img src="/landing-pages/secret-pathways-assets/foreground/png/basalt-stones.webp" alt="" width="1536" height="996" loading="lazy" decoding="async" />
            </span>
            <span className="fg-el fg-grass" data-fg-in="up">
              <img src="/landing-pages/secret-pathways-assets/foreground/png/tall-grass.webp" alt="" width="1717" height="916" loading="lazy" decoding="async" />
            </span>
          </div>

          <div className="sec-head" data-rv="fade">
            <span className="k"><b>03</b> — Platform Ecosystem</span>
            <span className="rule" />
            <span className="k">MODULES</span>
          </div>

          <div className="cur-head">
            <h2 className="display h-sec" data-rv="up">
              Five modules. Real data. One storefront.
            </h2>
            <p className="body-lg" data-rv="up">
              Navigate seamlessly across Upper Store&apos;s software catalog, developer studio, VIP club, engineering notes, and direct support workflows.
            </p>
          </div>

          <div className="cur" id="cur">
            <div className="les" data-les="0" data-cursor onClick={() => navigate('/products')}>
              <span className="k">01</span>
              <h3>Products Catalog<em>STORE</em></h3>
              <p>Filter Android APKs, Windows EXEs, video demos, declared permissions, and community reviews.</p>
              <span className="t">Open &rarr;</span><i className="bar" />
            </div>
            <div className="les" data-les="1" data-cursor onClick={() => navigate('/developer-studio')}>
              <span className="k">02</span>
              <h3>Developer Studio<em>CREATORS</em></h3>
              <p>Register creator identity, inspect package SHA-256 digests, and push releases straight from GitHub.</p>
              <span className="t">Open &rarr;</span><i className="bar" />
            </div>
            <div className="les" data-les="2" data-cursor onClick={() => navigate('/vip-club')}>
              <span className="k">03</span>
              <h3>VIP Club<em>MEMBERSHIP</em></h3>
              <p>Waive download fees, unlock Pro Gold or Elite Crimson avatar rings, and publish pinned reviews.</p>
              <span className="t">Open &rarr;</span><i className="bar" />
            </div>
            <div className="les" data-les="3" data-cursor onClick={() => navigate('/blog')}>
              <span className="k">04</span>
              <h3>Blog &amp; Press Kit<em>UPDATES</em></h3>
              <p>Read technical engineering notes, release changelogs, security advisories, and brand assets.</p>
              <span className="t">Open &rarr;</span><i className="bar" />
            </div>
            <div className="les" data-les="4" data-cursor onClick={() => navigate('/faq')}>
              <span className="k">05</span>
              <h3>FAQ &amp; Policies<em>SUPPORT</em></h3>
              <p>Installation instructions, developer rules, privacy disclosures, and account governance.</p>
              <span className="t">Open &rarr;</span><i className="bar" />
            </div>
          </div>
        </section>

        {/* ============================================================ CHAPTER IV · CONTACT */}
        <section className="sec fin" id="home-contact" data-cam="4">
          <div className="fg" data-fg="eternity" aria-hidden="true">
            <span className="fg-el fg-hill" data-fg-in="up">
              <img src="/landing-pages/secret-pathways-assets/foreground/png/hill.webp" alt="" width="1774" height="887" loading="lazy" decoding="async" />
            </span>
            <span className="fg-el fg-ruins" data-fg-in="left">
              <img src="/landing-pages/secret-pathways-assets/foreground/png/shrine-ruins.webp" alt="" width="1536" height="1001" loading="lazy" decoding="async" />
            </span>
            <span className="fg-el fg-grass" data-fg-in="up">
              <img src="/landing-pages/secret-pathways-assets/foreground/png/tall-grass.webp" alt="" width="1717" height="916" loading="lazy" decoding="async" />
            </span>
            <span className="fg-el fg-sakura" data-fg-in="left">
              <img src="/landing-pages/secret-pathways-assets/foreground/png/sakura-branch.webp" alt="" width="1536" height="1024" loading="lazy" decoding="async" />
            </span>
          </div>

          <div className="fin-contact-wrap">
            <div className="fin-contact-copy">
              <div className="eyebrow" data-rv="fade">Chapter 04 — Direct Channel</div>
              <h2 className="display" data-rv="up">Contact Us</h2>
              <p className="body-lg" data-rv="up">
                Have a product question, partnership proposal, or bug report? Send a message directly to the Upper Store admin queue.
              </p>
              <Link className="cta" to="/contact" data-rv="fade" data-cursor>
                <i /><span>Full Contact &amp; Ban Appeals</span>
                <svg viewBox="0 0 14 14" fill="none" width="13" height="13">
                  <path d="M3 11 11 3M5 3h6v6" stroke="#dfe7e0" strokeWidth="1.3" />
                </svg>
              </Link>
            </div>

            <form className="fin-contact-card" onSubmit={handleContactSubmit} noValidate data-rv="up">
              <div className="fin-form-row">
                <div className="fin-field">
                  <label htmlFor="kage-contact-name">Your Name</label>
                  <input
                    id="kage-contact-name"
                    type="text"
                    placeholder="Enter your name"
                    value={contactForm.name}
                    onChange={(e) => setContactForm((p) => ({ ...p, name: e.target.value }))}
                    required
                  />
                </div>
                <div className="fin-field">
                  <label htmlFor="kage-contact-email">Email Address</label>
                  <input
                    id="kage-contact-email"
                    type="email"
                    placeholder="you@example.com"
                    value={contactForm.email}
                    onChange={(e) => setContactForm((p) => ({ ...p, email: e.target.value }))}
                    required
                  />
                </div>
              </div>

              <div className="fin-field">
                <label htmlFor="kage-contact-message">Message</label>
                <textarea
                  id="kage-contact-message"
                  rows={4}
                  placeholder="Write at least 10 characters..."
                  value={contactForm.message}
                  onChange={(e) => setContactForm((p) => ({ ...p, message: e.target.value }))}
                  required
                />
              </div>

              {contactError && <div className="fin-feedback error">{contactError}</div>}
              {contactSuccess && <div className="fin-feedback success">{contactSuccess}</div>}

              <div className="fin-submit-row">
                <button
                  type="submit"
                  className="hero-btn-primary"
                  disabled={contactSubmitting}
                  data-cursor
                >
                  <span>{contactSubmitting ? 'Sending...' : 'Send Message'}</span>
                </button>
              </div>
            </form>
          </div>
        </section>
      </div>

      <div id="fg-sky" aria-hidden="true" />
      <div className="rail" id="rail" />

      {selectedProduct && (
        <ProductDetailModal
          product={selectedProduct}
          onClose={() => setSelectedProduct(null)}
        />
      )}
    </div>
  );
};

export default Home;
