// Checks how engines behave, not just that they run. Every case gets its own thread.
//   node test/run.mjs          all of them
//   node test/run.mjs turbo    only cases with "turbo" in the name
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import { readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { Sim } from '../web/js/sim.js';
import { compile, tidy, DEFAULT } from '../web/js/build.js';
import { arrange, firingGaps, LAYOUTS, crankTypes } from '../web/js/layout.js';
import { PARTS } from '../web/js/catalog.js';
import { predict, measureLevels } from '../web/js/predict.js';
import { PRESETS } from '../web/js/presets.js';
import { FAILURES } from '../web/js/failures.js';

const module = () => new WebAssembly.Module(readFileSync(new URL('../web/sim.wasm', import.meta.url)));
const preset = (n) => PRESETS.find((p) => p.name.includes(n)).build;
const notes = [];
const note = (s) => notes.push(s);
function check(ok, msg) { if (!ok) throw new Error(msg); }

function rig(build) {
  const sim = new Sim(module()), spec = compile(build);
  Object.assign(spec.params, measureLevels(sim, spec));
  sim.load(spec);
  const events = [];
  const r = { sim, spec, events, t: sim.telemetry(),
    run(seconds, each) { for (let s = 0; s < seconds; s += 0.02) { sim.x.run(0.02); events.push(...sim.events().map((e) => ({ ...e, id: FAILURES[e.what].id }))); r.t = sim.telemetry(); if (each?.(r.t, s) === false) return s; } return seconds; },
    warm() { sim.ctl('warmStart'); r.run(0.5); return r; } };
  return r;
}
// Full gas on the dyno at one speed until something breaks.
function torture(build, rpm, seconds) {
  const r = rig(build).warm();
  r.sim.ctl('fan', 25); r.sim.ctl('dynoHold', rpm); r.sim.ctl('throttle', 1);
  const at = r.run(seconds, () => !r.events.length);
  note(r.events.length ? `${r.events[0].id} after ${at.toFixed(1)} s` : `survived ${seconds} s`);
  return Object.assign(r, { first: r.events[0]?.id, at });
}
function launch(build, { until = 100, limit = 40 } = {}) {
  const r = rig(build).warm(), out = {};
  r.sim.ctl('automatic', 1); r.sim.ctl('traction', 1); r.sim.ctl('brake', 1); r.sim.ctl('shiftUp'); r.run(0.6);
  r.sim.ctl('throttle', 1); r.run(1.2); r.sim.ctl('brake', 0);
  const d0 = r.t.distance;
  out.time = r.run(limit, (t, s) => { if (!out.quarter && t.distance - d0 > 402.3) { out.quarter = s; out.trap = t.kmh; } out.top = Math.max(out.top ?? 0, t.kmh); return t.kmh < until; });
  return { ...r, ...out };
}

const CASES = {};
for (const p of PRESETS) CASES[`${p.name} starts, idles and revs`] = () => {
  const r = rig(p.build), idle = r.spec.info.idle;
  r.sim.ctl('start'); r.run(9);
  const rpms = []; r.run(1.5, (t) => { rpms.push(t.rpm); });
  const mean = rpms.reduce((a, b) => a + b) / rpms.length;
  check(r.t.running, 'did not start'); check(mean > idle * 0.8 && mean < idle * 1.35, `idles at ${mean.toFixed(0)}, wanted ${idle}`);
  r.sim.ctl('throttle', 1); let top = 0; const up = r.run(4, (t) => { top = Math.max(top, t.rpm); return t.rpm < r.spec.params.revLimit * 0.97; });
  check(top > r.spec.params.revLimit * 0.96, `only revs to ${top.toFixed(0)}`);
  r.run(1); check(Math.max(r.t.rpm) < r.spec.params.revLimit * 1.06, `runs past its limiter: ${r.t.rpm.toFixed(0)}`);
  r.sim.ctl('throttle', 0); r.run(6);
  check(p.name.includes('bomb') || r.t.running && r.t.rpm < idle * 1.6, `does not settle: ${r.t.rpm.toFixed(0)} rpm`);
  check(!r.events.length || p.name.includes('bomb'), `broke while free revving: ${r.events.map((e) => e.id)}`);
  note(`idle ${mean.toFixed(0)}, revs in ${up.toFixed(2)} s`);
};
for (const p of PRESETS.filter((p) => p.real)) CASES[`${p.name} makes believable power`] = () => {
  const r = predict(new Sim(module()), compile(p.build));
  note(`${r.kw.kw.toFixed(0)} kW, ${r.nm.nm.toFixed(0)} Nm (real ${p.real.join(', ')})`);
  check(Math.abs(r.kw.kw / p.real[0] - 1) < 0.3, 'power is more than 30% out'); check(Math.abs(r.nm.nm / p.real[1] - 1) < 0.35, 'torque is more than 35% out');
};
for (const n of ['Street', 'Muscle', 'straight-six', 'Flat-plane', 'V12', 'diesel', 'Drag', 'Rally', 'Grand Prix']) CASES[`${n} survives 60 s flat out`] = () => {
  const s = compile(preset(n)), t = torture(preset(n), s.params.revLimit * 0.93, 60);
  check(!t.first, `broke: ${JSON.stringify(t.events[0])} cool ${t.t.coolC.toFixed(0)} oil ${t.t.oilC.toFixed(0)} header ${t.t.headerC.toFixed(0)}`);
  note(`water ${t.t.coolC.toFixed(0)}, oil ${t.t.oilC.toFixed(0)}, egt ${t.t.egtC.toFixed(0)}, header ${t.t.headerC.toFixed(0)}`);
};
const strong = { ...preset('straight-six') };
Object.assign(CASES, {
  'time bomb goes off': () => { const t = torture(PRESETS.at(-1).build, 5500, 60); check(t.first, 'nothing broke'); },
  'stock rods bend under big boost': () => { const t = torture({ ...strong, rods: 'powder', boost: 2.2 }, 5000, 60); check(['rodBuckle', 'rodSnap'].includes(t.first), t.first); },
  'over-revving snaps weak rods': () => { const t = torture({ ...DEFAULT, springs: 'dualti', rods: 'cast', crank: 'billet', revLimit: 9500 }, 9400, 30); check(t.first === 'rodSnap', t.first); },
  'weak springs float and bend valves': () => { const t = torture({ ...DEFAULT, springs: 'weak', rods: 'hbeam', rodBolts: 'ca625', revLimit: 8200 }, 8000, 30); check(t.first === 'valveBent', t.first); },
  'cast pistons fail where forged ones live': () => {
    const t = torture({ ...strong, pistons: 'cast' }, 5000, 60); check(['pistonCrack', 'pistonMelt'].includes(t.first), t.first);
  },
  'composite gasket blows': () => { const t = torture({ ...strong, gasket: 'comp', studs: 'tty' }, 5000, 60); check(t.first === 'gasket', t.first); },
  'plastic manifold splits': () => { const t = torture({ ...strong, manifold: 'plastic', boost: 1.8 }, 5500, 60); check(t.first === 'manifold', t.first); },
  'too small a turbo bursts': () => { const t = torture({ ...strong, induction: 't28', boost: 2 }, 7000, 60); check(t.first === 'turbo', t.first); },
  'small injectors run out of fuel': () => { const t = torture({ ...strong, fuelSystem: 'stock' }, 6500, 5); note(`lambda ${t.t.lambda.toFixed(2)}`); check(t.t.lambda > 1.05 && t.t.sFuel > 1, 'plenty of fuel'); },
  'a lean tune kills pistons that a rich one spares': () => { const b = { ...strong, fuel: '116', pistons: 'hyper', boost: 1.5 }, rich = torture(b, 7000, 30), lean = torture({ ...b, lambda: 1.08 }, 7000, 30); check(!rich.first, `rich: ${rich.first}`); check(lean.first?.startsWith('piston') || lean.first === 'valveBurnt', lean.first); },
  'a thrown rod stops the engine for good': () => { const r = torture({ ...DEFAULT, springs: 'dualti', rods: 'cast', crank: 'billet', revLimit: 9500 }, 9400, 30); r.run(3); r.sim.ctl('start'); r.run(2); check(r.t.seized && r.t.blockGone && r.t.rpm < 1, 'it kept turning'); note(r.events.map((e) => e.id).join(', ')); },
  'E85 knocks less than 87': () => {
    const f = (fuel) => predict(new Sim(module()), compile({ ...strong, fuel, boost: 1.2 })).rows.reduce((a, x) => a + x.retard, 0);
    const [a, b] = [f('87'), f('e85')]; note(`retard ${a.toFixed(0)} against ${b.toFixed(0)}`); check(a > b + 10, 'no difference');
  },
  'intercooler makes power': () => { const f = (intercooler) => predict(new Sim(module()), compile({ ...strong, intercooler, fuel: '93' })).kw.kw; const [a, b] = [f('none'), f('race')]; note(`${a.toFixed(0)} to ${b.toFixed(0)} kW`); check(b > a * 1.1, 'no gain'); },
  'big turbo lags, small turbo does not': () => {
    const f = (induction) => { const r = rig({ ...DEFAULT, induction, boost: 0.8, manifold: 'short', fuelSystem: 's2', fuel: '100', compression: 9, rods: 'hbeam', pistons: 'f2618' }).warm(); r.sim.ctl('dynoHold', 4500); r.run(1); r.sim.ctl('throttle', 1); return r.run(8, (t) => t.boost < 0.5); };
    const [s, b] = [f('t28'), f('t67')]; note(`0.5 bar after ${s.toFixed(2)} s against ${b.toFixed(2)} s`); check(b > s * 1.7, 'no lag difference');
  },
  'supercharger boosts at once': () => { const r = rig({ ...DEFAULT, induction: 'screw', boost: 0.5, manifold: 'short', fuelSystem: 's2', fuel: '100', pistons: 'f2618' }).warm(); r.sim.ctl('dynoHold', 3000); r.run(1); r.sim.ctl('throttle', 1); const t = r.run(5, (t) => t.boost < 0.35); note(`${t.toFixed(2)} s`); check(t < 0.5, `took ${t}`); },
  'ram air only works at speed': () => {
    const r = launch({ ...preset('Flat-plane'), airbox: 'ramair' }, { until: 280, limit: 60 });
    note(`${r.t.ram.toFixed(2)} kPa at ${r.t.kmh.toFixed(0)} km/h`); check(r.t.ram > 2.5 && r.t.ram < 5, 'wrong pressure');
    const q = 0.5 * 1.204 * (r.t.kmh / 3.6) ** 2 * 0.88 / 1000; check(Math.abs(r.t.ram / q - 1) < 0.05, 'not half rho v squared');
  },
  'altitude costs power, less with a turbo': () => {
    const f = (b) => 1 - predict(new Sim(module()), compile({ ...b, altitude: 2500 })).kw.kw / predict(new Sim(module()), compile(b)).kw.kw;
    const [na, tu] = [f(DEFAULT), f({ ...strong, boost: 0.9 })]; note(`NA -${(na * 100).toFixed(0)}%, turbo -${(tu * 100).toFixed(0)}%`); check(na > 0.17 && na < 0.4, 'NA loss is off'); check(tu < na - 0.05, 'the turbo should help');
  },
  'two-step holds revs and builds boost': () => {
    const r = rig({ ...strong, twoStep: true, twoStepRpm: 4500 }).warm(); r.sim.ctl('twoStep', 1); r.sim.ctl('throttle', 1); r.run(1);
    let lo = 1e9, hi = 0, b = 0, pops = 0; r.run(2.5, (t) => { lo = Math.min(lo, t.rpm); hi = Math.max(hi, t.rpm); b = Math.max(b, t.boost); pops = Math.max(pops, t.pop); });
    note(`${lo.toFixed(0)} to ${hi.toFixed(0)} rpm, ${b.toFixed(2)} bar, pops ${pops.toFixed(2)}`); check(hi < 5000 && lo > 3700, 'does not hold'); check(b > 0.25, 'no boost'); check(pops > 0.2, 'no bangs');
  },
  'anti-lag keeps the turbo spinning and costs heat': () => {
    const f = (antiLag) => { const r = rig({ ...preset('Rally'), antiLag, body: 'rally' }).warm(); r.sim.ctl('automatic', 0); r.sim.ctl('shiftUp'); r.sim.ctl('throttle', 1); r.run(2.5); r.sim.ctl('shiftUp'); r.run(2.6);
      r.sim.ctl('throttle', 0); r.run(0.9); return { tr: r.t.turboRpm, egt: r.t.egtC, on: r.t.antiLag, rpm: r.t.rpm, boost: r.t.boost }; };
    const [a, b] = [f(0), f(2)]; note(`shaft ${(a.tr / 1000).toFixed(0)}k against ${(b.tr / 1000).toFixed(0)}k rpm, boost ${a.boost.toFixed(2)}/${b.boost.toFixed(2)}, egt ${a.egt.toFixed(0)}/${b.egt.toFixed(0)}, at ${b.rpm.toFixed(0)} rpm`); check(b.on, 'not active'); check(b.tr > a.tr * 1.2, 'no help'); check(b.egt > a.egt + 80, 'no heat');
  },
  'nitrous adds its shot': () => {
    const r = rig({ ...strong, nitrous: 'n100', induction: 'na' }).warm(); r.sim.ctl('dynoHold', 6000); r.sim.ctl('throttle', 1); r.run(2); const a = r.t.kw; r.sim.ctl('nitrous', 1); r.run(2); note(`+${(r.t.kw - a).toFixed(0)} kW`); check(r.t.kw - a > 45 && r.t.kw - a < 105, 'wrong amount'); check(r.t.n2o < 1, 'bottle stays full');
  },
  'cam switches profile': () => { const r = rig({ ...DEFAULT, cam: 'switch', springs: 'dual' }).warm(); r.sim.ctl('dynoHold', 4000); r.sim.ctl('throttle', 1); r.run(0.5); check(!r.t.camHigh, 'early'); r.sim.ctl('dynoHold', 6500); r.run(0.5); check(r.t.camHigh, 'never'); },
  'petrol engine will not run on diesel': () => { const r = rig({ ...DEFAULT, fuel: 'diesel' }); r.sim.ctl('start'); r.run(12); check(!r.t.running, 'it runs'); },
  'weak clutch slips and burns': () => { const r = launch({ ...strong, clutch: 'stock', tyres: 'drag' }, { until: 400, limit: 30 }); note(`${r.events.map((e) => e.id)} clutch ${r.t.clutchC.toFixed(0)} C`); check(r.events.some((e) => e.id === 'clutch'), 'held'); },
  'street car accelerates like one': () => { const r = launch(DEFAULT); note(`0-100 in ${r.time.toFixed(1)} s`); check(r.time > 6.5 && r.time < 11, 'unbelievable'); },
  'supercar accelerates like one': () => { const r = launch(preset('Flat-plane'), { until: 330, limit: 60 }); note(`quarter mile ${r.quarter?.toFixed(1)} s at ${r.trap?.toFixed(0)} km/h, top ${r.top.toFixed(0)}`); check(r.quarter > 9 && r.quarter < 12.5, 'unbelievable'); check(r.top > 290, 'too slow'); },
  'drag car launches': () => { const r = launch(preset('Drag'), { until: 400, limit: 14 }); note(`quarter mile ${r.quarter?.toFixed(1)} s at ${r.trap?.toFixed(0)} km/h ${r.events.map((e) => e.id)}`); check(r.quarter < 10.5, 'too slow'); },
  'firing intervals': () => {
    const g = (layout, cylinders, bankAngle, crank) => firingGaps(arrange({ layout, cylinders, bankAngle, crank })).join(' ');
    check(g('V', 2, 45, 'shared') === '315 405', g('V', 2, 45, 'shared')); check(g('V', 8, 90, 'cross') === Array(8).fill(90).join(' '), 'V8'); check(g('V', 6, 90, 'shared') === '90 150 90 150 90 150', g('V', 6, 90, 'shared'));
    check(g('R', 9) === Array(9).fill(80).join(' '), g('R', 9)); check(g('F', 6) === Array(6).fill(120).join(' '), 'flat six');
    const v8 = arrange({ layout: 'V', cylinders: 8, bankAngle: 90, crank: 'cross' });
    for (let row = 0; row < 4; row++) { const p = v8.filter((c) => c.row === row); check(p.length === 2 && Math.abs(p[0].pin - p[1].pin) < 1, `V8 row ${row} does not share a crankpin`); }
    check(new Set(v8.map((c) => Math.round(c.pin))).size === 4, 'not a cross-plane crank');
  },
  'every layout and every part runs': () => {
    const sim = new Sim(module()); let n = 0;
    const go = (b) => { const s = compile(b); sim.load(s); sim.ctl('warmStart'); sim.ctl('throttle', 1); sim.ctl('dynoHold', s.params.revLimit * 0.6); sim.x.run(0.12); const t = sim.telemetry(); check(Object.values(t).every((v) => typeof v !== 'number' || Number.isFinite(v)), `not a number: ${JSON.stringify(b)}`); n++; };
    for (const [layout, l] of Object.entries(LAYOUTS)) for (const cylinders of l.counts) for (const [crank4] of crankTypes(layout, cylinders)) go({ ...DEFAULT, layout, cylinders, crank4 });
    for (const [k, p] of Object.entries(PARTS)) for (const o of p.options) go({ ...DEFAULT, induction: ['intercooler', 'bov'].includes(k) ? 't35' : 'na', [k]: o.id });
    note(`${n} builds`);
  },
  'nonsense builds are made safe': () => { const b = tidy({ layout: 'Q', cylinders: 7, bore: NaN, stroke: 1e9, block: '<script>', name: 5, extra: 1 }); check(b.layout === 'I' && b.stroke === 170 && b.block === 'iron' && !('extra' in b), JSON.stringify(b)); compile(null); },
});

// ---- sound: what the microphone hears, measured
function record(build, rpm, { gas = 1, seconds = 1.4, settle = 1.6, mic = 0, left = false } = {}) {
  const r = rig(build).warm(), n = Math.round(seconds * 48000), out = new Float32Array(n); r.sim.ctl('volume', 0.7); r.sim.ctl('mic', mic);
  r.sim.ctl('dynoHold', rpm); r.sim.ctl('throttle', gas); r.sim.x.quiet(0); r.sim.render(1024);
  const pull = (count, to) => { for (let i = 0; i < count; i += 512) { const b = r.sim.render(512); if (to) for (let k = 0; k < 512 && i + k < count; k++) to[i + k] = left ? b[2 * k] - 0.5 * b[2 * k + 1] : (b[2 * k] + b[2 * k + 1]) / 2; } };
  pull(settle * 48000); pull(n, out); return { x: out, ...r };
}
// Strength of one frequency, by Goertzel with a Hann window.
function tone(x, hz) { const w = 2 * Math.PI * hz / 48000, k = 2 * Math.cos(w); let a = 0, b = 0; for (let i = 0; i < x.length; i++) { const v = x[i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / x.length)) + k * a - b; b = a; a = v; } return Math.sqrt(Math.max(0, a * a + b * b - k * a * b)) / x.length * 4; }
const near = (x, hz, w = 0.004) => Math.max(...[-2, -1, 0, 1, 2].map((d) => tone(x, hz * (1 + d * w / 2))));
const rmsOf = (x) => Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length), dB = (r) => 20 * Math.log10(r);
// Energy at the frequencies an evenly firing engine would not have, against those it would.
function unevenness(x, n, rpm) { const half = rpm / 120; let odd = 0, even = 0; for (let o = 1; o <= n * 4; o++) { const e = tone(x, half * o) ** 2; o % n ? (odd += e) : (even += e); } return dB(Math.sqrt(odd / even)); }
for (const n of ['Street', 'straight-six', 'V12', 'Flat-plane']) CASES[`sound: ${n} sings at its firing frequency`] = () => {
  const b = preset(n), rpm = 4200, { x, spec } = record(b, rpm), c = spec.cyl.length, f = rpm / 120 * c, all = Array.from({ length: c * 3 }, (_, i) => [i + 1, near(x, rpm / 120 * (i + 1))]).sort((p, q) => q[1] - p[1]);
  note(`${f.toFixed(0)} Hz, strongest orders ${all.slice(0, 3).map(([o]) => o / 2).join(', ')}`); check(all.slice(0, 3).some(([o]) => o % c === 0), 'firing frequency is not among the strongest');
};
Object.assign(CASES, {
  'sound: cross-plane burbles, flat-plane does not': () => { const f = (crank4) => unevenness(record({ ...preset('Muscle'), crank4, crossover: 'dual', headers: 'equal' }, 3000, { left: true }).x, 4, 3000), [a, b] = [f('cross'), f('shared')]; note(`uneven energy ${a.toFixed(1)} dB against ${b.toFixed(1)} dB`); check(a > b + 4, 'they sound alike'); },
  'sound: unequal headers rumble': () => { const f = (headers) => unevenness(record({ ...preset('Rally'), headers }, 3000).x, 4, 3000), [a, b] = [f('unequal'), f('equal')]; note(`${a.toFixed(1)} dB against ${b.toFixed(1)} dB`); check(a > b + 2, 'no difference'); },
  'sound: exhausts get louder as they open up': () => { const l = ['stock', 'straight', 'open'].map((exhaust) => dB(rmsOf(record({ ...preset('Muscle'), exhaust }, 4000).x))); note(l.map((v) => v.toFixed(1)).join(', ') + ' dB'); check(l[2] > l[0] + 4, 'open headers are no louder than stock'); check(l.every((v, i) => !i || v > l[i - 1] - 0.7), 'out of order'); },
  'sound: Roots blower whines at its rotor speed': () => { const f = (induction) => { const { x } = record({ ...preset('Drag'), induction }, 4000, { mic: 1 }), hz = 4000 / 60 * 2.15 * 6; return near(x, hz) / rmsOf(x); }; const [a, b] = [f('roots'), f('na')]; note(`${dB(a / b).toFixed(0)} dB over an unblown engine at ${(4000 / 60 * 12.9).toFixed(0)} Hz`); check(a > b * 3, 'no whine'); },
  'sound: more revs, higher pitch': () => { const c = (rpm) => { const { x } = record(DEFAULT, rpm); let n = 0, d = 0; for (let h = 40; h < 6000; h *= 1.06) { const e = tone(x, h) ** 2; n += e * Math.log(h); d += e; } return Math.exp(n / d); }; const [a, b] = [c(2000), c(6500)]; note(`centre ${a.toFixed(0)} to ${b.toFixed(0)} Hz`); check(b > a * 1.3, 'pitch does not follow'); },
  'sound: knock pings': () => { const f = (knockControl, fuel) => { const { x } = record({ ...PRESETS.at(-1).build, pistons: 'billet', gasket: 'copper', studs: 'l19', block: 'billet', rods: '300m', rodBolts: 'ca625', crank: 'billet', bearings: 'coated', manifold: 'billet', valves: 'inconel', knockControl, fuel }, 4500, { mic: 1 }); let e = 0; for (let h = 6200; h < 7100; h += 40) e += tone(x, h) ** 2; return Math.sqrt(e) / rmsOf(x); }, [a, b] = [f(false, '87'), f(true, 'meth')]; note(`${dB(a / b).toFixed(1)} dB more at 6.6 kHz`); check(a > b * 1.5, 'inaudible'); },
  'sound: never clips, never clicks when parts change': () => {
    const r = rig(preset('straight-six')); r.sim.ctl('volume', 1); r.sim.ctl('start'); let peak = 0, prev = 0, jump = 0, usual = 0; const go = (s, watch) => { for (let i = 0; i < s * 48000; i += 512) { const b = r.sim.render(512); for (let k = 0; k < 512; k++) { const v = b[2 * k]; check(Number.isFinite(v), 'not a number'); peak = Math.max(peak, Math.abs(v)); const d = Math.abs(v - prev); if (watch) jump = Math.max(jump, d); else usual = Math.max(usual, d); prev = v; } } };
    go(3); r.sim.ctl('throttle', 1); go(1.5); r.sim.ctl('throttle', 0); go(1); const s2 = compile({ ...preset('straight-six'), exhaust: 'open' }); r.sim.load({ ...s2, params: { ...s2.params, gEx: r.spec.params.gEx, gIn: r.spec.params.gIn, gMech: r.spec.params.gMech } }, true); go(0.3, true);
    note(`peak ${peak.toFixed(2)}, step at the swap ${jump.toFixed(2)}, usual ${usual.toFixed(2)}`); check(peak <= 1, 'clips'); check(jump < Math.max(0.35, usual * 1.2), 'clicks');
  },
});

if (!isMainThread) {
  try { CASES[workerData](); parentPort.postMessage({ ok: true, notes }); } catch (e) { parentPort.postMessage({ ok: false, notes, error: e.message, stack: e instanceof TypeError || e instanceof ReferenceError ? e.stack : '' }); }
} else {
  const names = Object.keys(CASES).filter((n) => n.toLowerCase().includes((process.argv[2] ?? '').toLowerCase()));
  const t0 = performance.now(), queue = [...names]; let failed = 0;
  const lane = async () => { for (let name; (name = queue.shift());) await new Promise((done) => {
    const w = new Worker(new URL(import.meta.url), { workerData: name, argv: process.argv.slice(2) });
    w.once('message', (r) => { if (!r.ok) failed++; console.log(`${r.ok ? ' ok ' : 'FAIL'}  ${name}${r.notes.length ? '  (' + r.notes.join('; ') + ')' : ''}${r.ok ? '' : '\n      ' + r.error + (r.stack ? '\n' + r.stack : '')}`); });
    w.once('error', (e) => { failed++; console.log(`FAIL  ${name}\n      ${e.stack}`); }); w.once('exit', done);
  }); };
  await Promise.all(Array.from({ length: Math.max(1, Math.floor(availableParallelism() / 2)) }, lane));
  console.log(`\n${names.length - failed} of ${names.length} passed in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  process.exit(failed ? 1 : 0);
}
