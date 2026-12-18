import { io, type Socket } from 'socket.io-client';

import { liveCookies } from './http';
import type { TestApp } from './test-app';
import type { TestUser } from './users';

export type ClientSocket = Socket;

const open = new Set<Socket>();

/**
 * Connects to the /chat namespace with the user's session cookie and waits
 * for the connection (rejects with the server's connect_error).
 */
export function connectSocket(
  t: TestApp,
  user: Pick<TestUser, 'cookies'> | null,
  options: { cookieHeader?: string; origin?: string } = {},
): Promise<Socket> {
  const cookie =
    options.cookieHeader ?? (user ? liveCookies(user.cookies).join('; ') : '');
  const socket = io(`${t.baseUrl}/chat`, {
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
    extraHeaders: {
      ...(cookie ? { cookie } : {}),
      ...(options.origin ? { origin: options.origin } : {}),
    },
  });
  open.add(socket);
  return new Promise((resolve, reject) => {
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', (err) => {
      open.delete(socket);
      socket.close();
      reject(err);
    });
  });
}

/** Resolves with the next `event` payload matching `predicate`. */
export function waitForEvent<T = any>(
  socket: Socket,
  event: string,
  predicate: (payload: T) => boolean = () => true,
  timeoutMs = 4000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Timed out waiting for "${event}"`));
    }, timeoutMs);
    const handler = (payload: T) => {
      if (!predicate(payload)) {
        return;
      }
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(payload);
    };
    socket.on(event, handler);
  });
}

/** Asserts no matching `event` arrives within `windowMs`. */
export function expectNoEvent(
  socket: Socket,
  event: string,
  predicate: (payload: any) => boolean = () => true,
  windowMs = 400,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const handler = (payload: unknown) => {
      if (predicate(payload)) {
        socket.off(event, handler);
        clearTimeout(timer);
        reject(new Error(`Unexpected "${event}": ${JSON.stringify(payload)}`));
      }
    };
    const timer = setTimeout(() => {
      socket.off(event, handler);
      resolve();
    }, windowMs);
    socket.on(event, handler);
  });
}

/** Emits and resolves with the server handler's return value (the ack). */
export function emitWithAck<T = any>(
  socket: Socket,
  event: string,
  payload?: unknown,
  timeoutMs = 4000,
): Promise<T> {
  return socket.timeout(timeoutMs).emitWithAck(event, payload) as Promise<T>;
}

export const sleep = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** Closes every socket opened by connectSocket. */
export function closeAllSockets(): void {
  for (const socket of open) {
    socket.removeAllListeners();
    socket.close();
  }
  open.clear();
}
