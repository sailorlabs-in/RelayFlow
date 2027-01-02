import React from 'react';

import { RelayPoint } from '../parts/ChatParts';
import { ChannelKinds } from '../scenes/ChannelKinds';
import { GroupScene } from '../scenes/GroupScene';
import { InvitePicker } from '../scenes/InvitePicker';

export function GroupsSection(): React.JSX.Element {
  return (
    <section id="groups" className="relative">
      <GroupScene />
      <div className="lp-wrap relative grid gap-16 py-20 lg:grid-cols-[minmax(0,7fr)_minmax(0,4fr)] lg:gap-24 lg:pt-10 lg:pb-32">
        <ChannelKinds />
        <InvitePicker />
      </div>
      <RelayPoint className="bottom-8 lp-gutter-l" />
    </section>
  );
}
