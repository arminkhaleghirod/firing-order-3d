// Small geometry helpers. Everything is in metres.
import * as THREE from 'three';

export const V = (x, y, z) => new THREE.Vector3(x, y, z);

export function mesh(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z); m.castShadow = m.receiveShadow = true;
  return m;
}
export function group(...children) { const g = new THREE.Group(); if (children.length) g.add(...children); return g; }

// A box with rounded edges.
export function box(w, h, d, r = 0.006) {
  r = Math.min(r, w / 2.01, h / 2.01, d / 2.01);
  const s = new THREE.Shape(), x = w / 2 - r, y = h / 2 - r;
  s.moveTo(-x, -y - r); s.lineTo(x, -y - r); s.absarc(x, -y, r, -Math.PI / 2, 0); s.lineTo(x + r, y); s.absarc(x, y, r, 0, Math.PI / 2);
  s.lineTo(-x, y + r); s.absarc(-x, y, r, Math.PI / 2, Math.PI); s.lineTo(-x - r, -y); s.absarc(-x, -y, r, Math.PI, Math.PI * 1.5);
  const b = Math.min(r * 0.6, d / 4);
  const g = new THREE.ExtrudeGeometry(s, { depth: d - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 2, curveSegments: 4 });
  g.translate(0, 0, -d / 2 + b);
  return g;
}
export const cyl = (r, h, seg = 28, r2 = r) => new THREE.CylinderGeometry(r2, r, h, seg);
// A cylinder lying along the crank (z).
export const cylZ = (r, h, seg = 28, r2 = r) => new THREE.CylinderGeometry(r2, r, h, seg).rotateX(Math.PI / 2);
export const ring = (outer, inner, h, seg = 32) => {
  const s = new THREE.Shape(); s.absarc(0, 0, outer, 0, Math.PI * 2);
  const hole = new THREE.Path(); hole.absarc(0, 0, inner, 0, Math.PI * 2, true); s.holes.push(hole);
  return new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: seg }).translate(0, 0, -h / 2);
};
export function extrudeZ(shape, depth, bevel = 0) {
  return new THREE.ExtrudeGeometry(shape, { depth: depth - 2 * bevel, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2, curveSegments: 24 })
    .translate(0, 0, -depth / 2 + bevel);
}
export function polygon(points) { const s = new THREE.Shape(); points.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); s.closePath(); return s; }

// A pipe along a smooth path. The radius can change on the way: pass a function of 0..1.
export function pipe(points, radius, { segments = 40, sides = 14, open = true } = {}) {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  const rad = typeof radius === 'function' ? radius : () => radius;
  const frames = curve.computeFrenetFrames(segments, false), pos = [], nor = [], idx = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments, p = curve.getPointAt(t), r = rad(t), N = frames.normals[i], B = frames.binormals[i];
    for (let j = 0; j <= sides; j++) {
      const a = j / sides * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      const nx = c * N.x + s * B.x, ny = c * N.y + s * B.y, nz = c * N.z + s * B.z;
      pos.push(p.x + r * nx, p.y + r * ny, p.z + r * nz); nor.push(nx, ny, nz);
      if (i < segments && j < sides) { const a0 = i * (sides + 1) + j, b0 = a0 + sides + 1; idx.push(a0, a0 + 1, b0, b0, a0 + 1, b0 + 1); }
    }
  }
  if (!open) for (const end of [0, segments]) {
    const at = pos.length / 3, p = curve.getPointAt(end / segments);
    pos.push(p.x, p.y, p.z); const T = frames.tangents[end]; nor.push(T.x * (end ? 1 : -1), T.y * (end ? 1 : -1), T.z * (end ? 1 : -1));
    for (let j = 0; j < sides; j++) { const a0 = end * (sides + 1) + j; end ? idx.push(at, a0, a0 + 1) : idx.push(at, a0 + 1, a0); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

export function spring(radius, height, turns, wire) {
  const pts = [];
  for (let i = 0; i <= turns * 12; i++) { const a = i / 12 * Math.PI * 2; pts.push(V(Math.cos(a) * radius, i / (turns * 12) * height, Math.sin(a) * radius)); }
  return pipe(pts, wire, { segments: turns * 12, sides: 5 });
}

// Point a mesh whose length runs along +y from one place to another.
const up = V(0, 1, 0), dir = V(0, 0, 0);
export function aim(obj, from, to) { obj.position.copy(from); obj.quaternion.setFromUnitVectors(up, dir.subVectors(to, from).normalize()); }

export function free(root) {
  root.traverse((o) => { o.geometry?.dispose(); for (const m of [o.material].flat()) if (m && !m.userData.keep) { m.map?.dispose(); m.dispose(); } });
}
