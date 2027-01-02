import React from 'react';

/** The app logo, decorative: always next to the word "RelayFlow". */
export function Logo({ className }: { className: string }): React.JSX.Element {
  return (
    <img
      src="/icon-192.png"
      alt=""
      width={192}
      height={192}
      className={`rounded-[28%] object-cover ${className}`}
    />
  );
}
