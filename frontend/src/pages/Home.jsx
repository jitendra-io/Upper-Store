import { PageLoading } from '../components/StoreLoader';
import { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { getProductDownloadCount } from '../utils/downloadTracker';
import './Home.css';
import ChristmasTrees from '../components/ChristmasTrees';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000';
const aboutSlides = [
  {
    title: 'Our vision',
    text: 'At Upper Store, we believe software delivery should be effortless, secure, and visually extraordinary.',
  },
  {
    title: 'Unified distribution',
    text: 'Discover Android APKs, Windows applications, and digital tools in one place.',
  },
  {
    title: 'Independent creators',
    text: 'We welcome independent developers, software engineers, and digital creators to publish their work on Upper Store.',
  },
];

const MAX_GEODESIC_APPS = 20;

const getDeveloperLabel = product => {
  const handle = product.developerUsername?.trim().replace(/^@/, '');
  if (handle) return `@${handle}`;
  const legacyStoreProduct = product.isStoreOfficial == null &&
    !product.developerId && !product.isDeveloperProduct;
  return product.isStoreOfficial || legacyStoreProduct ? '@upperstore' : 'Username unavailable';
};

const getProductTimestamp = (p) => {
  const raw = p?.createdAt || p?.updatedAt || p?.publishedAt;
  if (raw) {
    if (typeof raw === 'object' && typeof raw._seconds === 'number') return raw._seconds * 1000;
    const ms = Date.parse(raw);
    if (!Number.isNaN(ms)) return ms;
  }
  return 0;
};

function CatalogHighlights({ products }) {
  const demos = products.filter(p => p.videoUrl?.trim()).slice(0, 3);
  const latest = [...products].sort((a, b) => getProductTimestamp(b) - getProductTimestamp(a)).slice(0, 6);
  const creators = new Map();
  for (const product of products) {
    const label = getDeveloperLabel(product);
    if (!label.startsWith('@')) continue;
    const handle = label.slice(1).toLowerCase();
    if (!creators.has(handle)) creators.set(handle, { handle, count: 0 });
    const creator = creators.get(handle);
    creator.count++;
    creator.avatar ||= product.developerAvatar;
  }

  return (
    <>
      {demos.length > 0 && <section className="home-discover">
        <div className="home-discover-heading">
          <h2>Watch product demos</h2>
          <Link to="/products?tab=videos">All demos →</Link>
        </div>
        <div className="home-demo-grid">
          {demos.map(p => (
            <Link key={p.id} to={'/products?tab=videos&demo=' + encodeURIComponent(p._id || p.id)}>
              <div className="home-demo-preview">
                <img loading="lazy" src={p.videoPoster || p.image || p.logo} alt="" referrerPolicy="no-referrer" />
                <svg aria-hidden="true" viewBox="0 0 24 24"><path fill="currentColor" d="M7 4v16l13-8z" /></svg>
              </div>
              <strong>{p.title}</strong>
              <small>{p.category}</small>
            </Link>
          ))}
        </div>
      </section>}
      <section className="home-discover">
        <div className="home-discover-heading">
          <h2>Latest releases</h2>
          <Link to="/products">Full catalog →</Link>
        </div>
        <div className="home-release-grid">
          {latest.map(p => (
            <Link key={p.id} to={'/products/' + encodeURIComponent(p.id)} state={{ fromStore: true }}>
              <img loading="lazy" src={p.logo || '/logo.jpg'} alt="" referrerPolicy="no-referrer" />
              <div><strong>{p.title}</strong><small>{p.category}{p.version && ' · v' + p.version}</small></div>
              <span aria-hidden="true">↗</span>
            </Link>
          ))}
        </div>
      </section>
      {creators.size > 0 && <section className="home-discover">
        <div className="home-discover-heading"><h2>Meet the developers</h2></div>
        <div className="home-creator-grid">
          {Array.from(creators.values()).sort((a,b) => b.count - a.count).slice(0, 6).map(({ handle, count, avatar }) => (
            <Link key={handle} to={'/developer/' + encodeURIComponent(handle)}>
              {avatar || handle === 'upperstore'
                ? <img loading="lazy" src={avatar || '/logo.jpg'} alt="" referrerPolicy="no-referrer" />
                : <b aria-hidden="true">{handle[0].toUpperCase()}</b>}
              <div><strong>@{handle}</strong><small>{count} {count === 1 ? 'product' : 'products'}</small></div>
              <span aria-hidden="true">↗</span>
            </Link>
          ))}
        </div>
      </section>}
    </>
  );
}

const Home = () => {
  const [theme, setTheme] = useState(() => {
    try {
      const saved = localStorage.getItem('upperstore-theme');
      if (saved === 'light' || saved === 'dark') return saved;
    } catch (_) {}
    return 'dark';
  });
  const [products, setProducts] = useState([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const navigate = useNavigate();
  const openProduct = product => navigate('/products/' + encodeURIComponent(product.id), { state: { fromStore: true } });
  const [hoveredGeoProduct, setHoveredGeoProduct] = useState(null);

  const canvasRef = useRef(null);
  const productsRef = useRef([]);
  const logoImagesRef = useRef(new Map());
  const hoveredGeoRef = useRef(null);
  const tooltipRef = useRef(null);

  useEffect(() => {
    // Sort newest first and cap at MAX_GEODESIC_APPS (oldest gets replaced once saturated)
    const sortedNewest = [...products].sort((a, b) => getProductTimestamp(b) - getProductTimestamp(a));
    const geodesicApps = sortedNewest.slice(0, MAX_GEODESIC_APPS);
    productsRef.current = geodesicApps;
    geodesicApps.forEach((p) => {
      if (p.logo && !logoImagesRef.current.has(p.id)) {
        const img = new Image();
        img.referrerPolicy = 'no-referrer';
        img.src = p.logo;
        logoImagesRef.current.set(p.id, img);
      }
    });
  }, [products]);

  // Apply Home-only body class & theme attribute (cleans up on unmount so other pages are untouched)
  useEffect(() => {
    document.body.classList.add('home-swiss-active');
    document.documentElement.setAttribute('data-theme', theme);
    return () => {
      document.body.classList.remove('home-swiss-active', 'cursor-active', 'cursor-hover', 'cursor-down');
      document.documentElement.removeAttribute('data-theme');
    };
  }, [theme]);

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    try {
      localStorage.setItem('upperstore-theme', next);
    } catch (_) {}
  };

  // Fetch actual live products from backend & auto-sync on new developer uploads
  useEffect(() => {
    let active = true;
    const fetchProducts = async () => {
      try {
        const res = await fetch(`${API_BASE}/api/products`, { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          if (active && Array.isArray(data)) {
            setProducts(data);
          }
        }
      } catch (err) {
        console.warn('Home featured products fetch failed:', err);
      } finally {
        if (active) setLoadingProducts(false);
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') fetchProducts();
    };
    fetchProducts();
    window.addEventListener('productsUpdated', fetchProducts);
    window.addEventListener('focus', fetchProducts);
    document.addEventListener('visibilitychange', handleVisibility);
    const pollTimer = setInterval(fetchProducts, 30000);
    return () => {
      active = false;
      window.removeEventListener('productsUpdated', fetchProducts);
      window.removeEventListener('focus', fetchProducts);
      document.removeEventListener('visibilitychange', handleVisibility);
      clearInterval(pollTimer);
    };
  }, []);

  // Interactive 3D Geodesic Core Canvas (matching newcolour.html)
  const hasProducts = products.length > 0;
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const normalize = (v) => {
      const len = Math.hypot(v[0], v[1], v[2]) || 1;
      return [v[0] / len, v[1] / len, v[2] / len];
    };

    const phi = (1 + Math.sqrt(5)) / 2;
    let vertices = [
      [-1, phi, 0], [1, phi, 0], [-1, -phi, 0], [1, -phi, 0],
      [0, -1, phi], [0, 1, phi], [0, -1, -phi], [0, 1, -phi],
      [phi, 0, -1], [phi, 0, 1], [-phi, 0, -1], [-phi, 0, 1]
    ].map(normalize);

    let faces = [
      [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
      [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
      [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
      [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]
    ];

    const midCache = {};
    const midpoint = (a, b) => {
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      if (midCache[key] !== undefined) return midCache[key];
      const v1 = vertices[a], v2 = vertices[b];
      const idx = vertices.push(normalize([(v1[0] + v2[0]) / 2, (v1[1] + v2[1]) / 2, (v1[2] + v2[2]) / 2])) - 1;
      midCache[key] = idx;
      return idx;
    };

    const subFaces = [];
    for (const [a, b, c] of faces) {
      const ab = midpoint(a, b), bc = midpoint(b, c), ca = midpoint(c, a);
      subFaces.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    }
    faces = subFaces;

    let rotX = 0.35, rotY = 0.25;
    let velX = 0, velY = 0;
    let parallaxX = 0, parallaxY = 0;
    let isDragging = false, dragMoved = false, lastX = 0, lastY = 0;
    let canvasMouse = { x: -999, y: -999, inside: false };
    let rafId = null;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        canvas.width = Math.round(rect.width * dpr);
        canvas.height = Math.round(rect.height * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
    };

    resize();
    window.addEventListener('resize', resize);
    let ro = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => resize());
      ro.observe(canvas);
    }

    const onMouseDown = (e) => {
      isDragging = true;
      dragMoved = false;
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onCanvasMouseMove = (e) => {
      const rect = canvas.getBoundingClientRect();
      canvasMouse = { x: e.clientX - rect.left, y: e.clientY - rect.top, inside: true };
    };
    const onCanvasMouseLeave = () => {
      canvasMouse = { x: -999, y: -999, inside: false };
      if (hoveredGeoRef.current) {
        hoveredGeoRef.current = null;
        setHoveredGeoProduct(null);
      }
    };
    const onCanvasClick = () => {
      if (!dragMoved && hoveredGeoRef.current) {
        openProduct(hoveredGeoRef.current);
      }
    };
    const onMouseMove = (e) => {
      const nx = (e.clientX / window.innerWidth - 0.5) * 0.28;
      const ny = (e.clientY / window.innerHeight - 0.5) * 0.28;
      parallaxX += (nx - parallaxX) * 0.08;
      parallaxY += (ny - parallaxY) * 0.08;
      if (!isDragging) return;
      if (Math.abs(e.clientX - lastX) > 2 || Math.abs(e.clientY - lastY) > 2) {
        dragMoved = true;
      }
      velY = (e.clientX - lastX) * 0.008;
      velX = (e.clientY - lastY) * 0.008;
      rotY += velY;
      rotX += velX;
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onMouseUp = () => { isDragging = false; };
    const onTouchStart = (e) => {
      if (e.touches.length === 1) {
        isDragging = true;
        lastX = e.touches[0].clientX;
        lastY = e.touches[0].clientY;
      }
    };
    const onTouchMove = (e) => {
      if (isDragging && e.touches.length === 1) {
        velY = (e.touches[0].clientX - lastX) * 0.008;
        velX = (e.touches[0].clientY - lastY) * 0.008;
        rotY += velY;
        rotX += velX;
        lastX = e.touches[0].clientX;
        lastY = e.touches[0].clientY;
      }
    };
    const onTouchEnd = () => { isDragging = false; };

    canvas.addEventListener('mousedown', onMouseDown);
    canvas.addEventListener('mousemove', onCanvasMouseMove);
    canvas.addEventListener('mouseleave', onCanvasMouseLeave);
    canvas.addEventListener('click', onCanvasClick);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    canvas.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd);

    const project = (v, w, h, radius) => {
      const rx = rotX + parallaxY;
      const ry = rotY + parallaxX;
      const cosX = Math.cos(rx), sinX = Math.sin(rx);
      const y1 = v[1] * cosX - v[2] * sinX;
      const z1 = v[1] * sinX + v[2] * cosX;
      const cosY = Math.cos(ry), sinY = Math.sin(ry);
      const x2 = v[0] * cosY + z1 * sinY;
      const z2 = -v[0] * sinY + z1 * cosY;
      const fov = 3.2;
      const scale = fov / (fov - z2 * 0.52);
      return { x: w / 2 + x2 * radius * scale, y: h / 2 + y1 * radius * scale, z: z2 };
    };

    let visible = true;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && !visible) rafId = requestAnimationFrame(render);
      visible = entry.isIntersecting;
    });
    observer.observe(canvas);
    const render = () => {
      if (!visible) return;
      const rect = canvas.getBoundingClientRect();
      const w = rect.width, h = rect.height;
      const radius = Math.min(w, h) * 0.415;
      const iconScale = Math.min(1.4, Math.max(1, radius / 150));

      ctx.clearRect(0, 0, w, h);

      if (!isDragging) {
        rotY += 0.0028 + velY * 0.92;
        rotX += 0.0009 + velX * 0.92;
        velX *= 0.92;
        velY *= 0.92;
      }

      const activeProducts = productsRef.current || [];
      const faceProductMap = new Map();
      if (activeProducts.length > 0) {
        const step = Math.max(1, Math.floor(faces.length / activeProducts.length));
        activeProducts.forEach((p, idx) => {
          const faceIdx = (idx * step) % faces.length;
          if (!faceProductMap.has(faceIdx)) {
            faceProductMap.set(faceIdx, p);
          }
        });
      }

      const projected = vertices.map((v) => project(v, w, h, radius));
      const sortedFaces = faces
        .map((f, idx) => {
          const p0 = projected[f[0]], p1 = projected[f[1]], p2 = projected[f[2]];
          return { idx, p0, p1, p2, avgZ: (p0.z + p1.z + p2.z) / 3 };
        })
        .sort((a, b) => a.avgZ - b.avgZ);

      let nextHovered = null;
      let nextHoveredPos = null;

      for (const face of sortedFaces) {
        const depth = (face.avgZ + 1) / 2;
        const assignedProduct = faceProductMap.get(face.idx);
        const cx = (face.p0.x + face.p1.x + face.p2.x) / 3;
        const cy = (face.p0.y + face.p1.y + face.p2.y) / 3;
        const isFront = face.avgZ > 0.06;
        const isIconHovered = Boolean(
          assignedProduct &&
          isFront &&
          canvasMouse.inside &&
          Math.hypot(canvasMouse.x - cx, canvasMouse.y - cy) < 22
        );

        if (isIconHovered) {
          nextHovered = assignedProduct;
          nextHoveredPos = { x: cx, y: cy };
        }

        ctx.beginPath();
        ctx.moveTo(face.p0.x, face.p0.y);
        ctx.lineTo(face.p1.x, face.p1.y);
        ctx.lineTo(face.p2.x, face.p2.y);
        ctx.closePath();

        if (isIconHovered) {
          ctx.fillStyle = 'rgba(224, 35, 28, 0.16)';
          ctx.strokeStyle = 'rgba(224, 35, 28, 0.85)';
        } else {
          ctx.fillStyle = `rgba(243, 243, 245, ${(0.015 + depth * 0.055).toFixed(3)})`;
          ctx.strokeStyle = `rgba(212, 212, 220, ${(0.12 + depth * 0.42).toFixed(3)})`;
        }
        ctx.fill();
        ctx.lineWidth = isIconHovered ? 1.2 : 0.7 + depth * 0.5;
        ctx.stroke();

        // Draw only the product icon inside its moving front-facing triangle
        if (assignedProduct && isFront) {
          const iconR = (isIconHovered ? 14 : 10 + depth * 2.5) * iconScale;
          const img = logoImagesRef.current.get(assignedProduct.id);

          ctx.save();
          ctx.beginPath();
          ctx.arc(cx, cy, iconR, 0, Math.PI * 2);
          ctx.closePath();
          ctx.fillStyle = '#131316';
          ctx.fill();
          ctx.lineWidth = isIconHovered ? 1.6 : 1;
          ctx.strokeStyle = isIconHovered ? '#e0231c' : 'rgba(243, 243, 245, 0.28)';
          ctx.stroke();

          ctx.clip();
          if (img && img.complete && img.naturalWidth > 0) {
            ctx.drawImage(img, cx - iconR, cy - iconR, iconR * 2, iconR * 2);
          } else {
            ctx.fillStyle = '#F3F3F5';
            ctx.font = `700 ${Math.round(iconR)}px Inter, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText((assignedProduct.title || 'U')[0].toUpperCase(), cx, cy + 0.5);
          }
          ctx.restore();
        }
      }

      // Sync hover state + smooth tooltip position without jitter
      if ((nextHovered?.id || null) !== (hoveredGeoRef.current?.id || null)) {
        hoveredGeoRef.current = nextHovered;
        setHoveredGeoProduct(nextHovered);
      }
      if (nextHoveredPos && tooltipRef.current) {
        tooltipRef.current.style.transform = `translate3d(${nextHoveredPos.x}px, ${nextHoveredPos.y - 26}px, 0) translate(-50%, -100%)`;
      }
      canvas.style.cursor = nextHovered ? 'pointer' : (isDragging ? 'grabbing' : 'grab');

      for (let i = 0; i < projected.length; i++) {
        const p = projected[i];
        if (p.z > 0.2) {
          const isAccentNode = i % 5 === 0;
          const alpha = Math.min(1, (p.z - 0.15) * 1.1);
          ctx.beginPath();
          ctx.arc(p.x, p.y, isAccentNode ? 2.4 : 1.4, 0, Math.PI * 2);
          ctx.fillStyle = isAccentNode
            ? `rgba(224, 35, 28, ${alpha.toFixed(2)})`
            : `rgba(243, 243, 245, ${(alpha * 0.75).toFixed(2)})`;
          ctx.fill();
        }
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);

    return () => {
      window.removeEventListener('resize', resize);
      if (ro) ro.disconnect();
      canvas.removeEventListener('mousedown', onMouseDown);
      canvas.removeEventListener('mousemove', onCanvasMouseMove);
      canvas.removeEventListener('mouseleave', onCanvasMouseLeave);
      canvas.removeEventListener('click', onCanvasClick);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      canvas.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      observer.disconnect();
      cancelAnimationFrame(rafId);
    };
  }, [hasProducts]);

  const featuredProducts = [...products].sort((a,b) => (b.downloadCount || 0) - (a.downloadCount || 0)).slice(0, 3);
  const [selectedId, setSelectedId] = useState(null);
  const [paused, setPaused] = useState(false);
  const spotlight = featuredProducts.find(item => item.id === selectedId)
    || featuredProducts.find(item => item.image && !/mobile/i.test(item.category))
    || featuredProducts[0];
  const nextId = featuredProducts[(featuredProducts.indexOf(spotlight) + 1) % featuredProducts.length]?.id;
  useEffect(() => {
    if (paused || !nextId || nextId === spotlight?.id) return;
    const timer = window.setTimeout(() => setSelectedId(nextId), 2000);
    return () => window.clearTimeout(timer);
  }, [paused, nextId, spotlight?.id]);

  const step = direction => {
    setPaused(true);
    const count = featuredProducts.length;
    const next = (featuredProducts.indexOf(spotlight) + direction + count) % count;
    setSelectedId(featuredProducts[next].id);
  };

  return (
    <div className="swiss-home-wrapper">
      <div className="store-snow" aria-hidden="true" />
      {loadingProducts && <PageLoading />}
      <header className="front-intro">
        <div>
          <h1>Upper Store<span>.</span>
            <svg className="christmas-holly" viewBox="0 0 64 48" aria-hidden="true">
              <path fill="#439b74" d="M24 33Q25 22 14 23Q15 14 5 11Q15 10 16 2Q21 10 30 8Q26 15 34 19Z"/>
              <path fill="#267455" d="M27 35Q35 27 33 18Q45 22 47 11Q51 18 62 16Q53 22 56 31Q46 28 43 39Q37 32 27 35"/>
              <path fill="none" stroke="#89c7a3" strokeWidth="1.5" d="M16 13L28 33L49 22"/>
              <circle cx="20" cy="31" r="7" fill="#ff4952"/>
              <circle cx="32" cy="32" r="7" fill="#d61c2c"/>
              <circle cx="25" cy="40" r="7" fill="#ad1424"/>
              <circle cx="18" cy="29" r="2" fill="#ffb4ab"/>
            </svg>
          </h1>
          <p className="front-description">
            <span>Discover <strong>Android apps</strong>, <strong>Windows software</strong>, and games on Upper Store.</span>{' '}
            <span>Explore <strong>AI tools</strong> and utilities built by independent developers.</span>{' '}
            <span>Watch demos and read <strong>community reviews</strong> before you download.</span>{' '}
            <span>Follow creators to keep up with <strong>new releases</strong> and updates.</span>
          </p>
        </div>
        <div className="christmas-actions">
          <ChristmasTrees />
          <nav><Link to="/about">About us</Link><Link to="/products">Explore catalog →</Link></nav>
        </div>
      </header>
      {spotlight && <section className="front-stage" aria-label="Product spotlight">
        <aside className="front-about" aria-label="About Upper Store">
          <Link to="/about">About Upper Store ↗</Link>
          <div className="front-phrases">
            {aboutSlides.map(({ title, text }, index) => (
              <div key={title} aria-hidden={index !== featuredProducts.indexOf(spotlight)}>
                <h2>{title}</h2>
                <p>{text}</p>
              </div>
            ))}
          </div>
        </aside>
        <div className="front-info">
            <div key={spotlight.id} className="front-caption" aria-live={paused ? "polite" : "off"}>
              <div className="front-name">
                {spotlight.logo && <img src={spotlight.logo} alt="" referrerPolicy="no-referrer"/>}
                <h2>{spotlight.title}</h2>
              </div>
              <p>{[spotlight.category, spotlight.version && 'v' + spotlight.version].filter(Boolean).join(' · ')}</p>
              <dl>
                <div><dt>Developer</dt><dd>{getDeveloperLabel(spotlight)}</dd></div>
                {spotlight.downloadCount != null && <div><dt>Downloads</dt><dd>{getProductDownloadCount(spotlight.id, spotlight.downloadCount)}</dd></div>}
                {spotlight.price && <div><dt>Price</dt><dd>{spotlight.price}</dd></div>}
              </dl>
            </div>
            <button className="front-open" onClick={() => openProduct(spotlight)}>View product →</button>
          <div className="front-controls">
            {featuredProducts.length > 1 && <>
              <button aria-label="Previous product" onClick={() => step(-1)}>←</button>
              <button aria-label="Next product" onClick={() => step(1)}>→</button>
              <button onClick={() => setPaused(value => !value)}>{paused ? 'Resume' : 'Pause'}</button>
            </>}
          </div>
        </div>
      </section>}
      {hasProducts && <section className="front-globe" aria-label="Explore products on the globe">
          <div className="swiss-canvas-wrap">

              <canvas ref={canvasRef} data-cursor="interactive" className="swiss-geodesic-canvas" />

              {hoveredGeoProduct && (() => {
                const rawUser = (hoveredGeoProduct.developerUsername || (hoveredGeoProduct.developerEmail ? hoveredGeoProduct.developerEmail.split('@')[0] : '')).trim();
                const isOfficial = !hoveredGeoProduct.developerId && (!rawUser || rawUser.toLowerCase() === 'upperstore' || hoveredGeoProduct.isStoreOfficial);
                const devHandle = isOfficial ? 'upperstore' : rawUser.replace(/^@/, '');
                return (
                  <div ref={tooltipRef} className="swiss-geo-tooltip" role="status">
                    <div className="swiss-geo-tooltip-logo">
                      {hoveredGeoProduct.logo ? (
                        <img src={hoveredGeoProduct.logo} alt="" referrerPolicy="no-referrer" />
                      ) : (
                        <span>{(hoveredGeoProduct.title || 'U')[0].toUpperCase()}</span>
                      )}
                    </div>
                    <div className="swiss-geo-tooltip-info">
                      <div className="swiss-geo-tooltip-name">{hoveredGeoProduct.title}</div>
                      <div className="swiss-geo-tooltip-dev">@{devHandle}</div>
                    </div>
                  </div>
                );
              })()}

        </div>
        <div className="globe-copy">
          <h2>Explore the catalog<span>.</span></h2>
          <p>Drag the globe to discover apps and tools. Open a product to see screenshots, watch available demos and read reviews.</p>
          <Link to="/products">Browse all products →</Link>
        </div>
      </section>}
      {spotlight && <section className="swiss-featured-section">
        <div className="swiss-featured-head">
          <div>

            <h2 className="swiss-featured-title">Popular products</h2>
          </div>
          <Link to="/products" data-cursor="interactive" className="swiss-view-all-link">
            <span>View all products</span>
            <span aria-hidden="true">→</span>
          </Link>
        </div>

        <div className="home-product-logos">
          {featuredProducts.map(product => (
            <Link
              key={product.id}
              to={'/products/' + encodeURIComponent(product.id)}
              state={{ fromStore: true }}
              title={product.title}
              data-cursor="interactive"
            >
              <span className="home-product-icon">
                {product.logo && (
                  <img
                    src={product.logo}
                    alt=""
                    referrerPolicy="no-referrer"
                    onError={event => { event.currentTarget.hidden = true }}
                  />
                )}
                <span aria-hidden="true">{product.title?.charAt(0)}</span>
              </span>
              <strong>{product.title}</strong>
              <small>{getDeveloperLabel(product)}</small>
            </Link>
          ))}
        </div>
      </section>}
      {products.length > 0 && <CatalogHighlights products={products} />}
    </div>
  );
};

export default Home;
