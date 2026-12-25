// Ties it together: what you picked, the engine that runs, the 3D view and the panels.
import { $, h, svg, fill, slider, lineChart } from './dom.js';
import { PARTS, GROUPS, pick } from './catalog.js';
import { LAYOUTS, crankTypes, firingGaps } from './layout.js';
import { DEFAULT, LIVE, tidy, compile } from './build.js';
import { PRESETS } from './presets.js';
import { FAILURES } from './failures.js';
import { levelGains } from './sim.js';
import { EngineAudio } from './audio.js';
import { Stage } from './stage.js';
import { conv, unit, num, show, isUS, setUnits } from './units.js';

// ---- state --------------------------------------------------------------------------------
const store = { get(k) { try { return JSON.parse(localStorage.getItem('fo3d.' + k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem('fo3d.' + k, JSON.stringify(v)); } catch { /* private window */ } } };
function fromLink() { try { const m = location.hash.match(/^#e=(.+)$/); return m ? JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(m[1].replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)))) : null; } catch { return null; } }
function toLink() { const d = Object.fromEntries(Object.entries(build).filter(([k, v]) => v !== DEFAULT[k])); return `${location.href.split('#')[0]}#e=${btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(d)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`; }

let build = tidy(fromLink() ?? store.get('build') ?? { ...PRESETS[2].build, name: PRESETS[2].name });
let spec = compile(build), mode = 'build', tab = 'Layout', open = null, gains = levelGains([700, 200, 4]), curve = null, before = null, previous = null, failures = [], pull = null, run = null, asked = 0;
const audio = new EngineAudio(), worker = new Worker(new URL('./predict.worker.js', import.meta.url), { type: 'module' }), stage = new Stage($('#view'));
const reduced = matchMedia('(prefers-reduced-motion: reduce)'); stage.still = reduced.matches; reduced.onchange = () => { stage.still = reduced.matches; };
const rpmText = (v) => `${num(v)} rpm`, T = () => audio.t;

// Parts share wear with the thing they protect: new rod bolts mean fresh rods.
const RENEWS = { rods: ['rod'], rodBolts: ['rod'], pistons: ['piston'], gasket: ['gasket'], studs: ['gasket'], head: ['gasket', 'valve'], springs: ['valve'], valves: ['valve'], bearings: ['bearing'], crank: ['crank', 'bearing'], block: ['block', 'rod', 'piston', 'bearing', 'crank', 'gasket'], induction: ['turbo'], manifold: ['manifold'], headers: ['exMan'], clutch: ['clutch'], gearbox: ['gearbox'] };
const SHAPE = new Set(['layout', 'cylinders', 'bankAngle', 'crank4', 'bore', 'stroke', 'rodRatio']);
const payload = (s) => ({ params: { ...s.params, ...gains }, cyl: s.cyl, exhaust: s.exhaust, gears: s.gears });

function change(patch, { fresh = false, visual = true } = {}) {
  const old = spec, keys = Object.keys(patch).filter((k) => patch[k] !== build[k]); if (!keys.length && !fresh) return;
  build = tidy({ ...build, ...patch }); spec = compile(build); store.set('build', build);
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  const changed = Object.keys(spec.params).filter((k) => spec.params[k] !== old.params[k]), lists = ['cyl', 'exhaust', 'gears'].some((k) => JSON.stringify(spec[k]) !== JSON.stringify(old[k]));
  if (!fresh && !failures.length && !lists && changed.every((k) => LIVE.has(k))) audio.send({ live: Object.fromEntries(changed.map((k) => [k, spec.params[k]])) });
  else {
    const all = fresh || failures.length || keys.some((k) => SHAPE.has(k)); if (all) { failures = []; stage.repair(); drawAlert(); }
    audio.send({ load: payload(spec), inherit: !all, keep: !all, renewed: keys.flatMap((k) => RENEWS[k] ?? []) }); if (all) endPull();
  }
  if (visual && (fresh || keys.some((k) => k in PARTS && PARTS[k].mesh || SHAPE.has(k) || ['compression', 'paint', 'body'].includes(k)))) { stage.setEngine(spec); if (open) stage.look(PARTS[open].mesh); }
  ask(true); drawRight(); drawTach();
}
function ask(levels) { if (curve && !previous) previous = curve; worker.postMessage({ id: ++asked, build, levels }); }
worker.onmessage = ({ data }) => {
  if (data.id !== asked) return;
  if (data.gains) { gains = data.gains; audio.send({ live: gains }); }
  if (data.curve) { before = previous; previous = null; curve = data.curve; drawRight(); }
};

// ---- the failure card -----------------------------------------------------------------------
audio.onevent = (e) => {
  if (e.crashed) { problem('The sound engine stopped', 'Reload the page to start it again.'); return; }
  const f = FAILURES[e.what]; if (!f?.id) return; failures.push({ ...e, ...f, text: f.why(e) }); stage.fail({ id: f.id, cyl: e.cyl }); drawAlert(); if (['rodSnap', 'rodBuckle', 'crank', 'block', 'bearing', 'overheat'].includes(f.id)) endPull('It broke before the end.');
};
function drawAlert() {
  const el = $('#alert'); el.hidden = !failures.length; if (!failures.length) return;
  const RANK = ['rodSnap', 'rodBuckle', 'crank', 'block', 'overheat', 'bearing'], f = failures.reduce((a, b) => (RANK.includes(b.id) && !RANK.includes(a.id) ? b : a)), rest = [...new Set(failures.filter((x) => x.id !== f.id).map((x) => x.title.toLowerCase()))];
  fill(el, h('h2', {}, f.title), h('p', {}, f.text), rest.length ? h('p.small', {}, `Also: ${rest.join(', ')}.`) : null, h('p', {}, h('b', {}, 'To fix it: '), f.fix), h('div.row', {}, h('button.go', { onclick: () => change({}, { fresh: true }) }, 'Rebuild with the same parts'), h('button', { onclick: () => { setMode('build'); goTo(f.part); } }, `Change the ${PARTS[f.part].name.toLowerCase()}`)));
}

// ---- left panel: parts, layout and ECU --------------------------------------------------------
const TABS = ['Layout', ...GROUPS, 'ECU'];
function goTo(part) { tab = PARTS[part].group; open = part; drawLeft(); stage.focus(PARTS[part].mesh); $(`[data-part="${part}"]`)?.scrollIntoView({ block: 'nearest' }); }
const num0 = (v) => num(v), chips = (label, list, value, on) => h('div.field', {}, h('span', {}, label), h('div.chips', { role: 'group', 'aria-label': label }, list.map(([v, name]) => h('button', { 'aria-pressed': String(v === value), onclick: () => { on(v); drawLeft(); } }, name))));
const dial = (key, o) => slider({ id: 'f-' + key, value: build[key], ...o, oninput: o.live ? (v) => change({ [key]: v }) : undefined, onchange: o.live ? undefined : (v) => { change({ [key]: v }); if (o.redraw) drawLeft(); } });
const toggle = (key, label, note) => h('label.check', {}, h('input', { type: 'checkbox', checked: build[key], onchange: (e) => { change({ [key]: e.target.checked }); drawLeft(); } }), label, note && h('span.small', {}, note));

function firingStrip() {
  const W = 230, s = svg('svg', { viewBox: `0 0 ${W} 40`, class: 'gaps', role: 'img', 'aria-label': `Degrees between firings: ${firingGaps(spec.info.cyls).join(', ')}` }), x = (a) => 4 + a / 720 * (W - 8);
  s.append(svg('line', { x1: 4, x2: W - 4, y1: 22, y2: 22, stroke: 'var(--line)' })); for (const c of spec.info.cyls) s.append(svg('rect', { x: x(c.fire) - 2, y: c.side ? 23 : 5, width: 4, height: 16, rx: 1.5, fill: c.side ? 'var(--soft)' : 'var(--accent)' })); return s;
}
function layoutTab() {
  const V = build.layout === 'V', cranks = crankTypes(build.layout, build.cylinders), gaps = [...new Set(firingGaps(spec.info.cyls))];
  return [
    chips('Layout', Object.entries(LAYOUTS).map(([k, l]) => [k, l.name]), build.layout, (layout) => change({ layout, bankAngle: layout === 'V' && build.cylinders >= 12 ? 60 : 90 })),
    chips('Cylinders', LAYOUTS[build.layout].counts.map((n) => [n, String(n)]), build.cylinders, (cylinders) => change({ cylinders })),
    cranks.length > 1 && chips('Crankshaft', cranks, build.crank4, (crank4) => change({ crank4 })),
    V && dial('bankAngle', { label: 'Angle between banks', min: 15, max: 120, step: 1, show: (v) => `${v}°`, redraw: true }),
    h('div.field', {}, h('span', {}, 'One bang every'), h('output', {}, `${gaps.join('° or ')}°`), h('div.chips', {}, firingStrip()), h('span.small', {}, gaps.length > 1 ? 'Uneven gaps make it lope.' : 'Even gaps make it smooth.', build.layout === 'V' || build.layout === 'F' ? ' Left bank above the line, right bank below.' : '')),
    h('hr'),
    dial('bore', { label: 'Bore', min: 48, max: 150, step: 0.5, show: (v) => `${v} mm`, redraw: true }), dial('stroke', { label: 'Stroke', min: 38, max: 170, step: 0.5, show: (v) => `${v} mm`, note: 'Long strokes pull hard low down. Short ones rev.', redraw: true }),
    dial('rodRatio', { label: 'Rod length', min: 1.4, max: 2.8, step: 0.05, show: (v) => `${(v * build.stroke).toFixed(0)} mm` }), dial('compression', { label: 'Compression', min: 6, max: 23, step: 0.1, show: (v) => `${v.toFixed(1)} : 1`, note: 'More compression makes more power, until the fuel knocks.' }),
    h('hr'), h('div.field', {}, h('span', {}, 'Paint'), h('div.chips', {}, ['#b3261e', '#1d5443', '#1b4fa0', '#e0a012', '#e9eeea', '#1c2023'].map((c, i) => h('button.swatch', { style: `background:${c}`, 'aria-label': ['Red', 'Green', 'Blue', 'Yellow', 'White', 'Black'][i], 'aria-pressed': String(build.paint === c), onclick: () => { change({ paint: c }); drawLeft(); } })))),
  ];
}
function ecuTab() {
  const i = spec.info, turbo = i.parts.induction.blow === 1, any = i.parts.induction.blow > 0, diesel = i.parts.fuel.diesel;
  return [
    dial('revLimit', { label: 'Rev limit', min: 0, max: Math.max(9000, Math.round(i.safeRpm * 1.35 / 500) * 500), step: 50, show: (v) => (v ? rpmText(v) : `Auto, ${rpmText(i.safeRpm)}`), live: true, note: `The ${i.limitedBy} ${/s$/.test(i.limitedBy) ? 'are' : 'is'} happy up to ${rpmText(i.safeRpm)}.` }),
    chips('Limiter cuts', [['spark', 'Spark, loud'], ['fuel', 'Fuel, soft']], build.limiter, (limiter) => change({ limiter })),
    dial('idle', { label: 'Idle', min: 0, max: 2500, step: 10, show: (v) => (v ? rpmText(v) : `Auto, ${rpmText(i.idle)}`), live: true }),
    h('hr'),
    !diesel && dial('lambda', { label: 'Mixture at full gas', min: 0.7, max: 1.15, step: 0.01, show: (v) => `λ ${v.toFixed(2)}, ${v < 0.8 ? 'very rich' : v < 0.93 ? 'rich' : v < 1.01 ? 'near ideal' : 'lean'}`, live: true, note: 'Rich runs cool and safe. Lean runs hot.' }),
    dial('spark', { label: diesel ? 'Injection timing' : 'Ignition timing', min: -12, max: 12, step: 0.5, show: (v) => (v ? `${v > 0 ? '+' : ''}${v}°` : 'Standard map'), live: true, note: 'Earlier makes power until it knocks.' }),
    !diesel && toggle('knockControl', 'Knock control', 'Pulls timing when it hears knock. Turn it off to find out why it exists.'),
    any && dial('boost', { label: turbo ? 'Boost target' : 'Blower pulley', min: 0.1, max: 4, step: 0.05, show: (v) => show('boost', v, isUS() ? 1 : 2), live: true }),
    spec.params.camRpm > 0 && dial('camSwitch', { label: 'Cam switches at', min: 2500, max: 9000, step: 100, show: rpmText, live: true }),
    h('hr'),
    toggle('twoStep', 'Two-step launch control', 'Holds the revs for a launch, and builds boost with bangs. Hold L, or brake and gas together.'), build.twoStep && dial('twoStepRpm', { label: 'Two-step at', min: 1500, max: 9000, step: 100, show: rpmText, live: true }),
    turbo && chips('Anti-lag', [[0, 'Off'], [1, 'Street'], [2, 'Rally']], build.antiLag, (antiLag) => change({ antiLag })), turbo && build.antiLag > 0 && h('p.small', {}, 'Lift off in gear and fuel burns in the exhaust to keep the turbo spinning. It cooks valves, manifold and turbo.'),
    toggle('flatShift', 'Flat shift', 'Keep your foot down between gears.'),
    dial('crackle', { label: 'Pops when lifting off', min: 0, max: 1, step: 0.05, show: (v) => (v ? `${Math.round(v * 100)}%` : 'None'), live: true }),
    h('hr'), dial('finalDrive', { label: 'Final drive', min: 0, max: 7, step: 0.05, show: (v) => (v ? v.toFixed(2) : `Auto, ${i.finalDrive.toFixed(2)}`), live: true, note: 'Higher pulls harder. Lower goes faster.' }),
    dial('ambient', { label: 'Air temperature', min: -20, max: 45, step: 1, show: (v) => show('temp', v), live: true }), dial('altitude', { label: 'Altitude', min: 0, max: 4000, step: 100, show: (v) => (isUS() ? `${num0(v * 3.28084)} ft` : `${num0(v)} m`), live: true, note: 'Thin air costs power. Turbos make up for some of it.' }),
  ];
}
function partsTab(group) {
  return h('div.parts', {}, Object.entries(PARTS).filter(([, p]) => p.group === group).map(([k, p]) => h('div.part', { 'data-part': k },
    h('button', { 'aria-expanded': String(open === k), onclick: () => { open = open === k ? null : k; drawLeft(); stage.focus(open ? p.mesh : null); if (!open) stage.frame(); } }, h('span', {}, p.name), h('span', {}, pick(k, build[k]).name)),
    open === k && h('div.opts', { role: 'radiogroup', 'aria-label': p.name }, p.options.map((o) => h('button', { role: 'radio', 'aria-checked': String(build[k] === o.id), onclick: () => { change({ [k]: o.id }); drawLeft(); } }, h('b', {}, o.name), h('i', {}, k === 'fuel' ? `$${o.cost}/gal` : o.cost ? `$${num0(o.cost)}` : ''), o.note && h('small', {}, o.note)))),
    open === 'induction' && k === 'induction' && spec.params.blow > 0 && h('div', { style: 'padding:0 14px 12px' }, dial('boost', { label: spec.params.blow === 1 ? 'Boost target' : 'Blower pulley', min: 0.1, max: 4, step: 0.05, show: (v) => show('boost', v, isUS() ? 1 : 2), live: true })))));
}
function drawLeft() {
  const el = $('#left'), top = el.scrollTop, keepId = document.activeElement?.id;
  if (mode === 'build') fill(el, h('div.rail', { role: 'group', 'aria-label': 'Sections' }, TABS.map((t) => h('button', { 'aria-pressed': String(t === tab), onclick: () => { tab = t; open = null; stage.focus(null); el.scrollTop = 0; drawLeft(); } }, t))), h('div.body', {}, ...[tab === 'Layout' ? layoutTab() : tab === 'ECU' ? ecuTab() : partsTab(tab)].flat().filter(Boolean)));
  else if (mode === 'dyno') fill(el, h('div.stack', {}, h('h2', {}, 'Dyno'), h('button.go', { id: 'pull', onclick: startPull }, 'Run a full pull'), h('p.small', { id: 'pullNote', role: 'status' }, 'Full gas from low revs to the limiter. Wear is real.'), slider({ label: 'Or hold it at', min: 1000, max: spec.params.revLimit, step: 50, value: Math.round(spec.params.revLimit * 0.6 / 50) * 50, show: rpmText, onchange: hold, note: 'Then open the throttle below.' }), h('button', { onclick: release }, 'Let it go'), h('hr'), h('h2', {}, 'Tuning'), ...ecuTab().filter(Boolean)));
  else fill(el, h('div.stack', {}, h('h2', {}, 'Run'), h('button.go', { onclick: resetRun }, 'Back to the start line'), h('p.small', {}, build.twoStep ? 'Hold S and W together to launch on the two-step, then let go of S.' : 'Hold W to go, S to brake. The gearbox shifts for you until you press G.'), h('div.times', { id: 'times' }), h('div.chips', {}, h('button', { id: 'autoBtn', onclick: () => key('g') }, 'Automatic'), h('button', { id: 'tcBtn', onclick: () => key('t') }, 'Traction control')), h('p.small', {}, `${spec.info.parts.body.name}, ${show('mass', spec.info.mass)}, ${['front', 'rear', 'all-wheel'][spec.params.drive]} drive.`)));
  el.scrollTop = top; if (keepId) document.getElementById(keepId)?.focus({ preventScroll: true });
}

// ---- right panel --------------------------------------------------------------------------------
const LIMITS = { sRodPull: ['Rods, being pulled', 'rods'], sRodPush: ['Rods, being pushed', 'rods'], sPistonP: ['Pistons, pressure', 'pistons'], sPistonT: ['Pistons, heat', 'pistons'], sGasket: ['Head gasket', 'gasket'], sBlock: ['Block', 'block'], sCrank: ['Crankshaft', 'crank'], sBearing: ['Bearings', 'bearings'], sValve: ['Valves and springs', 'springs'], sTurbo: ['Turbo', 'induction'], sManifold: ['Intake manifold', 'manifold'], sExMan: ['Exhaust manifold', 'headers'], sFuel: ['Fuel supply', 'fuelSystem'] };
const LIMIT_ROWS = 6;
function limitRows(s) {
  const top = Object.entries(LIMITS).map(([k, l]) => [k, ...l, s[k] ?? 0]).sort((a, b) => b[3] - a[3]).slice(0, LIMIT_ROWS);
  return top.map(([, label, part, v]) => h(`div.limit${v > 1 ? '.over' : v > 0.88 ? '.hot' : ''}`, {}, h('span', {}, label), h('b', {}, `${Math.round(v * 100)}%${v > 1 ? ', too much' : ''}`), h('div', {}, h('i', { style: `width:${Math.min(100, v * 100)}%` })))).concat();
}
function drawRight() {
  const el = $('#right'), i = spec.info, c = curve, live = pull?.rows, rows = live?.length > 2 ? live : mode === 'dyno' && pull ? [] : c?.rows ?? [], ref = mode === 'dyno' && pull ? c?.rows : before?.rows;
  const peak = (k) => rows.reduce((a, r) => (r[k] > a[k] ? r : a), { [k]: 0, rpm: 0 }), kw = peak('kw'), nm = peak('nm'), xMax = Math.max(spec.params.revLimit, ...(ref ?? []).map((r) => r.rpm)) * 1.02;
  const head = mode === 'build' ? `${i.litres.toFixed(1)} L ${{ I: 'inline', V: 'V', F: 'flat', R: 'radial' }[build.layout]}${build.layout === 'V' ? '' : '-'}${build.cylinders}` : mode === 'dyno' && pull ? 'Measured' : 'Predicted';
  const tq = h('div'), pw = h('div');
  const charts = mode === 'road' ? [h('h2', {}, 'Gauges')] : [h('h2', {}, head), h('div.peaks', {}, h('div', {}, h('b', {}, c || rows.length ? show('power', kw.kw) : '…'), h('span', {}, kw.rpm ? `at ${rpmText(Math.round(kw.rpm / 50) * 50)}` : 'working it out')), h('div', {}, h('b', {}, c || rows.length ? show('torque', nm.nm) : '…'), h('span', {}, nm.rpm ? `at ${rpmText(Math.round(nm.rpm / 50) * 50)}` : ''))), tq, pw,
    ref?.length ? h('div.key', {}, h('span', {}, h('i'), mode === 'dyno' && pull ? 'Measured' : 'Now'), h('span', {}, h('i.r'), mode === 'dyno' && pull ? 'Predicted' : 'Before the last change')) : null];
  fill(el, charts,
    mode === 'build' ? null : h('div.reads', { id: 'reads' }),
    h('h3', {}, mode === 'build' ? 'Load at full gas, against the limit' : 'Load right now, against the limit'), h('div.limits', { id: 'limits' }, ...limitRows(mode === 'build' ? c?.stress ?? {} : T() ?? {})),
    mode === 'build' && i.warnings.length ? h('ul.notes', {}, i.warnings.map((w) => h('li', {}, w))) : null,
    mode === 'build' ? h('p.small', {}, `Parts $${num(i.cost)}. Engine ${show('mass', i.engineKg)}, car ${show('mass', i.mass)}.`) : null);
  const line = (k, kind) => (list) => (list ?? []).map((r) => [r.rpm, conv(kind, r[k])]), all = [...rows, ...(ref ?? [])], max = (k, kind) => Math.max(10, ...all.map((r) => conv(kind, r[k])));
  if (mode === 'road') return;
  lineChart(tq, { title: 'Torque', unit: unit('torque'), now: line('nm', 'torque')(rows), ref: line('nm', 'torque')(ref), xMax, yMax: max('nm', 'torque') }); lineChart(pw, { title: 'Power', unit: unit('power'), now: line('kw', 'power')(rows), ref: line('kw', 'power')(ref), xMax, yMax: max('kw', 'power') });
}
function drawReads(t) {
  const el = $('#reads'); if (!el) return; const any = spec.params.blow > 0, bad = (b) => (b ? 'bad' : '');
  const list = [[any ? 'Boost' : 'Manifold', any ? show('boost', t.boost, isUS() ? 1 : 2) : `${t.map.toFixed(2)} bar`, ''], ['Mixture', `λ ${t.lambda.toFixed(2)}`, bad(t.lambda > 1.03 && t.load > 0.7)], ['Exhaust gas', show('temp', t.egtC), bad(t.egtC > spec.params.valveT - 273)], ['Charge air', show('temp', t.chargeC), bad(t.chargeC > 85)], ['Water', show('temp', t.coolC), bad(t.coolC > 108)], ['Oil', show('temp', t.oilC), bad(t.oilC > 145)], ['Oil pressure', isUS() ? show('boost', t.oilBar) : `${t.oilBar.toFixed(1)} bar`, bad(t.rpm > 1500 && t.oilBar < 0.5 * t.rpm / 1000)], ['Timing', `${t.spark.toFixed(0)}°`, ''], ['Knock', t.knock > 0.6 ? 'Heavy' : t.knock > 0.15 ? 'Some' : 'None', bad(t.knock > 0.15)], spec.params.blow === 1 ? ['Turbo', `${num(t.turboRpm / 1000)}k rpm`, bad(t.sTurbo > 1)] : ['Air flow', `${t.airGs.toFixed(0)} g/s`, ''], ...(mode === 'road' ? [['Ram air', isUS() ? `${(t.ram * 0.145038).toFixed(2)} psi` : `${t.ram.toFixed(1)} kPa`, ''], ['Pull', `${t.g.toFixed(2)} g`, '']] : []), ...(spec.params.nitrousW ? [['Nitrous', `${Math.round(t.n2o * 100)}%`, bad(t.n2o < 0.1)]] : [])];
  fill(el, ...list.map(([a, b, c]) => h('div', {}, h('span', {}, a), h('b', { className: c }, b))));
}

// ---- dock: ignition, throttle, tachometer --------------------------------------------------------
let tach = {};
const holdBtn = (id, label, ctl) => { const on = (v) => (e) => { e.preventDefault(); audio.ctl(ctl, v); if (v) e.target.setPointerCapture?.(e.pointerId); }; return h('button', { id, onpointerdown: on(1), onpointerup: on(0), onpointercancel: on(0), onkeydown: (e) => { if (e.key === ' ' && !e.repeat) audio.ctl(ctl, 1); }, onkeyup: (e) => { if (e.key === ' ') audio.ctl(ctl, 0); } }, label); };
const pedalBtn = (label, name) => h('button.roadonly', { onpointerdown: (e) => { e.preventDefault(); e.target.setPointerCapture(e.pointerId); pedal(name, 1); }, onpointerup: () => pedal(name, 0), onpointercancel: () => pedal(name, 0) }, label);
function drawDock() {
  fill($('#dock'), h('button.go', { id: 'ignition', onclick: () => key('e') }, 'Start'),
    h('label.gas', {}, h('span', {}, 'Throttle ', h('b', { id: 'gasText' }, '0%')), h('input', { id: 'gas', type: 'range', min: 0, max: 1, step: 0.01, value: 0, oninput: (e) => { lever = +e.target.value; sendGas(); } })),
    svg('svg', { class: 'tach', id: 'tach', role: 'img', 'aria-label': 'Tachometer' }),
    h('div', { style: 'display:flex;gap:18px' }, h('div.big.roadonly', {}, h('b', { id: 'gear' }, 'N'), h('span', {}, 'gear')), h('div.big.roadonly', {}, h('b', { id: 'speed' }, '0'), h('span', { id: 'speedUnit' }, unit('speed'))), h('div.big', {}, h('b', { id: 'rpm' }, '0'), h('span', {}, 'rpm'))),
    h('div.held', {}, pedalBtn('Brake', 'brake'), pedalBtn('Gas', 'gas'), holdBtn('stepBtn', 'Two-step', 'twoStep'), holdBtn('n2oBtn', 'Nitrous', 'nitrous')));
  drawTach();
}
function drawTach() {
  const s = $('#tach'); if (!s) return; const W = s.clientWidth || 500, H = 66, max = Math.ceil(Math.max(spec.params.revLimit, spec.info.safeRpm) * 1.08 / 1000) * 1000, x = (r) => 6 + r / max * (W - 12), step = max > 14000 ? 2000 : 1000; s.setAttribute('viewBox', `0 0 ${W} ${H}`); s.replaceChildren();
  s.append(svg('rect', { x: 6, y: 14, width: W - 12, height: 26, rx: 3, fill: 'var(--sunk)' }), svg('rect', { x: x(spec.params.revLimit), y: 14, width: Math.max(0, W - 6 - x(spec.params.revLimit)), height: 26, fill: 'var(--bad)', opacity: 0.35 }));
  const bar = svg('rect', { x: 6, y: 14, width: 0, height: 26, rx: 3, fill: 'var(--accent)' }); s.append(bar);
  for (let r = 0; r <= max; r += step / 2) s.append(svg('line', { x1: x(r), x2: x(r), y1: 40, y2: r % step ? 45 : 49, stroke: 'var(--soft)' })); for (let r = 0; r <= max; r += step) s.append(svg('text', { x: x(r), y: 62, 'text-anchor': r ? (r === max ? 'end' : 'middle') : 'start' }, r / 1000));
  s.append(svg('text', { x: W - 6, y: 9, 'text-anchor': 'end' }, '× 1,000 rpm')); tach = { bar, x, s };
  $('#n2oBtn').hidden = !spec.params.nitrousW; $('#stepBtn').hidden = !spec.params.twoStep;
}

// ---- driving --------------------------------------------------------------------------------------
let lever = 0; const foot = { gas: 0, brake: 0 };
function sendGas() { const v = Math.max(lever, foot.gas); audio.ctl('throttle', v); const el = $('#gas'); el.value = v; el.style.setProperty('--p', `${v * 100}%`); $('#gasText').textContent = `${Math.round(v * 100)}%`; }
function pedal(name, v) { if (foot[name] === v) return; foot[name] = v; if (name === 'gas') { if (v && T() && !T().running && !T().seized && !T().cranking) audio.ctl('start'); if (v && mode === 'road' && T()?.gear === 0 && T().automatic) audio.ctl('shiftUp'); sendGas(); } else audio.ctl(name, v); }
let auto = true, tc = true;
const KEYS = [['W or ↑', 'Gas'], ['S or ↓', 'Brake'], ['X, Z', 'Gear up, gear down'], ['G', 'Automatic gearbox on or off'], ['V', 'Clutch'], ['L', 'Two-step, while held'], ['N', 'Nitrous, while held'], ['T', 'Traction control'], ['E', 'Ignition'], ['C', 'Move the microphone'], ['R', 'Back to the start line']];
function key(k) {
  const t = T();
  if (k === 'e') audio.ctl(t && (t.running || t.cranking) ? 'stop' : 'start');
  else if (mode === 'road' && k === 'x') audio.ctl('shiftUp'); else if (mode === 'road' && k === 'z') audio.ctl('shiftDown');
  else if (mode === 'road' && k === 'g') audio.ctl('automatic', (auto = !auto) ? 1 : 0); else if (k === 't') audio.ctl('traction', (tc = !tc) ? 1 : 0);
  else if (k === 'c') { const m = $('#mic'); m.value = (+m.value + 1) % 3; audio.ctl('mic', +m.value); } else if (k === 'r' && mode === 'road') resetRun();
}
const HELD = { w: ['gas'], ArrowUp: ['gas'], s: ['brake'], ArrowDown: ['brake'], v: ['clutch'], l: ['twoStep'], n: ['nitrous'] };
const typing = (e) => /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && !(e.target.type === 'range' && e.key.length === 1);
addEventListener('keydown', (e) => { if (e.ctrlKey || e.metaKey || e.altKey || typing(e)) return; const k = e.key.length === 1 ? e.key.toLowerCase() : e.key; if (HELD[k]) { e.preventDefault(); if (!e.repeat) { const n = HELD[k][0]; n === 'gas' || n === 'brake' ? pedal(n, 1) : audio.ctl(n, 1); } } else if (!e.repeat) { if (k === 'Escape') closePops(); key(k); } });
addEventListener('keyup', (e) => { const k = e.key.length === 1 ? e.key.toLowerCase() : e.key; if (HELD[k]) { const n = HELD[k][0]; n === 'gas' || n === 'brake' ? pedal(n, 0) : audio.ctl(n, 0); } });
addEventListener('blur', () => { pedal('gas', 0); pedal('brake', 0); for (const c of ['clutch', 'twoStep', 'nitrous']) audio.ctl(c, 0); });

function hold(rpm) { endPull(); const t = T(); if (t?.seized) return; if (!t?.running) audio.ctl('warmStart'); audio.ctl('dynoHold', rpm); }
function release() { endPull(); audio.ctl('dynoOff'); lever = 0; sendGas(); }
function startPull() {
  if (T()?.seized) return; endPull(); audio.ctl('warmStart'); const { revLimit, idle } = spec.params, from = Math.max(idle * 1.3, revLimit * 0.2), secs = 8.5; audio.ctl('dynoHold', from); lever = 1; sendGas();
  pull = { rows: [], from, to: revLimit * 0.995, rate: (revLimit * 0.995 - from) / secs, state: 'settle', at: performance.now(), drawn: 0 }; const b = $('#pull'); if (b) { b.textContent = 'Pulling'; b.disabled = true; } drawRight();
}
function endPull(note) { if (!pull || pull.state === 'done') return; pull.state = 'done'; lever = 0; sendGas(); audio.ctl('dynoOff'); const b = $('#pull'); if (b) { b.textContent = 'Run a full pull'; b.disabled = false; $('#pullNote').textContent = note ?? 'Full gas from low revs to the limiter. Wear is real.'; } if (mode === 'dyno') drawRight(); }
function stepPull(t, now) {
  if (!pull || pull.state === 'done') return;
  if (pull.state === 'settle') { if (now - pull.at > 1300) { pull.state = 'ramp'; audio.ctl('dynoRamp', pull.to, pull.rate); } return; }
  const last = pull.rows.at(-1); if (!last || t.rpm > last.rpm + (pull.to - pull.from) / 90) pull.rows.push({ rpm: t.rpm, nm: t.nm, kw: t.kw });
  if (now - pull.drawn > 180) { pull.drawn = now; drawRight(); }
  if (t.rpm > pull.to * 0.998 || !t.dyno) { const p = pull.rows.reduce((a, r) => (r.kw > a.kw ? r : a), { kw: 0 }); endPull(t.dyno ? `Done. ${show('power', p.kw)} at ${rpmText(Math.round(p.rpm / 50) * 50)}.` : 'It broke before the end.'); }
}
function resetRun() { run = { from: null, marks: {}, top: 0 }; audio.ctl('neutral'); audio.ctl('stopCar'); if (!T()?.running && !T()?.seized) audio.ctl('start'); audio.ctl('automatic', auto ? 1 : 0); drawTimes(); }
const MARKS = () => [['kmh', isUS() ? 96.56 : 100, isUS() ? '0 to 60 mph' : '0 to 100 km/h'], ['kmh', isUS() ? 160.93 : 200, isUS() ? '0 to 100 mph' : '0 to 200 km/h'], ['m', 402.34, 'Quarter mile'], ['m', 1609.34, 'One mile']];
function drawTimes() { const el = $('#times'); if (!el || !run) return; fill(el, ...MARKS().map(([, , name]) => { const m = run.marks[name]; return h('div', {}, h('span', {}, name), h('b', {}, m ? `${m.s.toFixed(2)} s${m.trap ? `, ${show('speed', m.trap)}` : ''}` : '–')); }), h('div', {}, h('span', {}, 'Top speed'), h('b', {}, show('speed', run.top)))); }
function stepRun(t) {
  if (!run) return; if (!run.ready) { run.ready = t.kmh < 0.3 && t.distance < 1; return; }      // still showing the last run
  if (run.from === null) { if (t.kmh > 0.8) { run.from = t.distance; run.t0 = performance.now(); } else return; }
  const s = (performance.now() - run.t0) / 1000, d = t.distance - run.from; run.top = Math.max(run.top, t.kmh); let fresh = false;
  for (const [k, v, name] of MARKS()) if (!run.marks[name] && (k === 'kmh' ? t.kmh : d) >= v) { run.marks[name] = { s, trap: k === 'm' ? t.kmh : 0 }; fresh = true; } if (fresh || Math.round(s * 4) !== run.q) { run.q = Math.round(s * 4); drawTimes(); }
}

function setMode(m) {
  if (m === mode) return; endPull(); audio.ctl('dynoOff'); audio.ctl('automatic', 0); audio.ctl('neutral');      // on a stand it must never pick a gear by itself
  audio.ctl('stopCar'); lever = 0; sendGas(); mode = m; document.body.dataset.mode = m; pull = null; open = null; stage.engine.highlight(null); audio.ctl('fan', m === 'dyno' ? 25 : 0);
  stage.setMode(m); drawModes(); drawLeft(); drawRight(); drawTach(); if (m === 'road') resetRun();
}
const VIEWS = [['solid', 'Whole'], ['xray', 'X-ray'], ['cut', 'Cutaway'], ['explode', 'Exploded']];
function drawModes() { for (const b of document.querySelectorAll('#modes button')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode)); fill($('#views'), ...VIEWS.map(([v, n]) => h('button', { 'aria-pressed': String(stage.view === v), onclick: () => { stage.setView(v); drawModes(); if (v !== 'explode' && mode !== 'road') stage.frame(); } }, n))); }

// ---- header ---------------------------------------------------------------------------------------
const pops = [['#presets', '#presetList'], ['#keys', '#keyList']];
function closePops() { for (const [b, p] of pops) { $(p).hidden = true; $(b).setAttribute('aria-expanded', 'false'); } }
for (const [b, p] of pops) $(b).onclick = () => { const was = $(p).hidden; closePops(); $(p).hidden = !was; $(b).setAttribute('aria-expanded', String(was)); };
addEventListener('pointerdown', (e) => { if (!e.target.closest('.pop, #presets, #keys')) closePops(); });
$('#presetList').append(...PRESETS.map((p) => h('button', { onclick: () => { closePops(); open = null; $('#name').value = p.name; before = previous = curve = null; change({ ...DEFAULT, ...p.build, name: p.name }, { fresh: true }); stage.frame(); drawLeft(); drawRight(); if (mode === 'road') resetRun(); } }, h('b', {}, p.name), h('span.small', {}, p.about))));
$('#keyList').append(...KEYS.map(([k, d]) => h('div', {}, h('kbd', {}, k), h('span', {}, d))));
$('#name').value = build.name; $('#name').onchange = (e) => { build.name = e.target.value.trim() || 'My engine'; e.target.value = build.name; store.set('build', build); };
$('#modes').onclick = (e) => { if (e.target.dataset.mode) setMode(e.target.dataset.mode); };
const vol = $('#volume'); vol.value = store.get('volume') ?? 0.7; const setVol = () => { vol.style.setProperty('--p', `${vol.value * 100}%`); audio.ctl('volume', +vol.value); store.set('volume', +vol.value); }; vol.oninput = setVol;
$('#mic').onchange = (e) => audio.ctl('mic', +e.target.value);
const drawUnits = () => { $('#units').textContent = isUS() ? 'US units' : 'Metric'; $('#units').title = 'Switch units'; }; $('#units').onclick = () => { setUnits(!isUS()); drawUnits(); drawLeft(); drawRight(); drawTimes(); $('#speedUnit').textContent = unit('speed'); }; drawUnits();
$('#share').onclick = async () => { const b = $('#share'), link = toLink(); try { await navigator.clipboard.writeText(link); b.textContent = 'Copied'; } catch { history.replaceState(null, '', link); b.textContent = 'In address bar'; } setTimeout(() => { b.textContent = 'Copy link'; }, 1800); };

// ---- pointing at parts -------------------------------------------------------------------------------
const view = $('#view'), nameOf = (m) => Object.entries(PARTS).filter(([, p]) => p.mesh === m); let down = null, hover = 0;
view.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; $('#tag').hidden = true; });
view.addEventListener('pointerup', (e) => { if (mode !== 'build' || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) { down = null; return; } down = null; const m = stage.pick(e.clientX, e.clientY), list = m && nameOf(m); if (list?.length) goTo(list[0][0]); });
view.addEventListener('pointermove', (e) => { const now = performance.now(), tag = $('#tag'); if (down || e.pointerType === 'touch' || mode !== 'build' || now - hover < 70) return; hover = now; const m = stage.pick(e.clientX, e.clientY), list = m && nameOf(m); tag.hidden = !list?.length; if (list?.length) { tag.textContent = `${list[0][1].name}: ${pick(list[0][0], build[list[0][0]]).name}`; tag.style.left = `${e.clientX}px`; tag.style.top = `${e.clientY}px`; } view.style.cursor = list?.length ? 'pointer' : ''; });
view.addEventListener('pointerleave', () => { $('#tag').hidden = true; });

// ---- the loop ----------------------------------------------------------------------------------------
let last = performance.now(), slow = 0;
function frame(now) {
  requestAnimationFrame(frame); const dt = Math.min(0.1, (now - last) / 1000); last = now; const t = T();
  if (t) { stepPull(t, now); if (mode === 'road') stepRun(t); if (tach.bar) { const w = Math.max(0, tach.x(t.rpm) - 6); tach.bar.setAttribute('width', Math.min(w, tach.x(1e9) - 6, (tach.s.clientWidth || 500) - 12)); tach.bar.setAttribute('fill', t.limiter || t.rpm > spec.params.revLimit ? 'var(--bad)' : 'var(--accent)'); } }
  stage.update(dt, t);
  if (t && now - slow > 90) {
    slow = now; $('#rpm').textContent = num(Math.round(t.rpm / 10) * 10); $('#gear').textContent = t.gear || 'N'; $('#speed').textContent = num(conv('speed', t.kmh)); const ig = $('#ignition'), s = t.seized ? 'Seized' : t.cranking ? 'Cranking' : t.running ? 'Stop' : 'Start'; if (ig.textContent !== s) { ig.textContent = s; ig.disabled = !!t.seized; }
    $('#stepBtn').classList.toggle('on', !!t.twoStep); $('#n2oBtn').classList.toggle('on', !!t.nitrous); $('#autoBtn')?.setAttribute('aria-pressed', String(!!t.automatic)); $('#tcBtn')?.setAttribute('aria-pressed', String(!!t.tcOn));
    if (mode !== 'build') { drawReads(t); const el = $('#limits'); if (el) fill(el, ...limitRows(t)); }
  }
}

// ---- start -------------------------------------------------------------------------------------------
function problem(title, text) { const el = $('#alert'); el.hidden = false; fill(el, h('h2', {}, title), h('p', {}, text)); }
stage.setEngine(spec); drawModes(); drawDock(); drawLeft(); drawRight(); setVol(); addEventListener('resize', drawTach); requestAnimationFrame(frame);
try {
  const res = await fetch(new URL('../sim.wasm', import.meta.url)); if (!res.ok) throw new Error(`sim.wasm: ${res.status}`);
  const bytes = await res.arrayBuffer(); worker.postMessage({ bytes }); ask(true);
  let begun = false; const begin = () => { if (begun) return audio.wake(); begun = true; audio.start(bytes, { load: payload(spec) }).catch((e) => problem('Sound could not start', `${e.message} Reload the page to try again.`)); };
  for (const e of ['pointerdown', 'pointerup', 'keydown']) addEventListener(e, begin, true);
} catch (e) { problem('The simulation did not load', `${e.message}. Reload the page to try again.`); }
window.fo3d = { stage, audio, PRESETS, get build() { return build; }, change, setMode };      // for the browser console
