// What broke, in plain words. The order matches `enum class Fail` in sim/engine.hpp.
const kN = (n) => `${(n / 1000).toFixed(0)} kN`, bar = (p) => `${(p / 1e5).toFixed(p < 5e5 ? 1 : 0)} bar`, C = (k) => `${Math.round(k - 273)} °C`, rpm = (n) => `${(Math.round(n / 10) * 10).toLocaleString('en-US')} rpm`, nm = (n) => `${Math.round(n)} Nm`;
const f = (id, part, title, why, fix) => ({ id, part, title, why, fix });

export const FAILURES = [
  f('none', '', '', () => '', ''),
  f('rodSnap', 'rods', 'Threw a rod', (e) => `Rod ${e.cyl + 1} was pulled apart at the top of its stroke. At ${rpm(e.rpm)} the piston tugged with ${kN(e.value)}, and the rod is good for ${kN(e.limit)}.`, 'Stronger rods and rod bolts, lighter pistons, or a lower rev limit.'),
  f('rodBuckle', 'rods', 'Bent a rod', (e) => `Cylinder pressure pushed rod ${e.cyl + 1} down with ${kN(e.value)}. It buckles at ${kN(e.limit)}, and then it went through the block.`, 'Stronger rods, less boost low in the rev range, or less nitrous.'),
  f('pistonCrack', 'pistons', 'Cracked a piston', (e) => `Piston ${e.cyl + 1} broke its ring lands at ${bar(e.value)}, with a limit of ${bar(e.limit)}. Knock does most of this damage.`, 'Forged pistons, better fuel, or less ignition timing.'),
  f('pistonMelt', 'pistons', 'Melted a piston', (e) => `The crown of piston ${e.cyl + 1} reached ${C(e.value)}. It goes soft at ${C(e.limit)}.`, 'Richer mixture, bigger injectors, better cooling of the charge, or tougher pistons.'),
  f('gasket', 'gasket', 'Blew the head gasket', (e) => `Cylinder ${e.cyl + 1} lifted the head at ${bar(e.value)}. The gasket and studs hold ${bar(e.limit)}. Watch the water temperature.`, 'Multi-layer steel or copper gasket, and stronger studs.'),
  f('valveBent', 'springs', 'Valve met piston', (e) => `At ${rpm(e.value)} the springs could not close the valves of cylinder ${e.cyl + 1} in time. They float from ${rpm(e.limit)}, and the piston was in the way.`, 'Stiffer springs, lighter valves, or a lower rev limit.'),
  f('valveBurnt', 'valves', 'Burnt an exhaust valve', (e) => `Exhaust gas at ${C(e.value)} ate the edge of a valve in cylinder ${e.cyl + 1}. These last up to ${C(e.limit)}.`, 'Inconel valves, richer mixture, or less anti-lag.'),
  f('bearing', 'bearings', 'Spun a bearing', (e) => `The oil film gave up under ${kN(e.value)} at ${rpm(e.rpm)}. With the oil pressure it had, it could carry ${kN(e.limit)}.`, 'Better bearings, a stronger oil pump, or an oil cooler.'),
  f('crank', 'crank', 'Snapped the crankshaft', (e) => `Twisted by ${nm(e.value)} per cylinder at ${rpm(e.rpm)}. It is rated for ${nm(e.limit)}.`, 'A forged or billet crankshaft.'),
  f('block', 'block', 'Split the block', (e) => `Cylinder pressure reached ${bar(e.value)}. The block holds ${bar(e.limit)}.`, 'A stronger block, or less boost.'),
  f('turbo', 'induction', 'Burst the turbo', (e) => e.value > e.limit * 0.98 ? `The shaft hit ${rpm(e.value)}. It is good for ${rpm(e.limit)}.` : `The turbine ran far too hot for its bearings.`, 'A bigger turbo so it does not have to spin as fast, less boost, or milder anti-lag.'),
  f('manifold', 'manifold', 'Split the intake manifold', (e) => `${bar(e.value)} of boost, and the manifold holds ${bar(e.limit)}. The boost now goes into the engine bay.`, 'A cast, sheet metal or billet manifold.'),
  f('exManifold', 'headers', 'Cracked the exhaust manifold', (e) => `It glowed at ${C(e.value)} and cracks from ${C(e.limit)}. That ticking is exhaust leaking out.`, 'Inconel, less anti-lag, or a richer mixture.'),
  f('overheat', 'radiator', 'Overheated and seized', (e) => `The water boiled away at ${C(e.value)}.`, 'A bigger radiator, more airflow, or shorter pulls.'),
  f('clutch', 'clutch', 'Burnt the clutch', (e) => `It slipped until it reached ${C(e.value)}. There is no drive left.`, 'A clutch that holds more torque.'),
  f('gearbox', 'gearbox', 'Broke the gearbox', (e) => `${nm(e.value)} went in. The gears hold ${nm(e.limit)}.`, 'A stronger gearbox, or softer launches.'),
];
