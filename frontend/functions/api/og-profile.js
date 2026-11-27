const VALID_USERNAME_RE = /^[a-z0-9_.-]{2,50}$/;

function resolveBackendBase(env) {
  const raw = (env?.BACKEND_URL || env?.VITE_API_URL || 'https://upper-store.onrender.com').trim();
  return raw.replace(/\/api\/?$/i, '').replace(/\/+$/, '');
}

async function fallbackLogoResponse(context, origin) {
  try {
    const assetReq = new Request(`${origin}/logo.jpg`);
    const assetRes = context.env?.ASSETS
      ? await context.env.ASSETS.fetch(assetReq)
      : await fetch(assetReq);
    if (assetRes && assetRes.ok) {
      const headers = new Headers(assetRes.headers);
      headers.set('Cache-Control', 'public, max-age=60');
      headers.set('Access-Control-Allow-Origin', '*');
      return new Response(assetRes.body, { status: 200, headers });
    }
  } catch (_) {}
  return Response.redirect(`${origin}/logo.jpg`, 302);
}

export async function onRequestGet(context) {
  const url = new URL(context.request.url);
  const rawUser = url.searchParams.get('u') || url.searchParams.get('username') || '';
  const cleanUsername = rawUser.replace(/^@/, '').trim().toLowerCase();

  if (!VALID_USERNAME_RE.test(cleanUsername)) {
    return fallbackLogoResponse(context, url.origin);
  }

  const backendBase = resolveBackendBase(context.env);
  const targetUrl = `${backendBase}/api/developers/og-image/${encodeURIComponent(cleanUsername)}`;

  try {
    const upstream = await fetch(targetUrl, {
      method: 'GET',
      signal: AbortSignal.timeout(4500),
      headers: {
        Accept: 'image/png,image/*;q=0.8',
        'User-Agent': 'UpperStore-Edge-OG/1.0',
      },
      cf: {
        cacheEverything: true,
        cacheTtl: 300,
      },
    });

    const contentType = upstream.headers.get('content-type') || '';
    if (upstream.ok && contentType.startsWith('image/')) {
      return new Response(upstream.body, {
        status: 200,
        headers: {
          'Content-Type': contentType,
          'Cache-Control': 'public, max-age=300, s-maxage=600, stale-while-revalidate=1800',
          'Access-Control-Allow-Origin': '*',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }
  } catch (_) {}

  return fallbackLogoResponse(context, url.origin);
}
