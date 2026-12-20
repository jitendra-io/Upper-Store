import { PageLoading } from '../components/StoreLoader';
import { useEffect, useState } from 'react';
import { useParams, useLocation, useNavigate } from 'react-router-dom';
import ProductDetailModal from '../components/ProductDetailModal';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000';

export default function ProductDetail() {
  const { id } = useParams();
  const { state } = useLocation();
  const navigate = useNavigate();
  const [product, setProduct] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`${API_BASE}/api/products/${encodeURIComponent(id)}`, { signal: controller.signal });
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
  }, [id, navigate, attempt]);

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

  if (!product && !failed) return <PageLoading />;
  if (!product) return <div role="status" className="product-loading">
    <button onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>Retry loading product</button>
  </div>;
  return <ProductDetailModal product={product} onClose={() => state?.fromStore ? navigate(window.history.state?.upperModal === 'product-submodal' ? -2 : -1) : navigate('/products', { replace: true })} />;
}
