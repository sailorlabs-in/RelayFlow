import React from 'react';

import { RelayPoint } from '../parts/ChatParts';
import { CallScene } from '../scenes/CallScene';

export function CallsSection(): React.JSX.Element {
  return (
    <section id="calls" className="relative py-20 lg:py-28">
      <div className="lp-wrap flex flex-col-reverse gap-12 lg:gap-16">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,3fr)_minmax(0,3fr)] lg:gap-12">
          <h2 className="lp-title lp-title-lg">Call, or just drop in</h2>
          <div>
            <h3 className="lp-h3">Call one person</h3>
            <p className="lp-text mt-2">
              Ring a friend, then turn on your camera or share your screen from
              a computer.
            </p>
          </div>
          <div>
            <h3 className="lp-h3">Open a voice room</h3>
            <p className="lp-text mt-2">
              Your group can come and go. Cameras and screen sharing work here
              too, and you can see who&apos;s speaking.
            </p>
          </div>
        </div>
        <div className="relative">
          <CallScene />
          <RelayPoint className="bottom-0 -left-3 lg:-right-8 lg:left-auto" />
        </div>
      </div>
      <RelayPoint className="bottom-16 lp-gutter-r" />
    </section>
  );
}
