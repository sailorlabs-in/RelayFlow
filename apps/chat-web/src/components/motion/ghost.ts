'use client';

import type { RefObject } from 'react';
import { useLayoutEffect, useRef } from 'react';

import { gsap, prefersReducedMotion } from './gsap';

type GhostAnimator = (ghost: HTMLElement, tl: gsap.core.Timeline) => void;

interface GhostOptions {
  /**
   * Element the ghost is placed in, positioned over the original. Defaults to
   * `document.body` (fixed positioning). Pass a positioned ancestor when the
   * ghost has to stay under UI that floats over that ancestor.
   */
  host?: HTMLElement | null;
  zIndex?: number;
}

/**
 * Snapshot `el` into an inert copy that sits exactly where `el` is, so React
 * can unmount the real element while the copy animates out. Scroll offsets
 * are copied (cloneNode resets them) and ids are stripped so the copy can't
 * be found in place of the live element.
 *
 * Returns a function that inserts the copy and starts the animation, or null
 * when nothing should play (reduced motion, detached element).
 */
export function prepareGhost(
  el: HTMLElement,
  animate: GhostAnimator,
  { host, zIndex = 60 }: GhostOptions = {},
): (() => void) | null {
  if (prefersReducedMotion() || !el.isConnected) {
    return null;
  }

  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) {
    return null;
  }

  // Remember which inner scrollers were scrolled, by document order.
  const scrolled: Array<[number, number, number]> = [];
  el.querySelectorAll<HTMLElement>('*').forEach((node, i) => {
    if (node.scrollTop || node.scrollLeft) {
      scrolled.push([i, node.scrollTop, node.scrollLeft]);
    }
  });

  const ghost = el.cloneNode(true) as HTMLElement;
  ghost.removeAttribute('id');
  ghost.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
  ghost.setAttribute('aria-hidden', 'true');
  ghost.inert = true;
  ghost.dataset.motionGhost = '1';

  const target = host ?? document.body;
  const origin = host ? host.getBoundingClientRect() : { left: 0, top: 0 };
  Object.assign(ghost.style, {
    position: host ? 'absolute' : 'fixed',
    left: `${rect.left - origin.left + (host?.scrollLeft ?? 0)}px`,
    top: `${rect.top - origin.top + (host?.scrollTop ?? 0)}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    margin: '0',
    zIndex: String(zIndex),
    pointerEvents: 'none',
    transition: 'none',
  });

  return () => {
    target.appendChild(ghost);
    const nodes = ghost.querySelectorAll<HTMLElement>('*');
    for (const [i, top, left] of scrolled) {
      const node = nodes[i];
      if (node) {
        node.scrollTop = top;
        node.scrollLeft = left;
      }
    }
    const tl = gsap.timeline({ onComplete: () => ghost.remove() });
    animate(ghost, tl);
  };
}

/**
 * Plays `animate` on a copy of `ref`'s element when the component unmounts.
 * Set `skip.current = true` before unmounting when the element has already
 * animated itself out (for example after a swipe gesture).
 *
 * The copy is taken in the layout cleanup, while the element is still in the
 * page, and inserted in a microtask, which runs before the browser paints.
 * StrictMode's rehearsal unmount leaves the element connected, so nothing
 * plays then.
 */
export function useGhostExit(
  ref: RefObject<HTMLElement | null>,
  animate: GhostAnimator,
  options?: { host?: () => HTMLElement | null; zIndex?: number },
): RefObject<boolean> {
  const skip = useRef(false);
  const latest = useRef({ animate, options });
  useLayoutEffect(() => {
    latest.current = { animate, options };
  });

  useLayoutEffect(() => {
    const el = ref.current;
    skip.current = false;
    return () => {
      if (!el || skip.current) {
        return;
      }
      const { animate: run, options: opts } = latest.current;
      const play = prepareGhost(el, run, {
        host: opts?.host?.(),
        zIndex: opts?.zIndex,
      });
      if (play) {
        queueMicrotask(() => {
          if (!el.isConnected) {
            play();
          }
        });
      }
    };
  }, [ref]);

  return skip;
}
