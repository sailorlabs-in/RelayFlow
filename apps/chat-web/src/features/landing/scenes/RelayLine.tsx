'use client';

import React, { useEffect, useRef, useState } from 'react';

import {
  gsap,
  prefersReducedMotion,
  ScrollTrigger,
  useGSAP,
} from '@/components/motion/gsap';

interface Segment {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  path: string;
}

/** How far down the screen the tip of the line sits while scrolling. */
const TIP = 0.6;
const SAMPLES = 24;

function measure(container: HTMLElement): Segment[] {
  const root = container.parentElement;
  if (!root) {
    return [];
  }
  const origin = root.getBoundingClientRect();
  const points = [
    ...root.querySelectorAll<HTMLElement>('[data-relay-point]'),
  ].map((point) => {
    const box = point.getBoundingClientRect();
    return { x: box.left - origin.left, y: box.top - origin.top };
  });
  return points.slice(1).map((end, index) => {
    const start = points[index];
    const height = end.y - start.y;
    const dx = end.x - start.x;
    return {
      x0: start.x,
      y0: start.y,
      x1: end.x,
      y1: end.y,
      path: `M0 0C0 ${height * 0.55} ${dx} ${height * 0.45} ${dx} ${height}`,
    };
  });
}

/**
 * One thin line from the hero to the last button, drawn as the page scrolls.
 *
 * It passes the [data-relay-point] marks in the sections. Each stretch is its
 * own small SVG, so a scroll step repaints one stretch and not the whole page.
 * With reduced motion the line is simply there.
 */
export function RelayLine(): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const [segments, setSegments] = useState<Segment[]>([]);

  useEffect(() => {
    const container = ref.current;
    const root = container?.parentElement;
    if (!container || !root) {
      return;
    }
    let timer = 0;
    const update = () => {
      setSegments(measure(container));
      ScrollTrigger.refresh();
    };
    const observer = new ResizeObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(update, 120);
    });
    observer.observe(root);
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
    };
  }, []);

  useGSAP(
    () => {
      const container = ref.current;
      const root = container?.parentElement;
      if (!container || !root || !segments.length || prefersReducedMotion()) {
        return;
      }
      const tip = container.querySelector<HTMLElement>('.lp-relay-tip');
      const stretches = [...container.querySelectorAll('svg')].map(
        (svg, index) => {
          const paths = [...svg.querySelectorAll('path')];
          const length = paths[0].getTotalLength();
          // Scrolling sets how far down the line is; the stroke needs how far
          // along it is. y only ever grows, so a small table is enough.
          const lengthAt = Array.from({ length: SAMPLES + 1 }, (_, i) => {
            const along = (length * i) / SAMPLES;
            return { along, y: paths[0].getPointAtLength(along).y };
          });
          return {
            ...segments[index],
            paths,
            node: svg.querySelector('circle'),
            length,
            lengthAt,
            drawn: -1,
          };
        },
      );

      const draw = (y: number) => {
        for (const stretch of stretches) {
          const down = gsap.utils.clamp(
            0,
            stretch.y1 - stretch.y0,
            y - stretch.y0,
          );
          const next = stretch.lengthAt.findIndex((entry) => entry.y >= down);
          const b = stretch.lengthAt[next === -1 ? SAMPLES : next];
          const a =
            stretch.lengthAt[Math.max(0, (next === -1 ? SAMPLES : next) - 1)];
          const along =
            b.y === a.y
              ? b.along
              : a.along + ((down - a.y) / (b.y - a.y)) * (b.along - a.along);
          if (along === stretch.drawn) {
            continue;
          }
          stretch.drawn = along;
          for (const path of stretch.paths) {
            path.style.strokeDashoffset = String(stretch.length - along);
          }
          if (stretch.node) {
            stretch.node.style.opacity = along > 0 ? '0.8' : '0';
          }
          if (tip && along > 0 && along < stretch.length) {
            const point = stretch.paths[0].getPointAtLength(along);
            tip.style.opacity = '1';
            tip.style.transform = `translate3d(${stretch.x0 + point.x}px, ${stretch.y0 + point.y}px, 0)`;
          }
        }
        const end = stretches[stretches.length - 1];
        if (tip && (y <= stretches[0].y0 || y >= end.y1)) {
          tip.style.opacity = '0';
        }
      };

      for (const { paths, length } of stretches) {
        for (const path of paths) {
          path.style.strokeDasharray = `${length}`;
          path.style.strokeDashoffset = `${length}`;
        }
      }

      const state = { y: window.scrollY };
      // Towards the end of the page the tip runs ahead to reach the bottom
      const target = (progress: number) =>
        window.scrollY -
        root.offsetTop +
        window.innerHeight * (TIP + (1 - TIP) * progress);
      const follow = gsap.quickTo(state, 'y', {
        duration: 0.6,
        ease: 'power2.out',
        onUpdate: () => draw(state.y),
      });
      const trigger = ScrollTrigger.create({
        start: 0,
        end: 'max',
        onUpdate: ({ progress }) => follow(target(progress)),
        onRefresh: ({ progress }) => follow(target(progress)),
      });
      follow(target(trigger.progress));
    },
    { scope: ref, dependencies: [segments], revertOnUpdate: true },
  );

  return (
    <div ref={ref} aria-hidden className="lp-relay">
      {segments.map(({ x0, y0, x1, y1, path }) => (
        <svg
          key={`${x0}-${y0}-${x1}-${y1}`}
          width={Math.max(1, Math.abs(x1 - x0))}
          height={Math.max(1, y1 - y0)}
          style={{ left: x0, top: y0 }}
        >
          <path className="lp-relay-glow" d={path} />
          <path className="lp-relay-core" d={path} />
          <circle className="lp-relay-node" r="3.5" opacity="0.8" />
        </svg>
      ))}
      <span className="lp-relay-tip" />
    </div>
  );
}
