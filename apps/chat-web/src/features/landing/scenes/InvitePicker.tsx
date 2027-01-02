'use client';

import React, { useState } from 'react';

/** The lifetimes offered in InviteMembersModal. */
const LIFETIMES = [
  { id: '1h', label: '1 hour' },
  { id: '2h', label: '2 hours' },
  { id: '24h', label: '24 hours' },
  { id: '7d', label: '7 days' },
  { id: '30d', label: '30 days' },
  { id: 'never', label: 'Never' },
];

export function InvitePicker(): React.JSX.Element {
  const [lifetime, setLifetime] = useState(LIFETIMES[2]);

  return (
    <fieldset className="m-0 min-w-0 self-center border-0 p-0">
      <legend className="lp-title lp-title-md p-0">Invite with a link</legend>
      <p className="lp-text mt-4">
        Share one link with everyone, and choose when it stops working.
      </p>
      <div className="mt-5 flex flex-wrap gap-2">
        {LIFETIMES.map((option) => (
          <label key={option.id} className="lp-choice">
            <input
              type="radio"
              name="landing-invite"
              value={option.id}
              checked={lifetime.id === option.id}
              onChange={() => setLifetime(option)}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
      <p role="status" className="m-0 mt-5 font-semibold">
        {lifetime.id === 'never'
          ? 'This link never expires.'
          : `This link works for ${lifetime.label}.`}
      </p>
    </fieldset>
  );
}
