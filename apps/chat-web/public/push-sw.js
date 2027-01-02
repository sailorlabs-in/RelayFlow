// vibe-message-sw v1.2.0
// Service worker for vibe-message push and the RelayFlow PWA cache.
//
// Based on the file `npx vibe-message init` writes. Do not regenerate it with
// --force. RelayFlow changes: the asset cache (end of file), icons, routing of
// notification clicks (getTargetUrl, notificationclick) and the gateway URL.
// The page registers it with ?baseUrl=&appId= (see PUSH_SW_URL in pushClient.ts).

const swUrl = new URL(self.location.href);
const baseUrl =
  swUrl.searchParams.get('baseUrl') || 'https://vibemessage.sailorlabs.in/api';
const appId = swUrl.searchParams.get('appId') || '';

const DEFAULT_ICON = '/icon-192.png';
const DEFAULT_URL = '/';
const DEFAULT_TAG = 'vibe-message-notification';

const postJson = (path, body) =>
  fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

const parseCustomData = (raw) => {
  let customData = raw || {};
  if (typeof customData === 'string') {
    try {
      customData = JSON.parse(customData);
    } catch (_e) {
      // Fallback if not stringified JSON
    }
  }
  return customData;
};

const trackEvent = (logId, event, action) => {
  if (!logId) {
    return Promise.resolve();
  }
  const body = { logId: logId, event: event };
  if (action) {
    body.action = action;
  }
  return postJson('/sdk/track-event', body).catch((err) => {
    console.warn('[SW] Failed to track notification event:', err);
  });
};

const getVibeData = (notification) => {
  const data = (notification && notification.data) || {};
  return data.__vibe || {};
};

/** Notification data without the internal __vibe block (what BACKGROUND_MESSAGE carried before 1.2). */
const getLegacyData = (notification) => {
  const data = Object.assign({}, (notification && notification.data) || {});
  delete data.__vibe;
  return data;
};

/** Adds the thread to open, so a page that has to load picks it up from the URL. */
const getTargetUrl = (path, data, action) => {
  const url = new URL(path, self.location.origin);
  if (data.conversationId) {
    url.searchParams.set('notificationConvoId', data.conversationId);
    if (data.groupId) {
      url.searchParams.set('notificationGroupId', data.groupId);
    }
    // Only group pushes name a group (call pushes carry no isDm flag)
    url.searchParams.set('isDm', String(!data.groupId));
    if (action) {
      url.searchParams.set('notificationAction', action);
    }
  }
  return url.href;
};

const encodeKey = (key) =>
  key ? btoa(String.fromCharCode(...new Uint8Array(key))) : '';

const urlBase64ToUint8Array = (base64String) => {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
};

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    console.error('[SW] Failed to parse push data', e);
  }

  const logId = data.notificationLogId;

  const reportStatus = (status, errorMsg) => {
    if (!logId) {
      return Promise.resolve();
    }
    return postJson('/sdk/track', {
      logId: logId,
      status: status,
      errorMessage: errorMsg,
    }).catch((err) => {
      console.warn('[SW] Failed to report tracking status:', err);
    });
  };

  const promise = Promise.resolve()
    .then(() => {
      // Parse stringified JSON custom data if needed
      const customData = parseCustomData(data.data);

      // Handle silent notifications (no UI, just data sync)
      if (data.silent) {
        return self.clients
          .matchAll({ includeUncontrolled: true, type: 'window' })
          .then((clients) => {
            // Send silent message to all clients
            clients.forEach((client) => {
              client.postMessage({
                type: 'SILENT_MESSAGE',
                data: customData,
              });
            });
            return reportStatus('DELIVERED');
          });
      }

      const payload = Object.assign({}, data, {
        title: data.title || 'Notification',
        body: data.body || '',
        icon: data.icon || DEFAULT_ICON,
        data: customData,
      });

      // Check if any client window is focused (app is visible)
      return self.clients
        .matchAll({ includeUncontrolled: true, type: 'window' })
        .then((clients) => {
          const focusedClient = clients.find(
            (client) => client.visibilityState === 'visible' || client.focused,
          );

          if (focusedClient) {
            // App is visible - send the full payload to the foreground
            focusedClient.postMessage({
              type: 'FOREGROUND_MESSAGE',
              payload: payload,
            });
            return reportStatus('DELIVERED');
          }

          // App is not visible - show push notification
          const actions = Array.isArray(data.actions) ? data.actions : [];
          const options = {
            body: payload.body,
            icon: payload.icon,
            image: data.image,
            badge: data.badge,
            tag: data.tag || DEFAULT_TAG,
            requireInteraction: data.requireInteraction === true,
            silent: false,
            data: Object.assign(
              { click_action: data.click_action || DEFAULT_URL },
              typeof customData === 'object' && customData !== null
                ? customData
                : { data: customData },
              {
                __vibe: {
                  logId: logId,
                  actions: actions.map((a) => ({
                    action: a.action,
                    url: a.url,
                  })),
                  payload: payload,
                },
              },
            ),
          };
          if (actions.length) {
            options.actions = actions.map((a) => {
              const button = { action: a.action, title: a.title };
              if (a.icon) {
                button.icon = a.icon;
              }
              return button;
            });
          }
          if (data.renotify === true) {
            options.renotify = true;
          }
          if (Array.isArray(data.vibrate)) {
            options.vibrate = data.vibrate;
          }
          if (typeof data.timestamp === 'number') {
            options.timestamp = data.timestamp;
          }
          if (data.lang) {
            options.lang = data.lang;
          }
          if (data.dir) {
            options.dir = data.dir;
          }

          return self.registration
            .showNotification(payload.title, options)
            .then(() => reportStatus('DELIVERED'))
            .catch((err) =>
              reportStatus(
                'FAILED',
                'SW_SHOW_NOTIFICATION_ERROR: ' + err.message,
              ),
            );
        });
    })
    .catch((err) => {
      return reportStatus('FAILED', 'SW_PROCESS_ERROR: ' + err.message);
    });

  event.waitUntil(promise);
});

self.addEventListener('notificationclick', (event) => {
  const notification = event.notification;
  notification.close();

  const notificationData = notification.data || {};
  const vibe = getVibeData(notification);
  const action = event.action || undefined;
  const actionMatch =
    action && Array.isArray(vibe.actions)
      ? vibe.actions.find((a) => a.action === action)
      : null;

  const urlToOpen =
    (actionMatch && actionMatch.url) ||
    notificationData.click_action ||
    DEFAULT_URL;
  const absoluteUrl = getTargetUrl(urlToOpen, notificationData, action);

  const legacyPayload = getLegacyData(notification);
  const clickMessage = {
    type: 'NOTIFICATION_CLICK',
    event: {
      action: action,
      url: absoluteUrl,
      payload: vibe.payload || legacyPayload,
      notificationLogId: vibe.logId,
    },
  };

  const notifyClient = (client) => {
    client.postMessage(clickMessage);
    // Legacy background message callback
    client.postMessage({
      type: 'BACKGROUND_MESSAGE',
      payload: legacyPayload,
    });
  };

  const tracking = trackEvent(vibe.logId, 'CLICKED', action);

  const focusing = self.clients
    .matchAll({ type: 'window', includeUncontrolled: true })
    .then((clientList) => {
      // 1. Try to find a window with the exact URL
      for (const client of clientList) {
        if (client.url === absoluteUrl && 'focus' in client) {
          notifyClient(client);
          return client.focus();
        }
      }

      // 2. If no exact match, use any open window of the app
      for (const client of clientList) {
        if (client.url.startsWith(self.location.origin) && 'focus' in client) {
          notifyClient(client);
          // The dashboard switches threads in memory; other pages have to load it
          const onDashboard = new URL(client.url).pathname === '/';
          return client.focus().then((focused) => {
            if (!onDashboard && 'navigate' in client) {
              return client.navigate(absoluteUrl);
            }
            return focused;
          });
        }
      }

      // 3. If no window is open, open a new one
      if (self.clients.openWindow) {
        return self.clients.openWindow(absoluteUrl).then((client) => {
          if (client) {
            notifyClient(client);
          }
        });
      }
    })
    .catch((err) => {
      console.warn('[SW] Failed to open notification target:', err);
    });

  event.waitUntil(Promise.all([tracking, focusing]));
});

self.addEventListener('notificationclose', (event) => {
  const vibe = getVibeData(event.notification);
  event.waitUntil(trackEvent(vibe.logId, 'DISMISSED'));
});

self.addEventListener('pushsubscriptionchange', (event) => {
  const oldSubscription = event.oldSubscription;
  const oldEndpoint = oldSubscription && oldSubscription.endpoint;
  if (!appId || !oldEndpoint) {
    return;
  }

  const resubscribe = () => {
    const oldKey =
      oldSubscription.options && oldSubscription.options.applicationServerKey;
    const keyPromise = oldKey
      ? Promise.resolve(oldKey)
      : fetch(`${baseUrl}/sdk/vapid-public-key`)
          .then((res) => res.json())
          .then((json) => urlBase64ToUint8Array(json.data.publicKey));
    return keyPromise.then((applicationServerKey) =>
      self.registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: applicationServerKey,
      }),
    );
  };

  const promise = Promise.resolve(event.newSubscription)
    .then((subscription) => subscription || resubscribe())
    .then((subscription) => {
      if (!subscription) {
        return;
      }
      return postJson('/sdk/refresh-subscription', {
        appId: appId,
        oldEndpoint: oldEndpoint,
        subscription: {
          endpoint: subscription.endpoint,
          keys: {
            p256dh: encodeKey(subscription.getKey('p256dh')),
            auth: encodeKey(subscription.getKey('auth')),
          },
        },
      });
    })
    .catch((err) => {
      console.warn('[SW] Failed to refresh the push subscription:', err);
    });

  event.waitUntil(promise);
});

// ─── PWA asset cache ────────────────────────────────────────────────
//
// Pages come from the network, so nobody is left on an old copy of `/`. The
// cached `/` is only for being offline: it holds both the landing page and
// the loader for the app, and the page itself picks which one to show.
// Bump CACHE_NAME when these rules change; `activate` deletes older caches.

const CACHE_NAME = 'relayflow-cache-v2';
const OFFLINE_PAGE = '/';
const ASSETS_TO_CACHE = [OFFLINE_PAGE, '/manifest.json', '/icon-192.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      // `reload` skips the HTTP cache, so the offline page is today's page
      .then((cache) =>
        cache.addAll(
          ASSETS_TO_CACHE.map((url) => new Request(url, { cache: 'reload' })),
        ),
      ),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) => {
        return Promise.all(
          cacheNames.map((cacheName) => {
            if (cacheName !== CACHE_NAME) {
              return caches.delete(cacheName);
            }
          }),
        );
      })
      .then(() => self.clients.claim()),
  );
});

const putInCache = (key, response) =>
  caches.open(CACHE_NAME).then((cache) => cache.put(key, response));

/** Network first. Only a plain `/` is stored: other URLs can carry tokens. */
const handleNavigation = (event, url) =>
  fetch(event.request)
    .then((response) => {
      if (
        response.ok &&
        !response.redirected &&
        url.pathname === OFFLINE_PAGE &&
        !url.search
      ) {
        event.waitUntil(putInCache(OFFLINE_PAGE, response.clone()));
      }
      return response;
    })
    .catch((err) =>
      caches.match(OFFLINE_PAGE).then((cached) => {
        if (cached) {
          return cached;
        }
        throw err;
      }),
    );

/** Cached copy at once, refreshed in the background. */
const handleAsset = (event) =>
  caches.match(event.request).then((cached) => {
    const fromNetwork = fetch(event.request).then((response) => {
      if (response.status === 200) {
        event.waitUntil(putInCache(event.request, response.clone()));
      }
      return response;
    });
    if (cached) {
      // Offline: keep serving the cached response
      event.waitUntil(fromNetwork.catch(() => undefined));
      return cached;
    }
    return fromNetwork;
  });

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  const isSelfOrigin = url.origin === self.location.origin;

  // Skip non-GET requests and non-local requests
  if (event.request.method !== 'GET' || !isSelfOrigin) {
    return;
  }

  // Exclude WebSockets, API calls, dynamic socket.io, and Next.js dev HMR paths
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.includes('/socket.io') ||
    url.pathname.includes('/_next/webpack-hmr') ||
    url.pathname.includes('hot-update') ||
    url.pathname.startsWith('/_next/data/')
  ) {
    return;
  }

  // Page data for in-app navigation belongs to one build: never cache it
  if (url.searchParams.has('_rsc') || event.request.headers.has('RSC')) {
    return;
  }

  event.respondWith(
    event.request.mode === 'navigate'
      ? handleNavigation(event, url)
      : handleAsset(event),
  );
});
