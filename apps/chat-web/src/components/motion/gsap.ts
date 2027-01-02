'use client';

/**
 * Single entry point for GSAP in chat-web.
 *
 * - Registers the React hook and ScrollTrigger once.
 * - `useMotion` runs its setup only when the user has not asked for reduced
 *   motion, inside a scoped context that is reverted on unmount.
 * - Import `gsap` from here, not from 'gsap', so registration always happens.
 */
import { useGSAP } from '@gsap/react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import type { RefObject } from 'react';

gsap.registerPlugin(useGSAP, ScrollTrigger);
gsap.defaults({ ease: 'power3.out', duration: 0.5 });

export const MOTION_OK = '(prefers-reduced-motion: no-preference)';

export const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** True on a mouse or trackpad; false on touch-only devices. */
export const hasFinePointer = (): boolean =>
  typeof window !== 'undefined' &&
  window.matchMedia('(hover: hover) and (pointer: fine)').matches;

interface MotionOptions {
  scope: RefObject<HTMLElement | null>;
  dependencies?: unknown[];
  revertOnUpdate?: boolean;
}

/**
 * useGSAP that only animates when motion is allowed. Selectors in `setup`
 * are scoped to `scope`. Return a function from `setup` for extra cleanup.
 */
export function useMotion(
  setup: (scope: HTMLElement) => void | (() => void),
  { scope, dependencies = [], revertOnUpdate = false }: MotionOptions,
) {
  return useGSAP(
    () => {
      const root = scope.current;
      if (!root) {
        return;
      }
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => setup(root), root);
      return () => mm.revert();
    },
    { scope, dependencies, revertOnUpdate },
  );
}

export { gsap, ScrollTrigger, useGSAP };
