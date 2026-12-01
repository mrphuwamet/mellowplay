// Cloudflare Pages Function — /play/:code
//
// Serves the app shell (index.html) for a prize-draw link with the "install as an
// app" tags already in it.
//
// Why this exists: iOS decides what "Add to Home Screen" saves from the HTML it
// was served, not from what JavaScript changed afterwards. The shell points at
// the site-wide /site.webmanifest, whose start_url is "/", so an icon added from
// /play/AB12CD reopened on the Mellow Play home page. Swapping the manifest link
// in with JS after load (PrizeDrawPlay still does, harmlessly) is too late for
// iOS. Rewriting it here puts the right one in the very first response.
//
// Only this route is touched; every other page keeps the untouched shell.
//
// Untyped context param on purpose — see functions/news/[id].ts.

const CODE = /^[A-Za-z0-9-]{4,64}$/;

export const onRequestGet = async (context: any) => {
  const response: Response = await context.next();
  const code = String(context.params?.code ?? '');
  const type = response.headers.get('content-type') || '';
  if (!CODE.test(code) || !type.includes('text/html')) return response;

  const rewritten = new HTMLRewriter()
    // This link's own manifest: start_url is this game, not "/".
    .on('link[rel="manifest"]', {
      element(el: any) { el.setAttribute('href', `/play/${code}/manifest.webmanifest`); },
    })
    // Let the scene run under the notch / rounded corners (the UI keeps clear via safe-area insets).
    .on('meta[name="viewport"]', {
      element(el: any) {
        const content = el.getAttribute('content') || '';
        if (!/viewport-fit/.test(content)) el.setAttribute('content', `${content}, viewport-fit=cover`);
      },
    })
    .on('meta[name="apple-mobile-web-app-title"]', {
      element(el: any) { el.setAttribute('content', 'จับรางวัล'); },
    })
    .on('head', {
      element(el: any) {
        el.append(
          '<meta name="apple-mobile-web-app-capable" content="yes">' +
          '<meta name="mobile-web-app-capable" content="yes">' +
          '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">' +
          '<meta name="theme-color" content="#0b1d4a">' +
          '<meta name="robots" content="noindex,nofollow">',
          { html: true },
        );
      },
    })
    .transform(response);

  const out = new Response(rewritten.body, rewritten);
  // The link is private: keep it out of search results.
  out.headers.set('x-robots-tag', 'noindex, nofollow');
  return out;
};
