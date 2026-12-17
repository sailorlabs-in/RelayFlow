import type { RefObject } from 'react';
import { useRef } from 'react';

import {
  gsap,
  prefersReducedMotion,
  useGSAP,
  useMotion,
} from '@/components/motion/gsap';

interface AuthGateMotionRefs {
  pageRef: RefObject<HTMLDivElement | null>;
  cardRef: RefObject<HTMLDivElement | null>;
  stageRef: RefObject<HTMLDivElement | null>;
  /** Changes whenever a different form is shown. */
  formKey: string;
  authError: string | null | undefined;
}

/**
 * Sign-in screen motion. It plays once, stays short, and moves only
 * transform and opacity:
 * - the card settles into place, and the brand column reads in top to bottom;
 * - each new form fades up as one block;
 * - a new error nudges the form sideways.
 *
 * Nothing loops and nothing follows the pointer. The card is blurred glass,
 * so any motion behind or under it would re-blur the whole screen every frame.
 */
export function useAuthGateMotion({
  pageRef,
  cardRef,
  stageRef,
  formKey,
  authError,
}: AuthGateMotionRefs): void {
  useMotion(
    () => {
      const card = cardRef.current;
      if (!card) {
        return;
      }
      gsap
        .timeline({ defaults: { ease: 'power3.out', force3D: true } })
        .from(card, {
          y: 16,
          opacity: 0,
          duration: 0.45,
          clearProps: 'transform,opacity',
        })
        .from(
          '.auth-reveal',
          {
            y: 10,
            opacity: 0,
            duration: 0.4,
            stagger: 0.05,
            clearProps: 'transform,opacity',
          },
          0.12,
        );
    },
    { scope: pageRef },
  );

  // The first form arrives with the card; later switches fade on their own.
  const isFirstForm = useRef(true);
  useMotion(
    (stage) => {
      gsap.from(stage, {
        y: 8,
        opacity: 0,
        duration: 0.28,
        ease: 'power2.out',
        delay: isFirstForm.current ? 0.18 : 0,
        force3D: true,
        clearProps: 'transform,opacity',
      });
      isFirstForm.current = false;
    },
    { scope: stageRef, dependencies: [formKey], revertOnUpdate: true },
  );

  // Error feedback shakes the form, not the glass card, so the blur behind
  // the card is never recomputed.
  useGSAP(
    () => {
      const stage = stageRef.current;
      if (!authError || !stage || prefersReducedMotion()) {
        return;
      }
      gsap.fromTo(
        stage,
        { x: 0 },
        {
          keyframes: { x: [0, -8, 6, -4, 2, 0] },
          duration: 0.36,
          ease: 'power1.out',
          clearProps: 'transform',
        },
      );
    },
    { dependencies: [authError] },
  );
}
