// Cloudflare Pages Function — /play/:code/manifest.webmanifest
//
// Lets the prize draw be added to an iPad's Home Screen and opened full screen,
// with no Safari address bar.
//
// Why a manifest of its own and not /site.webmanifest: that one starts at "/".
// iOS opens a Home Screen app at its manifest's start_url, so a game added from
// /play/AB12CD with the site-wide manifest would reopen on the Mellow Play home
// page instead of the game. This one is built per link so the icon reopens
// exactly the event it was added from. The page swaps this link in at runtime
// (PrizeDrawPlay), so the rest of the site keeps its own manifest untouched.
//
// Untyped context param on purpose — see functions/news/[id].ts.

const CODE = /^[A-Za-z0-9-]{4,64}$/;

export const onRequestGet = (context: any) => {
  const code = String(context.params?.code ?? '');
  if (!CODE.test(code)) return new Response('Not found', { status: 404 });

  const start = `/play/${code}`;
  const manifest = {
    id: start,
    name: 'Mellow Play จับรางวัล',
    short_name: 'จับรางวัล',
    lang: 'th',
    start_url: start,
    // Everything under /play/ stays inside the app window; other links leave it.
    scope: '/play/',
    display: 'standalone',
    orientation: 'any',
    theme_color: '#0b1d4a',
    background_color: '#0b1d4a',
    icons: [
      { src: '/web-app-manifest-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/web-app-manifest-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    ],
  };

  return new Response(JSON.stringify(manifest), {
    headers: {
      'content-type': 'application/manifest+json; charset=utf-8',
      'cache-control': 'public, max-age=3600',
      // The link is private; its manifest should not be indexed either.
      'x-robots-tag': 'noindex, nofollow',
    },
  });
};
