// Turns a list of parts into the numbers the simulation runs on.
import { PARTS, pick } from './catalog.js';
import { LAYOUTS, arrange, crankTypes } from './layout.js';

export const DEFAULT = {
  name: 'My engine',
  layout: 'I', cylinders: 4, bankAngle: 90, crank4: 'even', bore: 86, stroke: 86, rodRatio: 1.65, compression: 10.5,
  block: 'iron', crank: 'cast', rods: 'powder', rodBolts: 'stock', pistons: 'cast', bearings: 'stock', oiling: 'stock',
  head: 'dohc', porting: 'none', cam: 'street', springs: 'stock', valves: 'steel', gasket: 'mls', studs: 'tty',
  airbox: 'stock', manifold: 'plastic', induction: 'na', intercooler: 'none', bov: 'recirc', fuel: '93', fuelSystem: 'stock', nitrous: 'none',
  headers: 'stock', exhaust: 'sport', crossover: 'single', radiator: 'stock', flywheel: 'stock', clutch: 'stock', gearbox: 'm6', body: 'coupe', tyres: 'sport',
  // ECU. Zero means the ECU works it out from the parts.
  revLimit: 0, idle: 0, lambda: 0.87, spark: 0, knockControl: true, boost: 0.8, camSwitch: 5600, limiter: 'spark',
  twoStep: false, twoStepRpm: 4200, antiLag: 0, flatShift: false, crackle: 0.2, finalDrive: 0,
  ambient: 20, altitude: 0, paint: '#b3261e',
};

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

// Makes any saved or hand-edited build safe to run.
export function tidy(input) {
  const b = { ...DEFAULT };
  for (const k of Object.keys(DEFAULT)) if (input && typeof input[k] === typeof DEFAULT[k]) b[k] = input[k];
  for (const k of Object.keys(PARTS)) b[k] = pick(k, b[k]).id;
  if (!LAYOUTS[b.layout]) b.layout = 'I';
  const counts = LAYOUTS[b.layout].counts;
  if (!counts.includes(b.cylinders)) b.cylinders = counts.reduce((a, c) => (Math.abs(c - b.cylinders) < Math.abs(a - b.cylinders) ? c : a));
  const cranks = crankTypes(b.layout, b.cylinders).map(([id]) => id);
  if (!cranks.includes(b.crank4)) b.crank4 = cranks[0];
  const lim = { bankAngle: [15, 120], bore: [48, 150], stroke: [38, 170], rodRatio: [1.4, 2.8], compression: [6, 23], lambda: [0.65, 1.3], spark: [-15, 15],
    boost: [0.1, 4], revLimit: [0, 20000], idle: [0, 5000], camSwitch: [2500, 12000], twoStepRpm: [1500, 12000], antiLag: [0, 2], crackle: [0, 1],
    finalDrive: [0, 7], ambient: [-20, 45], altitude: [0, 4000] };
  for (const [k, [a, z]] of Object.entries(lim)) b[k] = clamp(Number.isFinite(b[k]) ? b[k] : DEFAULT[k], a, z);
  b.name = String(b.name).slice(0, 40);
  if (!/^#[0-9a-f]{6}$/i.test(b.paint)) b.paint = DEFAULT.paint;
  return b;
}

export function compile(build) {
  const b = tidy(build);
  const P = Object.fromEntries(Object.keys(PARTS).map((k) => [k, pick(k, b[k])]));
  const cyls = arrange({ layout: b.layout, cylinders: b.cylinders, bankAngle: b.bankAngle, crank: b.crank4 });
  const n = b.cylinders, bore = b.bore / 1000, stroke = b.stroke / 1000, area = Math.PI / 4 * bore * bore;
  const each = area * stroke * 1000, litres = each * n;
  const size = (b.bore / 86) ** 2;                    // strength goes with cross-section
  const diesel = P.fuel.diesel ? 1 : 0, high = P.cam.high ? pick('cam', P.cam.high) : null;

  // ---- moving parts
  const pistonKg = 0.40 * (b.bore / 86) ** 2.6 * P.pistons.kg * (diesel ? 1.35 : 1);
  const rodKg = 0.54 * size * (b.stroke * b.rodRatio / 142) * P.rods.kg;
  const recip = pistonKg + rodKg * 0.33;
  const rodTension = 25.5e3 * size * Math.min(P.rods.pull, P.rodBolts.pull) * (diesel ? 1.4 : 1);
  const rodBuckle = 54e3 * size * P.rods.push * (diesel ? 1.9 : 1);
  const lam = 1 / (2 * b.rodRatio);
  const row = b.layout === 'R' ? 1 : b.layout === 'I' ? n : n / 2;
  const crankRpm = P.crank.rpm * (86 / b.stroke) ** 0.6 * (1 - 0.025 * Math.max(0, row - 4));
  const floatRpm = P.head.float * P.springs.rpm * P.valves.rpm * P.cam.accel * (86 / b.bore) ** 0.45;

  // How fast is it happy to spin? Whatever gives up first, with a margin.
  const pullRpm = Math.sqrt(rodTension / (recip * stroke / 2 * (1 + lam))) * 60 / (2 * Math.PI);
  const speedRpm = 26 / (2 * stroke) * 60;
  const limits = { 'valve springs': floatRpm * 0.95, 'rods and bolts': pullRpm * 0.93, crankshaft: crankRpm * 0.98, 'piston speed': speedRpm };
  if (diesel) limits['diesel combustion'] = 4400 * (90 / b.stroke) ** 0.5;
  const [limitedBy, safe] = Object.entries(limits).reduce((a, c) => (c[1] < a[1] ? c : a));
  const safeRpm = Math.round(safe / 50) * 50;
  const revLimit = b.revLimit || safeRpm;
  // Cam and stroke decide where it wants to make power, whatever the limiter says.
  const redline = clamp(Math.min(safeRpm, 6700 * P.cam.peak * (86 / b.stroke) ** 0.5 * (P.head.breath * P.porting.breath) ** 0.6), 2600, 20000);
  const auto = clamp(Math.max(620 + 70 / Math.max(0.15, each) * 0.5, 0) * (P.cam.peak > 1.15 && !high ? 1.35 : P.cam.peak > 1.05 && !high ? 1.15 : 1) * (redline / 6700) ** 0.7
    * (n < 3 ? 1.25 : 1) * (P.flywheel.j < 0.4 ? 1.1 : 1), 550, 4500);
  const idle = Math.min(b.idle || Math.round(auto / 10) * 10, revLimit * 0.5);

  const inertia = 0.026 * litres * (b.stroke / 86) * P.crank.rot + 0.085 * P.flywheel.j * (0.45 + 0.19 * litres);
  const breath = P.head.breath * P.porting.breath * P.headers.breath;

  // ---- boost
  const boosted = P.induction.blow, boost = boosted ? b.boost : 0;
  const turbo = P.induction.blow === 1 ? P.induction : null;

  // ---- exhaust
  const dual = P.crossover.split && b.layout !== 'I' && b.layout !== 'R';
  const flowCyl = litres / (dual ? 2 : 1) * redline / 6500 * (1 + 0.55 * boost);
  const pipe = clamp(0.040 * Math.sqrt(flowCyl), 0.034, 0.14);
  const exhaust = P.exhaust.pipes.map(([len, k, hz, gain]) => [len, pipe * k, hz, gain]);
  if (turbo) exhaust.unshift([0.18, pipe * 0.8, 3500, 0.84]);       // the turbine wheel chops up the pulses
  const wobble = [0.1, 0.9, -0.7, 1, -0.2, -0.5, 0.6, -0.9];
  const cyl = cyls.map((c, i) => ({ fire: c.fire, bank: dual ? c.side : 0,
    header: Math.max(0.08, P.headers.len * (0.75 + 0.25 * (b.stroke / 86)) * (1 + P.headers.spread * wobble[(c.row * 2 + c.side * 3) % 8] * (P.headers.id === 'log' ? 1 : 1))
      + (P.headers.uneven ?? 0) * (b.layout === 'I' ? c.row >= n / 2 : c.side) + (P.headers.id === 'log' && b.layout !== 'R' ? 0.09 * c.row : 0)) }));

  // ---- car
  const engineKg = 25 + P.block.kgL * litres ** 0.86 + 9 * n * (P.head.cams + 1) * 0.5 + (turbo ? 11 * turbo.n * turbo.size ** 2 : boosted ? 28 : 0) + 18 * litres ** 0.5;
  const mass = P.body.kg + engineKg;
  const guessKw = 48 * litres * (redline / 6500) * breath ** 0.5 * (1 + 0.8 * boost);
  const topSpeed = Math.cbrt(guessKw * 850 / (0.6 * P.body.cda)) * 0.96;     // m/s it might reach
  const finalDrive = b.finalDrive || clamp(Math.min(revLimit, redline * 1.08) * 2 * Math.PI / 60 * P.body.r / (topSpeed * P.gearbox.r.at(-1)), 1.6, 7);

  const ambT = b.ambient + 273.15 - 6.5 * b.altitude / 1000, ambP = 101325 * (1 - 2.25577e-5 * b.altitude) ** 5.2559;
  const params = {
    bore, stroke, rodLen: stroke * b.rodRatio, compression: b.compression, redline, inertia,
    friction: diesel ? 1.15 : P.head.cams ? 1 : 0.95,
    breath: breath * P.cam.breath, evo: P.cam.evo, evc: P.cam.evc, ivo: P.cam.ivo, ivc: P.cam.ivc,
    breath2: breath * (high ?? P.cam).breath, evo2: (high ?? P.cam).evo, evc2: (high ?? P.cam).evc, ivo2: (high ?? P.cam).ivo, ivc2: (high ?? P.cam).ivc,
    camRpm: high ? b.camSwitch : 0,
    runnerLen: P.manifold.runner, plenum: Math.max(0.6, P.manifold.plenum * litres * 0.7), ductLen: P.airbox.duct, throttleArea: P.manifold.throttle,
    burnVar: 0.03 + 0.03 * Math.max(0, P.cam.peak - 1), burnDur: 50 * (b.bore / 86) ** 0.35 * (P.head.cams === 2 ? 0.96 : 1.04) * (10.5 / b.compression) ** 0.15,
    headerDia: clamp(0.0425 * (b.bore / 86) * P.headers.dia * (redline / 6700) ** 0.3, 0.022, 0.075),
    crossAfter: dual && P.crossover.mix ? (turbo ? 1 : 0) : -1, crossMix: dual ? P.crossover.mix : 0,
    steep: P.exhaust.steep * (turbo ? 0.85 : 1), exNoise: P.exhaust.noise, airHz: P.exhaust.air, backPressure: P.exhaust.back * Math.max(0.6, (1 + boost) ** 1.2 * 0.8), catalyst: P.exhaust.cat, bare: P.exhaust.bare,
    blow: P.induction.blow, turboCount: turbo?.n ?? 1, turboFlow: turbo?.flow ?? 0.25, turboPR: turbo?.pr ?? 2.5, turboJ: turbo?.j ?? 4e-5, turboRpm: turbo?.rpm ?? 150000,
    turbineK: (turbo?.flow ?? 0.25) * 0.5, compEff: 0.75, bov: P.bov.bov, blowerBar: boost, icEff: P.intercooler.eff, icWater: P.intercooler.water,
    whistle: turbo ? 1 : 1.1, manifoldP: P.manifold.bar * 1e5,
    ramEff: P.airbox.ram, inletLoss: P.airbox.loss * (1 + boost) ** 1.5, hotInlet: P.airbox.hot, ambT, ambP,
    diesel, octane: P.fuel.oct, lhv: P.fuel.lhv, afr: P.fuel.afr, latent: P.fuel.cool,
    fuelMax: (P.fuelSystem.flow ?? P.fuelSystem.perL * litres * (redline / 6500)) * (diesel ? 1.4 : 1), nitrousW: P.nitrous.hp * 745.7,
    idle, revLimit, softCut: b.limiter === 'fuel' ? 1 : 0, lambda: b.lambda, spark: b.spark, knockCtl: b.knockControl ? 1 : 0, boostBar: turbo ? boost : 0,
    twoStep: b.twoStep ? 1 : 0, twoStepRpm: Math.min(b.twoStepRpm, revLimit * 0.95), antiLag: turbo ? b.antiLag : 0, flatShift: b.flatShift ? 1 : 0, crackle: b.crackle,
    recipKg: recip, rodTension, rodBuckle, pistonP: P.pistons.bar * 1e5 * (diesel ? 1.7 : 1), pistonT: P.pistons.tempC + 273 + (diesel ? 60 : 0), pistonTough: P.pistons.tough,
    gasketP: P.gasket.bar * P.studs.hold * 1e5 * (diesel ? 1.5 : 1), blockP: P.block.bar * 1e5 * (diesel ? 1.5 : 1), crankTq: 1500 * size * (b.stroke / 86) * P.crank.tq * (diesel ? 1.6 : 1), crankRpm,
    floatRpm, interference: P.cam.breath * P.head.breath > 0.93 || b.compression > 9.5 ? 1 : 0, valveT: P.valves.tempC + 273, bearingN: 62e3 * size * P.bearings.load * (diesel ? 1.6 : 1), exManT: P.headers.tempC + 273,
    radiator: 1750 * litres ** 0.8 * P.radiator.k, oilCool: P.oiling.cool, oilPump: P.oiling.pump, heatCap: 12000 + 9000 * litres,
    exLevel: P.exhaust.lvl, inLevel: 0.34 * P.airbox.lvl * P.manifold.lvl, mechLevel: 0.18 * (P.head.cams ? 1 : 1.15) * (P.block.kgL < 35 ? 1.15 : 1), gearWhine: P.gearbox.whine ?? 0,
    block1: 850 * (3 / Math.max(0.5, litres)) ** 0.18, block2: 1900 * (3 / Math.max(0.5, litres)) ** 0.18, block3: 3600 * (3 / Math.max(0.5, litres)) ** 0.12, slap: P.pistons.slap,
    mass, cda: P.body.cda, finalDrive, tyreR: P.body.r, grip: P.tyres.mu, drive: P.body.drive,
    shiftTime: P.gearbox.time, clutchTq: P.clutch.nm ?? P.clutch.perL * litres, gearboxTq: P.gearbox.nm, squeal: P.tyres.squeal, pedalTime: b.manifold === 'itb' ? 0.13 : 0.18,
  };
  const cost = Object.values(P).reduce((s, p) => s + p.cost, 0) - P.body.cost - P.fuel.cost;
  return { params, cyl, exhaust, gears: P.gearbox.r,
    info: { build: b, parts: P, cyls, litres, each, safeRpm, limitedBy, limits, revLimit, idle, redline, engineKg, mass, cost, finalDrive, warnings: warnings(b, P, { safeRpm, revLimit, litres, diesel, floatRpm, turbo, boosted, redline }) } };
}

// Things a good engine builder would say before you start it.
function warnings(b, P, x) {
  const w = [];
  if (x.diesel && b.compression < 15) w.push('Diesel needs at least 15:1 compression to light itself. This will not start.');
  if (!x.diesel && b.compression > 14.5) w.push(`${b.compression}:1 is diesel territory. Expect heavy knock on ${P.fuel.name}.`);
  if (x.revLimit > x.floatRpm) w.push(`The valves float at ${Math.round(x.floatRpm / 50) * 50} rpm, below your rev limit.`);
  if (x.boosted && P.manifold.bar < b.boost) w.push(`The ${P.manifold.name.toLowerCase()} manifold splits at about ${P.manifold.bar} bar of boost.`);
  if (x.boosted && P.intercooler.id === 'none' && b.boost > 0.5) w.push('No intercooler: hot charge air makes knock far more likely.');
  if (x.turbo) {
    const need = x.litres * 1e-3 * 1.15 * x.redline / 120 * (1 + b.boost);
    if (need > x.turbo.flow * x.turbo.n * 1.15) w.push(`${x.turbo.name} is too small for ${b.boost} bar on ${x.litres.toFixed(1)} L. It will overspeed.`);
    if (x.turbo.pr < 1 + b.boost) w.push('This turbo cannot reach the boost you asked for, and will overspeed trying.');
  }
  if (b.antiLag && !x.turbo) w.push('Anti-lag only does something with a turbo.');
  if (b.antiLag > 0 && P.headers.tempC < 1000) w.push('Anti-lag will cook this manifold. Inconel lasts much longer.');
  if (b.lambda > 1.02 && x.boosted) w.push('A lean mixture under boost melts pistons.');
  if (b.airbox === 'open') w.push('No air filter: loud, but only for show.');
  return w;
}

// Parameters that can change while it runs, without rebuilding the engine.
export const LIVE = new Set(['idle', 'revLimit', 'softCut', 'lambda', 'spark', 'knockCtl', 'boostBar', 'twoStep', 'twoStepRpm', 'antiLag', 'flatShift', 'crackle', 'ambT', 'ambP',
  'camRpm', 'finalDrive', 'blowerBar', 'octane', 'fuelMax', 'nitrousW', 'radiator', 'grip', 'squeal', 'clutchTq', 'inletLoss', 'ramEff', 'hotInlet', 'backPressure', 'manifoldP']);
