// The 3D view: camera, light, the engine in the shop or in the car, and everything that glows or smokes.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Engine3D } from './engine3d.js';
import { Garage, Road, Car, Fx } from './world3d.js';
import { V, pipe, mesh, free } from './shapes.js';

const lerp = (a, b, t) => a + (b - a) * t, DUSK = new THREE.Color(0xa9b9c8), DAY = new THREE.Color(0xdfe7e2), NIGHT = new THREE.Color(0x0b1210);

export class Stage {
  constructor(canvas) {
    this.canvas = canvas; const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.toneMapping = THREE.ACESFilmicToneMapping; r.localClippingEnabled = true;
    const s = this.scene = new THREE.Scene(), pm = new THREE.PMREMGenerator(r); s.environment = pm.fromScene(new RoomEnvironment(), 0.03).texture; pm.dispose(); s.background = DAY.clone(); s.fog = new THREE.Fog(DAY.clone(), 40, 420);
    this.cam = new THREE.PerspectiveCamera(38, 1, 0.03, 1200); this.cam.position.set(1.7, 1.75, 2.2);
    const c = this.orbit = new OrbitControls(this.cam, canvas); c.enableDamping = true; c.dampingFactor = 0.08; c.minDistance = 0.35; c.maxDistance = 9; c.maxPolarAngle = 1.62; c.zoomSpeed = 0.7; c.target.set(0, 1, 0);
    c.addEventListener('start', () => { this.fly = null; });
    this.hemi = new THREE.HemisphereLight(0xf4fbff, 0x8b9a90, 1.0); this.key = new THREE.DirectionalLight(0xfff6e8, 2.6); this.key.position.set(2.6, 5, 3.4); this.key.castShadow = true; this.key.shadow.mapSize.set(2048, 2048); this.key.shadow.bias = -0.0004; this.key.shadow.normalBias = 0.012;
    Object.assign(this.key.shadow.camera, { left: -3.2, right: 3.2, top: 3.2, bottom: -3.2, near: 0.5, far: 14 }); this.spot = new THREE.PointLight(0xffe3bd, 0, 7, 1.6); this.spot.position.set(0.9, 3.2, 1.6); this.flash = new THREE.PointLight(0xff7a30, 0, 5, 1.8);
    s.add(this.hemi, this.key, this.key.target, this.spot, this.flash);
    this.garage = new Garage(); this.road = new Road(); this.road.root.visible = false; this.fx = new Fx(); s.add(this.garage.root, this.road.root, this.fx.root);
    const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    this.comp = new EffectComposer(r, target); this.comp.addPass(new RenderPass(s, this.cam)); this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.2, 0.5, 1.0); this.comp.addPass(this.bloom); this.comp.addPass(new OutputPass());
    this.mode = 'build'; this.dim = 0; this.dimTo = 0; this.theta = 0; this.smoke = {}; this.shake = 0; this.view = 'solid'; this.ray = new THREE.Raycaster(); this.quality = Math.min(devicePixelRatio, 2);
    new ResizeObserver(() => this.resize()).observe(canvas); this.resize();
  }
  resize() {
    const w = Math.max(2, this.canvas.clientWidth), h = Math.max(2, this.canvas.clientHeight); this.r.setPixelRatio(this.quality); this.r.setSize(w, h, false); this.comp.setPixelRatio(this.quality); this.comp.setSize(w, h);
    this.cam.aspect = w / h; this.offset(); this.fx.root.material.uniforms.h.value = h * this.quality / 2;
  }
  // Panels cover the sides, so aim the view at the middle of what is left.
  offset() { const w = this.canvas.clientWidth, h = this.canvas.clientHeight; if (w > 900) this.cam.setViewOffset(w, h, -16, 22, w, h); else this.cam.clearViewOffset(); this.cam.updateProjectionMatrix(); }

  setEngine(spec) {
    const old = this.engine; if (old) old.dispose();
    this.spec = spec; this.engine = new Engine3D(spec); this.engine.explodeTo = this.view === 'explode' ? 1 : 0; this.engine.explode = old?.explode ?? 0; this.engine.setView(this.view); this.smoke = {};
    this.garage.fit(this.engine); this.place(!old);
  }
  setMode(mode) { this.mode = mode; this.dimTo = mode === 'dyno' ? 1 : 0; this.garage.root.visible = mode !== 'road'; this.road.root.visible = mode === 'road'; if (mode === 'road') this.road.update(0); this.place(true); }
  setView(view) { this.view = view; this.engine.explodeTo = view === 'explode' ? 1 : 0; this.engine.setView(view); if (view === 'explode' && this.mode !== 'road') this.frame(1.35); }

  place(move) {
    const e = this.engine; if (!e) return;
    if (this.car) { free(this.car.root); this.car.root.removeFromParent(); this.car = null; }
    if (this.mode === 'road') {
      const P = this.spec.info.parts, car = this.car = new Car(P.body.shape, P.body.r, this.spec.info.build.paint); this.scene.add(car.root);
      e.root.position.set(0, Math.max(car.b.y, -e.floorY + 0.14), car.b.engine); car.root.add(e.root);
      const rear = -car.b.len / 2 - 0.04; this.tips = e.tips.map((t) => { const from = t.clone().add(e.root.position); from.y = Math.max(0.16, from.y); const to = V(Math.sign(from.x) * Math.max(0.35, Math.abs(from.x)), 0.33, rear); if (from.z > rear + 0.2) car.root.add(mesh(pipe([from, V(from.x, from.y, lerp(from.z, rear, 0.6)), to.clone().add(V(0, 0, 0.12)), to], 0.032), e.M.exhaust.clone())); return to; });
      if (move) { this.fly = null; this.orbit.target.set(0.1, 0.62, -0.45); this.cam.position.set(2.5, 1.95, -6.8); this.orbit.maxDistance = 14; }
    } else {
      e.root.position.set(0, this.garage.y, 0); this.scene.add(e.root); this.tips = e.tips.map((t) => t.clone().add(e.root.position)); this.orbit.maxDistance = 5.2; if (move) { this.cam.position.set(1.7, 1.75, 2.2); this.frame(); }
    }
    this.scene.fog.near = this.mode === 'road' ? 60 : 40;
  }
  // Moves the camera so the whole engine, or one part of it, fills the view.
  frame(k = 1, name) {
    const e = this.engine; e.root.updateMatrixWorld(true); const b = new THREE.Box3();
    if (name) b.copy(e.boxOf(name)); else for (const p of ['block', 'heads', 'cams', 'manifold', 'headers', 'boost', 'sump']) b.union(e.boxOf(p));
    const c = b.getCenter(V(0, 0, 0)), size = b.getSize(V(0, 0, 0)).length(), narrow = this.canvas.clientWidth > 900 ? (this.canvas.clientWidth / Math.max(320, this.canvas.clientWidth - 720)) ** 0.6 : 1.1, d = Math.max(0.55, size * (name ? 1.4 : 1.22) * k * narrow);
    const dir = this.cam.position.clone().sub(this.orbit.target); if (name === 'exhaust') dir.set(1, 0.5, -0.9); if (name === 'headers' || (name === 'boost' && this.spec.params.blow === 1)) dir.set(Math.abs(dir.x) + 0.5, 0.45, Math.abs(dir.z)); if (name === 'manifold' && this.spec.info.build.layout === 'I') dir.set(-Math.abs(dir.x) - 0.5, 0.7, Math.abs(dir.z)); dir.y = Math.max(dir.y, 0.25);
    this.fly = { to: c, pos: c.clone().addScaledVector(dir.normalize(), d) };
  }
  focus(name) { this.look(name); if (name && this.mode === 'build' && this.engine.parts.has(name)) this.frame(1, name); }
  look(name) {
    // Parts inside the engine need the castings out of the way.
    const inside = ['crank', 'rods', 'pistons', 'springs', 'cams'].includes(name) && this.view === 'solid'; this.engine.setView(inside ? 'xray' : this.view); if (!inside) this.engine.view = this.view;
    this.engine.highlight(name);
  }

  pick(x, y) {
    const b = this.canvas.getBoundingClientRect(); this.ray.setFromCamera(new THREE.Vector2((x - b.left) / b.width * 2 - 1, 1 - (y - b.top) / b.height * 2), this.cam);
    const view = this.engine.view, clip = view === 'cut' ? this.engine.plane : null;
    for (const h of this.ray.intersectObject(this.engine.root, true)) { if (!h.object.visible || h.object.material.isMeshBasicMaterial) continue; const shell = this.engine.shells.has(h.object.material); if (shell && (view === 'xray' || (clip && clip.distanceToPoint(h.point) < 0))) continue; for (let o = h.object; o; o = o.parent) if (o.userData.part) return o.userData.part; }
    return null;
  }

  fail(ev) {
    const at = this.engine.damage(ev), e = this.engine.root, p = at.clone().applyMatrix4(e.matrixWorld), fx = this.fx, up = V(0, 0.8, 0); this.shake = Math.max(this.shake, ['rodSnap', 'rodBuckle', 'crank', 'block', 'turbo'].includes(ev.id) ? 1 : 0.35);
    const burst = (n) => { fx.emit('spark', p, n, V(Math.sign(at.x) * 1.8, 1.4, 0), 4.5); };
    if (['rodSnap', 'rodBuckle', 'crank', 'block'].includes(ev.id)) { burst(70); fx.emit('chunk', p, 26, V(Math.sign(at.x || 1) * 2.4, 1.4, 0), 3.4); fx.emit('oil', p, 90, V(Math.sign(at.x || 1) * 1.6, 0.8, 0), 2.4); fx.emit('flame', p, 24, up, 1.4); this.smoke.block = ['smoke', at, 9, 110]; }
    else if (ev.id === 'gasket' || ev.id === 'overheat') { fx.emit('steam', p, 24, up, 1.5); this.smoke[ev.id] = ['steam', at, 30, 14]; }
    else if (ev.id === 'turbo') { burst(60); fx.emit('chunk', p, 12, up, 3); this.smoke.turbo = ['blue', at, 60, 18]; }
    else if (ev.id === 'manifold') { fx.emit('steam', p, 20, up, 3); fx.emit('chunk', p, 14, up, 3); }
    else if (ev.id === 'pistonMelt' || ev.id === 'pistonCrack') { this.smoke.breather = ['smoke', V(0, this.engine.bounds.max.y * 0.7, 0), 60, 10]; this.blueExhaust = true; }
    else if (ev.id === 'clutch' || ev.id === 'gearbox') { const q = V(0, 0, this.engine.flyZ); this.smoke.clutch = ['smoke', q, 12, 16]; if (ev.id === 'gearbox') burst(30); }
    else burst(14);
  }
  repair() { this.smoke = {}; this.blueExhaust = false; }

  // Readings arrive in steps from the audio thread. Coast on the speed in between, and ease towards the true distance.
  roll(dt, t) {
    this.speed = lerp(this.speed ?? 0, t.kmh / 3.6, Math.min(1, dt * 12));
    const off = t.distance - (this.dist ?? 0); if (Math.abs(off) > 15 || t.kmh < 0.3) this.dist = t.distance; else this.dist += Math.max(0, this.speed * dt + off * Math.min(1, dt * 2));
    return this.dist;
  }
  update(dt, t) {
    const e = this.engine; if (!e) return; const road = this.mode === 'road';
    // The eye cannot follow 7,000 rpm. Show it slowed down, but never stopped.
    const rps = t ? t.rpm / 60 : 0, seen = rps < 4 ? rps : 4 + (rps - 4) ** 0.45; this.theta = (this.theta + seen * 360 * dt) % 720; e.pose(this.theta, t); e.update(dt, t);
    this.dim += (this.dimTo - this.dim) * Math.min(1, dt * 2.2); const d = road ? 0.42 : this.dim;
    this.hemi.intensity = lerp(1.0, 0.1, d); this.key.intensity = road ? 1.9 : lerp(2.6, 0.22, d); this.scene.environmentIntensity = lerp(0.62, 0.16, d); this.spot.intensity = road ? 0 : 13 * d; this.garage.day.color.setHex(0xf4fbff).lerp(new THREE.Color(0x101c26), d); this.garage.tubes.color.setScalar(lerp(1.4, 0.07, d));
    this.scene.background.copy(DAY).lerp(NIGHT, road ? 0 : d); if (road) this.scene.background.copy(DUSK); this.scene.fog.color.copy(this.scene.background); this.bloom.strength = road ? 0.16 : lerp(0.08, 0.5, d); this.r.toneMappingExposure = lerp(0.92, 1.05, d);
    if (t) {
      const g = this.car ? this.car.root : null, run = t.rpm > 60, n = this.engine.cylinders.length;
      // It rocks on its mounts: slowly when idling, and leaning over when it pulls.
      const lump = run ? Math.sin(this.theta * Math.PI / 180 * Math.max(0.5, n / 4)) * 0.0016 * (4 / n) ** 0.5 * Math.min(1, 900 / t.rpm) : 0; e.root.rotation.z = lump * 3 - Math.max(-0.02, Math.min(0.03, t.nm / 26000)); if (!road) e.root.position.x = lump;
      const world = (p) => p.clone().applyMatrix4(e.root.matrixWorld), wind = road ? t.kmh / 3.6 : 0;
      for (const s of Object.values(this.smoke)) { const [kind, at, rpmGate, rate] = s; if ((run || kind === 'smoke') && Math.random() < dt * rate * (t.rpm > rpmGate ? 1 : 0.35)) this.fx.emit(kind, world(at), 1, V(0, 0.5, 0), 0.4); }
      const black = t.lambda < 0.76 || (this.spec.params.diesel && t.load > 0.75 && t.boost < this.spec.params.boostBar * 0.8);
      for (const tip of this.tips) {
        const at = g ? tip.clone().applyMatrix4(g.matrixWorld) : tip, out = V(0, 0.05, -1.4 - t.load * 3);
        if (t.pop > 0.1 && Math.random() < t.pop * dt * 60) { this.fx.emit('flame', at, 5, out.clone().multiplyScalar(1.5), 0.7); this.flash.position.copy(at); this.flash.intensity = 9 * t.pop; }
        if (run && (black || this.blueExhaust) && Math.random() < dt * (12 + 40 * t.load)) this.fx.emit(black ? 'smoke' : 'blue', at, 1, out, 0.4);
        if (run && t.coolC < 45 && Math.random() < dt * 9) this.fx.emit('steam', at, 1, out.clone().multiplyScalar(0.4), 0.2);
      }
      this.flash.intensity *= Math.exp(-dt * 16);
      if (t.antiLag && Math.random() < dt * 20 && this.engine.spots.turbo) this.fx.emit('flame', world(this.engine.spots.turbo), 1, V(0, 0.3, 0), 0.5);
      if (road) {
        const P = this.spec.params; this.road.update(this.roll(dt, t), t.kmh / 3.6 * dt); this.car.update(dt, t, P.drive);
        if (t.slip > 0.2 && t.wheelKmh - t.kmh > 6) this.car.wheels.forEach((w) => { if (P.drive > 1.5 || (P.drive > 0.5) !== w.userData.front) if (Math.random() < dt * 45) this.fx.emit('tyre', w.position.clone().setY(0.08), 1, V(0, 0.3, -1.5), 1); });
        this.shake = Math.max(this.shake, Math.min(0.22, (t.kmh / 420) ** 2)); this.cam.fov = lerp(this.cam.fov, 44 + Math.min(20, t.kmh * 0.06), Math.min(1, dt * 2));
      } else { this.shake = Math.max(this.shake, t.load * 0.055 * (t.rpm / this.spec.params.redline)); this.cam.fov = lerp(this.cam.fov, 38, Math.min(1, dt * 4)); }
      this.fx.update(dt, wind);
    }
    if (this.fly) { const k = 1 - Math.exp(-dt * 4.2); this.orbit.target.lerp(this.fly.to, k); this.cam.position.lerp(this.fly.pos, k); if (this.cam.position.distanceTo(this.fly.pos) < 0.004) this.fly = null; }
    this.orbit.update(); if (this.cam.position.y < 0.12) this.cam.position.y = 0.12;
    const s = this.still ? 0 : this.shake * 0.014, keep = this.cam.position.clone(); if (s > 0.0002) this.cam.position.add(V((Math.random() - 0.5) * s, (Math.random() - 0.5) * s, (Math.random() - 0.5) * s)); this.shake *= Math.exp(-dt * 5);
    this.cam.updateProjectionMatrix(); this.comp.render(dt); this.cam.position.copy(keep);
    this.adapt(dt);
  }
  // Trade sharpness for speed on slow machines. If a step down did not help, something else is slow: go back and stop.
  adapt(dt) {
    if (dt > 0.2 || this.settled) return;
    const a = this.pace ??= { sum: 0, n: 0, was: 0 }; a.sum += dt; if (++a.n < 90) return;
    const mean = a.sum / a.n; a.sum = a.n = 0;
    if (a.was) { if (mean > a.was * 0.88) { this.quality = a.old; this.settled = true; this.resize(); } a.was = 0; }
    else if (mean > 0.026 && this.quality > 0.75) { a.was = mean; a.old = this.quality; this.quality = Math.max(0.75, this.quality * 0.75); this.resize(); }
  }
}
