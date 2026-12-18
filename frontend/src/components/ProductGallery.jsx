import { useEffect, useRef, useState } from 'react';

function getDemo(value) {
  if (!value?.trim()) return null;
  let url;
  try {
    url = new URL(value, window.location.origin);
  } catch {
    return null;
  }
  if (!['https:', 'http:'].includes(url.protocol)) return null;

  const host = url.hostname.replace(/^(www|m|music)\./, '');
  const [, path, key] = url.pathname.split('/');
  if (['youtu.be', 'youtube.com', 'youtube-nocookie.com'].includes(host)) {
    const id = host === 'youtu.be' ? path : path === 'watch' ? url.searchParams.get('v') : key;
    if (!/^[\w-]{11}$/.test(id || '')) return null;
    return {
      link: url.href,
      embed: `https://www.youtube.com/embed/${id}?autoplay=1&playsinline=1&rel=0`,
      thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      label: 'Watch on YouTube',
    };
  }
  if (host === 'drive.google.com') {
    const id = url.pathname.match(/\/file\/d\/([\w-]+)/)?.[1] || url.searchParams.get('id');
    if (!/^[\w-]+$/.test(id || '')) return null;
    return {link: url.href, embed: `https://drive.google.com/file/d/${id}/preview`, label: 'Open in Drive'};
  }
  return { link: url.href, label: 'Open video' };
}

function DemoPlayer({ demo, title, poster, dismiss }) {
  const dialog = useRef(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);

  return (
    <dialog className="demo-player" ref={dialog} aria-label={`${title} video demo`}
      onCancel={dismiss} onClick={e => { if (e.target === dialog.current) dismiss(); }}>
      <div className="demo-bar">
        <strong>{title}</strong>
        <a href={demo.link} target="_blank" rel="noopener noreferrer">{demo.label} ↗</a>
        <button type="button" aria-label="Close video" onClick={dismiss} autoFocus>×</button>
      </div>
      {demo.embed ? (
        <iframe src={demo.embed} title={`${title} demo`} referrerPolicy="strict-origin-when-cross-origin"
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen />
      ) : failed ? (
        <p>Video unavailable here. Use the link above to open it directly.</p>
      ) : (
        <video src={demo.link} poster={poster || undefined} controls playsInline autoPlay onError={() => setFailed(true)} />
      )}
    </dialog>
  );
}

export default function ProductGallery({ product, images, enlarge, playing, setPlaying }) {
  const demo = getDemo(product.videoUrl);
  const rail = useRef(null);
  const [edges, setEdges] = useState([false, false]);
  const [failed, setFailed] = useState([]);
  const visible = images.filter(url => !failed.includes(url));
  const poster = [product.videoPoster, demo?.thumbnail, ...visible, product.logo]
    .find(url => url?.trim() && !failed.includes(url));
  const count = visible.length + Number(Boolean(demo));

  useEffect(() => {
    const node = rail.current;
    if (!node) return;
    const measure = () => {
      const left = node.scrollLeft > 2;
      const right = node.scrollWidth - node.clientWidth - node.scrollLeft > 2;
      setEdges(previous => previous[0] === left && previous[1] === right ? previous : [left, right]);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    for (const tile of node.children) observer.observe(tile);
    node.addEventListener('scroll', measure, { passive: true });
    measure();
    return () => {
      observer.disconnect();
      node.removeEventListener('scroll', measure);
    };
  }, [count]);

  function step(direction) {
    const node = rail.current;
    const positions = Array.from(node.children, item => item.offsetLeft - node.firstElementChild.offsetLeft);
    const target = direction > 0
      ? positions.find(x => x > node.scrollLeft + 3)
      : positions.reverse().find(x => x < node.scrollLeft - 3);
    node.scrollTo({ left: target ?? (direction > 0 ? node.scrollWidth : 0) });
  }

  if (!count) return null;
  return (
    <section className="ep-gallery" aria-label="Product media">
      <div className="ep-rail" ref={rail}>
        {demo && (
          <button type="button" className="ep-demo" aria-label="Play demo video" onClick={() => setPlaying(true)}>
            {poster && <img src={poster} alt="" referrerPolicy="no-referrer"
              onError={() => setFailed(previous => [...previous, poster])} />}
            <span aria-hidden="true"><svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4v16l13-8z"/></svg></span>
            <b>Video demo</b>
          </button>
        )}
        {visible.map((url, index) => (
          <button type="button" key={url} onClick={() => enlarge(url, visible)}
            aria-label={`Enlarge screenshot ${index + 1}`}>
            <img src={url} alt={`${product.title} screenshot ${index + 1}`} referrerPolicy="no-referrer"
              onError={() => setFailed(previous => [...previous, url])} />
          </button>
        ))}
      </div>
      {edges.map((enabled, i) => enabled && (
        <button type="button" key={i} className={i ? 'ep-next' : 'ep-prev'}
          aria-label={i ? 'Next preview' : 'Previous preview'} onClick={() => step(i ? 1 : -1)}>
          {i ? '›' : '‹'}
        </button>
      ))}
      {playing && demo && <DemoPlayer demo={demo} poster={poster} title={product.title} dismiss={() => setPlaying(false)} />}
    </section>
  );
}
