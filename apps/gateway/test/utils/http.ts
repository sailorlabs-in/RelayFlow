import request from 'supertest';
import type { Test } from 'supertest';

import type { TestApp } from './test-app';

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';

export interface Caller {
  cookies?: string[];
  deviceId?: string;
}

/** Drops cookies that a response cleared (`name=;`), like a browser would. */
export const liveCookies = (cookies: string[] = []): string[] =>
  cookies.filter((cookie) => !/^[^=]+=(;|$)/.test(cookie));

/** Reads Set-Cookie into a Cookie header list (name=value only). */
export const cookiesFrom = (res: { headers: Record<string, unknown> }) => {
  const raw = res.headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : raw ? [String(raw)] : [];
  return list.map((cookie: string) => cookie.split(';')[0]);
};

/** Full Set-Cookie strings, keyed by cookie name. */
export const setCookieMap = (res: {
  headers: Record<string, unknown>;
}): Record<string, string> => {
  const raw = res.headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : raw ? [String(raw)] : [];
  return Object.fromEntries(
    list.map((cookie: string) => [cookie.split('=')[0], cookie]),
  );
};

/**
 * Supertest call against /api, signed in as `caller` (its cookies and device
 * id) when given.
 */
export function api(
  t: TestApp,
  method: Method,
  path: string,
  caller?: Caller | null,
  body?: unknown,
): Test {
  const url = `/api${path.startsWith('/') ? path : `/${path}`}`;
  let req = request(t.server)[method](url);
  if (caller?.cookies?.length) {
    req = req.set('Cookie', liveCookies(caller.cookies));
  }
  if (caller?.deviceId) {
    req = req.set('x-device-id', caller.deviceId);
  }
  if (body !== undefined && method !== 'get') {
    req = req.send(body as object);
  }
  return req;
}

/** The `name=value` cookie from a cookie list; throws when it is missing. */
export const cookieNamed = (cookies: string[], name: string): string => {
  const found = cookies.find((cookie) => cookie.startsWith(`${name}=`));
  if (!found) {
    throw new Error(`No ${name} cookie in ${JSON.stringify(cookies)}`);
  }
  return found;
};

/** Unwraps the ResponseInterceptor envelope. */
export const data = <T = any>(res: { body: { data: T } }): T => res.body.data;
