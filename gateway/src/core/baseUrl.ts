// Reine Normalisierung einer http(s)-Base-URL (ohne Zugangsdaten/Query/Fragment).

export function normalizeBaseUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('base_url: gueltige http(s)-URL erwartet');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('base_url: nur http/https');
  if (url.username || url.password) throw new Error('base_url: Zugangsdaten gehoeren in headers, nicht in die URL');
  if (url.search || url.hash) throw new Error('base_url: ohne Query/Fragment');
  url.pathname = url.pathname.replace(/\/+$/, '');
  return url.toString().replace(/\/$/, '');
}