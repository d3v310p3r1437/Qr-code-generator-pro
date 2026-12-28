/**
 * Cloudflare Workers front door, kept free of `cloudflare:*` imports so it can be tested in Node.
 *
 * The Express app was written for Vercel: it reads the client address from X-Forwarded-For
 * (trust proxy 1) and the visitor's country and city from Vercel's x-vercel-ip-* headers.
 * On Cloudflare those headers would come from the visitor, so every copy sent by the browser
 * is dropped and they are written again from what Cloudflare itself measured
 * (CF-Connecting-IP and request.cf). The server code stays the same on both hosts.
 */

const EDGE_HEADERS = ['x-forwarded-for', 'x-real-ip', 'x-forwarded-proto', 'x-forwarded-host', 'x-vercel-ip-country', 'x-vercel-ip-city'];

export interface CfProperties {
  country?: string;
  city?: string;
}

export function edgeRequest(request: Request, cf?: CfProperties): Request {
  const headers = new Headers(request.headers);
  for (const name of EDGE_HEADERS) headers.delete(name);

  const ip = request.headers.get('cf-connecting-ip');
  if (ip) headers.set('x-forwarded-for', ip);
  headers.set('x-forwarded-proto', new URL(request.url).protocol.replace(/:$/, ''));

  // XX = unknown, T1 = Tor (Cloudflare's codes): treated as no country, as on Vercel.
  const country = (cf?.country ?? request.headers.get('cf-ipcountry') ?? '').toUpperCase();
  if (/^[A-Z]{2}$/.test(country) && country !== 'XX' && country !== 'T1') headers.set('x-vercel-ip-country', country);
  if (cf?.city) headers.set('x-vercel-ip-city', encodeURIComponent(cf.city));

  return new Request(request, { headers });
}

/** The request the daily Cron Trigger sends to the app's own maintenance route. */
export function cronRequest(appUrl: string | undefined, secret: string | undefined): Request | null {
  if (!secret) return null;
  let origin = 'https://localhost';
  try {
    if (appUrl) origin = new URL(appUrl).origin;
  } catch {
    /* keep localhost: the route does not use the host */
  }
  return new Request(`${origin}/api/cron/maintenance`, { headers: { authorization: `Bearer ${secret}` } });
}
