import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import MarkdownViewer from './MarkdownViewer';
import { productReviews } from './productReviews';
import ProductGallery from './ProductGallery';
import './ExpandedProduct.css';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000';

function Stars({ value }) {
  return <span className="ep-stars" aria-hidden="true" style={{ '--score': value * 20 + '%' }}>★★★★★</span>;
}

export default function ExpandedProduct({ product, images, playing, setPlaying, downloads, actions, checksum,
  enlarge, openReviews, openPermissions, openNotes, hidden }) {
  const [reviews, setReviews] = useState(null);
  const security = product.securityDetails || {};
  const developer = product.developerUsername?.replace(/^@/, '') ||
    (product.isStoreOfficial || (!product.developerId && !product.isDeveloperProduct && !product.developerEmail) ? 'upperstore' : '');
  const tags = Array.isArray(product.tags) ? product.tags.filter(Boolean) : [];
  const specs = [
    ['Platform', security.platform],
    ['File type', security.fileType],
    ['Inspection', security.verifiedMethod],
    ['Security score', security.securityScore != null ? security.securityScore + '/100' : null],
    ['Security level', security.securityLevel],
  ].filter(([, value]) => value);
  const permissions = security.permissions?.length;
  const badges = Array.isArray(security.badges) ? security.badges.filter(Boolean) : [];

  useEffect(() => {
    let controller;
    async function refresh(event) {
      if (event?.detail?.productId && event.detail.productId !== product.id) return;
      controller?.abort();
      controller = new AbortController();
      try {
        const response = await fetch(`${API}/api/reviews/product/${encodeURIComponent(product.id)}`, { signal: controller.signal });
        if (!response.ok) return;
        const data = await response.json();
        if (Array.isArray(data.reviews)) {
          setReviews(productReviews(product.id, data.reviews));
        }
      } catch (error) {
        if (error.name !== 'AbortError') console.warn('Could not load ratings', error);
      }
    }
    refresh();
    window.addEventListener('reviewsUpdated', refresh);
    return () => {
      controller?.abort();
      window.removeEventListener('reviewsUpdated', refresh);
    };
  }, [product.id]);

  const total = reviews?.length ?? 0;
  const mean = reviews?.length
    ? reviews.reduce((sum, review) => sum + Number(review.rating), 0) / reviews.length
    : 0;
  const rated = total > 0 && mean > 0 && mean <= 5;
  const facts = [
    ['Downloads', product.downloadCount != null || downloads > 0 ? downloads.toLocaleString() : null],
    ['Category', product.category],
    ['Version', product.version],
    ['Size', security.fileSize],
    ['Price', product.price],
  ].filter(([, value]) => value != null && value !== '');

  return (
    <article hidden={hidden} className="ep" aria-label={product.title}>
      <header className="ep-hero">
        {product.logo && <img className="ep-logo" src={product.logo} alt="" referrerPolicy="no-referrer"
          onError={e => { e.currentTarget.hidden = true; }} />}
        <div className="ep-identity">
          <h1>{product.title}</h1>
          {developer ? <Link to={'/developer/' + encodeURIComponent(developer)}>
            @{developer} ↗
          </Link> : product.developerName && <span>{product.developerName}</span>}
          {tags.length > 0 && <div className="ep-keywords">{tags.map(tag => <span key={tag}>{tag}</span>)}</div>}
        </div>
        <div className="ep-actions">{actions}</div>
      </header>
      <div className="ep-facts">
        {rated && <button type="button" onClick={openReviews}>
          <small>{total} {total === 1 ? 'rating' : 'ratings'}</small>
          <strong>{mean.toFixed(1)} <Stars value={mean} /></strong>
        </button>}
        {facts.map(([label, value]) => <div key={label}><small>{label}</small><strong>{value}</strong></div>)}
      </div>
      <ProductGallery playing={playing} setPlaying={setPlaying} images={images} product={product} enlarge={enlarge} />
      {product.description && <section className="ep-section">
        <h2>Overview</h2><p>{product.description}</p>
      </section>}
      <section className="ep-section">
        <div className="ep-heading"><h2>Ratings &amp; reviews</h2>
          <button type="button" onClick={openReviews}>{rated ? 'View reviews' : 'Write a review'} ↗</button>
        </div>
        {rated && reviews?.length > 0 && <div className="ep-summary">
          <div><b>{mean.toFixed(1)}</b><Stars value={mean} /></div>
          <div className="ep-bars">
            {[5,4,3,2,1].map(star => {
              const amount = reviews.filter(review => Math.round(review.rating) === star).length;
              return <div key={star}>{star}<meter min="0" max={total} value={amount} aria-label={star + ' stars'} />{amount}</div>;
            })}
          </div>
        </div>}
        <div className="ep-comments">
          {reviews?.filter(review => review.comment).slice(0,3).map((review,index) => (
            <button key={review.id || index} type="button" onClick={openReviews}>
              <strong>{review.userName}</strong>
              <Stars value={review.rating} />
              <span>{review.comment}</span>
            </button>
          ))}
        </div>
      </section>
      {product.releaseNotes && <section className="ep-section">
        <div className="ep-heading"><h2>Release notes</h2><button type="button" onClick={openNotes}>Expand ↗</button></div>
        <div className="ep-notes"><MarkdownViewer content={product.releaseNotes} /></div>
      </section>}
      {(specs.length > 0 || permissions > 0 || badges.length > 0 || checksum || security.summary) && (
        <section className="ep-section">
          <div className="ep-heading"><h2>Security &amp; permissions</h2>
            {permissions > 0 && <button type="button" onClick={openPermissions}>Permissions ({permissions}) ↗</button>}
          </div>
          {security.summary && <p>{security.summary}</p>}
          <dl className="ep-specs">{specs.map(([label,value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
          {badges.length > 0 && <div className="ep-keywords">{badges.map(badge => <span key={badge}>{badge}</span>)}</div>}
          {checksum}
        </section>
      )}
    <RelatedProducts id={product.id} />
    </article>
  );
}

function RelatedProducts({ id }) {
  const [items, setItems] = useState([]);
  useEffect(() => {
    const controller = new AbortController();
    fetch(API + '/api/products', { signal: controller.signal })
      .then(response => response.ok ? response.json() : [])
      .then(data => setItems(data.filter(item => item.id !== id && item.logo)))
      .catch(() => {});
    return () => controller.abort();
  }, [id]);
  if (!items.length) return null;
  return <section className="ep-section more-products">
    <div className="ep-heading"><h2>More from Upper Store</h2><Link to="/products">View all →</Link></div>
    <div>{items.map(item => <Link key={item.id} to={'/products/' + encodeURIComponent(item.id)} state={{fromStore:true}}>
      <img loading="lazy" src={item.logo} alt="" referrerPolicy="no-referrer"/>{item.title}
    </Link>)}</div>
  </section>;
}
