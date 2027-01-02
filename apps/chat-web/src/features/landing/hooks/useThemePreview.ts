'use client';

import { useCallback, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';

import { prefersReducedMotion } from '@/components/motion/gsap';
import { DEFAULT_THEME_SCHEMA } from '@/constants/themeSchemas';

const ATTRIBUTE = 'data-theme-schema';

interface Origin {
  x: number;
  y: number;
}

type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => void) => {
    ready: Promise<void>;
    finished: Promise<void>;
  };
};

/** Runs `update` while the new look spreads out from `origin`. */
function ripple(origin: Origin, update: () => void): void {
  const html = document.documentElement;
  const { startViewTransition } = document as ViewTransitionDocument;

  if (prefersReducedMotion()) {
    update();
    return;
  }
  if (!startViewTransition) {
    html.dataset.themeFade = '';
    update();
    window.setTimeout(() => delete html.dataset.themeFade, 500);
    return;
  }

  const run = String(Date.now());
  html.dataset.themeRipple = run;
  const transition = startViewTransition.call(document, update);
  const { x, y } = origin;
  const radius = Math.hypot(
    Math.max(x, window.innerWidth - x),
    Math.max(y, window.innerHeight - y),
  );
  transition.ready
    .then(() =>
      html.animate(
        {
          clipPath: [
            `circle(0px at ${x}px ${y}px)`,
            `circle(${radius}px at ${x}px ${y}px)`,
          ],
        },
        {
          duration: 850,
          easing: 'cubic-bezier(0.45, 0, 0.15, 1)',
          pseudoElement: '::view-transition-new(root)',
        },
      ),
    )
    // Skipped, for example by a quick second choice: the theme is still set
    .catch(() => undefined);
  transition.finished
    .catch(() => undefined)
    .finally(() => {
      if (html.dataset.themeRipple === run) {
        delete html.dataset.themeRipple;
      }
    });
}

/**
 * Tries a colour theme on the whole page. Nothing is saved, and the visitor's
 * own theme comes back when the landing page goes away.
 */
export function useThemePreview(): {
  schema: string;
  preview: (schema: string, origin: Origin) => void;
} {
  const [schema, setSchema] = useState(DEFAULT_THEME_SCHEMA);

  useEffect(() => {
    const html = document.documentElement;
    const original = html.getAttribute(ATTRIBUTE) || DEFAULT_THEME_SCHEMA;
    setSchema(original);

    // A full page load away keeps this page in the back/forward cache
    const onPageHide = () => {
      html.setAttribute(ATTRIBUTE, original);
      setSchema(original);
    };
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      html.setAttribute(ATTRIBUTE, original);
    };
  }, []);

  const preview = useCallback((next: string, origin: Origin) => {
    ripple(origin, () => {
      document.documentElement.setAttribute(ATTRIBUTE, next);
      // Inside the transition, so the new name is part of the new picture
      flushSync(() => setSchema(next));
    });
  }, []);

  return { schema, preview };
}
