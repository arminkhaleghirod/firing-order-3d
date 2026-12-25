// Runs an engine on an imaginary dyno, much faster than real time, to see what a build will do.
import { levelGains } from './sim.js';

export function measureLevels(sim, spec) { sim.stage(spec); return levelGains(sim.levels()); }

export function predict(sim, spec, points = 16) {
  sim.load(spec); sim.x.quiet(1);
  const { revLimit, idle, blow } = spec.params, from = Math.max(idle * 1.25, revLimit * 0.17);
  sim.ctl('warmStart'); sim.ctl('fan', 25); sim.ctl('throttle', 1);
  const rows = [], peak = {};
  for (let i = 0; i < points; i++) {
    const rpm = from + (revLimit * 0.995 - from) * i / (points - 1);
    sim.ctl('dynoHold', rpm);
    const nm = sim.x.run(i ? (blow === 1 ? 0.5 : 0.3) : 1);
    const t = sim.telemetry();
    for (const k in t) if (k[0] === 's' && k[1] >= 'A' && k[1] <= 'Z') peak[k] = Math.max(peak[k] ?? 0, t[k]);
    rows.push({ rpm, nm, kw: nm * rpm * Math.PI / 30000, boost: t.boost, egtC: t.egtC, lambda: t.lambda, knock: t.knock, retard: t.retard, chargeC: t.chargeC, airGs: t.airGs, bar: Math.max(...t.cyl.map((c) => c.bar)), turbo: t.turboRpm, crownC: Math.max(...t.cyl.map((c) => c.crownC)) });
  }
  return { rows, stress: peak, nm: rows.reduce((a, r) => (r.nm > a.nm ? r : a)), kw: rows.reduce((a, r) => (r.kw > a.kw ? r : a)) };
}
