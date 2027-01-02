import React from 'react';

import { RelayPoint } from '../parts/ChatParts';
import { MessagingDemo } from '../scenes/MessagingDemo';

export function MessagingSection(): React.JSX.Element {
  return (
    <section id="features" className="relative py-24 lg:py-40">
      <RelayPoint className="top-20 lp-gutter-r" />
      <div className="lp-wrap">
        <div className="mb-12 grid gap-6 lg:mb-20 lg:grid-cols-[minmax(0,8fr)_minmax(0,4fr)] lg:items-end">
          <h2 className="lp-title lp-title-xl">Say it, fix it, react to it</h2>
          <p className="lp-lede">
            The box at the bottom works. Type a message or tap a reaction to see
            how it feels.
          </p>
        </div>
        <MessagingDemo />
      </div>
      <RelayPoint className="bottom-28 lp-gutter-r" />
    </section>
  );
}
