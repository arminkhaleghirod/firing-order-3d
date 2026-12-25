// Prints what every preset makes against a similar real engine. Each one runs on its own thread.
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import { readFileSync } from 'node:fs';
import { Sim } from '../web/js/sim.js';
import { compile } from '../web/js/build.js';
import { predict } from '../web/js/predict.js';
import { PRESETS } from '../web/js/presets.js';

if (!isMainThread) {
  const sim = new Sim(new WebAssembly.Module(readFileSync(new URL('../web/sim.wasm', import.meta.url))));
  const p = PRESETS[workerData], spec = compile(p.build), t0 = performance.now();
  const lv = (sim.stage(spec), sim.levels());
  const r = predict(sim, spec), ms = performance.now() - t0;
  parentPort.postMessage({ p, info: { l: spec.info.litres, rev: spec.info.revLimit, by: spec.info.limitedBy, idle: spec.info.idle, red: spec.params.redline }, r, ms, lv });
} else {
  const all = await Promise.all(PRESETS.map((_, i) => new Promise((ok, no) => { const w = new Worker(new URL(import.meta.url), { workerData: i }); w.on('message', ok); w.on('error', no); })));
  for (const { p, info, r, ms, lv } of all) {
    const f = (x, d = 0) => x.toFixed(d);
    console.log(`\n${p.name}: ${f(info.l, 2)} L, limit ${info.rev} (${info.by}), idle ${info.idle}, power band ${f(info.red)}  [${f(ms)} ms, raw levels ${lv.map((x) => f(x, 1))}]`);
    console.log(`  ${f(r.kw.kw)} kW @ ${f(r.kw.rpm)}, ${f(r.nm.nm)} Nm @ ${f(r.nm.rpm)}   real ${p.real ? p.real.join(' kW, ') + ' Nm' : '-'}`);
    const k = r.kw; console.log(`  at peak: boost ${f(k.boost, 2)} egt ${f(k.egtC)}C cyl ${f(k.bar)} bar charge ${f(k.chargeC)}C crown ${f(k.crownC)}C lambda ${f(k.lambda, 2)} retard ${f(k.retard, 1)} air ${f(k.airGs)} g/s`);
    console.log('  nm ' + r.rows.map((x) => f(x.nm)).join(' ') + (r.rows.at(-1).boost > 0.05 ? '\n  boost ' + r.rows.map((x) => f(x.boost, 2)).join(' ') : ''));
    console.log('  stress ' + Object.entries(r.stress).map(([a, b]) => a.slice(1) + ' ' + f(b * 100)).join('  '));
  }
}
