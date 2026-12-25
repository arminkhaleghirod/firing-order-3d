// The audio thread. It owns the running engine: sound and physics are the same thing here,
// so the simulation's clock is the sound card's clock.
import { Sim, ALL_WEAR, CYL_WEAR, PER_CYL } from './sim.js';

class EngineProcessor extends AudioWorkletProcessor {
  constructor({ processorOptions: { bytes } }) {
    super();
    this.sim = new Sim(new WebAssembly.Module(bytes)); this.ready = false; this.since = 0; this.busy = 0; this.blocks = 0;
    this.port.onmessage = ({ data }) => this.handle(data);
    this.port.postMessage({ names: this.sim.teleNames });
  }
  handle(m) {
    const { sim } = this;
    if (m.load) {
      // Keep the wear on parts that were not swapped.
      const old = this.ready && m.keep ? sim.raw().slice() : null;
      sim.load(m.load, this.ready && m.inherit);
      if (old) {
        const at = sim.teleNames.length;
        ALL_WEAR.forEach((k, i) => { if (!m.renewed.includes(k)) sim.x.set_wear(i, old[at + i]); });
        for (let c = 0; c < 16; c++) CYL_WEAR.forEach((k, i) => { if (!m.renewed.includes(k)) sim.x.set_cyl_wear(c, i, old[at + ALL_WEAR.length + c * PER_CYL + 2 + i]); });
      }
      this.ready = true;
    }
    if (m.live) sim.live(m.live);
    if (m.ctl && this.ready) for (const c of m.ctl) sim.ctl(...c);
  }
  process(_, [out]) {
    if (!this.ready) return true;
    const n = out[0].length, t0 = Date.now(), buf = this.sim.render(n);
    for (let i = 0; i < n; i++) { out[0][i] = buf[2 * i]; if (out[1]) out[1][i] = buf[2 * i + 1]; }
    this.busy += Date.now() - t0; this.blocks++;
    if ((this.since += n) >= 768) {
      this.since = 0;
      const msg = { tele: this.sim.raw().slice(), at: currentTime }, events = this.sim.events();
      if (events.length) msg.events = events;
      if (this.blocks > 1100) { msg.load = this.busy / (this.blocks * n / sampleRate * 1000); this.busy = this.blocks = 0; }
      this.port.postMessage(msg, [msg.tele.buffer]);
    }
    return true;
  }
}
registerProcessor('engine', EngineProcessor);
