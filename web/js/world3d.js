// The workshop, the road, the car around the engine, and smoke and fire.
import * as THREE from 'three';
import { V, mesh, group, box, cyl, cylZ, extrudeZ } from './shapes.js';

function canvasTexture(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
}
// Same speckle every time, so the floor does not change between visits.
function noise(seed) { let s = seed; return () => ((s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9 | 0) >>> 0) / 4294967296; }
const std = (color, metalness, roughness, more) => new THREE.MeshStandardMaterial({ color, metalness, roughness, ...more });

export class Garage {
  constructor() {
    const g = this.root = group(), r = noise(7);
    const floor = canvasTexture(1024, 1024, (x, w, h) => {
      x.fillStyle = '#a5aba6'; x.fillRect(0, 0, w, h);
      for (let i = 0; i < 9000; i++) { x.fillStyle = `rgba(${r() > 0.5 ? '255,255,250' : '40,50,46'},${r() * 0.07})`; const s = 1 + r() * 5; x.fillRect(r() * w, r() * h, s, s); }
      for (let i = 0; i < 24; i++) { x.fillStyle = `rgba(50,56,52,${0.03 + r() * 0.05})`; x.beginPath(); x.ellipse(r() * w, r() * h, 20 + r() * 90, 12 + r() * 50, r() * 3, 0, 7); x.fill(); }
      x.strokeStyle = 'rgba(40,48,44,.4)'; x.lineWidth = 3; x.strokeRect(0, 0, w, h);
    }, [5, 5]);
    const fl = mesh(new THREE.PlaneGeometry(22, 22).rotateX(-Math.PI / 2), std(0xffffff, 0.05, 0.55, { map: floor })); fl.castShadow = false; g.add(fl); this.floor = fl;
    const green = std(0x6f9c8a, 0, 0.7), white = std(0xe9eeea, 0, 0.9), trim = std(0x2f5a4b, 0, 0.6), steel = std(0x9aa3a0, 0.8, 0.4), dark = std(0x23302b, 0.3, 0.6);
    const wall = (x, z, ry) => { const w = group(mesh(new THREE.PlaneGeometry(22, 1.5), green, 0, 0.75, 0), mesh(new THREE.PlaneGeometry(22, 4.5), white, 0, 3.75, 0), mesh(box(22, 0.07, 0.05, 0.01), trim, 0, 1.5, 0.02)); w.position.set(x, 0, z); w.rotation.y = ry; g.add(w); return w; };
    wall(0, -5.4, 0); wall(-6.5, 0, Math.PI / 2); wall(6.5, 0, -Math.PI / 2); wall(0, 9, Math.PI);
    // window wall, workbench, tool chest, shelves
    const day = this.day = new THREE.MeshBasicMaterial({ color: 0xf4fbff });
    for (let i = -1; i <= 1; i++) { const x = i * 3.1; g.add(new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.5), day)); g.children.at(-1).position.set(x, 3.1, -5.37); for (let k = -1; k <= 1; k++) g.add(mesh(box(0.05, 1.56, 0.06, 0.01), trim, x + k * 1.3, 3.1, -5.34)), k || g.add(mesh(box(2.66, 0.05, 0.06, 0.01), trim, x, 3.1, -5.34)); }
    const bench = group(mesh(box(4.4, 0.08, 0.75, 0.01), std(0x9b7a52, 0, 0.7), 0, 0.92, 0)); for (const x of [-2, 0, 2]) bench.add(mesh(box(0.08, 0.9, 0.65, 0.01), trim, x, 0.45, 0));
    bench.add(mesh(box(4.2, 0.03, 0.6, 0.01), trim, 0, 0.3, 0), mesh(box(0.24, 0.2, 0.3, 0.03), dark, 1.6, 1.06, 0), mesh(cyl(0.09, 0.26, 24), std(0xb3261e, 0.1, 0.5), -1.7, 1.09, 0.05), mesh(cyl(0.07, 0.2, 24), steel, -1.45, 1.06, -0.1), mesh(box(0.5, 0.12, 0.3, 0.02), std(0xb3261e, 0.2, 0.45), 0.6, 1.02, 0)); bench.position.set(-1.9, 0, -4.95); g.add(bench);
    const chest = group(mesh(box(1.1, 1.15, 0.6, 0.02), std(0xb3261e, 0.25, 0.42), 0, 0.68, 0)); for (let i = 0; i < 6; i++) chest.add(mesh(box(1.0, 0.15, 0.02, 0.006), std(0xc22f25, 0.25, 0.4), 0, 0.24 + i * 0.175, 0.3), mesh(box(0.9, 0.018, 0.03, 0.006), steel, 0, 0.29 + i * 0.175, 0.32)); chest.position.set(2.1, 0, -4.95); g.add(chest);
    for (let i = 0; i < 3; i++) g.add(mesh(new THREE.TorusGeometry(0.27, 0.095, 14, 36).rotateX(Math.PI / 2), std(0x17191a, 0, 0.9), 3.6, 0.1 + i * 0.19, -4.8));
    // spanners on a board
    const board = group(mesh(box(2.4, 0.85, 0.03, 0.01), std(0xd9ded9, 0, 0.8))); for (let i = 0; i < 11; i++) board.add(mesh(box(0.022, 0.2 + i * 0.028, 0.012, 0.004), steel, -1.05 + i * 0.2, 0.05 - i * 0.012, 0.03), mesh(cylZ(0.026 + i * 0.001, 0.014, 6), steel, -1.05 + i * 0.2, 0.16 + i * 0.002, 0.03)); board.position.set(-1.9, 1.85, -5.32); g.add(board);
    this.tubes = new THREE.MeshBasicMaterial({ color: 0xffffff }); for (const x of [-2.4, 2.4]) for (const z of [-2.5, 1.5]) { const t = new THREE.Mesh(box(0.16, 0.05, 2.2, 0.01), this.tubes); t.position.set(x, 4.7, z); g.add(t); }
    this.stand = group(); g.add(this.stand); this.mats = { trim, steel, dark };
  }
  // A stand and a dyno that fit the engine on them. y is where the crank sits.
  fit(e) {
    this.stand.clear(); const { trim, steel, dark } = this.mats, { D } = e, y = this.y = Math.max(0.62, -e.floorY + 0.28), w = (D.Rc + D.B * 0.2) + 0.03, back = e.flyZ, s = this.stand;
    if (D.radial) { s.add(mesh(box(0.16, y, 0.16, 0.01), trim, 0, y / 2, back - 0.42), mesh(box(0.7, 0.06, 0.9, 0.01), trim, 0, 0.03, back - 0.3), mesh(box(0.3, 0.3, 0.05, 0.01), trim, 0, y, back - 0.34)); }
    else for (const x of [-1, 1]) {
      s.add(mesh(box(0.06, 0.06, D.len + 0.7, 0.008), trim, x * w * 1.25, 0.06, -0.1));
      for (const z of [D.len * 0.36, -D.len * 0.36]) { s.add(mesh(box(0.05, y - 0.06, 0.05, 0.006), trim, x * w * 1.25, y / 2 - 0.02, z), mesh(box(w * 0.28, 0.035, 0.05, 0.006), steel, x * w * 1.12, y - 0.05, z), mesh(cyl(0.024, 0.045, 18), dark, x * w * 1.2, y - 0.02, z)); }
    }
    for (const z of [D.len * 0.36, -D.len * 0.36]) if (!D.radial) s.add(mesh(box(w * 2.5, 0.05, 0.05, 0.006), trim, 0, 0.06, z));
    const dy = group(mesh(cylZ(0.24, 0.32, 48), std(0x2f5a4b, 0.3, 0.45)), mesh(cylZ(0.255, 0.05, 48), steel, 0, 0, 0.1), mesh(cylZ(0.255, 0.05, 48), steel, 0, 0, -0.1), mesh(cylZ(0.035, 0.34), steel, 0, 0, 0.3), mesh(cylZ(0.065, 0.05, 6), dark, 0, 0, 0.42), mesh(box(0.36, 1, 0.24, 0.01), trim, 0, -0.62, 0)); dy.children[5].scale.y = Math.max(0.1, y - 0.12); dy.children[5].position.y = -(y - 0.1) / 2 - 0.1;
    dy.position.set(0, y, back - 0.62); if (D.radial) dy.position.z -= 0.5; s.add(dy);
  }
}

// Length, height and where the engine sits, then the roof line from tail to nose (0..1 along, metres up).
// glass: the bottom of the windows, from behind the cabin to the base of the windscreen.
const BODIES = {
  hatch: { glass: [[0.02, 0.97], [0.73, 0.96]], len: 4.1, w: 1.76, wb: 2.6, engine: 1.28, y: 0.5, line: [[0, 0.45], [0.01, 0.95], [0.06, 1.36], [0.42, 1.45], [0.6, 1.3], [0.73, 0.96], [0.97, 0.78], [1, 0.45]] },
  coupe: { glass: [[0.16, 1.0], [0.64, 0.98]], len: 4.5, w: 1.84, wb: 2.7, engine: 1.2, y: 0.46, line: [[0, 0.5], [0.01, 0.92], [0.16, 1.0], [0.34, 1.28], [0.48, 1.3], [0.64, 0.98], [0.97, 0.74], [1, 0.42]] },
  muscle: { glass: [[0.17, 1.06], [0.6, 1.08]], len: 4.85, w: 1.94, wb: 2.85, engine: 1.28, y: 0.5, line: [[0, 0.55], [0, 1.02], [0.17, 1.06], [0.33, 1.37], [0.47, 1.38], [0.6, 1.08], [0.98, 0.95], [1, 0.45]] },
  rally: { glass: [[0.15, 1.1], [0.66, 1.03]], len: 4.45, w: 1.82, wb: 2.6, engine: 1.25, y: 0.48, line: [[0, 0.5], [0.01, 1.06], [0.15, 1.1], [0.28, 1.42], [0.52, 1.43], [0.66, 1.03], [0.97, 0.82], [1, 0.42]] },
  super: { glass: [[0.3, 0.98], [0.74, 0.8]], len: 4.55, w: 2.0, wb: 2.68, engine: -0.62, y: 0.42, line: [[0, 0.5], [0.01, 0.95], [0.2, 1.0], [0.44, 1.17], [0.56, 1.13], [0.74, 0.8], [0.97, 0.56], [1, 0.32]] },
  track: { glass: [[0.4, 0.8], [0.46, 0.8]], len: 3.8, w: 1.74, wb: 2.4, engine: -0.55, y: 0.4, line: [[0, 0.42], [0.02, 0.78], [0.3, 0.9], [0.42, 0.72], [0.56, 0.7], [0.74, 0.66], [0.96, 0.46], [1, 0.28]] },
  streamliner: { glass: [[0.4, 0.86], [0.62, 0.8]], len: 7.4, w: 1.2, wb: 4.6, engine: -0.95, y: 0.44, line: [[0, 0.6], [0.05, 0.78], [0.3, 0.94], [0.42, 1.0], [0.5, 0.98], [0.62, 0.8], [0.85, 0.6], [1, 0.36]] },
};

export class Car {
  constructor(body, tyreR, paint) {
    const b = this.b = BODIES[body] ?? BODIES.coupe, g = this.root = group(), low = 0.2;
    const s = new THREE.Shape(), z = (u) => (u - 0.5) * b.len, ax = [-b.wb / 2, b.wb / 2], ar = tyreR + 0.05;
    s.moveTo(z(0), low); for (const [u, y] of b.line) s.lineTo(z(u), y); s.lineTo(z(1), low);
    for (const a of [ax[1], ax[0]]) { s.lineTo(a + ar, low); s.absarc(a, tyreR, ar, -Math.asin((tyreR - low) / ar), Math.PI + Math.asin((tyreR - low) / ar), false); s.lineTo(a - ar, low); }
    s.closePath();
    const shell = extrudeZ(s, b.w, 0.07).rotateY(-Math.PI / 2), p = shell.attributes.position;
    for (let i = 0; i < p.count; i++) { const k = Math.max(0, p.getY(i) - 0.85) * 0.42; p.setX(i, p.getX(i) * (1 - k)); } shell.computeVertexNormals();
    // The sides are cut into long thin triangles. Shade them as the smooth panels they stand for.
    const nrm = shell.attributes.normal, lean = 0.42 * b.w / 2; for (let i = 0; i < p.count; i++) if (Math.abs(nrm.getX(i)) > 0.75) { const s = Math.sign(nrm.getX(i)), q = new THREE.Vector3(s, lean * Math.min(1, Math.max(0, (p.getY(i) - 0.8) / 0.12)), 0).normalize(); nrm.setXYZ(i, q.x, q.y, q.z); }
    // Solid paint and dark glass, so front and back are plain to see, but clear around the engine.
    this.skin = new THREE.MeshPhysicalMaterial({ color: paint, metalness: 0.35, roughness: 0.32, clearcoat: 0.8, clearcoatRoughness: 0.15, transparent: true });
    const [[u0, y0], [u1, y1]] = b.glass; this.skin.onBeforeCompile = (q) => {
      Object.assign(q.uniforms, { uEngine: { value: b.engine < 0 ? b.engine - 0.42 : b.engine }, uGlass: { value: new THREE.Vector4(z(u0), y0, z(u1), y1) } });
      q.vertexShader = q.vertexShader.replace('void main() {', 'varying vec3 vAt; varying vec3 vFace;\nvoid main() { vAt = position; vFace = normal;');
      q.fragmentShader = q.fragmentShader.replace('void main() {', 'uniform float uEngine; uniform vec4 uGlass; varying vec3 vAt; varying vec3 vFace;\nvoid main() {')
        .replace('#include <color_fragment>', `#include <color_fragment>
          float along = clamp((vAt.z - uGlass.x) / (uGlass.z - uGlass.x), 0., 1.), belt = mix(uGlass.y, uGlass.w, along);
          float glass = step(uGlass.x, vAt.z) * step(vAt.z, uGlass.z) * smoothstep(belt + .025, belt + .035, vAt.y) * (1. - smoothstep(.9, .95, vFace.y));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.018, .024, .028), glass);
          diffuseColor.a = mix(.13, 1., smoothstep(.55, .8, abs(vAt.z - uEngine)));`);
    };
    const m = new THREE.Mesh(shell, this.skin); m.renderOrder = 5; g.add(m);
    const edge = new THREE.LineSegments(new THREE.EdgesGeometry(shell, 28), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.16 })); edge.renderOrder = 6; g.add(edge);
    const rubber = std(0x141516, 0, 0.88), rim = this.rim = std(0xc3c8ca, 0.9, 0.3, { transparent: true }), smear = this.smear = std(0x9aa0a3, 0.7, 0.5, { transparent: true, opacity: 0, depthWrite: false }), disc = std(0x7d8284, 0.9, 0.4); this.wheels = [];
    for (const a of ax) for (const x of [-1, 1]) {
      const tw = body === 'streamliner' ? 0.14 : 0.23, w = group(mesh(new THREE.LatheGeometry([[tyreR * 0.66, -tw / 2], [tyreR * 0.93, -tw / 2], [tyreR, -tw / 2 + 0.03], [tyreR, tw / 2 - 0.03], [tyreR * 0.93, tw / 2], [tyreR * 0.66, tw / 2]].map(([q, y]) => new THREE.Vector2(q, y)), 44).rotateZ(Math.PI / 2), rubber), mesh(cyl(tyreR * 0.68, tw * 0.8, 36).rotateZ(Math.PI / 2), std(0x35393b, 0.7, 0.5)), mesh(cyl(tyreR * 0.42, tw * 0.5, 30).rotateZ(Math.PI / 2), disc));
      for (let i = 0; i < 7; i++) { const sp = mesh(box(0.02, tyreR * 0.62, 0.045, 0.006), rim, x * tw * 0.42, 0, 0); sp.geometry.translate(0, tyreR * 0.33, 0); sp.rotation.x = i / 7 * Math.PI * 2; w.add(sp); }
      const disk = new THREE.Mesh(new THREE.CircleGeometry(tyreR * 0.64, 36).rotateY(x * Math.PI / 2), smear); disk.position.x = x * tw * 0.47; w.add(disk);
      w.position.set(x * (b.w / 2 - 0.1), tyreR, a); w.userData.front = a > 0; g.add(w); this.wheels.push(w);
    }
    const lamp = new THREE.MeshBasicMaterial({ color: 0xfff4d8 }), tail = this.tail = new THREE.MeshBasicMaterial({ color: 0x7a0f0a });
    for (const x of [-1, 1]) { const h = new THREE.Mesh(box(0.28, 0.07, 0.03, 0.02), lamp), t = new THREE.Mesh(box(0.34, 0.06, 0.03, 0.02), tail); h.position.set(x * (b.w / 2 - 0.3), b.line.at(-2)[1] - 0.12, b.len / 2 - 0.02); t.position.set(x * (b.w / 2 - 0.3), b.line[1][1] - 0.14, -b.len / 2 - 0.004); g.add(h, t); }
    this.pitch = 0;
  }
  update(dt, t, drive) {
    this.pitch += ((-t.g * 0.022) - this.pitch) * Math.min(1, dt * 7); this.root.rotation.x = this.pitch;
    // Seven spokes repeat every 0.9 rad. Turning more than half of that per frame would look like rolling backwards,
    // so hold them below it and fade them into a spinning blur instead.
    const driven = (front) => drive > 1.5 || (drive > 0.5) !== front;
    for (const w of this.wheels) w.rotation.x += Math.min((driven(w.userData.front) ? t.wheelKmh : t.kmh) / 3.6 / w.position.y * dt, 0.3);
    const k = Math.min(1, Math.max(0, (Math.max(t.kmh, t.wheelKmh) - 18) / 45)); this.rim.opacity = 1 - 0.85 * k; this.smear.opacity = 0.8 * k;
    this.tail.color.setHex(t.brake > 0.05 ? 0xff2a1a : 0x7a0f0a);
  }
}

export class Road {
  constructor() {
    const g = this.root = group(), r = noise(21);
    this.map = canvasTexture(512, 1024, (x, w, h) => {
      x.fillStyle = '#42474a'; x.fillRect(0, 0, w, h);
      for (let i = 0; i < 14000; i++) { x.fillStyle = `rgba(${r() > 0.5 ? '190,195,195' : '15,17,18'},${r() * 0.16})`; x.fillRect(r() * w, r() * h, 1.6, 1.6); }
      for (const u of [0.27, 0.42, 0.6, 0.75]) { const q = x.createLinearGradient((u - 0.05) * w, 0, (u + 0.05) * w, 0); q.addColorStop(0, 'rgba(15,16,17,0)'); q.addColorStop(0.5, 'rgba(15,16,17,.3)'); q.addColorStop(1, 'rgba(15,16,17,0)'); x.fillStyle = q; x.fillRect(0, 0, w, h); }
      x.fillStyle = '#e8ebe6'; x.fillRect(w * 0.035, 0, 9, h); x.fillRect(w * 0.965 - 9, 0, 9, h); x.fillRect(w * 0.5 - 5, 0, 10, h * 0.34);
    }, [1, 60]);
    const road = mesh(new THREE.PlaneGeometry(10.5, 720).rotateX(-Math.PI / 2), std(0xffffff, 0, 0.82, { map: this.map }), 1.9, 0.002, 180); road.castShadow = false; g.add(road);
    this.ground = canvasTexture(256, 256, (x, w, h) => { x.fillStyle = '#5f6b52'; x.fillRect(0, 0, w, h); for (let i = 0; i < 5000; i++) { x.fillStyle = `rgba(${r() > 0.6 ? '150,150,100' : '30,45,30'},${r() * 0.25})`; x.fillRect(r() * w, r() * h, 3, 5); } }, [80, 80]);
    const land = mesh(new THREE.PlaneGeometry(960, 960).rotateX(-Math.PI / 2), std(0xffffff, 0, 1, { map: this.ground }), 0, -0.03, 260); land.castShadow = false; g.add(land);
    // things that stream past, each repeating at its own spacing
    this.rows = []; const row = (geo, mat, gap, count, xs, y, deep) => { const m = new THREE.InstancedMesh(geo, mat, count * xs.length); m.frustumCulled = false; m.castShadow = gap > 10; g.add(m); this.rows.push({ m, gap, count, xs, y, deep }); };
    const galv = std(0xaeb4b5, 0.8, 0.45);
    row(box(0.06, 0.72, 0.1, 0.01), galv, 4, 90, [-3.9, 7.7], 0.36, 0.1); row(box(0.05, 0.3, 4.02, 0.02), galv, 4, 90, [-3.83, 7.63], 0.62);
    row(cyl(0.07, 7.4, 10, 0.05), galv, 32, 14, [-4.8], 3.7); row(box(2.2, 0.07, 0.12, 0.02), galv, 32, 14, [-3.8], 7.35); row(box(0.5, 0.06, 0.22, 0.02), new THREE.MeshBasicMaterial({ color: 0xffe2b0 }), 32, 14, [-2.7], 7.28);
    const tree = new THREE.IcosahedronGeometry(1, 1); { const p = tree.attributes.position; for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * 1.7, p.getY(i) * 2.7, p.getZ(i) * 1.7); tree.computeVertexNormals(); }
    row(tree, std(0x3d5a3c, 0, 1, { flatShading: true }), 13, 32, [-12, 17], 2.3); row(tree, std(0x4a6843, 0, 1, { flatShading: true }), 17, 26, [-19, 25], 2.6);
    // a board every 100 m
    this.boards = []; for (let i = 0; i < 5; i++) { const c = document.createElement('canvas'); c.width = 256; c.height = 128; const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; const b = group(new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.85), new THREE.MeshBasicMaterial({ map: tex })), mesh(box(0.06, 1.7, 0.06, 0.01), galv, 0, -0.9, -0.05)); b.children[0].rotation.y = Math.PI; b.position.set(-4.9, 1.7, 0); g.add(b); this.boards.push({ b, c, tex, n: -1 }); }
    const hill = (d, h, color, seed) => { const q = noise(seed), s = new THREE.Shape(); s.moveTo(-520, -20); for (let x = -520; x <= 520; x += 26) s.lineTo(x, h * (0.35 + 0.65 * (Math.sin(x * 0.011 + seed) * 0.5 + 0.5)) + q() * h * 0.22); s.lineTo(520, -20); const m = new THREE.Mesh(new THREE.ShapeGeometry(s), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, fog: false })); m.position.set(0, 0, d); g.add(m); };
    hill(560, 62, 0x7d93a6, 3); hill(500, 34, 0x5b7484, 9); this.d = new THREE.Object3D();
  }
  // travel: metres covered this frame. Posts smear into a band before they can strobe.
  update(distance, travel = 0) {
    // The planes lie with their texture's up pointing backwards, so a falling offset brings the road towards the car.
    this.map.offset.y = this.ground.offset.y = -((distance / 12) % 1);
    for (const { m, gap, count, xs, y, deep } of this.rows) { let k = 0; this.d.scale.z = deep ? Math.min(gap, deep + travel * 0.7) / deep : 1; const off = distance % gap; for (let i = 0; i < count; i++) for (const x of xs) { this.d.position.set(x, y, i * gap - off - 40); this.d.updateMatrix(); m.setMatrixAt(k++, this.d.matrix); } m.instanceMatrix.needsUpdate = true; }
    const first = Math.max(0, Math.ceil((distance - 20) / 100));
    this.boards.forEach((o, i) => { const n = first + i; o.b.position.z = n * 100 - distance; if (o.n !== n) { o.n = n; const x = o.c.getContext('2d'); x.fillStyle = '#1f5a48'; x.fillRect(0, 0, 256, 128); x.strokeStyle = '#eef3ef'; x.lineWidth = 6; x.strokeRect(7, 7, 242, 114); x.fillStyle = '#eef3ef'; x.font = '700 62px "Barlow Semi Condensed", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(n ? `${n * 100} m` : 'Start', 128, 68); o.tex.needsUpdate = true; } });
  }
}

// One pool of soft sprites for smoke, steam, flames and sparks.
const KIND = { smoke: [0.12, 0.12, 0.13, 0.5, 1.6, 0.05, 0.5, 0.35], blue: [0.42, 0.48, 0.6, 0.4, 1.8, 0.05, 0.55, 0.4], steam: [0.95, 0.97, 1, 0.42, 1.3, 0.04, 0.5, 0.7], flame: [1, 0.45, 0.1, 0.95, 0.13, 0.05, 0.16, 0.2], spark: [1, 0.75, 0.3, 1, 0.6, 0.012, 0.004, -5], oil: [0.05, 0.035, 0.02, 0.95, 0.9, 0.02, 0.012, -7], chunk: [0.35, 0.36, 0.37, 1, 1.1, 0.035, 0.03, -9], tyre: [0.8, 0.82, 0.84, 0.3, 1.5, 0.14, 0.9, 0.25] };
export class Fx {
  constructor(n = 700) {
    this.n = n; this.at = 0; this.p = Array.from({ length: n }, () => ({ life: 0 })); this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * 4); this.size = new Float32Array(n);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('rgba', new THREE.BufferAttribute(this.col, 4)); g.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    this.root = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, uniforms: { h: { value: 800 } },
      vertexShader: 'attribute vec4 rgba; attribute float size; uniform float h; varying vec4 c; void main(){ c=rgba; vec4 p=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*p; gl_PointSize=min(700., size*h*projectionMatrix[1][1]/max(.05,-p.z)); }',
      fragmentShader: 'varying vec4 c; void main(){ float d=length(gl_PointCoord-.5)*2.; float a=(1.-smoothstep(.1,1.,d))*abs(c.a); gl_FragColor=vec4(c.rgb*a, c.a<0.?0.:a); }' })); this.root.frustumCulled = false; this.root.renderOrder = 10;
  }
  emit(kind, at, count = 1, vel = V(0, 0, 0), spread = 0.4) {
    const k = KIND[kind];
    for (let i = 0; i < count; i++) { const q = this.p[this.at = (this.at + 1) % this.n]; Object.assign(q, { k, life: 1, x: at.x, y: at.y, z: at.z, vx: vel.x + (Math.random() - 0.5) * spread, vy: vel.y + (Math.random() - 0.5) * spread, vz: vel.z + (Math.random() - 0.5) * spread, s: 0.7 + Math.random() * 0.6 }); }
  }
  update(dt, wind = 0) {
    this.p.forEach((q, i) => {
      if (q.life > 0) {
        const k = q.k, soft = k[7] > 0; q.life -= dt / (k[4] * q.s); q.vy += k[7] * dt; if (soft) { const d = Math.exp(-dt * 1.6); q.vx *= d; q.vy *= d; q.vz = q.vz * d - wind * dt * 1.6; }
        q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; if (q.y < 0.01) { q.y = 0.01; q.vy *= -0.3; q.vx *= 0.6; q.vz *= 0.6; }
        const u = 1 - Math.max(0, q.life), glow = k === KIND.flame || k === KIND.spark; this.pos.set([q.x, q.y, q.z], i * 3); this.col.set([k[0], k[1] * (glow ? 1 - u * 0.6 : 1), k[2], k[3] * (soft ? Math.min(1, u * 8) * (1 - u) : 1 - u * u) * (glow ? -1 : 1)], i * 4); this.size[i] = (k[5] + (k[6] - k[5]) * u) * q.s;
      } else this.size[i] = 0;
    });
    for (const a of ['position', 'rgba', 'size']) this.root.geometry.attributes[a].needsUpdate = true;
  }
}
