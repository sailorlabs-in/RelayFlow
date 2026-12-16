import type { AxiosRequestConfig } from 'axios';
import axios from 'axios';

import { API_URL } from '@/constants/config';
import { store } from '@/store';
import { sessionEnded } from '@/store/slices/authSlice';
import {
  API_CACHE_TTL_MS,
  clearApiCache,
  invalidateForMutation,
  readCache,
  writeCache,
} from './apiCache';
import { getOrCreateDeviceToken } from './deviceToken';

const activeControllers = new Map<string, AbortController>();

export type RefreshOutcome = 'ok' | 'unauthorized' | 'error';

let refreshInFlight: Promise<RefreshOutcome> | null = null;

/**
 * Rotates the session cookies via POST /auth/refresh. Concurrent callers share
 * one request, because refresh tokens are single use. 'unauthorized' means the
 * session is gone; 'error' means the server could not be reached.
 */
export function refreshSession(): Promise<RefreshOutcome> {
  if (!refreshInFlight) {
    refreshInFlight = axios
      .post(`${API_URL}/auth/refresh`, {}, { withCredentials: true })
      .then((): RefreshOutcome => 'ok')
      .catch(
        (error): RefreshOutcome =>
          error?.response?.status === 401 ? 'unauthorized' : 'error',
      )
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
}

const isAuthEndpoint = (url: string): boolean => /\/auth\//.test(url);

const ApiRequest = async (
  url: string,
  method: 'get' | 'post' | 'patch' | 'delete' | 'put',
  data: any = {},
  isUseAccessToken = true,
  signal?: AbortSignal,
  isRetry = false,
): Promise<any> => {
  const reqKey = `${method.toUpperCase()}:${url}`;

  let requestSignal = signal;
  if (method.toLowerCase() === 'get') {
    if (activeControllers.has(reqKey)) {
      const existingController = activeControllers.get(reqKey);
      existingController?.abort();
    }

    const controller = new AbortController();
    activeControllers.set(reqKey, controller);

    requestSignal = signal || controller.signal;
  }

  const deviceId =
    typeof window !== 'undefined' ? getOrCreateDeviceToken() : null;

  const apiRequestPayload: AxiosRequestConfig = {
    url:
      url.startsWith('http://') || url.startsWith('https://')
        ? url
        : `${API_URL}${url.startsWith('/') ? '' : '/'}${url}`,
    method,
    data: method.toLowerCase() === 'get' ? undefined : data,
    params: method.toLowerCase() === 'get' ? data : undefined,
    headers: {
      'x-device-id': deviceId || undefined,
    },
    // The session lives in httpOnly cookies set by the gateway.
    withCredentials: true,
    responseType: 'json',
    signal: requestSignal,
  };

  try {
    const response = await axios(apiRequestPayload);

    if (method.toLowerCase() === 'get' && activeControllers.has(reqKey)) {
      activeControllers.delete(reqKey);
    } else if (method.toLowerCase() !== 'get') {
      invalidateForMutation(url);
    }

    return response.data;
  } catch (error: any) {
    if (method.toLowerCase() === 'get' && activeControllers.has(reqKey)) {
      activeControllers.delete(reqKey);
    }

    if (
      axios.isCancel(error) ||
      error.name === 'AbortError' ||
      error.name === 'CanceledError'
    ) {
      throw new Error('Request cancelled');
    }

    // Expired access cookie: refresh the session once, then retry.
    if (
      error.response?.status === 401 &&
      isUseAccessToken &&
      !isRetry &&
      !isAuthEndpoint(url)
    ) {
      const outcome = await refreshSession();
      if (outcome === 'ok') {
        return ApiRequest(url, method, data, isUseAccessToken, signal, true);
      }
      if (outcome === 'unauthorized') {
        clearApiCache();
        store.dispatch(sessionEnded());
      }
    } else if (error.response?.status === 401 && isUseAccessToken) {
      clearApiCache();
      store.dispatch(sessionEnded());
    }

    throw error;
  }
};

/**
 * GET with a short cache (default 1 minute) and request sharing: callers
 * asking for the same URL while it is cached or in flight get the same
 * response. Use for read-heavy endpoints whose data is also kept fresh by
 * socket events; `force` skips the cache (the result is cached again).
 */
export function cachedGet<T = any>(
  url: string,
  options: { ttlMs?: number; force?: boolean } = {},
): Promise<T> {
  const { ttlMs = API_CACHE_TTL_MS, force = false } = options;
  if (!force) {
    const hit = readCache<T>(url);
    if (hit) {
      return hit;
    }
  }
  // Own signal: a later identical GET must not abort this shared request.
  const request = ApiRequest(
    url,
    'get',
    {},
    true,
    new AbortController().signal,
  ) as Promise<T>;
  return writeCache(url, request, ttlMs);
}

export default ApiRequest;
