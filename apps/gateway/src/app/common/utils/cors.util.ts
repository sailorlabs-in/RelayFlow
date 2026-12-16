import { authConfig } from '@chat-app/config';

type OriginCallback = (err: Error | null, allow?: boolean) => void;

/**
 * CORS origin check shared by HTTP and Socket.IO. Credentialed requests
 * (cookies) need an explicit origin, so "*" is never used. Requests without an
 * Origin header (same-origin, curl, server-to-server) are allowed.
 */
export const corsOrigin = (
  origin: string | undefined,
  callback: OriginCallback,
): void => {
  if (!origin) {
    callback(null, true);
    return;
  }
  const allowed = authConfig().corsOrigins;
  callback(null, allowed.includes(origin.replace(/\/+$/, '')));
};
