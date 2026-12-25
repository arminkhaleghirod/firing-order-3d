// Starts the audio thread and talks to it.
import { readTelemetry } from './sim.js';

export class EngineAudio {
  constructor() { this.names = null; this.t = null; this.events = []; this.queue = []; this.load = 0; this.onevent = () => {}; }
  // Browsers allow sound only after a click or a key press, so call this from one. `first` goes ahead of anything queued.
  async start(bytes, first) {
    this.ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
    if (this.ctx.sampleRate !== 48000) throw new Error('This browser cannot play sound at 48 kHz.');
    await this.ctx.audioWorklet.addModule(new URL('./worklet.js', import.meta.url));
    this.node = new AudioWorkletNode(this.ctx, 'engine', { numberOfInputs: 0, outputChannelCount: [2], processorOptions: { bytes } });
    this.node.onprocessorerror = () => this.onevent({ crashed: true });
    this.node.port.onmessage = ({ data }) => {
      if (data.names) this.names = data.names;
      if (data.load !== undefined) this.load = data.load;
      if (data.tele && this.names) { this.t = readTelemetry(data.tele, this.names); this.seen = performance.now(); }
      if (data.events) for (const e of data.events) this.onevent(e);
    };
    this.node.connect(this.ctx.destination);
    this.node.port.postMessage(first); for (const m of this.queue) this.node.port.postMessage(m); this.queue = [];
    this.wake();
  }
  wake() { if (this.ctx && this.ctx.state !== 'running') this.ctx.resume(); }
  send(m) { this.node ? this.node.port.postMessage(m) : this.queue.push(m); }
  ctl(...c) { this.send({ ctl: [c] }); }
}
