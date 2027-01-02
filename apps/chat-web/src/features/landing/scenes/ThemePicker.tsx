'use client';

import React from 'react';

import { IconHash } from '@/components/Icons';
import { THEME_SCHEMAS } from '@/constants/themeSchemas';

import { useThemePreview } from '../hooks/useThemePreview';
import { Bubble } from '../parts/ChatParts';

/** The app in one mode, whatever mode the page itself is in. */
function MiniApp({
  mode,
  schema,
}: {
  mode: 'dark' | 'light';
  schema: string;
}): React.JSX.Element {
  return (
    <div
      data-theme={mode}
      data-theme-schema={schema}
      className="lp-preview lp-window grid h-64 min-[380px]:grid-cols-[7.5rem_minmax(0,1fr)] sm:h-72 sm:grid-cols-[9.5rem_minmax(0,1fr)]"
    >
      <div className="lp-side lp-rule hidden flex-col gap-1 border-r p-3 min-[380px]:flex">
        {['welcome', 'music', 'plans'].map((name, index) => (
          <span
            key={name}
            className={`lp-row ${index === 1 ? 'lp-row-on' : ''}`}
          >
            <IconHash />
            {name}
          </span>
        ))}
      </div>
      <div className="flex flex-col justify-end gap-3 p-4">
        <Bubble>What are we listening to?</Bubble>
        <Bubble out>That record you lent me</Bubble>
        <Bubble>Good choice</Bubble>
      </div>
    </div>
  );
}

/** Every built-in theme, tried on the whole page with one click. */
export function ThemePicker(): React.JSX.Element {
  const { schema, preview } = useThemePreview();
  const current =
    THEME_SCHEMAS.find((option) => option.id === schema) ?? THEME_SCHEMAS[0];

  const choose = (event: React.ChangeEvent<HTMLInputElement>) => {
    const box = event.target.getBoundingClientRect();
    preview(event.target.value, {
      x: box.left + box.width / 2,
      y: box.top + box.width / 2,
    });
  };

  return (
    <div className="lp-wrap">
      <h2 className="lp-title lp-theme-title">
        <span className="lp-title-md block text-theme-muted">
          Your RelayFlow, in
        </span>{' '}
        <span className="block text-(--lp-ink)">{current.name}</span>
      </h2>

      <fieldset className="m-0 mt-12 min-w-0 border-0 p-0 lg:mt-16">
        <legend className="sr-only">Try a colour theme on this page</legend>
        <div className="grid grid-cols-4 gap-x-4 gap-y-7 sm:grid-cols-6 xl:grid-cols-12">
          {THEME_SCHEMAS.map(({ id, name, colors }) => (
            <label
              key={id}
              className="lp-swatch"
              style={
                {
                  '--sw-accent': colors[0],
                  '--sw-accent-2': colors[1],
                  '--sw-dark': colors[2],
                  '--sw-light': colors[3],
                } as React.CSSProperties
              }
            >
              <input
                type="radio"
                name="landing-theme"
                value={id}
                checked={current.id === id}
                onChange={choose}
              />
              <span aria-hidden className="lp-swatch-dot" />
              <span className="lp-swatch-name">{name}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="mt-14 grid gap-10 lg:mt-20 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:items-center lg:gap-16">
        <div>
          <p className="lp-lede">
            Pick from 12 colour themes, each with a light and a dark side, or
            mix your own.
          </p>
          <p className="lp-text mt-4">
            Go on, press a colour. It only changes this page, and only while
            you&apos;re here.
          </p>
        </div>
        <div aria-hidden className="grid gap-4 md:grid-cols-2">
          <MiniApp mode="dark" schema={current.id} />
          <MiniApp mode="light" schema={current.id} />
        </div>
      </div>
    </div>
  );
}
