// A few helpers for building the interface.
export const $ = (s, root = document) => root.querySelector(s);

// Like replaceChildren, but skips what is null or false.
export const fill = (el, ...children) => el.replaceChildren(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));

export function h(tag, props = {}, ...children) {
  const [name, ...cls] = tag.split('.'), el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'list') el[k] = v; else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}
export function svg(tag, attrs = {}, ...children) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...children.flat());
  return el;
}

export function slider({ label, value, min, max, step = 1, show = (v) => v, note, oninput, onchange, id }) {
  const out = h('output', {}, show(value)), paint = (el) => el.style.setProperty('--p', `${(el.value - min) / (max - min) * 100}%`);
  const input = h('input', { type: 'range', min, max, step, value, id, 'aria-label': label, 'aria-valuetext': show(value), oninput: (e) => { const v = +e.target.value; out.textContent = show(v); e.target.setAttribute('aria-valuetext', show(v)); paint(e.target); oninput?.(v); }, onchange: (e) => onchange?.(+e.target.value) });
  paint(input);
  return h('div.field', {}, h('span', {}, label), out, input, note && h('span.small', {}, note));
}

// Line chart with one measure. `now` is your engine, `ref` is what it is compared with. Points are [x, y].
export function lineChart(el, { title, unit, now, ref, xMax, yMax, digits = 0 }) {
  const W = Math.max(200, el.clientWidth || 288), H = 112, L = 34, B = 16, T = 8, step = [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000].find((s) => yMax / s <= 3.2) ?? 10000, top = Math.ceil(yMax / step) * step || step;
  const x = (v) => L + v / xMax * (W - L - 4), y = (v) => H - B - Math.max(0, v) / top * (H - B - T), path = (p) => p.map(([a, b], i) => `${i ? 'L' : 'M'}${x(a).toFixed(1)} ${y(b).toFixed(1)}`).join('');
  const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': now.length ? `${title}, peak ${Math.max(...now.map((p) => p[1])).toFixed(digits)} ${unit}` : title });
  for (let v = 0; v <= top; v += step) s.append(svg('line', { class: 'grid', x1: L, x2: W, y1: y(v), y2: y(v) }), svg('text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end' }, v.toLocaleString('en-US')));
  const xs = xMax > 12000 ? 4000 : xMax > 5000 ? 2000 : 1000; for (let v = xs; v < xMax * 0.97; v += xs) s.append(svg('text', { x: x(v), y: H - 2, 'text-anchor': 'middle' }, v.toLocaleString('en-US')));
  if (ref?.length > 1) s.append(svg('path', { class: 'ref', d: path(ref) }));
  if (now.length > 1) { s.append(svg('path', { class: 'wash', d: `${path(now)}L${x(now.at(-1)[0])} ${y(0)}L${x(now[0][0])} ${y(0)}Z` }), svg('path', { class: 'now', d: path(now) })); const p = now.reduce((a, b) => (b[1] > a[1] ? b : a)); s.append(svg('circle', { class: 'dot', cx: x(p[0]), cy: y(p[1]), r: 4.5 })); }
  const hair = svg('line', { class: 'hair', y1: T, y2: H - B, visibility: 'hidden' }), tip = h('div.tip', { hidden: true }), near = (pts, v) => pts?.length ? pts.reduce((a, b) => (Math.abs(b[0] - v) < Math.abs(a[0] - v) ? b : a)) : null; s.append(hair);
  s.onpointermove = (e) => { const r = s.getBoundingClientRect(), v = ((e.clientX - r.left) * W / r.width - L) / (W - L - 4) * xMax, a = near(now, v), b = near(ref, v), q = a ?? b; if (!q) return; hair.setAttribute('x1', x(q[0])); hair.setAttribute('x2', x(q[0])); hair.setAttribute('visibility', 'visible'); tip.hidden = false; tip.textContent = `${Math.round(q[0]).toLocaleString('en-US')} rpm: ${a ? a[1].toFixed(digits) + ' ' + unit : ''}${b ? ` ${a ? '(' : ''}before ${b[1].toFixed(digits)}${a ? ')' : ''}` : ''}`; tip.style.left = `${Math.min(r.width - 150, Math.max(0, x(q[0]) * r.width / W - 60))}px`; };
  s.onpointerleave = () => { hair.setAttribute('visibility', 'hidden'); tip.hidden = true; };
  el.className = 'chart'; el.replaceChildren(h('div.cap', {}, title, h('span', {}, unit)), s, tip);
}
