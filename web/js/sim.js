// A thin wrapper around sim.wasm. Runs in the page, a worker, the audio thread and Node alike,
// so it uses nothing but plain JavaScript.
export const CTL = Object.fromEntries(['throttle', 'brake', 'clutch', 'start', 'stop', 'warmStart', 'shiftUp', 'shiftDown', 'neutral',
  'automatic', 'traction', 'nitrous', 'twoStep', 'mic', 'volume', 'dynoOff', 'dynoHold', 'dynoRamp', 'fan', 'refill', 'stopCar'].map((k, i) => [k, i]));

export const CYL_WEAR = ['rod', 'piston', 'gasket', 'valve'];
export const ALL_WEAR = ['bearing', 'crank', 'block', 'turbo', 'manifold', 'exMan', 'clutch', 'gearbox'];
export const PER_CYL = 7;

export class Sim {
  constructor(module) {
    const none = () => 0;                      // the C++ library asks for a few system calls it never makes
    const imports = {};
    for (const { module: m, name } of WebAssembly.Module.imports(module)) (imports[m] ??= {})[name] = none;
    this.x = new WebAssembly.Instance(module, imports).exports;
    this.x._initialize?.();
    this.params = {};
    for (let i = 0; i < this.x.param_count(); i++) this.params[this.text(this.x.param_name(i))] = i;
    this.teleNames = Array.from({ length: this.x.tele_count() }, (_, i) => this.text(this.x.tele_name(i)));
  }
  text(at) {
    const m = new Uint8Array(this.x.memory.buffer);
    let s = '';
    while (m[at]) s += String.fromCharCode(m[at++]);
    return s;
  }
  stage(spec) {
    for (const [k, v] of Object.entries(spec.params)) {
      if (!(k in this.params)) throw new Error(`The simulation has no parameter called ${k}`);
      this.x.set_param(this.params[k], v);
    }
    this.x.clear_lists();
    for (const c of spec.cyl) this.x.add_cyl(c.fire, c.bank, c.header);
    for (const p of spec.exhaust) this.x.add_pipe(...p);
    for (const g of spec.gears) this.x.add_gear(g);
  }
  load(spec, inherit = false) { this.stage(spec); this.x.create(inherit ? 1 : 0); }
  live(params) { for (const [k, v] of Object.entries(params)) this.x.set_live(this.params[k], v); }
  ctl(name, a = 0, b = 0) { this.x.ctl(CTL[name], a, b); }
  // Call first, look at the memory second: a call can grow it, which detaches the old buffer.
  f32(at, n) { return new Float32Array(this.x.memory.buffer, at, n); }
  render(frames) { const at = this.x.render(frames); return this.f32(at, frames * 2); }
  levels() { const at = this.x.levels(); return [...new Float64Array(this.x.memory.buffer, at, 3)]; }
  raw() { const at = this.x.telemetry(); return this.f32(at, this.x.tele_size()); }
  telemetry() { return readTelemetry(this.raw(), this.teleNames); }
  events() {
    const list = [];
    for (let at; (at = this.x.next_event());) {
      const [what, cyl, value, limit, rpm] = new Float64Array(this.x.memory.buffer, at, 5);
      list.push({ what, cyl, value, limit, rpm });
    }
    return list;
  }
}

export function readTelemetry(raw, names, cylinders = 16) {
  const t = {};
  names.forEach((n, i) => { t[n] = raw[i]; });
  t.wear = Object.fromEntries(ALL_WEAR.map((k, i) => [k, raw[names.length + i]]));
  t.cyl = [];
  for (let c = 0, at = names.length + ALL_WEAR.length; c < cylinders; c++, at += PER_CYL) {
    const f = raw[at + 6];
    t.cyl.push({ bar: raw[at], crownC: raw[at + 1], rod: raw[at + 2], piston: raw[at + 3], gasket: raw[at + 4], valve: raw[at + 5],
      gone: !!(f & 1), bent: !!(f & 2), leaking: !!(f & 4), firing: !!(f & 8) });
  }
  return t;
}

// Exhaust, intake and block are all louder or quieter in raw physics units than is comfortable.
// Going part of the way to equal loudness keeps an open header louder than a muffler, without hurting ears.
export function levelGains([ex, int, mech]) {
  return { gEx: Math.pow(1 / ex, 0.4) * Math.pow(1 / 900, 0.6), gIn: Math.pow(1 / int, 0.72) * Math.pow(1 / 1500, 0.28), gMech: Math.pow(1 / mech, 0.8) };
}
