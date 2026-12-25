# Contributing

Bug reports and pull requests are welcome. If something sounds or behaves wrong, the most useful thing you can send is the link from **Copy link**, which holds your whole engine.

## Add an engine

Add an entry to `web/js/presets.js`. `real` is the power (kW) and torque (Nm) of a similar real engine, and the tests hold you to it.

## Add a part

Add an option in `web/js/catalog.js`. Strengths are relative to a mass-produced part of the same size, unless a unit is given.

## Change the physics

`sim/engine.hpp` runs in two steps: `step()` 96,000 times a second for gas and sound, and `slow()` for heat, boost and wear. Rebuild with `npm run build`, and include the new `web/sim.wasm`. `node tools/calibrate.mjs` prints every engine against its real counterpart.

## Before you send it

- `npm test` passes.
- No audio samples, and nothing to install. That is the point of the project.
- If the sound changed, say what you heard.
