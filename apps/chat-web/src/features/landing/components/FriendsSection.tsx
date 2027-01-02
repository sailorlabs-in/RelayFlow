import React from 'react';

import { RelayPoint } from '../parts/ChatParts';
import { PresenceScene } from '../scenes/PresenceScene';

export function FriendsSection(): React.JSX.Element {
  return (
    <section className="relative grid content-start gap-8 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:gap-10">
      <div>
        <h2 className="lp-title lp-title-md">See who&apos;s around</h2>
        <p className="lp-text mt-4">
          Find people by username or email and send a request. Once you&apos;re
          friends, you can see who&apos;s online, away, on do not disturb or
          offline.
        </p>
      </div>
      <PresenceScene />
      <RelayPoint className="-top-4 -left-3 lg:-right-12 lg:left-auto" />
      <RelayPoint className="-bottom-6 -left-3 lg:-right-12 lg:left-auto" />
    </section>
  );
}
