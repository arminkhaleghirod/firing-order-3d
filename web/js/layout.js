// Cylinder layouts: when each cylinder fires, which way it points and which crankpin it shares.
export const LAYOUTS = {
  I: { name: 'Inline', counts: [1, 2, 3, 4, 5, 6, 8] },
  V: { name: 'V', counts: [2, 4, 6, 8, 10, 12, 16] },
  F: { name: 'Flat', counts: [2, 4, 6, 8, 12] },
  R: { name: 'Radial', counts: [3, 5, 7, 9] },
};

export function crankTypes(layout, n) {
  if (layout === 'I') {
    if (n === 2) return [['even', '360° parallel twin'], ['cross', '270° cross-plane'], ['half', '180°']];
    if (n === 4) return [['even', 'Flat-plane'], ['cross', 'Cross-plane, uneven fire']];
    return [['even', 'Even fire']];
  }
  if (layout === 'V') {
    const list = [['shared', 'Shared crankpins'], ['even', 'Split pins, even fire']];
    return n === 8 ? [['cross', 'Cross-plane'], ['shared', 'Flat-plane'], list[1]] : list;
  }
  return [['even', layout === 'F' ? 'Boxer, even fire' : 'Master rod']];
}

const ORDER = { 1: [1], 2: [1, 2], 3: [1, 3, 2], 4: [1, 3, 4, 2], 5: [1, 2, 4, 5, 3], 6: [1, 5, 3, 6, 2, 4], 8: [1, 6, 2, 5, 8, 3, 7, 4] };
const mod = (a, b) => ((a % b) + b) % b;

// Returns one entry per cylinder: fire (crank degrees, 0..720), side (0 or 1), row along the crank,
// axis (degrees from straight up) and pin (crankpin angle when the crank is at zero).
export function arrange({ layout, cylinders: n, bankAngle, crank }) {
  const out = [];
  const add = (fire, side, row, axis) => out.push({ fire: mod(fire, 720), side, row, axis, pin: mod(axis - fire, 360) });

  if (layout === 'R') {
    for (let i = 0; i < n; i++) add(i * 360 / n + (i % 2 ? 360 : 0), 0, 0, i * 360 / n);
    return out;
  }
  if (layout === 'I') {
    let fires = Array.from({ length: n }, (_, k) => k * 720 / n);
    if (n === 2 && crank === 'cross') fires = [0, 270];
    if (n === 2 && crank === 'half') fires = [0, 180];
    if (n === 4 && crank === 'cross') fires = [0, 270, 450, 540];
    fires.forEach((f, k) => add(f, 0, ORDER[n][k] - 1, 0));
    return out.sort((a, b) => a.row - b.row);
  }

  const m = n / 2, angle = layout === 'F' ? 180 : bankAngle, half = angle / 2;
  let left, right;
  if (layout === 'V' && n === 8 && crank === 'cross') {
    // Each bank fires unevenly. That is the V8 burble.
    left = [0, 270, 450, 540]; right = [90, 180, 360, 630];
  } else {
    left = Array.from({ length: m }, (_, k) => k * 720 / m);
    const split = layout === 'F' || crank === 'even';
    const gap = split ? 360 / m : m === 1 ? 360 - angle : angle;
    right = left.map((f) => f + gap);
  }
  // Pistons reach the top on the left bank first, so the left leans against the rotation.
  left.forEach((f, k) => add(f, 0, ORDER[m][k] - 1, -half));
  const free = out.slice();
  right.forEach((f, k) => {
    const pin = mod(half - f, 360);
    const mate = free.find((c) => Math.abs(mod(c.pin - pin + 180, 360) - 180) < 1);
    if (mate) free.splice(free.indexOf(mate), 1);
    add(f, 1, mate ? mate.row : -1, half);
    out.at(-1).order = k;
  });
  const taken = new Set(out.filter((c) => c.side && c.row >= 0).map((c) => c.row));
  for (const c of out) if (c.row < 0) {
    let r = ORDER[m][c.order] - 1;
    while (taken.has(r)) r = (r + 1) % m;
    c.row = r; taken.add(r);
  }
  return out.sort((a, b) => a.side - b.side || a.row - b.row);
}

// "0-90-180..." style summary of the gaps between bangs.
export function firingGaps(cyls) {
  const f = cyls.map((c) => c.fire).sort((a, b) => a - b);
  return f.map((v, i) => Math.round((i + 1 < f.length ? f[i + 1] : f[0] + 720) - v));
}
