'use client';

import React, { useRef, useState } from 'react';

import { gsap } from '@/components/motion/gsap';
import {
  IconHeadphones,
  IconHeadphonesOff,
  IconVolume,
  IconVolumeMute,
} from '@/features/voice/components/VoiceIcons';

import { useScene } from '../hooks/useScene';
import { Avatar } from '../parts/ChatParts';

const PEOPLE = ['Maya', 'Tom', 'Ada'] as const;
type Person = (typeof PEOPLE)[number];

/** Who talks when the scene plays, in order. It settles on the last one. */
const TURNS: Person[] = ['Tom', 'Maya', 'Ada', 'Maya'];

/**
 * A voice room. The speaking ring moves between people once; after that the
 * visitor can deafen themselves or set each person's volume, as in the app.
 */
export function CallScene(): React.JSX.Element {
  const rootRef = useRef<HTMLDivElement>(null);
  const [speaker, setSpeaker] = useState<Person>(TURNS[TURNS.length - 1]);
  const [isDeafened, setIsDeafened] = useState(false);
  const [volumes, setVolumes] = useState<Record<Person, number>>({
    Maya: 100,
    Tom: 60,
    Ada: 100,
  });

  useScene(rootRef, (timeline, root) => {
    const find = gsap.utils.selector(root);
    timeline.from(find('.lp-tile'), { y: 26, opacity: 0, stagger: 0.09 });
    TURNS.forEach((person, index) => {
      const at = 0.3 + index * 1.4;
      timeline
        .call(() => setSpeaker(person), undefined, at)
        .to(
          find(`[data-person="${person}"] .lp-bars i`),
          {
            keyframes: { scaleY: [0.5, 1, 0.3, 0.8, 0.4, 1, 0.5] },
            duration: 1.3,
            ease: 'sine.inOut',
            stagger: 0.12,
          },
          at,
        );
    });
    timeline.set(find('.lp-bars i'), { clearProps: 'transform' });
  });

  return (
    <div ref={rootRef}>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:grid-rows-2 lg:gap-4">
        {PEOPLE.map((person, index) => {
          const volume = volumes[person];
          const isQuiet = isDeafened || volume === 0;
          return (
            <div
              key={person}
              data-person={person}
              data-speaking={(speaker === person && !isQuiet) || undefined}
              data-quiet={isQuiet || undefined}
              className={`lp-tile ${
                index === 0
                  ? 'col-span-2 min-h-64 md:row-span-2 md:min-h-[27rem]'
                  : 'pb-10'
              }`}
            >
              {index === 0 && (
                <span aria-hidden className="lp-camera absolute inset-0" />
              )}
              <span aria-hidden className="lp-tile-face relative">
                <Avatar
                  name={person}
                  size={index === 0 ? 'clamp(5rem, 9vw, 8rem)' : '4rem'}
                />
              </span>
              <span aria-hidden className="lp-ring" />
              <div className="lp-tile-bar">
                <span aria-hidden>{person}</span>
                <span aria-hidden className="lp-bars">
                  <i />
                  <i />
                  <i />
                </span>
                <label className="ml-auto flex w-[45%] min-w-0 items-center gap-2 md:max-w-40">
                  <span aria-hidden className="max-sm:hidden">
                    {volume === 0 ? <IconVolumeMute /> : <IconVolume />}
                  </span>
                  <span className="sr-only">{person}&apos;s volume</span>
                  <input
                    type="range"
                    min={0}
                    max={200}
                    step={10}
                    value={volume}
                    aria-valuetext={`${volume}%`}
                    onChange={(event) =>
                      setVolumes({
                        ...volumes,
                        [person]: Number(event.target.value),
                      })
                    }
                    className="lp-range"
                    style={
                      { '--fill': `${volume / 2}%` } as React.CSSProperties
                    }
                  />
                </label>
              </div>
            </div>
          );
        })}

        <div aria-hidden className="lp-tile pb-10 max-md:min-h-36">
          <span className="flex w-3/5 flex-col gap-2">
            {[90, 70, 82, 46].map((lineWidth) => (
              <i
                key={lineWidth}
                className="block h-1.5 rounded-full bg-(--text-muted) opacity-45"
                style={{ width: `${lineWidth}%` }}
              />
            ))}
          </span>
          <span className="lp-tile-bar">Leo&apos;s screen</span>
        </div>

        <button
          type="button"
          aria-pressed={isDeafened}
          onClick={() => setIsDeafened(!isDeafened)}
          className="lp-tile cursor-pointer content-center gap-2.5 px-3 text-(--text-primary) max-md:min-h-36"
        >
          <span aria-hidden>
            {isDeafened ? (
              <IconHeadphonesOff className="h-8 w-8" />
            ) : (
              <IconHeadphones className="h-8 w-8" />
            )}
          </span>
          <span className="text-[1.0625rem] font-semibold">
            Deafen yourself
          </span>
          <span className="lp-text text-[0.8125rem]">
            {isDeafened ? 'You hear nobody' : 'You hear everyone'}
          </span>
        </button>
      </div>
    </div>
  );
}
