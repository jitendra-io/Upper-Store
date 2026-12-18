import { useEffect, useRef, useState } from 'react';

export default function ProductShare({ product }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef();
  useEffect(() => () => clearTimeout(timer.current), []);

  async function share() {
    const url = window.location.origin + '/products/' + encodeURIComponent(product.id);
    if (navigator.share) {
      try {
        await navigator.share({ title: product.title, url });
        return;
      } catch (error) {
        if (error.name === 'AbortError') return;
      }
    }

    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt('Copy product link', url);
    }
  }

  return (
    <button type="button" className={'sidebar-share-btn' + (copied ? ' copied' : '')}
      aria-label={copied ? 'Product link copied' : 'Share product link'} onClick={share}>
      {copied ? <span role="status">✓ Copied</span> : (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/>
          <path d="M9 11L15 7M9 13L15 17"/>
        </svg>
      )}
    </button>
  );
}
