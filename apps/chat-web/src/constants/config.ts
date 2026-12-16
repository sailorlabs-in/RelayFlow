/** localhost, loopback and private LAN addresses used during development. */
const LOCAL_DEV_HOST =
  /^(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/;

/**
 * Auth cookies are SameSite=Lax, so the browser only sends them when the page
 * and the API are on the same site: a page on localhost calling a LAN IP (or
 * the other way round) gets 401 on every request after login. In development
 * the configured URL is therefore pointed at the host the page was opened on,
 * keeping its port and path. Non-local URLs are used as configured.
 */
const resolveUrl = (configured: string | undefined, path: string): string => {
  if (typeof window === 'undefined') {
    return configured || `http://localhost:4001${path}`;
  }
  const { hostname, protocol, host } = window.location;
  if (configured) {
    const url = new URL(configured);
    if (
      url.hostname !== hostname &&
      LOCAL_DEV_HOST.test(url.hostname) &&
      LOCAL_DEV_HOST.test(hostname)
    ) {
      url.hostname = hostname;
      return url.toString().replace(/\/$/, '');
    }
    return configured;
  }
  if (LOCAL_DEV_HOST.test(hostname)) {
    return `http://${hostname}:4001${path}`;
  }
  return `${protocol}//${host}${path}`;
};

export const API_URL = resolveUrl(process.env.NEXT_PUBLIC_API_URL, '/api');
export const SOCKET_URL = resolveUrl(
  process.env.NEXT_PUBLIC_SOCKET_URL,
  '/chat',
);
