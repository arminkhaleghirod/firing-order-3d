// Builds the engine you configured, to scale, and moves it in step with the simulation.
// The crank runs along z with the front of the engine at +z, up is +y.
import * as THREE from 'three';
import { V, mesh, group, box, cyl, cylZ, ring, extrudeZ, polygon, pipe, spring, aim, free } from './shapes.js';

const TAU = Math.PI * 2, RAD = Math.PI / 180;
const mod = (a, b) => ((a % b) + b) % b;

// Solid castings show red where the cutaway slices them, like the engines in a museum.
function casting(color, metalness, roughness) {
  const m = new THREE.MeshStandardMaterial({ color, metalness, roughness, side: THREE.DoubleSide });
  m.userData.cut = { value: 0 };
  m.onBeforeCompile = (s) => {
    s.uniforms.uCut = m.userData.cut;
    s.fragmentShader = s.fragmentShader.replace('void main() {', 'uniform float uCut;\nvoid main() {')
      .replace('#include <opaque_fragment>', 'if (uCut > 0.5 && !gl_FrontFacing) outgoingLight = vec3(0.42, 0.035, 0.022);\n#include <opaque_fragment>');
  };
  return m;
}
const std = (color, metalness, roughness, more) => new THREE.MeshStandardMaterial({ color, metalness, roughness, ...more });

export class Engine3D {
  constructor(spec) {
    this.root = group(); this.info = spec.info; this.params = spec.params;
    this.theta = 0; this.view = 'solid'; this.explode = 0; this.explodeTo = 0; this.lift = [];
    this.parts = new Map(); this.shells = new Set(); this.broken = new Set(); this.tips = []; this.spots = {};
    this.plane = new THREE.Plane(V(-1, 0, 0), 0); this.localPlane = this.plane.clone();
    this.materials(); this.measure(); this.build();
    this.root.traverse((o) => { if (o.isMesh) { const m = o.material; if (this.shells.has(m)) o.renderOrder = 2; } });
    this.pose(0, null);
  }

  materials() {
    const P = this.info.parts;
    const M = this.M = {
      block: casting(P.block.color, 0.55, P.block.id === 'billet' ? 0.28 : 0.62),
      head: casting(P.porting.id === 'cnc' ? 0xc4c8cb : 0xa7abae, 0.6, 0.5),
      cover: new THREE.MeshPhysicalMaterial({ color: this.info.build.paint, metalness: 0.15, roughness: 0.42, clearcoat: 0.6, clearcoatRoughness: 0.3, side: THREE.DoubleSide }),
      steel: std(0xb9bec2, 0.95, 0.26), dark: std(0x2b2e30, 0.6, 0.55), forged: std(0x7d8387, 0.92, 0.36), bolt: std(0x6c7073, 0.9, 0.4),
      piston: std(P.pistons.color, 0.85, 0.34), rod: std({ ti: 0x8f8a80, alu: 0xc7cacc, cast: 0x55585a }[P.rods.id] ?? 0x8b9195, 0.9, 0.38),
      crank: std(P.crank.id === 'cast' ? 0x6d7072 : 0xa9afb3, 0.95, 0.3), alu: std(0xc9cdd0, 0.88, 0.34), polished: std(0xe3e6e8, 1, 0.14),
      iron: std(0x4b4540, 0.55, 0.72), hot: std(P.headers.id === 'log' ? 0x5a4f47 : P.headers.id === 'inconel' ? 0x9a8a78 : 0xa89f95, P.headers.id === 'log' ? 0.5 : 0.92, P.headers.id === 'log' ? 0.75 : 0.34, { emissive: 0xff3a08, emissiveIntensity: 0, side: THREE.DoubleSide }),
      exhaust: std(0xaab0b3, 0.95, 0.3, { side: THREE.DoubleSide }), plastic: std(0x1b1d1f, 0.05, 0.62, { side: THREE.DoubleSide }), rubber: std(0x151617, 0, 0.85),
      hose: std(0x23477e, 0, 0.5, { side: THREE.DoubleSide }), filter: std(0xb23a2c, 0, 0.9), fins: std(0xb8bcbf, 0.7, 0.5), spring: std(P.springs.id === 'weak' ? 0x6b4a34 : P.springs.id === 'air' ? 0x3c6fb0 : 0xd7b04a, 0.8, 0.35),
      bottle: new THREE.MeshPhysicalMaterial({ color: 0x1b4fa0, metalness: 0.2, roughness: 0.3, clearcoat: 1 }), gasket: std(P.gasket.id === 'copper' ? 0xb8703a : 0x34383a, 0.7, 0.45),
    };
    for (const m of [M.block, M.head, M.cover]) this.shells.add(m);
  }

  measure() {
    const { build: b, cyls } = this.info, B = b.bore / 1000, S = b.stroke / 1000, L = S * b.rodRatio;
    const rows = Math.max(...cyls.map((c) => c.row)) + 1, radial = b.layout === 'R';
    const pitch = radial ? B * 1.5 : B * 1.2 + 0.014 + (b.layout === 'V' || b.layout === 'F' ? 0.012 : 0);
    this.D = { B, S, L, r: S / 2, rows, radial, pitch, len: rows * pitch, deck: S / 2 + L + B * 0.4 + 0.002, Rc: S / 2 + B * 0.42, headH: B * (radial ? 0.5 : 0.62) };
    this.z = (row) => ((rows - 1) / 2 - row) * pitch;
  }

  // Adds a mesh or group under a part name, so it can be picked, highlighted and pulled out in the exploded view.
  part(name, obj, pull = null, parent = this.root) {
    obj.userData.part = name; parent.add(obj);
    if (!this.parts.has(name)) this.parts.set(name, []);
    this.parts.get(name).push(obj);
    if (pull) this.lift.push({ obj, from: obj.position.clone(), by: pull });
    return obj;
  }

  build() {
    const { D, M } = this, { build: b, cyls } = this.info;
    this.cylinders = cyls.map((c, i) => ({ ...c, i, z: this.z(c.row) + (b.layout === 'V' || b.layout === 'F' ? (c.side ? -1 : 1) * 0.0095 : 0), up: V(Math.sin(c.axis * RAD), Math.cos(c.axis * RAD), 0) }));
    // Which side of each bank breathes in: the valley on a V, the top on a flat engine, the left on an inline one.
    for (const c of this.cylinders) c.inlet = b.layout === 'I' ? -1 : b.layout === 'R' ? -1 : c.side ? -1 : 1;
    this.crankGroup(); this.crankcase(); this.banks(); this.pistonsAndRods(); this.valvetrain();
    this.front(); this.intakeAndExhaust(); this.extras();
    this.bounds = new THREE.Box3().setFromObject(this.root);
  }

  // World-ish position of a point given in a cylinder's own frame: across, along the bore, along the crank.
  at(c, x, y, z = 0) { const a = c.axis * RAD; return V(x * Math.cos(a) + y * Math.sin(a), y * Math.cos(a) - x * Math.sin(a), c.z + z); }

  crankGroup() {
    const { D, M } = this, g = this.crank = group();
    const jr = D.B * 0.3, pr = D.B * 0.27, webT = D.pitch * 0.13, light = this.info.parts.crank.rot < 0.9;
    // One throw per row and pin angle. Split pins sit side by side.
    const throws = new Map();
    for (const c of this.cylinders) { const k = `${c.row}:${Math.round(c.pin)}`; if (!throws.has(k)) throws.set(k, { row: c.row, pin: c.pin, z: [] }); throws.get(k).z.push(c.z); }
    const web = (() => {
      const s = new THREE.Shape(), R = D.r + D.B * 0.16, w = D.B * 0.33, cw = light ? 0.72 : 0.95;
      s.moveTo(-w, D.r); s.absarc(0, D.r, w, Math.PI, 0, true); s.lineTo(D.B * 0.42, 0);
      s.absarc(0, 0, R, -0.25 * (1 / cw), Math.PI + 0.25 * (1 / cw), true); s.lineTo(-w, D.r);
      return extrudeZ(s, webT, 0.002);
    })();
    for (const t of throws.values()) {
      const a = -t.pin * RAD, mid = t.z.reduce((x, y) => x + y) / t.z.length, half = D.pitch * (t.z.length > 1 || D.radial ? 0.27 : 0.2);
      const pin = mesh(cylZ(pr, half * 2, 24), M.polished, 0, 0, mid); pin.position.applyAxisAngle(V(0, 0, 1), 0); pin.position.x = Math.sin(t.pin * RAD) * D.r; pin.position.y = Math.cos(t.pin * RAD) * D.r; g.add(pin);
      for (const s of [-1, 1]) { const w = mesh(web, M.crank, 0, 0, mid + s * (half + webT / 2)); w.rotation.z = a; g.add(w); }
    }
    const half = D.len / 2 + 0.02;
    for (let i = 0; i <= D.rows; i++) g.add(mesh(cylZ(jr, D.pitch * 0.24, 28), M.polished, 0, 0, this.z(0) + D.pitch / 2 - i * D.pitch));
    g.add(mesh(cylZ(D.B * 0.18, 0.07), M.steel, 0, 0, half + 0.03));
    // flywheel at the back, with teeth for the starter
    const R = this.flyR = Math.max(0.115, D.r + D.B * 0.75), fz = this.flyZ = -half - 0.028, lite = this.info.parts.flywheel.id;
    const fly = group(mesh(cylZ(R, lite === 'stock' ? 0.026 : 0.016, 48), lite === 'ultra' ? M.alu : M.forged, 0, 0, fz)), teeth = new THREE.InstancedMesh(box(0.004, 0.006, 0.012, 0.001), M.steel, 90), m = new THREE.Matrix4();
    for (let i = 0; i < 90; i++) { m.makeRotationZ(i / 90 * TAU); m.setPosition(-Math.sin(i / 90 * TAU) * (R + 0.002), Math.cos(i / 90 * TAU) * (R + 0.002), fz); teeth.setMatrixAt(i, m); }
    fly.add(teeth, mesh(cylZ(R * 0.78, 0.03, 40, R * 0.6), { carbon: M.dark, twin: M.alu }[this.info.parts.clutch.id] ?? M.iron, 0, 0, fz - 0.026));
    for (let i = 0; i < 6; i++) fly.add(mesh(box(0.012, R * 0.42, 0.008, 0.002), M.steel, -Math.sin(i / 6 * TAU) * R * 0.36, Math.cos(i / 6 * TAU) * R * 0.36, fz - 0.043)), fly.children.at(-1).rotation.z = i / 6 * TAU;
    this.part('flywheel', fly, V(0, 0, -0.2), g);
    // pulley
    const pul = group(mesh(cylZ(D.B * 0.62, 0.03, 40), M.dark, 0, 0, half + 0.055), mesh(cylZ(D.B * 0.3, 0.034), M.steel, 0, 0, half + 0.056));
    for (let i = 0; i < 3; i++) pul.add(mesh(cylZ(D.B * 0.1, 0.032), M.rubber, Math.sin(i / 3 * TAU) * D.B * 0.42, Math.cos(i / 3 * TAU) * D.B * 0.42, half + 0.057));
    g.add(pul); this.pulleyZ = half + 0.055;
    this.part('crank', g, V(0, -0.16, 0));
  }

  crankcase() {
    const { D, M } = this, g = group(), Ro = D.Rc + D.B * 0.12, s = new THREE.Shape(), len = D.radial ? D.pitch * 1.25 : D.len + 0.02;
    if (D.radial) s.absarc(0, 0, Ro * 1.12, 0, TAU);
    else { const t = this.info.build.layout === 'F' ? Ro * 0.98 : Ro * 0.85, q = Ro * 0.3; s.moveTo(-Ro, -D.B * 0.1); s.lineTo(-Ro, t - q); s.quadraticCurveTo(-Ro, t, -Ro + q, t); s.lineTo(Ro - q, t); s.quadraticCurveTo(Ro, t, Ro, t - q); s.lineTo(Ro, -D.B * 0.1); s.lineTo(Ro * 0.92, -Ro * 0.9); s.lineTo(-Ro * 0.92, -Ro * 0.9); s.closePath(); }
    const hole = new THREE.Path(); hole.absarc(0, 0, D.Rc, 0, TAU, true); s.holes.push(hole);
    g.add(mesh(extrudeZ(s, len, 0), M.block));
    if (!D.radial) for (let i = 0; i <= D.rows; i++) for (const x of [-1, 1]) g.add(mesh(box(0.012, Ro * 1.35, 0.012, 0.003), M.block, x * (Ro + 0.003), -Ro * 0.05, this.z(0) + D.pitch / 2 - i * D.pitch));
    else { g.add(mesh(cylZ(Ro * 1.1, 0.12, 40, Ro * 0.35), M.block, 0, 0, len / 2 + 0.06)); for (let i = 0; i < 14; i++) g.add(mesh(cylZ(0.006, 0.012, 6), M.bolt, Math.sin(i / 14 * TAU) * Ro, Math.cos(i / 14 * TAU) * Ro, len / 2 + 0.005)); }
    this.part('block', g);
    // sump
    if (!D.radial) {
      const dry = this.info.parts.oiling.id === 'dry', h = dry ? D.B * 0.32 : D.B * 0.85, w = Ro * 1.75, y = -Ro * 0.9, sump = group();
      const p = polygon([[-w / 2, 0], [w / 2, 0], [w * 0.44, -h * 0.5], [w * 0.3, -h], [-w * 0.3, -h], [-w * 0.44, -h * 0.5]]);
      sump.add(mesh(extrudeZ(p, len * 0.98, 0.008), M.sump = casting(dry ? 0xb9bdc0 : 0x24272a, 0.5, 0.5), 0, y, 0)); this.shells.add(M.sump);
      sump.add(mesh(box(w * 1.06, 0.008, len, 0.002), M.dark, 0, y, 0));
      if (dry) { const t = group(mesh(cyl(0.065, 0.3, 32), M.alu), mesh(cyl(0.05, 0.02), M.dark, 0, 0.16, 0)); t.position.set(-Ro - 0.26, -0.05, -D.len / 2 - 0.12); sump.add(t, mesh(pipe([V(-Ro - 0.26, -0.2, -D.len / 2 - 0.12), V(-Ro - 0.17, -0.24, -D.len / 4), V(-w * 0.45, y - h * 0.4, 0)], 0.009), M.hose)); }
      else sump.add(mesh(cylZ(0.009, 0.014, 6), M.bolt, 0, y - h * 0.9, len * 0.49));
      this.part('sump', sump, V(0, -0.26, 0)); this.floorY = y - h;
    } else this.floorY = -(D.deck + D.headH * 1.4);
  }

  // One frame per bank with +y along the bores. Radials get one per cylinder.
  banks() {
    const { D, M } = this, seen = new Map(); this.bankFrames = [];
    for (const c of this.cylinders) {
      const key = D.radial ? c.i : c.side;
      if (!seen.has(key)) { const f = group(); f.rotation.z = -c.axis * RAD; this.root.add(f); seen.set(key, { f, cyls: [], axis: c.axis, inlet: c.inlet }); }
      seen.get(key).cyls.push(c); c.bank = seen.get(key);
    }
    this.bankFrames = [...seen.values()];
    const flat = this.info.build.layout === 'F', P = this.info.parts;
    for (const bank of this.bankFrames) {
      const { f, cyls } = bank, w = D.B * 1.3, y0 = D.radial ? D.Rc : D.S * 0.5 + D.B * 0.18, h = D.deck - y0;
      const zs = cyls.map((c) => c.z), mid = (Math.max(...zs) + Math.min(...zs)) / 2, len = Math.max(...zs) - Math.min(...zs) + D.pitch;
      Object.assign(bank, { w, mid, len, y0 });
      const blk = group();
      if (D.radial || (flat && cyls.length < 3 && P.head.cams === 0)) {
        // separate finned barrels
        for (const c of cyls) {
          blk.add(mesh(new THREE.LatheGeometry([[D.B * 0.5, 0], [D.B * 0.56, 0], [D.B * 0.56, h], [D.B * 0.5, h], [D.B * 0.5, 0]].map(([x, y]) => new THREE.Vector2(x, y)), 36), M.block, 0, y0, c.z));
          const n = 11; for (let i = 0; i < n; i++) blk.add(mesh(new THREE.LatheGeometry([[D.B * 0.555, 0], [D.B * 0.7, 0.001], [D.B * 0.7, 0.003], [D.B * 0.555, 0.004], [D.B * 0.555, 0]].map(([x, y]) => new THREE.Vector2(x, y)), 36), M.block, 0, y0 + h * (0.25 + 0.7 * i / n), c.z));
        }
      } else {
        const s = new THREE.Shape(), a = w / 2, l = len / 2, q = 0.012;
        s.moveTo(-a + q, -l); s.lineTo(a - q, -l); s.quadraticCurveTo(a, -l, a, -l + q); s.lineTo(a, l - q); s.quadraticCurveTo(a, l, a - q, l); s.lineTo(-a + q, l); s.quadraticCurveTo(-a, l, -a, l - q); s.lineTo(-a, -l + q); s.quadraticCurveTo(-a, -l, -a + q, -l);
        for (const c of cyls) { const hole = new THREE.Path(); hole.absarc(0, -(c.z - mid), D.B / 2, 0, TAU, true); s.holes.push(hole); }
        blk.add(mesh(new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 40 }).rotateX(-Math.PI / 2), M.block, 0, y0, mid));
        for (const c of cyls) for (const x of [-1, 1]) {
          const plug = mesh(cyl(D.B * 0.17, 0.006, 24), M.bolt, x * (a + 0.001), y0 + h * 0.6, c.z); plug.rotation.z = Math.PI / 2; blk.add(plug);
          blk.add(mesh(box(0.012, h * 0.92, 0.01, 0.003), M.block, x * (a + 0.004), y0 + h * 0.48, c.z + D.pitch / 2 * 0.96));
        }
      }
      this.part('block', blk, null, f);

      // head, gasket, cover
      const hw = w * 1.08, hh = D.headH, hd = group(), cover = group(), units = D.radial ? cyls.map((c) => [c.z, D.B * 1.25]) : [[mid, len]];
      for (const [z, l] of units) {
        this.part('gasket', mesh(box(hw * 0.98, 0.0035, l * 0.99, 0.001), M.gasket, 0, D.deck, z), V(0, 0.07, 0), f);
        // hollow, so the valves show in the cutaway
        const s = polygon([[-hw / 2, 0.003], [hw / 2, 0.003], [hw / 2, hh], [hw * 0.43, hh], [hw * 0.43, hh * 0.45], [-hw * 0.43, hh * 0.45], [-hw * 0.43, hh], [-hw / 2, hh]]);
        hd.add(mesh(extrudeZ(s, l, 0), M.head, 0, D.deck, z));
        if (D.radial) for (let i = 0; i < 5; i++) hd.add(mesh(box(hw * 1.2, 0.003, l * 1.12, 0.001), M.head, 0, D.deck + hh * (0.2 + i * 0.16), z));
        const cams = P.head.cams, ch = D.B * (cams ? 0.4 : 0.3), cw = hw * (cams === 2 ? 1 : 0.72), q = ch * 0.5;
        const cs = new THREE.Shape();
        if (cams === 2) { cs.moveTo(-cw / 2, 0); for (const x of [-1, 1]) { cs.lineTo(x * cw * 0.27 - cw * 0.21, ch * 0.45); cs.absarc(x * cw * 0.27, ch * 0.5, cw * 0.2, Math.PI, 0, true); cs.lineTo(x * cw * 0.27 + cw * 0.21, ch * 0.45); } cs.lineTo(cw / 2, 0); }
        else { cs.moveTo(-cw / 2, 0); cs.lineTo(-cw / 2, ch - q); cs.quadraticCurveTo(-cw / 2, ch, -cw / 2 + q, ch); cs.lineTo(cw / 2 - q, ch); cs.quadraticCurveTo(cw / 2, ch, cw / 2, ch - q); cs.lineTo(cw / 2, 0); }
        cs.closePath();
        cover.add(mesh(extrudeZ(cs, l * 0.98, 0.006), M.cover, 0, D.deck + hh, z));
        for (const c of cyls) if (Math.abs(c.z - z) < l / 2) { const cap = group(mesh(cyl(0.013, 0.02, 16), M.rubber, 0, 0.004, 0), mesh(pipe([V(0, 0.012, 0), V(0, 0.03, 0), V(bank.inlet * 0.03, 0.045, 0.01)], 0.0045, { segments: 12, sides: 7 }), M.rubber)); cap.position.set(0, D.deck + hh + (cams === 2 ? ch * 0.52 : ch), c.z); cover.add(cap); }
        cover.add(mesh(cyl(0.02, 0.018, 20), M.dark, cams === 2 ? cw * 0.27 : cw * 0.2, D.deck + hh + ch * (cams === 2 ? 1.02 : 1) + 0.006, z + (D.radial ? 0 : l * 0.38)));
      }
      this.part('heads', hd, V(0, 0.14, 0), f); this.part('cams', cover, V(0, 0.4, 0), f);
    }
  }

  pistonsAndRods() {
    const { D, M } = this, { B, L } = D, P = this.info.parts;
    const dome = Math.min(0.09, Math.max(-0.06, (this.info.build.compression - 9.5) * 0.012)) * B, forged = P.pistons.id.startsWith('f') || P.pistons.id === 'billet', skirt = P.pistons.id === 'billet' ? 0.16 : forged ? 0.22 : 0.32;
    const prof = [[0, 0.4 * B + dome], [B * 0.3, 0.4 * B + dome * 0.8], [B * 0.42, 0.4 * B], [B * 0.494, 0.4 * B], ...[0.35, 0.3, 0.25].flatMap((y) => [[B * 0.494, y * B + 0.004], [B * 0.468, y * B + 0.0035], [B * 0.468, y * B], [B * 0.494, y * B - 0.0005]]), [B * 0.494, 0.12 * B], [B * 0.488, -skirt * B], [B * 0.44, -skirt * B], [B * 0.44, 0.1 * B], [0, 0.18 * B]].map(([x, y]) => new THREE.Vector2(x, y));
    const body = new THREE.LatheGeometry(prof, 40), pinG = new THREE.CylinderGeometry(B * 0.12, B * 0.12, B * 0.84, 20).rotateX(Math.PI / 2);
    const fire = this.flameMat = [];
    const big = ring(B * 0.37, B * 0.27, D.pitch * (D.rows && this.info.build.layout !== 'I' ? 0.24 : 0.32)), small = ring(B * 0.2, B * 0.12, B * 0.24);
    const beam = P.rods.id === 'hbeam' || P.rods.id === '300m' || P.rods.id === 'ti' ? [[0.2, 0.05, 0.17], [0.05, 0.05, 0.05]] : [[0.05, 0.05, 0.2], [0.2, 0.05, 0.05]];
    const beamY = (B * 0.35 + L - B * 0.18) / 2, beamL = L - B * 0.5;
    const rodGeo = beam[0][2] === 0.17
      ? [box(B * 0.07, beamL, B * 0.2, 0.002).translate(-B * 0.09, beamY, 0), box(B * 0.07, beamL, B * 0.2, 0.002).translate(B * 0.09, beamY, 0), box(B * 0.2, beamL, B * 0.05, 0.002).translate(0, beamY, 0)]
      : [box(B * 0.26, beamL, B * 0.06, 0.002).translate(0, beamY, 0), box(B * 0.05, beamL, B * 0.17, 0.002).translate(-B * 0.12, beamY, 0), box(B * 0.05, beamL, B * 0.17, 0.002).translate(B * 0.12, beamY, 0)];
    const bolt = cyl(0.0045, B * 0.42, 10);
    const pistons = group(), rods = group();
    for (const c of this.cylinders) {
      const p = c.piston = group(mesh(body, M.piston), mesh(pinG, M.steel)); p.rotation.z = -c.axis * RAD;
      const fm = new THREE.MeshBasicMaterial({ color: 0xffb060, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }); fire.push(fm);
      c.flame = new THREE.Mesh(cyl(B * 0.47, 1, 24), fm); c.flame.rotation.z = -c.axis * RAD; c.flame.renderOrder = 3; pistons.add(c.flame);
      const r = c.rod = group(mesh(big, M.rod), mesh(small, M.rod, 0, L, 0), ...rodGeo.map((g) => mesh(g, M.rod)), mesh(bolt, M.bolt, -B * 0.33, 0, 0), mesh(bolt, M.bolt, B * 0.33, 0, 0));
      pistons.add(p); rods.add(r);
    }
    this.part('pistons', pistons); this.part('rods', rods);
  }

  valvetrain() {
    const { D, M } = this, { B } = D, P = this.info.parts, id = P.head.id, camP = this.params;
    const per = { ohv: [1, 1], sohc: [1, 1], dohc: [2, 2], dohc5: [3, 2] }[id], hs = D.headH;
    const rIn = B * { 1: 0.25, 2: 0.18, 3: 0.145 }[per[0]], rEx = B * { 1: 0.21, 2: 0.155 }[per[1]], stem = hs * 1.18, sprH = hs * 0.46, sprY = hs * 0.52;
    const vg = (r) => new THREE.LatheGeometry([[0, 0], [r, 0], [r, 0.0025], [r * 0.55, 0.008], [0.004, 0.022], [0.0035, stem], [0, stem]].map(([x, y]) => new THREE.Vector2(x, y)), 20);
    const total = this.cylinders.length * (per[0] + per[1]), list = this.valves = [];
    for (const c of this.cylinders) {
      const inS = c.inlet;
      for (const [n, side, inlet] of [[per[0], inS, true], [per[1], -inS, false]]) for (let k = 0; k < n; k++)
        list.push({ c, inlet, x: side * B * 0.245, z: c.z + (n === 1 ? (inlet ? 0 : 0) : (k - (n - 1) / 2) * B * (n === 3 ? 0.27 : 0.37)) });
    }
    const make = (geo, mat, n) => { const m = new THREE.InstancedMesh(geo, mat, n); m.castShadow = true; m.frustumCulled = false; return m; };
    const nIn = list.filter((v) => v.inlet).length;
    this.vIn = make(vg(rIn), M.steel, nIn); this.vEx = make(vg(rEx), M.exv = std(P.valves.id === 'ti' ? 0x9a938a : 0xa3a7aa, 0.9, 0.35, { emissive: 0xff4a10, emissiveIntensity: 0 }), total - nIn);
    this.springs = make(spring(B * 0.1, 1, 5, B * 0.014), M.spring, total); this.retain = make(cyl(B * 0.115, B * 0.03, 16), P.springs.id === 'dualti' ? M.dark : M.steel, total);
    this.sprH = sprH; this.sprY = sprY; this.stem = stem;
    this.springGroup = this.part('springs', group(this.vIn, this.vEx, this.springs, this.retain));
    // camshafts, turning at half speed
    this.camshafts = [];
    const lobe = (() => { const s = new THREE.Shape(), r = B * 0.13, n = B * 0.075, top = r + B * 0.1; s.absarc(0, 0, r, Math.PI * 0.93, TAU + Math.PI * 0.07, false); s.absarc(0, top - n, n, Math.PI * 0.15, Math.PI * 0.85, false); s.closePath(); return extrudeZ(s, B * 0.13, 0.001); })();
    const shaft = (bank, x, y, z, len, valves) => {
      const g = group(mesh(cylZ(B * 0.085, len, 20), M.polished, 0, 0, z)); g.position.set(x, y, 0);
      for (const v of valves) { const l = mesh(lobe, M.steel, 0, 0, v.z), mid = v.inlet ? (camP.ivo + camP.ivc) / 2 : (camP.evo + camP.evc) / 2; l.rotation.z = -(180 - (v.c.fire + mid) / 2) * RAD; g.add(l); }
      const spr = mesh(cylZ(B * 0.38, 0.012, 32), M.dark, 0, 0, z + len / 2 + 0.012); g.add(spr);
      this.part('cams', g, V(0, 0.24, 0), bank.f); this.camshafts.push(g);
    };
    if (P.head.cams) for (const bank of this.bankFrames) {
      if (D.radial) continue;
      const y = D.deck + stem + B * 0.16, mine = list.filter((v) => v.c.bank === bank);
      if (P.head.cams === 2) for (const inlet of [true, false]) shaft(bank, (inlet ? bank.inlet : -bank.inlet) * B * 0.245, y, bank.mid, bank.len, mine.filter((v) => v.inlet === inlet));
      else shaft(bank, 0, y, bank.mid, bank.len, mine);
    } else {
      // pushrods and rockers
      const rk = make(box(B * 0.42, B * 0.07, B * 0.1, 0.003), M.forged, total), pr = make(cyl(0.004, 1, 8), M.steel, total); this.rockers = rk; this.pushrods = pr; this.springGroup.add(rk, pr);
    }
  }

  front() {
    const { D, M } = this, half = D.len / 2 + 0.012; if (D.radial) return;
    const cover = group(), Ro = D.Rc + D.B * 0.1;
    cover.add(mesh(cylZ(Ro * 0.9, 0.03, 40), M.block, 0, 0, half + 0.004));
    for (const b of this.bankFrames) { const g = group(mesh(box(b.w * 0.92, D.deck + D.headH * (this.info.parts.head.cams ? 1.05 : 0.1) - 0.02, 0.028, 0.012), M.block, 0, (D.deck + D.headH * (this.info.parts.head.cams ? 1.05 : 0.1)) / 2, half + 0.002)); g.rotation.z = -b.axis * RAD; cover.add(g); }
    this.part('block', cover, V(0, 0, 0.13));
    // belt, alternator, water pump
    const z = this.pulleyZ, flat = this.info.build.layout === 'F', alt = V(-(Ro + 0.09), flat ? 0.17 : 0.06, z - 0.02), wp = V(0, Ro * 0.95 + 0.03, z), acc = group();
    const a = group(mesh(cylZ(0.055, 0.1, 28), M.alu, 0, 0, -0.05), mesh(cylZ(0.03, 0.022), M.dark, 0, 0, 0.02)); a.position.copy(alt); acc.add(a);
    for (let i = 0; i < 10; i++) a.add(mesh(box(0.004, 0.02, 0.104, 0.001), M.dark, Math.sin(i / 10 * TAU) * 0.053, Math.cos(i / 10 * TAU) * 0.053, -0.05)), a.children.at(-1).rotation.z = -i / 10 * TAU;
    acc.add(mesh(cylZ(0.045, 0.02, 28), M.steel, wp.x, wp.y, z), mesh(cylZ(0.03, 0.05), M.alu, wp.x, wp.y, z - 0.03));
    const loop = [[0, -D.B * 0.62], [D.B * 0.6, -0.01], [wp.x + 0.046, wp.y], [wp.x, wp.y + 0.046], [alt.x, alt.y + 0.031], [alt.x - 0.031, alt.y], [alt.x, alt.y - 0.031], [-D.B * 0.5, -D.B * 0.4]];
    const curve = new THREE.CatmullRomCurve3(loop.map(([x, y]) => V(x, y, z)), true, 'catmullrom', 0.18);
    acc.add(mesh(new THREE.TubeGeometry(curve, 90, 0.005, 6, true).scale(1, 1, 1), M.rubber));
    this.part('block', acc, V(0, 0, 0.2));
  }

  scroll(R, mat, wheelMat, flip = 1) {                                // a compressor or turbine housing with its wheel; axis along x
    const pts = [], n = 26; for (let i = 0; i <= n; i++) { const a = i / n * TAU * 0.97; pts.push(V(0, Math.cos(a) * R * 0.98, Math.sin(a) * R * 0.98)); }
    pts.push(V(0, R * 1.02, R * 0.75 + 0.001), V(0, R * 1.02, R * 1.75)); if (pts.length) pts.splice(n + 1, 0);
    const g = group(mesh(pipe(pts, (t) => R * (0.24 + 0.24 * Math.min(1, t * 1.15)), { segments: 70, sides: 14, open: false }), mat));
    const face = mesh(new THREE.LatheGeometry([[R * 0.42, 0], [R * 0.95, -0.002], [R * 0.95, R * 0.3], [R * 0.5, R * 0.34], [R * 0.5, R * 0.72], [R * 0.56, R * 0.74], [R * 0.44, R * 0.74], [R * 0.42, 0]].map(([x, y]) => new THREE.Vector2(x, y)), 36), mat); face.rotation.z = -flip * Math.PI / 2; g.add(face);
    const wheel = group(mesh(cyl(R * 0.12, R * 0.55, 16, R * 0.05), wheelMat, 0, R * 0.25, 0));
    for (let i = 0; i < 9; i++) { const b = mesh(box(R * 0.3, R * 0.42, 0.0025, 0.001), wheelMat, 0, R * 0.22, 0); b.geometry.translate(R * 0.24, 0, 0); b.rotation.y = i / 9 * TAU; b.rotation.x = 0.35; wheel.add(b); }
    wheel.rotation.z = -flip * Math.PI / 2; g.add(wheel); (this.wheels ??= []).push(wheel);
    return g;
  }

  intakeAndExhaust() {
    const { D, M } = this, { build: b, parts: P } = this.info, B = D.B, bankW = B * 0.7;
    const hr = Math.max(0.012, this.params.headerDia / 2 * 1.08), portY = D.deck + D.headH * 0.32;
    const V_ = b.layout === 'V', I_ = b.layout === 'I', F_ = b.layout === 'F', R_ = D.radial;
    const inPort = (c) => (R_ ? this.at(c, -B * 0.3, portY, -B * 0.62) : this.at(c, c.inlet * bankW, portY)), exPort = (c) => (R_ ? this.at(c, B * 0.3, portY, -B * 0.62) : this.at(c, -c.inlet * bankW, portY));
    const ports = this.cylinders.map(inPort), top = Math.max(...ports.map((p) => p.y)), back = -D.len / 2, front = D.len / 2;
    const coverTop = Math.max(...this.bankFrames.map((f) => Math.cos(f.axis * RAD) * (D.deck + D.headH + B * 0.45) + Math.abs(Math.sin(f.axis * RAD)) * B * 0.65));

    // ---- intake manifold
    const man = group(), itb = P.manifold.id === 'itb', matM = { plastic: M.plastic, long: casting(0x9fa3a6, 0.6, 0.55), short: M.alu, itb: M.polished, billet: M.polished }[P.manifold.id];
    if (P.manifold.id === 'plastic') this.shells.add(M.plastic); if (P.manifold.id === 'long') this.shells.add(matM);
    const rr = B * 0.2, runner = Math.min(this.params.runnerLen, 0.4) * 0.55, blower = P.induction.blow === 2 || P.induction.blow === 3;
    const long = P.manifold.id === 'long' || P.manifold.id === 'plastic'; let plenum;
    if (R_) plenum = V(0, 0, back - B * 0.75);
    else if (I_) plenum = V(-(bankW + 0.05 + runner * 0.75), portY + (long ? 0.09 : 0.03) - (long ? runner * 0.3 : 0), 0);
    else if (F_) plenum = V(0, Math.max(D.Rc + 0.1, top + 0.05) + runner * 0.35 + (blower ? 0.02 : 0), 0);
    else plenum = V(0, Math.max(top + 0.03 + runner * 0.4, D.Rc + 0.12) + (b.bankAngle < 50 ? 0.04 : 0), 0);
    this.stacks = [];
    if (R_) {
      man.add(mesh(new THREE.TorusGeometry(D.Rc * 1.0, B * 0.24, 14, 48), matM, 0, 0, plenum.z));
      for (const c of this.cylinders) { const p = inPort(c), a = c.axis * RAD; man.add(mesh(pipe([V(Math.sin(a) * D.Rc, Math.cos(a) * D.Rc, plenum.z), V(Math.sin(a - 0.08) * D.deck * 0.75, Math.cos(a - 0.08) * D.deck * 0.75, plenum.z), p.clone().add(V(0, 0, -B * 0.25)), p], B * 0.15), M.alu)); }
      this.throttle = V(0, -D.Rc * 0.2, plenum.z - B * 0.4);
      man.add(mesh(cylZ(B * 0.45, B * 0.6, 32, B * 0.6), matM, 0, 0, plenum.z - B * 0.2));
    } else {
      for (const [i, c] of this.cylinders.entries()) {
        const p = ports[i], out = this.at(c, c.inlet * (bankW + 0.05), portY + 0.012);
        if (itb) {
          const dirX = I_ ? -1 : F_ ? 0 : -Math.sign(p.x) * 0.25, tip = out.clone().add(V((I_ ? -1 : dirX) * 0.075, I_ ? 0.045 : 0.1, 0));
          const s = group(mesh(pipe([p, out, tip], (t) => rr * (0.92 + (t > 0.86 ? (t - 0.86) * 2.6 : 0)), { segments: 24 }), M.polished), mesh(cylZ(rr * 1.12, rr * 0.9, 24), M.alu)); aim(s.children[1], out, tip); s.children[1].geometry.rotateX(-Math.PI / 2); s.children[1].position.lerp(tip, 0.25); man.add(s); this.stacks.push(tip);
        } else {
          const end = V(plenum.x + (I_ ? 0.03 : Math.sign(p.x || 1) * B * 0.18), plenum.y, c.z);
          const pts = long && I_ ? [p, out, V(plenum.x - 0.02, out.y + 0.1, c.z), V(plenum.x - 0.05, plenum.y + 0.06, c.z), end] : V_ && !blower ? [p, out, out.clone().lerp(end, 0.6).add(V(0, 0.02, 0)), end] : [p, out, end.clone().lerp(out, 0.35), end];
          man.add(mesh(pipe(pts, (t) => rr * (0.95 + 0.15 * t)), matM));
        }
      }
      const pr = B * (long ? 0.42 : 0.52);
      if (itb) {
        const y = Math.min(...this.stacks.map((s) => s.y)) - 0.05;
        for (const x of new Set(this.stacks.map((s) => Math.sign(s.x)))) man.add(mesh(cylZ(0.005, D.len, 10), M.steel, this.stacks.find((s) => Math.sign(s.x) === x).x * (I_ ? 0.9 : 1), y, 0));
        this.throttle = V(I_ ? this.stacks[0].x - 0.05 : 0, this.stacks[0].y + 0.03, 0);
        if (P.induction.blow || P.airbox.id !== 'open') { const w = I_ ? 0.12 : Math.max(0.2, Math.abs(this.stacks[0].x) * 2 + 0.14), x = I_ ? this.stacks[0].x : 0, bx = mesh(box(w, 0.1, D.len + 0.04, 0.025), M.air = new THREE.MeshPhysicalMaterial({ color: 0x20262a, roughness: 0.25, metalness: 0.1, transparent: true, opacity: 0.32, depthWrite: false }), x, this.stacks[0].y + 0.035, 0); bx.castShadow = false; man.add(bx); this.throttle = V(x, this.stacks[0].y + 0.035, front + 0.03); }
      } else if (!blower) {
        const L = D.len * (long ? 0.86 : 0.98); man.add(mesh(new THREE.CapsuleGeometry(pr, L - pr, 8, 24).rotateX(Math.PI / 2), matM, plenum.x, plenum.y, 0));
        this.throttle = V(plenum.x, plenum.y, L / 2 + pr * 0.55 + 0.03);
        man.add(mesh(cylZ(B * 0.36, 0.05, 28), M.alu, this.throttle.x, this.throttle.y, this.throttle.z - 0.012), mesh(cylZ(B * 0.44, 0.01, 6), M.steel, this.throttle.x, this.throttle.y, this.throttle.z - 0.036));
        if (P.manifold.id === 'billet' || P.manifold.id === 'short') for (let i = 0; i < 5; i++) man.add(mesh(cylZ(pr * 1.02, 0.006, 32), M.steel, plenum.x, plenum.y, (i - 2) * L * 0.18));
      } else {
        const y = plenum.y; man.add(mesh(box(B * 1.5, 0.05, D.len * 0.95, 0.012), M.alu, plenum.x, y - 0.01, 0));
      }
    }
    this.part('manifold', man, R_ ? V(0, 0, -0.18) : I_ ? V(-0.24, 0.05, 0) : V(0, 0.32, 0));
    this.spots.manifold = plenum.clone();
    // injectors and rail
    if (!R_) {
      const rail = group();
      for (const f of this.bankFrames) { const c0 = f.cyls[0], c1 = f.cyls.at(-1), q = (c) => this.at(c, c.inlet * (bankW + 0.03), portY + B * 0.36); rail.add(mesh(pipe([q(c0).add(V(0, 0, 0.03)), q(c1).add(V(0, 0, -0.03))], 0.0085, { segments: 2, open: false }), { stock: M.dark, s1: M.alu }[P.fuelSystem.id] ?? M.hose)); for (const c of f.cyls) { const j = mesh(cyl(0.007, B * 0.3, 10), M.rubber); aim(j, q(c), this.at(c, c.inlet * bankW * 0.86, portY)); j.geometry.translate(0, B * 0.12, 0); rail.add(j); } }
      this.part('fuelRail', rail, I_ ? V(-0.12, 0.2, 0) : V(0, 0.24, 0));
    }

    // ---- superchargers
    this.boostIn = null; let boostOut = null;
    if (blower) {
      const y = plenum.y + 0.015 + B * 0.55, len = D.len * (R_ ? 0.9 : 0.82), g = group(), x = plenum.x, lobed = new THREE.Shape(), a = B * 0.42;
      lobed.moveTo(-a * 2, -a); lobed.lineTo(a * 2, -a); lobed.absarc(a, 0, a, 0, Math.PI, false); lobed.absarc(-a, 0, a, 0, Math.PI, false); lobed.closePath();
      g.add(mesh(extrudeZ(lobed, len, 0.006), M.polished, x, y, 0));
      for (let i = 0; i < 9; i++) g.add(mesh(box(a * 4.1, 0.006, 0.006, 0.002), M.alu, x, y + a * 1.02, (i - 4) * len * 0.1));
      this.throttle = V(x, y + a + 0.07, 0);
      g.add(mesh(box(a * 3, 0.05, len * 0.6, 0.012), M.alu, x, y + a + 0.03, 0));
      this.blowerPulley = mesh(cylZ(B * 0.5, 0.045, 36), M.dark, x, y, front + 0.08); for (let i = 0; i < 5; i++) this.blowerPulley.add(mesh(cylZ(B * 0.09, 0.047, 14), M.alu, Math.sin(i / 5 * TAU) * B * 0.3, Math.cos(i / 5 * TAU) * B * 0.3, 0));
      g.add(this.blowerPulley, mesh(cylZ(B * 0.16, 0.12), M.steel, x, y, front + 0.02));
      const r1 = B * 0.62, r2 = B * 0.5, z = this.pulleyZ + 0.02, belt = new THREE.CatmullRomCurve3([V(r1, 0, z), V(x + r2, y, z), V(x, y + r2, z), V(x - r2, y, z), V(-r1, 0, z), V(0, -r1, z)], true, 'catmullrom', 0.22);
      g.add(mesh(new THREE.TubeGeometry(belt, 80, 0.008, 6, true), M.rubber));
      this.blowerPulley.position.z = z;
      this.part('boost', g, V(0, 0.5, 0));
    } else if (P.induction.blow === 4) {
      const R = 0.085, g = this.scroll(R, M.polished, M.alu), side = I_ ? -1 : 1; g.rotation.y = -Math.PI / 2; g.position.set(side * (D.Rc + 0.16), D.Rc + 0.05, front + 0.09);
      const w = group(g, mesh(cylZ(0.04, 0.03, 28), M.dark, g.position.x, g.position.y, this.pulleyZ), mesh(cylZ(0.05, 0.06), M.alu, g.position.x, g.position.y, front + 0.06));
      const z = this.pulleyZ, belt = new THREE.CatmullRomCurve3([V(0, -B * 0.62, z), V(-side * B * 0.62, 0, z), V(0, B * 0.6, z), V(g.position.x, g.position.y + 0.041, z), V(g.position.x + side * 0.041, g.position.y, z), V(g.position.x, g.position.y - 0.041, z)], true, 'catmullrom', 0.2);
      w.add(mesh(new THREE.TubeGeometry(belt, 80, 0.005, 6, true), M.rubber));
      this.part('boost', w, V(side * 0.2, 0.1, 0.15)); this.boostIn = g.position.clone().add(V(0, 0, 0.08)); boostOut = g.position.clone().add(V(-side * 0.1, 0.09, -0.02));
    }

    // ---- headers, turbos, exhaust
    const heads = group(), logs = P.headers.id === 'log', turbo = P.induction.blow === 1, dual = this.info.parts.crossover.split && (V_ || F_);
    const sides = R_ ? [this.cylinders] : this.bankFrames.map((f) => f.cyls), collectors = [];
    for (const cs of sides) {
      const e = cs.map(exPort), sx = R_ ? 0 : Math.sign(e[0].x) || 1, rearward = turbo ? 0.12 : -0.05;
      const col = R_ ? V(D.Rc * 0.9, -D.deck * 0.72, back - B * 1.7) : F_ ? V(sx * (D.Rc + 0.09), Math.min(-D.Rc - 0.1, e[0].y - 0.12), back * 0.4 + rearward * 0.5)
        : V(e[0].x + sx * (turbo ? 0.11 : 0.09), turbo ? e[0].y - 0.13 : Math.min(-0.02, e[0].y - 0.3), turbo ? 0.02 : back * 0.75);
      if (R_) {
        heads.add(mesh(new THREE.TorusGeometry(D.deck * 0.86, hr * 1.5, 12, 60), M.hot, 0, 0, back - B * 1.15));
        cs.forEach((c, i) => { const a = c.axis * RAD + 0.12; heads.add(mesh(pipe([e[i], e[i].clone().add(V(0, 0, -B * 0.3)), V(Math.sin(a) * D.deck * 0.9, Math.cos(a) * D.deck * 0.9, back - B * 1.1)], hr), M.hot)); });
        heads.add(mesh(pipe([V(D.deck * 0.6, -D.deck * 0.6, back - B * 1.15), V(D.deck * 0.5, -D.deck * 0.75, back - B * 1.6), col], hr * 2), M.hot));
      } else if (logs) {
        const y = e[0].y - 0.015, x = e[0].x + sx * 0.045; e.forEach((p) => heads.add(mesh(pipe([p, V((p.x + x) / 2, y + 0.008, p.z), V(x, y - 0.005, p.z)], hr * 1.15), M.hot)));
        heads.add(mesh(new THREE.CapsuleGeometry(hr * 1.6, Math.max(0.01, Math.abs(e[0].z - e.at(-1).z) + 0.02), 6, 18).rotateX(Math.PI / 2), M.hot, x, y, (e[0].z + e.at(-1).z) / 2), mesh(pipe([V(x, y, col.z), V(x, (y + col.y) / 2, col.z), col], hr * 1.5), M.hot));
      } else cs.forEach((c, i) => {
        const p = e[i], out = p.clone().add(this.at({ ...c, z: 0 }, -c.inlet * 0.055, 0)), k = P.headers.uneven && (I_ ? c.row >= cs.length / 2 : c.side) ? 1 : 0, off = (i - (cs.length - 1) / 2) * 0.012;
        const loop = P.headers.id === 'equal' || P.headers.id === 'inconel' ? (1 - Math.abs(p.z - col.z) / (D.len + 0.01)) * 0.07 : 0;
        const mid = V(Math.max(Math.abs(out.x), Math.abs(col.x)) * sx + sx * (0.03 + loop), (out.y * 0.6 + col.y * 0.4) + loop * 0.5 - k * 0.12, p.z * 0.62 + col.z * 0.38 + (k ? 0.1 : 0));
        heads.add(mesh(pipe([p, out, mid, col.clone().add(V(off, 0.05, off))], hr), M.hot), mesh(box(hr * 2.8, 0.008, hr * 2.8, 0.003), M.hot, p.x, p.y, p.z)); const fl = heads.children.at(-1); fl.rotation.z = -c.axis * RAD + Math.PI / 2;
      });
      if (!R_) heads.add(mesh(pipe([col.clone().add(V(0, 0.06, 0)), col, col.clone().add(V(0, -0.05, turbo ? 0 : -0.04))], (t) => hr * (2 - 0.5 * t), { segments: 16 }), M.hot));
      collectors.push({ col, sx });
    }
    this.part('headers', heads, I_ ? V(0.22, 0, 0) : V(0, -0.12, 0)); this.spots.headers = collectors[0].col.clone();

    const pr = Math.max(0.022, 0.04 * Math.sqrt(this.info.litres / (dual ? 2 : 1)) * 0.62), ex = group(), exits = [], y = this.floorY + 0.05;
    if (turbo) {
      const g = group(), n = P.induction.n, R = 0.062 * P.induction.size; this.turbos = [];
      for (let i = 0; i < n; i++) {
        const { col, sx } = collectors[i % collectors.length], t = group(), z = col.z + (n > collectors.length ? (Math.floor(i / collectors.length) - (n / collectors.length - 1) / 2) * R * 3.8 : 0);
        const tb = this.scroll(R, M.turbine = M.turbine ?? std(0x5b5149, 0.5, 0.7, { emissive: 0xff3a08, emissiveIntensity: 0 }), M.dark, -1), cp = this.scroll(R * 1.12, M.polished, M.alu, 1);
        tb.position.z = -R * 1.0; cp.position.z = R * 1.0; tb.rotation.y = Math.PI / 2; cp.rotation.y = -Math.PI / 2; for (const o of [tb, cp]) o.updateMatrix();
        t.add(tb, cp, mesh(cylZ(R * 0.5, R * 1.7, 24), M.iron), mesh(cylZ(R * 0.62, R * 0.2, 24), M.steel));
        const can = mesh(cylZ(R * 0.42, R * 0.8, 20), M.steel, sx * R * 1.2, R * 0.9, R * 0.7); t.add(can, mesh(cylZ(0.003, R * 1.6, 6), M.steel, sx * R * 1.2, R * 0.9, -R * 0.4));
        t.position.set(col.x + sx * 0.02, col.y - 0.05 - R * 0.6, z); g.add(t); this.turbos.push(t);
        exits.push(V(t.position.x, t.position.y, z - R * 2));
        if (i === 0) { this.boostIn = t.position.clone().add(V(0, 0, R * 2)); }
        const co = t.position.clone().add(V(-sx * R * 0.9, -R * 0.9, R * 1.1)); boostOut = i ? boostOut : co; if (i) (this.moreOut ??= []).push(co, t.position.clone().add(V(0, 0, R * 2)));
      }
      this.part('boost', g, I_ ? V(0.36, -0.05, 0) : V(0, -0.22, 0.1)); this.spots.turbo = this.turbos[0].position.clone();
    } else collectors.forEach(({ col }) => exits.push(col.clone().add(V(0, -0.04, -0.03))));

    // pipes run back under the car
    const end = back - 1.15, merged = !dual && exits.length > 1, joints = [];
    exits.slice(0, dual || merged ? 2 : 1).forEach((p, i) => {
      const x = merged ? 0 : exits.length === 1 && !dual ? p.x * 0.6 : Math.sign(p.x || 1) * 0.17, z1 = back - 0.35;
      ex.add(mesh(pipe([p, p.clone().add(V(0, -0.02, -0.06)), V((p.x + x) / 2, y, back - 0.18), V(x + (merged ? (i ? 0.02 : -0.02) : 0), y, z1)], pr), M.exhaust)); joints.push(V(x, y, z1));
    });
    for (const j of merged ? joints.slice(0, 1) : joints) {
      const parts = P.exhaust.pipes.slice(0), open = P.exhaust.id === 'open'; let z = j.z, stop = open ? j.z - 0.06 : end;
      if (!open) for (const [, k] of parts) if (k > 1.5) { const len = 0.2 + (k > 2.3 ? 0.06 : 0), r = pr * Math.min(k, 2.5), m = mesh(P.exhaust.id === 'chamber' ? box(r * 2.5, r * 1.4, len, 0.02) : cylZ(r, len, 32), k > 2.5 ? M.dark : M.exhaust, j.x, j.y, z - 0.16 - len / 2); ex.add(m, mesh(cylZ(r * 0.5, len + 0.05, 20), M.steel, j.x, j.y, m.position.z)); z -= len + 0.13; }
      stop = Math.min(stop, z - 0.12);
      ex.add(mesh(pipe([j, V(j.x, j.y, (j.z + stop) / 2), V(j.x, j.y, stop)], (t) => pr * (t > 0.93 ? 1.18 : 1), { segments: 50 }), M.exhaust)); this.tips.push(V(j.x, j.y, stop));
    }
    if (dual && P.crossover.mix && P.exhaust.id !== 'open') { const z = joints[0].z - 0.06; P.crossover.id === 'h' ? ex.add(mesh(cyl(pr * 0.8, 0.34, 18).rotateZ(Math.PI / 2), M.exhaust, 0, y, z)) : [1, -1].forEach((s) => ex.add(mesh(pipe([V(s * 0.17, y, z + 0.09), V(s * 0.04, y, z + 0.015), V(-s * 0.04, y, z - 0.015), V(-s * 0.17, y, z - 0.09)], pr * 0.95), M.exhaust))); }
    this.part('exhaust', ex, V(0, -0.1, -0.35));

    // ---- intercooler and piping
    const ic = P.intercooler, blown = P.induction.blow === 1 || P.induction.blow === 4;
    let feed = this.throttle.clone();
    if (blown) {
      const g = group(), W = { none: 0, small: 0.24, front: 0.5, race: 0.6, ice: 0.26 }[ic.id], H = { small: 0.17, front: 0.2, race: 0.27, ice: 0.14 }[ic.id], z = front + 0.36, cy = Math.max(this.floorY + 0.16, -0.02), target = this.throttle, d = 0.026;
      if (W) {
        const x0 = ic.id === 'small' ? -0.2 : 0, core = group(mesh(box(W, H, ic.id === 'ice' ? 0.12 : 0.075, 0.004), M.dark)); core.position.set(x0, cy, z);
        for (let i = 0; i < 12; i++) core.add(mesh(box(W * 0.99, H / 30, (ic.id === 'ice' ? 0.12 : 0.075) + 0.004, 0.001), M.fins, 0, (i - 5.5) * H / 12, 0));
        for (const s of [-1, 1]) core.add(mesh(box(0.06, H * 1.04, 0.085, 0.02), M.alu, s * (W / 2 + 0.028), 0, 0));
        g.add(core);
        const sB = Math.sign(boostOut.x) || 1, a = V(x0 + sB * (W / 2 + 0.03), cy - H * 0.2, z), t = V(x0 - sB * (W / 2 + 0.03), cy + H * 0.2, z);
        g.add(mesh(pipe([boostOut, V(boostOut.x + sB * 0.02, Math.min(boostOut.y, cy) - 0.03, (boostOut.z + z) / 2), V(a.x + sB * 0.07, a.y, z - 0.05), a], d), M.alu));
        g.add(mesh(pipe([t, V(t.x - sB * 0.07, t.y + 0.02, z - 0.06), V((t.x + target.x) / 2 - sB * 0.06, (t.y + target.y) / 2 + 0.04, (z + target.z) / 2 + 0.03), target.clone().add(V(0, 0, 0.07)), target], d * 1.1), M.alu));
        for (const q of [a, t, target]) { const h = mesh(cylZ(d * 1.35, 0.045, 24), M.hose, q.x, q.y, q.z); if (q !== target) h.rotation.y = Math.PI / 2; g.add(h); }
        this.part('intercooler', g, V(0, 0, 0.3));
      } else { g.add(mesh(pipe([boostOut, V(boostOut.x * 1.05, boostOut.y + 0.02, front + 0.12), V(target.x * 0.6, target.y + 0.03, front + 0.16), target], d), M.alu)); this.part('intercooler', g, V(0, 0, 0.2)); }
      if (P.bov.bov) { const v = group(mesh(cyl(0.02, 0.055, 20), P.bov.id === 'open' ? M.cover : M.dark), mesh(cyl(0.026, 0.008, 20), M.steel, 0, 0.03, 0)); v.position.copy(target).add(V(0.02, 0.05, 0.1)); this.part('boost', v, V(0, 0.2, 0.2)); this.spots.bov = v.position.clone(); }
      feed = this.boostIn;
    }
    // ---- air intake
    const air = group(), id = P.airbox.id, dirZ = blown || itb || R_ ? 1 : 1, s = Math.sign(feed.x) || -1, d = B * 0.33;
    if (R_) { const p = V(0, D.deck * 0.2, back - B * 1.6); air.add(mesh(cylZ(B * 0.7, B * 0.5, 36), M.filter, 0, 0, plenum.z - B * 0.75)); this.spots.intake = p; }
    else if (blower) {
      if (id === 'ramair' || id === 'open') { const w = B * 1.7, h = 0.13, sc = polygon([[0, 0], [D.len * 0.55, 0], [D.len * 0.62, h], [D.len * 0.3, h * 1.12], [0, h * 0.35]]); const m = mesh(extrudeZ(sc, w, 0.01).rotateY(-Math.PI / 2), M.cover, feed.x, feed.y - 0.02, -D.len * 0.28); air.add(m, mesh(box(w * 0.86, h * 0.72, 0.006, 0.002), M.rubber, feed.x, feed.y + h * 0.42, D.len * 0.31)); }
      else air.add(mesh(cyl(B * 0.95, 0.055, 40), M.filter, feed.x, feed.y + 0.02, 0), mesh(cyl(B * 1.02, 0.012, 40), M.polished, feed.x, feed.y + 0.054, 0));
      this.spots.intake = feed.clone();
    } else if (id === 'open') { if (!itb) air.add(mesh(pipe([feed, feed.clone().add(V(0, 0, 0.07))], (t) => d * (1 + 0.7 * t * t), { segments: 14 }), M.polished)); this.spots.intake = feed.clone(); }
    else {
      const len = { stock: 0.24, short: 0.16, cold: 0.42, ramair: 0.42 }[id], tip = V(feed.x + s * (id === 'cold' ? 0.22 : id === 'ramair' ? 0.02 : 0.16), id === 'cold' ? Math.min(feed.y - 0.22, 0) : feed.y + (id === 'ramair' ? 0.05 : 0.01), feed.z + len * dirZ);
      air.add(mesh(pipe([feed, feed.clone().add(V(s * 0.01, 0, 0.07)), tip.clone().lerp(feed, 0.35).add(V(s * 0.05, 0.01, 0.02)), tip], d), id === 'stock' ? M.plastic : M.alu));
      if (id === 'stock') air.add(mesh(box(0.2, 0.15, 0.2, 0.025), M.plastic, tip.x, tip.y, tip.z + 0.05));
      else if (id === 'ramair') { const m = mesh(new THREE.CylinderGeometry(0.13, d, 0.16, 4, 1, true).rotateY(Math.PI / 4).rotateX(Math.PI / 2).scale(1.25, 0.62, 1), M.scoop = std(this.info.build.paint, 0.2, 0.45, { side: THREE.DoubleSide }), tip.x, tip.y, tip.z + 0.075); air.add(m); }
      else air.add(mesh(cylZ(0.058, 0.13, 36, 0.072), M.filter, tip.x, tip.y, tip.z + 0.05), mesh(cylZ(0.05, 0.012, 30), M.polished, tip.x, tip.y, tip.z + 0.118));
      this.spots.intake = tip;
    }
    this.part('intakePipe', air, R_ ? V(0, 0, -0.3) : V(s * 0.1, 0.12, 0.25));
  }

  extras() {
    const { D, M } = this, P = this.info.parts;
    // starter motor beside the flywheel
    if (!D.radial) { const g = group(mesh(cylZ(0.035, 0.14, 28), M.dark, 0, 0, 0.09), mesh(cylZ(0.022, 0.1, 20), M.steel, 0.045, 0.02, 0.09), mesh(cylZ(0.014, 0.04), M.steel)); g.position.set(-(this.flyR + 0.012), -0.02, this.flyZ + 0.01); this.part('flywheel', g, V(-0.15, 0, -0.1)); }
    if (P.nitrous.hp) {
      const b = group(mesh(new THREE.CapsuleGeometry(0.075, 0.34, 8, 28), M.bottle), mesh(cyl(0.02, 0.06), M.steel, 0, 0.27, 0), mesh(cyl(0.03, 0.014, 6), M.dark, 0, 0.305, 0)); b.position.set(-0.5, this.floorY + 0.36, -D.len / 2 - 0.4);
      const line = mesh(pipe([b.position.clone().add(V(0, 0.29, 0)), b.position.clone().add(V(0.05, 0.42, 0.12)), this.spots.manifold.clone().add(V(-0.05, 0.12, -D.len * 0.3)), this.spots.manifold], 0.006), M.hose); this.part('nitrous', group(b, line), V(-0.25, 0, -0.1));
    }
  }

  // ---- motion --------------------------------------------------------------------------------
  // theta is the crank angle in degrees, 0..720. t is the latest telemetry, or null.
  pose(theta, t) {
    this.theta = theta; const { D } = this, P = this.params, r = D.r, L = D.L, tmp = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = V(0, 0, 0), sc = V(1, 1, 1);
    this.crank.rotation.z = -theta * RAD; this.camshafts.forEach((g) => { g.rotation.z = -theta / 2 * RAD; });
    if (this.blowerPulley) this.blowerPulley.rotation.z = -theta * 2 * RAD;
    const heat = t ? Math.min(1, t.load) : 0;
    const drop = this.explode, crankDrop = -0.16 * drop;
    for (const c of this.cylinders) {
      const pinA = (c.pin + theta) * RAD, px = Math.sin(pinA) * r, py = Math.cos(pinA) * r, broke = this.broken.has('rod' + c.i);
      const a = mod(theta - c.fire, 720), al = a * RAD, s = r * Math.sin(al), h = r * Math.cos(al) + Math.sqrt(L * L - s * s);
      const y = (broke ? D.r + L - 0.01 : h) + drop * 0.16;
      c.piston.position.set(c.up.x * y, c.up.y * y, c.z); c.piston.visible = !this.broken.has('gone' + c.i);
      if (broke) { c.rod.position.set(px * 0.3 + c.up.x * D.Rc * 0.9, py * 0.2 - D.Rc * 0.35, c.z); c.rod.rotation.set(0.5, 0.2, -c.axis * RAD + 1.25); }
      else aim(c.rod, V(px, py + crankDrop * 0.6, c.z), V(c.up.x * y, c.up.y * y, c.z));
      const lit = !broke && a < 75 && t && t.cyl[c.i].firing && !t.seized ? (1 - a / 75) ** 1.4 : 0, gap = Math.max(0.004, D.deck - h - D.B * 0.4);
      c.flame.visible = lit > 0.01 && drop < 0.05; if (c.flame.visible) { const fy = h + D.B * 0.4 + gap / 2; c.flame.position.set(c.up.x * fy, c.up.y * fy, c.z); c.flame.scale.set(1, gap, 1); c.flame.material.opacity = lit * (0.35 + 0.65 * heat); c.flame.material.color.setRGB(1, 0.42 + 0.35 * heat, 0.12 + 0.35 * heat); }
    }
    const high = t?.camHigh && P.camRpm > 0, [evo, evc, ivo, ivc] = high ? [P.evo2, P.evc2, P.ivo2, P.ivc2] : [P.evo, P.evc, P.ivo, P.ivc];
    let i = 0, e = 0; const up = V(0, 1, 0);
    this.valves.forEach((v, k) => {
      const c = v.c, a = mod(theta - c.fire, 720), [o, z] = v.inlet ? [ivo, ivc] : [evo, evc], u = (a - o) / (z - o), stuck = this.broken.has('valve' + c.i) && !v.inlet;
      const open = stuck ? 0.5 : u > 0 && u < 1 ? Math.sin(Math.PI * u) ** 2 * 1.0 : 0, l = open * D.B * 0.115 * P.breath ** 0.3, ex = drop * 0.2;
      const base = this.at(c, v.x, D.deck + 0.004 - l + ex, v.z - c.z); q.setFromAxisAngle(V(0, 0, 1), -c.axis * RAD);
      tmp.compose(base, q, sc.set(1, 1, 1)); v.inlet ? this.vIn.setMatrixAt(i++, tmp) : this.vEx.setMatrixAt(e++, tmp);
      const y0 = D.deck + this.sprY + ex, H = this.sprH - l; tmp.compose(this.at(c, v.x, y0, v.z - c.z), q, sc.set(1, H, 1)); this.springs.setMatrixAt(k, tmp);
      tmp.compose(this.at(c, v.x, y0 + H, v.z - c.z), q, sc.set(1, 1, 1)); this.retain.setMatrixAt(k, tmp);
      if (this.rockers) {
        const zz = v.z - c.z + (v.inlet ? 1 : -1) * D.B * 0.2, inn = c.inlet, tilt = l / (D.B * 0.4) * (v.inlet ? inn : -inn);
        tmp.compose(this.at(c, v.x * 0.55, D.deck + this.stem + D.B * 0.05 + ex, v.z - c.z), q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), -tilt * 0.6)), sc); this.rockers.setMatrixAt(k, tmp);
        const topP = this.at(c, inn * D.B * 0.52, D.deck + this.stem * 0.95 + l * 0.6 + ex, zz), low = this.at(c, inn * D.B * 0.62, D.S * 0.6 + l * 0.6, zz), len = topP.distanceTo(low);
        tmp.compose(pos.addVectors(topP, low).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(up, topP.sub(low).normalize()), sc.set(1, len, 1)); this.pushrods.setMatrixAt(k, tmp); sc.set(1, 1, 1);
      }
    });
    for (const m of [this.vIn, this.vEx, this.springs, this.retain, this.rockers, this.pushrods]) if (m) m.instanceMatrix.needsUpdate = true;
  }

  update(dt, t) {
    this.explode += (this.explodeTo - this.explode) * Math.min(1, dt * 6);
    for (const { obj, from, by } of this.lift) obj.position.copy(from).addScaledVector(by, this.explode);
    if (t) {
      for (const w of this.wheels ?? []) w.rotateY(Math.min(45, t.turboRpm / 2500 + (this.params.blow === 4 ? t.rpm / 160 : 0)) * dt * (t.turboGone ? 0 : 1));
      // Steel starts to glow a dull red near 500 C and turns orange by 900.
      const g = Math.max(0, (t.headerC - 480) / 420), col = (m, k) => { m.emissiveIntensity = Math.min(1.9, k ** 1.6 * 1.15); m.emissive.setHSL(0.006 + 0.034 * Math.min(1.1, k), 1, 0.5); };
      col(this.M.hot, g); if (this.M.turbine) col(this.M.turbine, g * 1.08); col(this.M.exv, Math.max(0, (t.egtC - 620) / 500));
    }
    if (this.view === 'cut') { this.root.updateWorldMatrix(true, false); this.plane.copy(this.localPlane).applyMatrix4(this.root.matrixWorld); }
  }

  setView(view) {
    this.view = view; const I = this.info.build.layout === 'I';
    // Inline engines are cut along the crank. The others lose their front half-cylinder.
    this.localPlane.set(I ? V(-1, 0, 0) : V(0, 0, -1), I ? 0.0005 : (this.cylinders.find((c) => c.row === 0 && !c.side)?.z ?? 0) + 0.0005);
    const cutAlso = [this.M.gasket, this.M.dark, this.M.hot, this.M.alu, this.M.polished, this.M.steel];
    for (const m of this.shells) {
      const x = view === 'xray'; m.transparent = x; m.opacity = x ? 0.13 : 1; m.depthWrite = !x; m.clippingPlanes = view === 'cut' ? [this.plane] : null; if (m.userData.cut) m.userData.cut.value = view === 'cut' ? 1 : 0; m.needsUpdate = true;
    }
    void cutAlso;
  }

  highlight(name) {
    if (this.lit) for (const [m, old] of this.lit) m.material = old;
    this.lit = [];
    for (const o of this.parts.get(name) ?? []) o.traverse((m) => { if (m.isMesh && !m.material.isMeshBasicMaterial && !m.material.emissiveIntensity && m.material.emissive) { this.lit.push([m, m.material]); const c = m.material.clone(); c.onBeforeCompile = m.material.onBeforeCompile; c.userData = { ...m.material.userData }; c.emissive.set(0x1c7a5c); c.emissiveIntensity = 0.55; m.material = c; } });
  }
  boxOf(name) { const b = new THREE.Box3(); for (const o of this.parts.get(name) ?? []) b.expandByObject(o); return b.isEmpty() ? this.bounds : b; }

  // Leaves the evidence of a failure on the engine.
  damage({ id, cyl }) {
    const c = this.cylinders[cyl], { D } = this;
    if (id === 'rodSnap' || id === 'rodBuckle' || id === 'block' || id === 'crank') {
      const row = c ?? this.cylinders[0], side = (this.cylinders.length > 1 && row.side ? 1 : -1) * (this.info.build.layout === 'I' ? -1 : 1);
      if (c) this.broken.add('rod' + c.i);
      const s = new THREE.Shape(), n = 11; for (let i = 0; i < n; i++) { const a = i / n * TAU, r = D.B * (0.3 + 0.2 * Math.abs(Math.sin(i * 2.3))); i ? s.lineTo(Math.cos(a) * r, Math.sin(a) * r) : s.moveTo(r, 0); }
      const hole = mesh(new THREE.ShapeGeometry(s), new THREE.MeshBasicMaterial({ color: 0x050505, side: THREE.DoubleSide })), x = side * (D.Rc + D.B * 0.12 + 0.0135); hole.rotation.y = side * Math.PI / 2; hole.position.set(x, D.B * 0.02, row.z); this.root.add(hole);
      for (let i = 0; i < 9; i++) { const a = i / 9 * TAU, m = mesh(new THREE.ConeGeometry(D.B * 0.1, D.B * 0.3, 3), this.M.block, x + side * 0.014, D.B * 0.02 + Math.sin(a) * D.B * 0.46, row.z + Math.cos(a) * D.B * 0.46); m.rotation.set(a, 0, -side * 1.1); this.root.add(m); }
      this.spots.damage = V(x, D.B * 0.02, row.z);
    } else if (id === 'valveBent' || id === 'valveBurnt') this.broken.add('valve' + cyl);
    if (c && !this.spots.damage) this.spots.damage = this.at(c, -c.inlet * D.B * 0.7, D.deck);
    return this.spots[{ turbo: 'turbo', manifold: 'manifold', exManifold: 'headers', overheat: 'manifold', clutch: 'fly', gearbox: 'fly' }[id]] ?? this.spots.damage ?? V(0, 0, id === 'clutch' ? this.flyZ : 0);
  }
  dispose() { free(this.root); this.root.removeFromParent(); }
}
