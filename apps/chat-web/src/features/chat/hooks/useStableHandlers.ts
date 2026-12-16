import { useLayoutEffect, useRef, useState } from 'react';

type Handlers = Record<string, (...args: any[]) => any>;

/**
 * Wraps each handler in a function whose identity never changes but which
 * always calls the latest version. Memoized children (message rows) can then
 * skip re-rendering when the parent re-renders for unrelated state, such as
 * every keystroke in the composer.
 *
 * Only call the returned functions from event handlers and effects, never
 * during render: they read the handlers committed by the last render.
 */
export function useStableHandlers<T extends Handlers>(handlers: T): T {
  const latest = useRef(handlers);
  useLayoutEffect(() => {
    latest.current = handlers;
  });

  const [stable] = useState(() => {
    const out: Handlers = {};
    for (const key of Object.keys(handlers)) {
      out[key] = (...args: unknown[]) => latest.current[key](...args);
    }
    return out as T;
  });
  return stable;
}
