'use client';

import React, { useState } from 'react';

import { Avatar, Bubble, FeedRow } from '../parts/ChatParts';

type Kind = 'feed' | 'bubbles' | 'voice';

const KINDS: { id: Kind; label: string; text: string }[] = [
  {
    id: 'feed',
    label: 'Text feed',
    text: 'One message under another, easy to skim when a lot is going on.',
  },
  {
    id: 'bubbles',
    label: 'Chat bubbles',
    text: 'Feels like a direct chat, with room for everyone.',
  },
  {
    id: 'voice',
    label: 'Voice room',
    text: 'Drop in and talk. Leave when you like.',
  },
];

const PREVIEWS: Record<Kind, React.ReactNode> = {
  feed: (
    <div className="flex flex-col gap-5">
      <FeedRow name="Ada" time="19:40">
        Which book is next?
      </FeedRow>
      <FeedRow name="Nina" time="19:41">
        Something short. I&apos;m still recovering.
      </FeedRow>
      <FeedRow name="Leo" time="19:43">
        Short it is. Poems?
      </FeedRow>
    </div>
  ),
  bubbles: (
    <div className="flex flex-col gap-3">
      <Bubble name="Ada">Which book is next?</Bubble>
      <Bubble out>Something short. I&apos;m still recovering.</Bubble>
      <Bubble name="Leo">Short it is. Poems?</Bubble>
    </div>
  ),
  voice: (
    <div className="grid h-full grid-cols-3 gap-2.5">
      {['Ada', 'Nina', 'Leo'].map((name, index) => (
        <span
          key={name}
          className="lp-tile min-h-0! content-center gap-2 text-[0.875rem] font-semibold"
          data-speaking={index === 1 || undefined}
        >
          <span className="lp-ring" />
          <Avatar name={name} size="3rem" />
          {name}
        </span>
      ))}
    </div>
  ),
};

/** One conversation, shown in each of the three channel layouts. */
export function ChannelKinds(): React.JSX.Element {
  const [kind, setKind] = useState<Kind>('feed');

  return (
    <div className="grid gap-7 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] sm:items-center sm:gap-10">
      <fieldset className="m-0 min-w-0 border-0 p-0">
        <legend className="lp-title lp-title-md mb-5 p-0">
          Three kinds of channel
        </legend>
        <div className="flex flex-col gap-2">
          {KINDS.map(({ id, label, text }) => (
            <label
              key={id}
              className="lp-kind relative block cursor-pointer rounded-2xl px-4 py-3"
            >
              <input
                type="radio"
                name="landing-channel-kind"
                value={id}
                checked={kind === id}
                onChange={() => setKind(id)}
                aria-describedby={`landing-kind-${id}`}
              />
              <span className="block font-semibold">{label}</span>
              <span
                id={`landing-kind-${id}`}
                className="lp-text block text-[0.9375rem] leading-snug"
              >
                {text}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <div aria-hidden className="lp-window h-72 p-5">
        {PREVIEWS[kind]}
      </div>
    </div>
  );
}
