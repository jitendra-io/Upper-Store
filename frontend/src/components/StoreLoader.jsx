import { createContext, useContext, useLayoutEffect, useState } from 'react';
import './StoreLoader.css';

const PendingContext = createContext(null);

// A route can wait on data without restarting the logo animation.
export function PageLoading() {
  const setPending = useContext(PendingContext);
  useLayoutEffect(() => {
    if (!setPending) return;
    setPending(true);
    return () => setPending(false);
  }, [setPending]);
  return setPending ? null : <StoreLoader />;
}

const mainTabs = new Set(['/', '/products', '/about', '/faq', '/contact']);

export function RouteLoading({ pathname, children }) {
  const path = pathname.toLowerCase().replace(/\/+$/, '') || '/';
  const [route, setRoute] = useState({ path, skip: false });
  if (route.path !== path) {
    setRoute({ path, skip: mainTabs.has(route.path) && mainTabs.has(path) });
  }
  return <RouteTransition key={pathname} skip={route.skip}>{children}</RouteTransition>;
}

function RouteTransition({ skip, children }) {
  const [pending, setPending] = useState(false);
  const [entering, setEntering] = useState(true);
  return (
    <PendingContext.Provider value={setPending}>
      <div className="route-page-container">{children}</div>
      {!skip && (pending || entering) && (
        <StoreLoader variant="route" leaving={!pending} onComplete={() => setEntering(false)} />
      )}
    </PendingContext.Provider>
  );
}

export default function StoreLoader({ variant = 'panel', label = 'Loading Upper Store', leaving, onComplete }) {
  return (
    <span
      className={`store-loader store-loader-${variant}${leaving ? ' is-leaving' : ''}`}
      role="status"
      aria-label={label}
      onAnimationEnd={event => {
        if (event.target === event.currentTarget && leaving) onComplete?.();
      }}
    >
      <img src="/logo.jpg" alt="" />
      {variant !== 'icon' && <span className="store-wordmark"><span>Upper</span> Store</span>}
    </span>
  );
}
