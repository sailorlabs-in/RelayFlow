import React from 'react';

/**
 * Placeholders that hold a list's shape while its data loads, instead of an
 * empty state that flashes and then disappears. A soft light sweeps across
 * them (a transform, so it stays cheap); under reduced motion they hold
 * still. Styles: "Loaders" in global.css.
 */

/** Varied widths so the rows do not read as a grid of identical bars. */
const NAME_WIDTHS = ['58%', '42%', '66%', '48%', '54%', '38%', '62%'];
const LINE_WIDTHS = ['78%', '64%', '86%', '52%', '72%', '60%', '80%'];

function Bar({
  width,
  height,
  className = '',
}: {
  width: string;
  height: number;
  className?: string;
}) {
  return (
    <span
      className={`rf-skeleton block rounded-full ${className}`}
      style={{ width, height }}
    />
  );
}

/** Avatar-and-two-lines rows: conversations, friends, members. */
export function SkeletonRows({
  count = 5,
  avatar = 40,
  className = '',
}: {
  count?: number;
  /** Avatar diameter in px. */
  avatar?: number;
  className?: string;
}): React.JSX.Element {
  return (
    <div aria-hidden className={`rf-skeleton-group flex flex-col ${className}`}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex items-center gap-3 px-3 py-2.5">
          <span
            className="rf-skeleton shrink-0 rounded-full"
            style={{ width: avatar, height: avatar }}
          />
          <span className="flex-1 min-w-0 flex flex-col gap-2">
            <Bar width={NAME_WIDTHS[i % NAME_WIDTHS.length]} height={11} />
            <Bar
              width={LINE_WIDTHS[i % LINE_WIDTHS.length]}
              height={9}
              className="opacity-70"
            />
          </span>
        </div>
      ))}
    </div>
  );
}

/** Message bubbles alternating sides, for a feed that is still loading. */
export function SkeletonMessages({
  count = 6,
}: {
  count?: number;
}): React.JSX.Element {
  const widths = ['46%', '62%', '34%', '54%', '40%', '58%', '30%'];
  return (
    <div aria-hidden className="rf-skeleton-group flex flex-col gap-4 py-2">
      {Array.from({ length: count }, (_, i) => {
        const mine = i % 3 === 1;
        return (
          <div
            key={i}
            className={`flex items-end gap-2.5 ${mine ? 'flex-row-reverse' : ''}`}
          >
            {!mine && (
              <span className="rf-skeleton shrink-0 w-8 h-8 rounded-full" />
            )}
            <span
              className={`rf-skeleton block rounded-[18px] ${
                mine ? 'rounded-br-md' : 'rounded-bl-md'
              }`}
              style={{
                width: widths[i % widths.length],
                height: i % 2 === 0 ? 40 : 58,
              }}
            />
          </div>
        );
      })}
    </div>
  );
}
