const VALID_USERNAME_RE = /^[a-z0-9_.-]{2,50}$/;
const VALID_PRODUCT_ID_RE = /^[a-zA-Z0-9_-]{3,80}$/;
const PROFILE_ROUTE_RE = /^\/(?:developer|developers|dev)\/([^/?#]+)\/?$/i;
const PRODUCT_DETAIL_ROUTE_RE = /^\/products\/([^/?#]+)\/?$/i;
const STATIC_EXT_RE = /\.(?:js|mjs|cjs|css|map|png|jpe?g|webp|gif|svg|ico|woff2?|ttf|eot|json|txt|xml|pdf|mp3|mp4|webm|wasm)$/i;

function resolveBackendBase(env) {
  const raw = (env?.BACKEND_URL || env?.VITE_API_URL || 'https://upper-store.onrender.com').trim();
  return raw.replace(/\/api\/?$/i, '').replace(/\/+$/, '');
}

function escapeAttr(val) {
  return String(val || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildProfileDescription(dev, stats, cleanUsername) {
  const displayName = dev?.displayName || `@${cleanUsername}`;
  const uname = dev?.username || cleanUsername;
  const rawBio = dev?.bio && dev.bio !== 'None' ? String(dev.bio).replace(/\s+/g, ' ').trim() : '';
  const bioSnippet = rawBio ? ` ${rawBio.slice(0, 120)}` : '';
  const count = Number(stats?.productsCount || 0);
  const productsText = count > 0 ? ` ${count} published ${count === 1 ? 'release' : 'releases'}.` : '';

  return `${displayName} (@${uname}) on Upper Store.${bioSnippet}${productsText}`.trim();
}

function stripMarkdownToPlainText(raw) {
  return String(raw || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_~|-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function resolveProductMetaImage(product, origin, backendBase) {
  const candidate =
    product?.logo ||
    product?.image ||
    (Array.isArray(product?.images) && product.images[0]) ||
    '';
  const raw = String(candidate || '').trim();
  if (!raw) return `${origin}/logo.jpg`;
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith('/uploads/')) return `${backendBase}${raw}`;
  if (raw.startsWith('/')) return `${origin}${raw}`;
  return `${origin}/logo.jpg`;
}

function detectImageMime(imageUrl) {
  const lower = String(imageUrl || '').toLowerCase().split('?')[0];
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  return 'image/jpeg';
}

function buildProductDescription(product) {
  const parts = [];
  if (product?.category) parts.push(String(product.category).trim());
  if (product?.version) parts.push(`v${String(product.version).replace(/^v/i, '').trim()}`);
  if (product?.price) parts.push(String(product.price).trim());
  const creator = product?.developerName || (product?.developerUsername ? `@${product.developerUsername}` : '');
  if (creator) parts.push(`by ${creator}`);

  const prefix = parts.length > 0 ? `${parts.join(' · ')} — ` : '';
  const plainDesc = stripMarkdownToPlainText(product?.description || '');
  const fallback = 'Verified software & digital asset available on Upper Store.';
  const body = (plainDesc || fallback).slice(0, 180);
  return `${prefix}${body}`.trim();
}

function shouldSkipMiddleware(request, pathname) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return true;
  if (pathname.startsWith('/assets/') || pathname.startsWith('/api/')) return true;
  return STATIC_EXT_RE.test(pathname);
}

class HeadMetaRewriter {
  constructor(meta) {
    this.meta = meta;
  }

  element(el) {
    if (el.tagName === 'title') {
      el.setInnerContent(this.meta.title);
      return;
    }

    if (el.tagName === 'meta') {
      const nameAttr = (el.getAttribute('name') || '').toLowerCase();
      const propAttr = (el.getAttribute('property') || '').toLowerCase();
      const key = propAttr || nameAttr;

      const mapping = {
        description: this.meta.description,
        'og:type': this.meta.ogType,
        'og:title': this.meta.title,
        'og:description': this.meta.description,
        'og:image': this.meta.image,
        'og:image:alt': this.meta.imageAlt,
        'twitter:card': this.meta.twitterCard || 'summary',
        'twitter:title': this.meta.title,
        'twitter:description': this.meta.description,
        'twitter:image': this.meta.image,
        'twitter:image:alt': this.meta.imageAlt,
      };

      if (mapping[key]) {
        el.setAttribute('content', mapping[key]);
      }
      return;
    }

    if (el.tagName === 'head') {
      const extras = [
        `<meta property="og:url" content="${escapeAttr(this.meta.canonicalUrl)}" />`,
        `<meta property="og:image:secure_url" content="${escapeAttr(this.meta.image)}" />`,
        `<meta property="og:image:type" content="${escapeAttr(this.meta.imageType)}" />`,
      ];
      if (this.meta.imageWidth && this.meta.imageHeight) {
        extras.push(`<meta property="og:image:width" content="${this.meta.imageWidth}" />`);
        extras.push(`<meta property="og:image:height" content="${this.meta.imageHeight}" />`);
      }
      el.append(extras.join('\n    '), { html: true });
    }
  }
}

export async function onRequest(context) {
  const url = new URL(context.request.url);
  if (shouldSkipMiddleware(context.request, url.pathname)) {
    return context.next();
  }

  let response;
  try {
    response = await context.next();
  } catch (_) {
    return context.next();
  }

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('text/html')) {
    return response;
  }

  const meta = {
    title: 'Upper Store — Elite Digital Products & Software Marketplace',
    description: 'Discover verified digital tools, desktop software, games, and developer releases on Upper Store.',
    image: `${url.origin}/logo.jpg`,
    imageAlt: 'Upper Store Logo',
    imageType: 'image/jpeg',
    imageWidth: null,
    imageHeight: null,
    ogType: 'website',
    twitterCard: 'summary',
    canonicalUrl: `${url.origin}${url.pathname}`,
  };

  try {
    const profileMatch = url.pathname.match(PROFILE_ROUTE_RE);
    const productPathMatch = url.pathname.match(PRODUCT_DETAIL_ROUTE_RE);
    const productQueryId = url.pathname.replace(/\/+$/, '') === '/products' ? (url.searchParams.get('product') || '').trim() : '';
    const rawProductId = productQueryId || (productPathMatch ? decodeURIComponent(productPathMatch[1]).trim() : '');

    if (profileMatch) {
      const cleanUsername = decodeURIComponent(profileMatch[1]).replace(/^@/, '').trim().toLowerCase();
      if (VALID_USERNAME_RE.test(cleanUsername)) {
        const backendBase = resolveBackendBase(context.env);
        let vipTag = 'free';
        let displayLabel = `@${cleanUsername}`;

        try {
          const apiRes = await fetch(`${backendBase}/api/developers/profile/${encodeURIComponent(cleanUsername)}`, {
            method: 'GET',
            signal: AbortSignal.timeout(6500),
            headers: {
              Accept: 'application/json',
              'User-Agent': 'UpperStore-Edge-Meta/1.0',
            },
            cf: {
              cacheEverything: true,
              cacheTtl: 120,
            },
          });

          if (apiRes.ok) {
            const payload = await apiRes.json();
            const dev = payload?.developer;
            const stats = payload?.stats;
            if (dev) {
              const resolvedUname = dev.username || cleanUsername;
              displayLabel = dev.displayName || `@${resolvedUname}`;
              vipTag = dev.vipPlan || 'free';
              meta.title = `${displayLabel} (@${resolvedUname}) | Upper Store`;
              meta.description = buildProfileDescription(dev, stats, resolvedUname);
              meta.image = `${url.origin}/api/og-profile?u=${encodeURIComponent(resolvedUname)}&v=${encodeURIComponent(vipTag)}&sq=1`;
              meta.imageAlt = `${displayLabel} profile picture on Upper Store`;
              meta.imageType = 'image/png';
              meta.imageWidth = '800';
              meta.imageHeight = '800';
              meta.ogType = 'profile';
            }
          } else if (apiRes.status === 404) {
            meta.title = 'Upper Store — Profile Not Found';
          }
        } catch (_) {
          meta.title = `${displayLabel} | Upper Store`;
          meta.description = `View ${displayLabel}'s profile and verified releases on Upper Store.`;
          meta.image = `${url.origin}/api/og-profile?u=${encodeURIComponent(cleanUsername)}&sq=1`;
          meta.imageAlt = `${displayLabel} profile picture on Upper Store`;
          meta.imageType = 'image/png';
          meta.imageWidth = '800';
          meta.imageHeight = '800';
          meta.ogType = 'profile';
        }
      }
    } else if (rawProductId && VALID_PRODUCT_ID_RE.test(rawProductId)) {
      const backendBase = resolveBackendBase(context.env);
      meta.canonicalUrl = productQueryId
        ? `${url.origin}/products?product=${encodeURIComponent(rawProductId)}`
        : `${url.origin}/products/${encodeURIComponent(rawProductId)}`;

      try {
        const prodRes = await fetch(`${backendBase}/api/products/${encodeURIComponent(rawProductId)}`, {
          method: 'GET',
          signal: AbortSignal.timeout(6500),
          headers: {
            Accept: 'application/json',
            'User-Agent': 'UpperStore-Edge-Meta/1.0',
          },
          cf: {
            cacheEverything: true,
            cacheTtl: 120,
          },
        });

        if (prodRes.ok) {
          const product = await prodRes.json();
          if (product && product.title) {
            const verLabel = product.version ? ` v${String(product.version).replace(/^v/i, '').trim()}` : '';
            const resolvedImage = resolveProductMetaImage(product, url.origin, backendBase);
            meta.title = `${product.title}${verLabel} — Upper Store`;
            meta.description = buildProductDescription(product);
            meta.image = resolvedImage;
            meta.imageAlt = `${product.title} on Upper Store`;
            meta.imageType = detectImageMime(resolvedImage);
            meta.ogType = 'product';
            meta.twitterCard = product?.logo ? 'summary' : 'summary_large_image';
          }
        } else if (prodRes.status === 404) {
          meta.title = 'Upper Store — Product Not Found';
        }
      } catch (_) {
        // Fallback to default store metadata if backend times out
      }
    }

    const rewriter = new HTMLRewriter()
      .on('title', new HeadMetaRewriter(meta))
      .on('meta[name="description"]', new HeadMetaRewriter(meta))
      .on('meta[property^="og:"]', new HeadMetaRewriter(meta))
      .on('meta[name^="twitter:"]', new HeadMetaRewriter(meta))
      .on('head', new HeadMetaRewriter(meta));

    return rewriter.transform(response);
  } catch (_) {
    return response;
  }
}
