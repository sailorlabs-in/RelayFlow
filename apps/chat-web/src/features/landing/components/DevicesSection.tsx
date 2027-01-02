import React from 'react';

import { DeviceScene } from '../scenes/DeviceScene';

export function DevicesSection(): React.JSX.Element {
  return (
    <section className="relative py-20 text-center lg:py-28">
      <div className="lp-wrap flex flex-col items-center">
        <h2 className="lp-title lp-title-md">
          On your desk and in your pocket
        </h2>
        <p className="lp-lede mt-5 mb-14">
          Use RelayFlow in the browser on your computer or phone. Install it
          from there and it opens like any other app.
        </p>
      </div>
      <DeviceScene />
    </section>
  );
}
