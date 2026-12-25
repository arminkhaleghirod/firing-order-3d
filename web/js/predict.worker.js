// Measures loudness and predicts the dyno curve of a build, off the main thread.
import { Sim } from './sim.js';
import { compile } from './build.js';
import { measureLevels, predict } from './predict.js';

let sim, latest = 0;
self.onmessage = async ({ data }) => {
  if (data.bytes) { sim = new Sim(new WebAssembly.Module(data.bytes)); return; }
  latest = data.id;
  await new Promise((r) => setTimeout(r));               // let a newer request overtake this one
  if (latest !== data.id) return;
  try {
    const spec = compile(data.build);
    if (data.levels) postMessage({ id: data.id, gains: measureLevels(sim, spec) });
    await new Promise((r) => setTimeout(r));
    if (latest !== data.id) return;
    postMessage({ id: data.id, curve: predict(sim, spec, 18) });
  } catch (e) { postMessage({ id: data.id, error: e.message }); }
};
