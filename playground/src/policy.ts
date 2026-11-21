// The page's content security policy (design 8, requirement 7.3). vite.config.ts writes it into the
// built page as a <meta> tag, because GitHub Pages can't set response headers. The browser test reads
// it from here to check the built page.
//
// - style-src 'unsafe-inline': CodeMirror's styles, the same exception the Forge app has.
// - img-src data: the lint markers' icons, which CodeMirror writes as data URLs. They make no request.
// - connect-src 'none': no fetch, XHR or WebSocket, to anywhere.

export const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
].join('; ');
