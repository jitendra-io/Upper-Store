import { PageLoading } from '../components/StoreLoader';
import { useEffect, useState } from 'react';
import { Link, useParams, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import ProductDetailModal from '../components/ProductDetailModal';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000';

export default function ProductDetail() {
  const { id } = useParams();
  const { user, token, sessionReady } = useAuth();
  if (user?.isBanned) return <RestrictedProduct />;
  if (!sessionReady) return <PageLoading />;
  return <ProductView key={id + ':' + (user?.uid || 'guest')} id={id} token={token} />;
}

function RestrictedProduct() {
  return <section role="status" style={{ maxWidth: '34rem', margin: '16vh auto', padding: '2rem', textAlign: 'center', background: '#141418', border: '1px solid #303036', borderRadius: '18px' }}>
    <h1>Account restricted</h1>
    <p style={{ color: '#c1c1cb', lineHeight: 1.6, margin: '1rem 0 1.5rem' }}>
      While your account is banned, you can browse the catalog, but you can’t view product details, post reviews, or download products.
    </p>
    <Link to="/products" style={{ color: 'white' }}>Back to products</Link>
    <Link to="/contact" style={{ color: '#ff555b', marginLeft: '1.5rem' }}>Submit an appeal →</Link>
  </section>;
}

function ProductView({ id, token }) {
  const { refreshUserStatus } = useAuth();
  const [restricted, setRestricted] = useState(false);
  const { state } = useLocation();
  const navigate = useNavigate();
  const [product, setProduct] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`${API_BASE}/api/products/${encodeURIComponent(id)}`, { signal: controller.signal, cache: "no-store", headers: token ? { Authorization: `Bearer ${token}` } : {} });
        if (response.status === 403 && !controller.signal.aborted) {
          setRestricted(true);
          refreshUserStatus();
          return;
        }
        if (response.status === 404) return navigate('/404', { replace: true });
        if (!response.ok) throw new Error('Product unavailable');
        const data = await response.json();
        if (!controller.signal.aborted) setProduct(data);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    load();
    return () => controller.abort();
  }, [id, navigate, attempt, token]);

  useEffect(() => {
    const nav = document.querySelector('nav.navbar');
    if (!nav) return;
    const observer = new ResizeObserver(() => document.body.style.setProperty('--store-nav', nav.offsetHeight + 'px'));
    observer.observe(nav);
    return () => {
      observer.disconnect();
      document.body.style.removeProperty('--store-nav');
    };
  }, []);

  useEffect(() => {
    if (!product) return;
    const title = document.title;
    document.title = product.title + ' — Upper Store';
    const images = Array.from(document.querySelectorAll('meta[property="og:image"],meta[name="twitter:image"]'));
    const originals = images.map(tag => tag.content);
    if (product.logo) images.forEach(tag => { tag.content = product.logo; });
    return () => {
      document.title = title;
      images.forEach((tag, index) => { tag.content = originals[index]; });
    };
  }, [product]);

  if (restricted) return <RestrictedProduct />;
  if (!product && !failed) return <PageLoading />;
  if (!product) return <div role="status" className="product-loading">
    <button onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>Retry loading product</button>
  </div>;
  return <ProductDetailModal product={product} onClose={() => state?.fromStore ? navigate(window.history.state?.upperModal === 'product-submodal' ? -2 : -1) : navigate('/products', { replace: true })} />;
}
