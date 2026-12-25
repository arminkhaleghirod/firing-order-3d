# Firing Order 3D

### [Play it in your browser](https://arminkhaleghirod.github.io/firing-order-3d/)

![A turbocharged straight-six on the dyno, exhaust manifold glowing](docs/dyno.jpg)

## What is this?

A 3D engine builder and tester that runs in your browser. Pick the parts, hear the engine they make, tune it, drive it, and find out what breaks first.

There are no audio samples. The sound is what comes out of simulating the gas in every cylinder and the pressure waves in every pipe, 96,000 times a second. Change a cam, a header or the firing order and you hear the difference, because the physics changed.

It is a toy that aims to be believable, **not an engineering tool**. Please don't build a real engine from it.

It started from [Firing Order](https://github.com/Meenic/firing-order) by Meenic, a terminal program that makes the sound this way. See [Credits](#credits).

![Swapping parts, a dyno pull and a thrown rod](docs/demo.gif)

## How do I run it?

The quickest way is to [play it online](https://arminkhaleghirod.github.io/firing-order-3d/). Use a computer with a keyboard, and turn your sound on.

To run it on your own machine, you need [Node.js](https://nodejs.org) 20 or newer and a recent browser. There are no packages to install.

```sh
git clone https://github.com/arminkhaleghirod/firing-order-3d
cd firing-order-3d
npm start
```

Then open http://localhost:5180. Press **Start**, or just hold `W`.

A decent graphics card helps. If it runs slowly, it lowers the sharpness by itself.

## What can I do with it?

![Exploded view of a flat-plane V8](docs/build.jpg)

**Build.** Inline, V, flat and radial engines with 1 to 16 cylinders. Set the bore, stroke, bank angle, crankshaft and compression, then choose from 146 options across 31 kinds of parts, from rod bolts to turbos. The dyno curve updates with every change. Look inside with the X-ray, cutaway and exploded views.

**Tune.** Rev limit, mixture, ignition timing, boost, knock control, two-step launch control, anti-lag, flat shift, and pops on the overrun.

**Test.** Run a dyno pull, or take it to the road for 0 to 60 and quarter-mile times. Speed is simulated, so a ram-air scoop really does nothing until you are moving.

**Break it.** Sixteen things can fail, and each one tells you why: "At 7,600 rpm the piston tugged with 35 kN, and the rod is good for 25 kN." Wear stays until you replace the part. To see it happen, load **Ticking time bomb** and run a dyno pull.

![On the road, with the engine showing through the hood](docs/road.jpg)

### Controls

| Key | Action |
| :---: | --- |
| `W` or `↑` | Gas |
| `S` or `↓` | Brake |
| `X`, `Z` | Gear up, gear down |
| `G` | Automatic gearbox on or off |
| `V` | Clutch |
| `L` | Two-step, while held |
| `N` | Nitrous, while held |
| `T` | Traction control |
| `E` | Ignition |
| `C` | Move the microphone: outside, engine bay, cabin |
| `R` | Back to the start line |
| Mouse | Drag to look around, scroll to zoom, click a part to change it |

**To launch on the two-step:** turn it on under ECU, go to Road, hold `S` and `W` together, then let go of `S`.

## How does it work?

- **Sound.** Every cylinder has a volume, pressure, temperature and gas mass. Valves open by crank angle and let gas through. Pressure waves run down the headers and exhaust and bounce off every joint. The V8 burble comes from its firing order.
- **Boost.** A turbo has a shaft that exhaust energy must spin up, which is where lag comes from. A supercharger is always on, and costs crankshaft torque.
- **Knock.** Douaud and Eyzat's ignition delay, summed over each compression stroke. Fuel, compression, boost, charge temperature and timing all count.
- **Failure.** Each part has a limit set by its material and size. At the limit it lasts about a minute, at 120% a few seconds, and below 88% for ever.
- **Ram air.** Half the air density times speed squared, times how well the scoop catches it. That is about 3 kPa at 280 km/h, or 3% more air.

| Failure | What causes it |
|---|---|
| Rods | Piston weight and revs pull them, cylinder pressure pushes them |
| Pistons | Pressure, heat, and knock chipping the ring lands |
| Head gasket, block | Peak cylinder pressure |
| Valves | Springs that float above their speed, and exhaust heat |
| Bearings | Load against oil pressure, oil temperature and revs |
| Turbo, manifolds | Shaft speed, boost and exhaust heat |
| Clutch, gearbox | Slip and torque |

The tests compare the built-in engines with similar real ones. Peak power has to be within 30%, and most are within 20%.

### What it doesn't do

- No rotary or two-stroke engines, although the original has both.
- The road is one endless straight, with no steering.
- Part prices are rough guesses.

## How do I build it? (only if you want to change it)

The interface is plain JavaScript, so edit it and reload. `web/sim.wasm` is already built. To rebuild it after changing `sim/`:

```sh
pip install ziglang
npm run build
```

Run the tests with `npm test`. They take about 10 seconds on a fast computer and check power, behaviour, every kind of layout and part, failures, and the sound itself.

| Path | What is in it |
|---|---|
| `sim/engine.hpp` | The engine: gas, combustion, boost, heat, wear, gearbox, car |
| `sim/dsp.hpp`, `sim/studio.hpp` | Pipes, valves and microphones, from the original project |
| `web/js/catalog.js` | Every part and its numbers |
| `web/js/build.js` | Turns a list of parts into physics |
| `web/js/engine3d.js` | Draws the engine to scale from the same numbers |
| `web/js/worklet.js` | Runs the simulation on the audio thread |

Want to add a part or an engine? See [CONTRIBUTING.md](CONTRIBUTING.md).

## Credits

- **[Firing Order](https://github.com/Meenic/firing-order) by Meenic.** The gas exchange, exhaust acoustics, starter, clutch and gearbox come from it. This project adds the parts, boost hardware, knock, heat, wear and failures, the ECU, the 3D view and the browser version. It is separate, so please report problems here and not there.
- **[Engine Simulator](https://github.com/ange-yaghi/engine-sim) by Ange Yaghi** made this kind of thing popular. No code from it is used here.
- [three.js](https://threejs.org) (MIT) draws the 3D view, and the typeface is [Barlow](https://github.com/jpt/barlow) (OFL). Both are in `web/vendor`.

The code was written by Claude Opus 5.6 from my prompts and feedback. It can't hear, so it checked the sound by measuring it.

## License

[MIT](LICENSE)
