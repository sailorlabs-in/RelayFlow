'use client';

import {
  DEFAULT_MEDIA_RETENTION_DAYS,
  DEFAULT_MESSAGE_RETENTION_DAYS,
  MEDIA_RETENTION_DAYS_OPTIONS,
  MESSAGE_RETENTION_DAYS_OPTIONS,
} from '@chat-app/shared-constants';
import React, { useId, useState } from 'react';

/** 0 means "keep" in the app's settings. */
const describe = (days: number): string =>
  days === 0 ? 'never' : `after ${days} days`;

function Retention({
  label,
  options,
  initial,
}: {
  label: string;
  options: readonly number[];
  initial: number;
}): React.JSX.Element {
  const id = useId();
  const [index, setIndex] = useState(options.indexOf(initial));
  const last = options.length - 1;

  return (
    <div>
      <label htmlFor={id} className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-[1.0625rem]">{label}</span>{' '}
        <span
          aria-hidden
          className="text-[1.75rem] leading-tight font-semibold tracking-tight text-(--lp-ink) sm:text-[2.25rem]"
        >
          {describe(options[index])}
        </span>
      </label>
      <input
        id={id}
        type="range"
        min={0}
        max={last}
        step={1}
        value={index}
        onChange={(event) => setIndex(Number(event.target.value))}
        aria-valuetext={describe(options[index])}
        className="lp-range mt-2"
        style={{ '--fill': `${(index / last) * 100}%` } as React.CSSProperties}
      />
      <div
        aria-hidden
        className="flex justify-between px-0.5 text-[0.875rem] text-theme-muted"
      >
        {options.map((days) => (
          <span key={days}>{days === 0 ? 'Never' : days}</span>
        ))}
      </div>
    </div>
  );
}

/** Auto-delete, with the same steps as the profile settings. */
export function RetentionTimeline(): React.JSX.Element {
  return (
    <div className="mt-12 grid gap-12 md:grid-cols-[minmax(0,4fr)_minmax(0,7fr)] md:gap-16 lg:mt-16">
      <Retention
        label="Photos and videos go"
        options={MEDIA_RETENTION_DAYS_OPTIONS}
        initial={DEFAULT_MEDIA_RETENTION_DAYS}
      />
      <Retention
        label="Messages go"
        options={MESSAGE_RETENTION_DAYS_OPTIONS}
        initial={DEFAULT_MESSAGE_RETENTION_DAYS}
      />
    </div>
  );
}
