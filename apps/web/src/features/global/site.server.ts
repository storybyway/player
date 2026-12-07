export function globalSiteOrigin() {
  const url = new URL(process.env.SITE_URL ?? 'https://global.folio.example')
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) {
    throw new Error('SITE_URL must be an HTTP(S) origin')
  }
  return url.origin
}
