import { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import ProductDetailModal from '../components/ProductDetailModal';
import StarRatingBadge from '../components/StarRatingBadge';
import { getProductDownloadCount } from '../utils/downloadTracker';
import { LayersIcon } from '../components/Icons';
import './Home.css';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000';
const MAX_GEODESIC_APPS = 20;

const getProductTimestamp = (p) => {
  const raw = p?.createdAt || p?.updatedAt || p?.publishedAt;
  if (raw) {
    if (typeof raw === 'object' && typeof raw._seconds === 'number') return raw._seconds * 1000;
    const ms = Date.parse(raw);
    if (!Number.isNaN(ms)) return ms;
  }
  return 0;
};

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
  const [selectedProduct, setSelectedProduct] = useState(null);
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
  const cursorDotRef = useRef(null);
  const cursorRingRef = useRef(null);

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

  // Precision Custom Cursor (Desktop fine pointer only) + Magnetic Buttons
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;

    const dot = cursorDotRef.current;
    const ring = cursorRingRef.current;
    if (!dot || !ring) return;

    let mouseX = -100, mouseY = -100;
    let ringX = -100, ringY = -100;
    let rafId = null;

    const onMouseMove = (e) => {
      mouseX = e.clientX;
      mouseY = e.clientY;
      document.body.classList.add('cursor-active');
      dot.style.transform = `translate3d(${mouseX}px, ${mouseY}px, 0)`;

      const interactive = e.target.closest('button, a, input, [data-cursor="interactive"]');
      document.body.classList.toggle('cursor-hover', Boolean(interactive));
    };

    const onMouseDown = () => document.body.classList.add('cursor-down');
    const onMouseUp = () => document.body.classList.remove('cursor-down');
    const onMouseLeave = () => document.body.classList.remove('cursor-active');

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    document.addEventListener('mouseleave', onMouseLeave);

    const tick = () => {
      ringX += (mouseX - ringX) * 0.18;
      ringY += (mouseY - ringY) * 0.18;
      ring.style.transform = `translate3d(${ringX}px, ${ringY}px, 0)`;
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      document.removeEventListener('mouseleave', onMouseLeave);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, []);

  // Interactive 3D Geodesic Core Canvas (matching newcolour.html)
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
        setSelectedProduct(hoveredGeoRef.current);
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

    const render = () => {
      const rect = canvas.getBoundingClientRect();
      const w = rect.width, h = rect.height;
      const radius = Math.min(w, h) * 0.35;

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
          const iconR = isIconHovered ? 14 : 10 + depth * 2.5;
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
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, []);

  // Card cursor sheen handler
  const handleCardMouseMove = useCallback((e) => {
    const card = e.currentTarget;
    const rect = card.getBoundingClientRect();
    card.style.setProperty('--mouse-x', `${e.clientX - rect.left}px`);
    card.style.setProperty('--mouse-y', `${e.clientY - rect.top}px`);
  }, []);

  // Magnetic button handler
  const handleMagneticMove = useCallback((e) => {
    const btn = e.currentTarget;
    const rect = btn.getBoundingClientRect();
    const dx = (e.clientX - rect.left - rect.width / 2) * 0.16;
    const dy = (e.clientY - rect.top - rect.height / 2) * 0.16;
    btn.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
  }, []);

  const handleMagneticLeave = useCallback((e) => {
    e.currentTarget.style.transform = 'translate3d(0, 0, 0)';
  }, []);

  const featuredProducts = products.slice(0, 3);
  const totalCount = products.length;

  return (
    <div className="swiss-home-wrapper">
      {/* Precision Custom Cursor portaled to document.body so position:fixed never shifts on scroll */}
      {typeof document !== 'undefined' && createPortal(
        <>
          <div id="swiss-cursor-dot" ref={cursorDotRef} aria-hidden="true" />
          <div id="swiss-cursor-ring" ref={cursorRingRef} aria-hidden="true" />
        </>,
        document.body
      )}

      {/* 1. ASYMMETRIC 2-COLUMN HERO SECTION */}
      <section className="swiss-hero-grid">
        {/* Left Column */}
        <div className="swiss-hero-left">
          <div className="swiss-kicker-pill reveal">
            <span className="swiss-kicker-dot" />
            <span>V2.4 ECOSYSTEM · VERIFIED BUILDS</span>
          </div>

          <h1 className="swiss-hero-title reveal reveal-d1">
            Powering the Future Through
            <span className="swiss-hero-title-sub">
              Intelligent Software<span className="swiss-accent-dot">.</span>
            </span>
          </h1>

          <p className="swiss-hero-subtitle reveal reveal-d2">
            Advanced digital software products combining ultra-low latency performance, neural intelligence, and device-bound security—engineered for teams operating at the frontier.
          </p>

          <div className="swiss-hero-actions reveal reveal-d3">
            <Link
              to="/products"
              data-cursor="interactive"
              className="swiss-btn-primary magnetic-btn"
              onMouseMove={handleMagneticMove}
              onMouseLeave={handleMagneticLeave}
            >
              <span>Explore Catalog</span>
              <span aria-hidden="true">→</span>
            </Link>
            <Link to="/about" data-cursor="interactive" className="swiss-btn-secondary">
              About Us
            </Link>
          </div>

          {/* Horizontal Trust Metrics Strip */}
          <div className="swiss-trust-strip reveal reveal-d4">
            <div className="swiss-trust-item">
              <span className="swiss-status-dot" />
              <div>
                <div className="swiss-trust-val">95.05%</div>
                <div className="swiss-trust-lbl">System Uptime</div>
              </div>
            </div>
            <div className="swiss-trust-item">
              <svg className="swiss-trust-icon accent" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
              </svg>
              <div>
                <div className="swiss-trust-val">100% Verified</div>
                <div className="swiss-trust-lbl">SHA-256 Checksums</div>
              </div>
            </div>
            <div className="swiss-trust-item">
              <svg className="swiss-trust-icon muted" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <rect x="4" y="4" width="16" height="16" rx="2" />
                <path strokeLinecap="round" d="M9 9h6v6H9z" />
              </svg>
              <div>
                <div className="swiss-trust-val">Zero-Trust</div>
                <div className="swiss-trust-lbl">Sandbox Audit</div>
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Architectural 3D Geodesic Core Frame */}
        <div className="swiss-hero-right reveal reveal-d2">
          <div className="swiss-geodesic-frame">
            <span className="crosshair-corner tl" />
            <span className="crosshair-corner tr" />
            <span className="crosshair-corner bl" />
            <span className="crosshair-corner br" />

            <div className="swiss-frame-bar top">
              <span>CORE // GEODESIC_MESH_04</span>
              <span className="swiss-inspect-hint">
                <span className="swiss-kicker-dot" />
                DRAG TO INSPECT
              </span>
            </div>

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

              {/* Floating Spec Badge: Top-Left */}
              <div className="swiss-spec-badge top-left">
                <div className="swiss-spec-icon">
                  <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 3l9 4.5-9 4.5-9-4.5L12 3zM3 12l9 4.5 9-4.5M3 16.5l9 4.5 9-4.5" />
                  </svg>
                </div>
                <div>
                  <div className="swiss-spec-title">High-Speed CDN</div>
                  <div className="swiss-spec-sub">Global ImageKit Edge Mesh</div>
                </div>
              </div>

              {/* Floating Spec Badge: Bottom-Left */}
              <div className="swiss-spec-badge bottom-left">
                <div className="swiss-spec-icon accent">
                  <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 3l7 3v5c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6l7-3z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9.5 12l1.8 1.8 3.7-3.8" />
                  </svg>
                </div>
                <div>
                  <div className="swiss-spec-title">Pre-Publish Tested</div>
                  <div className="swiss-spec-sub">Zero-Trust Sandbox Audit</div>
                </div>
              </div>

              {/* Floating Spec Badge: Bottom-Right (Live Product Count) */}
              <div className="swiss-spec-badge bottom-right">
                <div>
                  <div className="swiss-spec-count">
                    {loadingProducts ? '—' : `${totalCount} Curated`}
                  </div>
                  <div className="swiss-spec-sub">Verified Products</div>
                </div>
              </div>
            </div>

            <div className="swiss-frame-bar bottom">
              <span>LATENCY: &lt;18ms</span>
              <span>INTERACTIVE 3D WIREFRAME</span>
            </div>
          </div>
        </div>
      </section>

      {/* 2. FEATURED RELEASES (ACTUAL LIVE DATA FROM /api/products) */}
      <section className="swiss-featured-section">
        <div className="swiss-featured-head">
          <div>
            <span className="swiss-featured-kicker">Featured Releases</span>
            <h2 className="swiss-featured-title">Recent Verified Builds</h2>
          </div>
          <Link to="/products" data-cursor="interactive" className="swiss-view-all-link">
            <span>View Full Ecosystem</span>
            <span aria-hidden="true">→</span>
          </Link>
        </div>

        <div className="swiss-featured-grid">
          {loadingProducts ? (
            [0, 1, 2].map((i) => (
              <div key={i} className="arch-card swiss-skeleton-card" />
            ))
          ) : (
            featuredProducts.map((product) => {
              const rawUsername = (product.developerUsername || (product.developerEmail ? product.developerEmail.split('@')[0] : '')).trim();
              const isOfficial = !product.developerId && (!rawUsername || rawUsername.toLowerCase() === 'upperstore' || product.isStoreOfficial);
              const devHandle = isOfficial ? 'upperstore' : rawUsername.replace(/^@/, '');
              const downloadsCount = getProductDownloadCount(product.id, product.downloadCount);

              return (
                <article
                  key={product.id}
                  className="arch-card swiss-product-card"
                  data-cursor="interactive"
                  onMouseMove={handleCardMouseMove}
                  onClick={() => setSelectedProduct(product)}
                >
                  <div>
                    <div className="swiss-card-top">
                      <div className="swiss-card-identity">
                        <div className="swiss-card-icon-box">
                          {product.logo ? (
                            <img src={product.logo} alt="" className="swiss-card-logo" referrerPolicy="no-referrer" />
                          ) : (
                            <LayersIcon size={18} />
                          )}
                        </div>
                        <div className="swiss-card-meta">
                          <h3 className="swiss-card-title" title={product.title}>{product.title}</h3>
                          <div className="swiss-card-sub">
                            {product.category || 'Software Tool'} <span>·</span> <span className="mono">@{devHandle}</span>
                          </div>
                        </div>
                      </div>
                      {product.version && (
                        <span className="swiss-card-version">v{product.version}</span>
                      )}
                    </div>

                    <p className="swiss-card-desc">{product.description}</p>
                  </div>

                  <div className="swiss-card-footer">
                    <div className="swiss-card-stats">
                      <StarRatingBadge
                        productId={product.id}
                        initialRating={product.averageRating || 5.0}
                        initialCount={product.reviewsCount || 0}
                      />
                      <div className="swiss-card-downloads">
                        <svg width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5 5-5M12 15V3" />
                        </svg>
                        <span>{downloadsCount}</span>
                      </div>
                    </div>

                    <div className="swiss-card-bottom">
                      <span className="swiss-price-pill">
                        {product.price ? String(product.price).replace(/\$\s*₹/g, '₹').replace(/₹\s*\$/g, '₹') : 'Free'}
                      </span>
                      <button
                        type="button"
                        data-cursor="interactive"
                        className="swiss-details-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedProduct(product);
                        }}
                      >
                        Details →
                      </button>
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </div>
      </section>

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
