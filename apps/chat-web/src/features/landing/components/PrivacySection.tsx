import React from 'react';

import { RelayPoint } from '../parts/ChatParts';
import { RetentionTimeline } from '../scenes/RetentionTimeline';

const DEVICES = [
  { name: 'Chrome on Windows', detail: 'This device' },
  { name: 'Safari on iPhone', detail: 'Active an hour ago' },
  { name: 'Firefox on Linux', detail: 'Active 3 weeks ago', isLeaving: true },
];

export function PrivacySection(): React.JSX.Element {
  return (
    <section id="privacy" className="relative py-24 lg:py-36">
      <RelayPoint className="top-20 lp-gutter-r" />
      <div className="lp-wrap">
        <h2 className="lp-title lp-title-lg max-w-[13ch]">
          You decide how long it lasts
        </h2>
        <p className="lp-lede mt-6">
          Set your direct messages to clear themselves away.
        </p>
        <RetentionTimeline />
        <p className="lp-text mt-8 max-w-[44rem] text-[0.9375rem]">
          In a chat between two people, the longer of your two settings applies.
          When a photo or video is removed, a small preview stays until the
          message itself goes.
        </p>

        <div className="mt-20 grid gap-14 lg:mt-28 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-24">
          <div>
            <h3 className="lp-h3 text-[1.5rem]">
              See every device that&apos;s signed in
            </h3>
            <p className="lp-text mt-2">
              Left yourself signed in somewhere? Sign that device out from this
              one.
            </p>
            <div aria-hidden className="mt-6">
              {DEVICES.map(({ name, detail, isLeaving }) => (
                <div
                  key={name}
                  className="lp-rule flex items-center justify-between gap-4 border-t py-3.5"
                >
                  <span className="leading-snug">
                    <span className="block font-semibold">{name}</span>
                    <span className="block text-[0.875rem] text-theme-muted">
                      {detail}
                    </span>
                  </span>
                  {isLeaving && (
                    <span className="rounded-xl border border-(--lp-line) px-3.5 py-2 text-[0.875rem] font-semibold">
                      Sign out
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-col justify-center gap-10">
            <div>
              <h3 className="lp-h3">Sign in with two steps</h3>
              <p className="lp-text mt-1.5">
                Turn it on and you&apos;ll also need a code from your email to
                get in.
              </p>
            </div>
            <div>
              <h3 className="lp-h3">
                Your password is never sent as you typed it
              </h3>
              <p className="lp-text mt-1.5">
                It&apos;s encrypted in your browser first.
              </p>
            </div>
            <div>
              <h3 className="lp-h3">Your sign-in is kept out of reach</h3>
              <p className="lp-text mt-1.5">
                The cookies that keep you signed in can&apos;t be read by
                scripts on the page.
              </p>
            </div>
          </div>
        </div>
      </div>
      <RelayPoint className="bottom-24 lp-gutter-r" />
    </section>
  );
}
