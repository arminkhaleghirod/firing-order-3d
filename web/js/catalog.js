// The parts you can fit. Numbers next to a part are what the simulation uses: strengths are relative
// to a mass-produced part of the same size unless a unit is given. Prices are rough US dollars.
const opt = (id, name, cost, note, props) => ({ id, name, cost, note, ...props });

export const PARTS = {
  // ---- bottom end
  block: { group: 'Bottom end', name: 'Block', mesh: 'block', options: [
    opt('iron', 'Cast iron', 900, 'Heavy, cheap and hard to split.', { bar: 170, kgL: 46, color: 0x4a4d50 }),
    opt('open', 'Aluminum, open deck', 1400, 'Light and cools well. Cylinder walls wander under boost.', { bar: 118, kgL: 27, color: 0xa9adb1 }),
    opt('closed', 'Aluminum, closed deck', 2600, 'Light, with braced cylinder walls.', { bar: 178, kgL: 29, color: 0xb6babd }),
    opt('cgi', 'Compacted graphite iron', 4200, 'Iron that is nearly twice as strong, so walls can be thinner.', { bar: 245, kgL: 38, color: 0x3c3f42 }),
    opt('billet', 'Billet aluminum', 11500, 'Machined from one solid lump. For four-figure power.', { bar: 330, kgL: 34, color: 0xc9ced3 })] },
  crank: { group: 'Bottom end', name: 'Crankshaft', mesh: 'crank', options: [
    opt('cast', 'Cast iron', 350, 'Fine for a standard engine.', { tq: 1, rpm: 8000, rot: 1 }),
    opt('forged', 'Forged 4340 steel', 1300, 'The usual upgrade.', { tq: 2.1, rpm: 9800, rot: 1 }),
    opt('knife', 'Forged, knife-edged', 2300, 'Counterweights trimmed to spin up faster.', { tq: 2.0, rpm: 11000, rot: 0.72 }),
    opt('billet', 'Billet steel', 4200, 'The strongest crank money can buy.', { tq: 3.6, rpm: 19500, rot: 0.78 })] },
  rods: { group: 'Bottom end', name: 'Connecting rods', mesh: 'rods', options: [
    opt('cast', 'Cast iron', 120, 'Found in old, slow engines. Snaps without warning.', { pull: 0.68, push: 0.7, kg: 1.1 }),
    opt('powder', 'Powdered metal', 220, 'What most new cars use.', { pull: 1, push: 1, kg: 1 }),
    opt('forged', 'Forged steel I-beam', 480, 'Handles mild boost.', { pull: 1.4, push: 1.5, kg: 1.05 }),
    opt('hbeam', '4340 H-beam', 850, 'The tuner standard for big turbo builds.', { pull: 1.9, push: 2.2, kg: 1.02 }),
    opt('alu', 'Aluminum', 1100, 'Cushions the hit in drag engines. Stretches, so it hates high revs.', { pull: 1.25, push: 2.3, kg: 0.58 }),
    opt('ti', 'Titanium', 3800, 'Almost half the weight, for very high revs.', { pull: 2.1, push: 1.9, kg: 0.6 }),
    opt('300m', 'Billet 300M steel', 3200, 'Top-fuel grade steel.', { pull: 2.7, push: 3.4, kg: 1.0 })] },
  rodBolts: { group: 'Bottom end', name: 'Rod bolts', mesh: 'rods', options: [
    opt('stock', 'Factory bolts', 20, 'Usually the first thing to go at high revs.', { pull: 1.08 }),
    opt('arp2000', 'ARP 2000', 130, 'Cheap insurance.', { pull: 1.95 }),
    opt('ca625', 'Custom Age 625+', 420, 'Stronger than any rod they hold.', { pull: 3 })] },
  pistons: { group: 'Bottom end', name: 'Pistons', mesh: 'pistons', options: [
    opt('cast', 'Cast aluminum', 160, 'Brittle. Knock breaks the ring lands.', { bar: 104, tempC: 345, tough: 0.5, kg: 1.0, slap: 0, color: 0x9b9d9c }),
    opt('hyper', 'Hypereutectic', 280, 'Cast with extra silicon: harder and hotter, still brittle.', { bar: 124, tempC: 368, tough: 0.7, kg: 0.98, slap: 0, color: 0xa7a9a8 }),
    opt('f4032', 'Forged 4032', 620, 'Forged, with silicon. Tight and quiet for the street.', { bar: 178, tempC: 420, tough: 1.7, kg: 0.95, slap: 0.12, color: 0xb9bcbe }),
    opt('f2618', 'Forged 2618', 850, 'Takes serious boost and some knock. Rattles until it warms up.', { bar: 230, tempC: 465, tough: 3, kg: 0.95, slap: 0.45, color: 0xc4c7c9 }),
    opt('billet', 'Billet, coated crown', 2400, 'Lightest and toughest, with a ceramic heat shield.', { bar: 300, tempC: 530, tough: 4, kg: 0.72, slap: 0.4, color: 0x6d6a5e })] },
  bearings: { group: 'Bottom end', name: 'Bearings', mesh: 'crank', options: [
    opt('stock', 'Aluminum bi-metal', 60, 'Standard fit.', { load: 1 }),
    opt('tri', 'Tri-metal', 160, 'More load, a bit less forgiving of dirt.', { load: 1.8 }),
    opt('coated', 'Coated race', 420, 'Survives a moment without oil.', { load: 2.9 })] },
  oiling: { group: 'Bottom end', name: 'Oil system', mesh: 'sump', options: [
    opt('stock', 'Wet sump', 120, 'Standard pump and pan.', { pump: 1, cool: 0 }),
    opt('hv', 'High-volume pump and cooler', 620, 'More pressure, cooler oil.', { pump: 1.3, cool: 0.5 }),
    opt('dry', 'Dry sump', 3600, 'Separate tank and scavenge pumps. Steady pressure everywhere.', { pump: 1.65, cool: 0.8 })] },

  // ---- top end
  head: { group: 'Top end', name: 'Cylinder head', mesh: 'heads', options: [
    opt('ohv', 'Pushrod, 2 valves', 700, 'Compact and torquey. Heavy valve gear limits revs.', { breath: 0.93, float: 6500, cams: 0 }),
    opt('sohc', 'Single cam, 2 valves', 850, 'Simple overhead cam.', { breath: 0.92, float: 7300, cams: 1 }),
    opt('dohc', 'Twin cam, 4 valves', 1700, 'Breathes well and revs.', { breath: 1.12, float: 8100, cams: 2 }),
    opt('dohc5', 'Twin cam, 5 valves', 2900, 'Three small inlets per cylinder. Light valves love revs.', { breath: 1.18, float: 8900, cams: 2 })] },
  porting: { group: 'Top end', name: 'Port work', mesh: 'heads', options: [
    opt('none', 'As cast', 0, 'Rough factory ports.', { breath: 1 }),
    opt('street', 'Hand ported', 700, 'Smoothed and matched.', { breath: 1.1 }),
    opt('cnc', 'CNC ported, big valves', 2200, 'Full race ports.', { breath: 1.22 })] },
  cam: { group: 'Top end', name: 'Camshaft', mesh: 'cams', options: [
    opt('eco', 'Economy', 180, 'Short and gentle. Smooth idle, runs out of breath early.', { evo: 136, evc: 366, ivo: 354, ivc: 574, breath: 0.88, accel: 1.06, peak: 0.86 }),
    opt('street', 'Street', 240, 'Factory sporty.', { evo: 126, evc: 376, ivo: 344, ivc: 590, breath: 1, accel: 1, peak: 1 }),
    opt('sport', 'Sport, 272°', 420, 'A little lump at idle, more at the top.', { evo: 118, evc: 384, ivo: 336, ivc: 600, breath: 1.08, accel: 0.96, peak: 1.1 }),
    opt('race', 'Race, 292°', 780, 'Shakes at idle, wakes up high.', { evo: 110, evc: 394, ivo: 326, ivc: 612, breath: 1.18, accel: 0.92, peak: 1.22 }),
    opt('drag', 'Drag, 310°', 1100, 'Barely idles. All top end.', { evo: 104, evc: 400, ivo: 320, ivc: 622, breath: 1.25, accel: 0.89, peak: 1.32 }),
    opt('switch', 'Switching profiles', 1900, 'Street lobes low down, race lobes up high. Listen for the change.', { evo: 126, evc: 376, ivo: 344, ivc: 590, breath: 1, accel: 0.95, peak: 1.2, high: 'race' })] },
  springs: { group: 'Top end', name: 'Valve springs', mesh: 'springs', options: [
    opt('weak', 'Worn single', 15, 'Tired junkyard springs. The valves float early.', { rpm: 0.84 }),
    opt('stock', 'Single', 80, 'Standard springs.', { rpm: 1 }),
    opt('beehive', 'Beehive', 260, 'Lighter at the top, so it reacts faster.', { rpm: 1.1 }),
    opt('dual', 'Dual', 390, 'Two springs in one.', { rpm: 1.24 }),
    opt('dualti', 'Dual, titanium retainers', 760, 'Strong and light.', { rpm: 1.38 }),
    opt('air', 'Pneumatic', 14000, 'Compressed nitrogen in place of springs, as in Formula 1.', { rpm: 2.65 })] },
  valves: { group: 'Top end', name: 'Valves', mesh: 'springs', options: [
    opt('steel', 'Stainless steel', 140, 'Standard valves.', { tempC: 930, rpm: 1 }),
    opt('inconel', 'Sodium-filled Inconel', 620, 'Stays strong when red hot. For boost and anti-lag.', { tempC: 1080, rpm: 0.98 }),
    opt('ti', 'Titanium', 1500, 'Light, for revs. Not fond of heat.', { tempC: 910, rpm: 1.1 })] },
  gasket: { group: 'Top end', name: 'Head gasket', mesh: 'heads', options: [
    opt('comp', 'Composite', 40, 'Blows when you add boost.', { bar: 98 }),
    opt('mls', 'Multi-layer steel', 160, 'The modern standard.', { bar: 145 }),
    opt('copper', 'Copper with O-rings', 520, 'Race sealing.', { bar: 235 })] },
  studs: { group: 'Top end', name: 'Head studs', mesh: 'heads', options: [
    opt('tty', 'Factory bolts', 45, 'Stretch once, then replaced.', { hold: 1 }),
    opt('arp', 'ARP 2000 studs', 220, 'Clamp harder and evenly.', { hold: 1.25 }),
    opt('l19', 'L19 studs', 620, 'Maximum clamp load.', { hold: 1.55 })] },

  // ---- air
  airbox: { group: 'Air', name: 'Air intake', mesh: 'intakePipe', options: [
    opt('stock', 'Factory airbox', 60, 'Quiet, and fed from the grille.', { ram: 0.2, hot: 0.3, loss: 3200, duct: 0.6, lvl: 0.75 }),
    opt('short', 'Short ram', 140, 'Loud and free-flowing, but it breathes hot engine-bay air.', { ram: 0, hot: 0.95, loss: 900, duct: 0.26, lvl: 1.25 }),
    opt('cold', 'Cold air', 260, 'A long pipe to the cool air behind the bumper.', { ram: 0.3, hot: 0.08, loss: 1200, duct: 0.72, lvl: 1.05 }),
    opt('ramair', 'Ram-air scoop', 520, 'Faces the wind and turns speed into pressure. Does nothing at a standstill.', { ram: 0.88, hot: 0.04, loss: 900, duct: 0.46, lvl: 1.1 }),
    opt('open', 'Open stacks, no filter', 190, 'Zero restriction, zero protection.', { ram: 0.05, hot: 0.8, loss: 150, duct: 0.12, lvl: 1.45 })] },
  manifold: { group: 'Air', name: 'Intake manifold', mesh: 'manifold', options: [
    opt('plastic', 'Molded plastic', 160, 'Light and cool. Splits under boost.', { runner: 0.36, plenum: 1.4, throttle: 1, bar: 1.15, lvl: 0.9 }),
    opt('long', 'Long runner, cast', 380, 'Tuned for torque low down.', { runner: 0.43, plenum: 1.3, throttle: 1, bar: 2.8, lvl: 0.95 }),
    opt('short', 'Short runner, sheet metal', 820, 'Big plenum, tuned for the top end.', { runner: 0.2, plenum: 2.4, throttle: 1.2, bar: 2.7, lvl: 1.05 }),
    opt('itb', 'Individual throttle bodies', 3200, 'One throttle per cylinder. Sharp response and a wonderful noise.', { runner: 0.24, plenum: 0.8, throttle: 1.6, bar: 1.5, lvl: 1.6 }),
    opt('billet', 'Billet plenum', 2600, 'Holds as much boost as you can make.', { runner: 0.22, plenum: 2.6, throttle: 1.35, bar: 5.5, lvl: 1 })] },
  induction: { group: 'Air', name: 'Boost', mesh: 'boost', options: [
    opt('na', 'Naturally aspirated', 0, 'No boost. Instant response.', { blow: 0 }),
    opt('t28', 'Small turbo, 46 mm', 900, 'Boost almost at once, out of puff above 270 hp.', { blow: 1, n: 1, flow: 0.21, pr: 2.7, j: 1.5e-5, rpm: 190000, size: 0.75 }),
    opt('t35', 'Medium turbo, 58 mm', 1500, 'Good for 450 hp.', { blow: 1, n: 1, flow: 0.35, pr: 3.2, j: 3.4e-5, rpm: 160000, size: 0.95 }),
    opt('t67', 'Large turbo, 67 mm', 2200, 'Good for 750 hp. Wait for it.', { blow: 1, n: 1, flow: 0.58, pr: 3.8, j: 9e-5, rpm: 135000, size: 1.2 }),
    opt('t88', 'Huge turbo, 88 mm', 3900, 'Good for 1,400 hp. Nothing, nothing, everything.', { blow: 1, n: 1, flow: 1.08, pr: 4.8, j: 3.2e-4, rpm: 102000, size: 1.55 }),
    opt('twin', 'Twin turbo, 2 × 46 mm', 2000, 'Two small ones spool like one small one, with twice the air.', { blow: 1, n: 2, flow: 0.21, pr: 2.7, j: 1.5e-5, rpm: 190000, size: 0.75 }),
    opt('twinbig', 'Twin turbo, 2 × 67 mm', 4600, 'Good for 1,500 hp.', { blow: 1, n: 2, flow: 0.58, pr: 3.8, j: 9e-5, rpm: 135000, size: 1.15 }),
    opt('quad', 'Quad turbo, 4 × 58 mm', 9800, 'For very large engines and very bad ideas.', { blow: 1, n: 4, flow: 0.35, pr: 3.2, j: 3.4e-5, rpm: 160000, size: 0.9 }),
    opt('roots', 'Roots supercharger', 3200, 'Whines from idle. Boost at once, but it heats the air.', { blow: 2 }),
    opt('screw', 'Twin-screw supercharger', 4400, 'Like a Roots, but cooler and more efficient.', { blow: 3 }),
    opt('centri', 'Centrifugal supercharger', 3000, 'Belt-driven compressor. Boost climbs with revs.', { blow: 4 })] },
  intercooler: { group: 'Air', name: 'Intercooler', mesh: 'intercooler', options: [
    opt('none', 'None', 0, 'Hot air straight in. Knock is waiting.', { eff: 0, water: 0 }),
    opt('small', 'Side-mount', 260, 'Factory size. Works better as you speed up.', { eff: 0.55, water: 0 }),
    opt('front', 'Front-mount', 620, 'Big core in the airflow.', { eff: 0.76, water: 0 }),
    opt('race', 'Race front-mount', 1300, 'Bar-and-plate, as large as fits.', { eff: 0.86, water: 0 }),
    opt('ice', 'Water-to-air', 1800, 'Works standing still, but soaks up heat on long pulls.', { eff: 0.92, water: 1 })] },
  bov: { group: 'Air', name: 'Blow-off valve', mesh: 'boost', options: [
    opt('none', 'None', 0, 'Air slams back through the compressor. Flutters, and wears the turbo.', { bov: 0 }),
    opt('recirc', 'Recirculating', 120, 'Quiet factory style.', { bov: 1 }),
    opt('open', 'Vented', 210, 'Psssh.', { bov: 2 })] },

  // ---- fuel
  fuel: { group: 'Fuel', name: 'Fuel', options: [
    opt('87', 'Regular 87', 3, 'Knocks easily.', { oct: 87, lhv: 44e6, afr: 14.7, cool: 12 }),
    opt('93', 'Premium 93', 4, 'Pump premium.', { oct: 93, lhv: 44e6, afr: 14.7, cool: 12 }),
    opt('100', 'Track 100', 9, 'Unleaded race fuel.', { oct: 100, lhv: 43.8e6, afr: 14.6, cool: 13 }),
    opt('e85', 'E85', 3, 'Cools the charge and resists knock. Needs a third more fuel flow.', { oct: 108, lhv: 29.5e6, afr: 9.8, cool: 36 }),
    opt('116', 'Leaded 116', 18, 'For very high boost.', { oct: 116, lhv: 43.2e6, afr: 14.5, cool: 13 }),
    opt('meth', 'Methanol', 6, 'Barely knocks and runs cold. Drinks more than double.', { oct: 120, lhv: 20e6, afr: 6.47, cool: 70 }),
    opt('diesel', 'Diesel', 4, 'Lights itself from heat alone. Needs at least 15:1 compression.', { oct: 100, lhv: 42.8e6, afr: 14.5, cool: 0, diesel: 1 })] },
  fuelSystem: { group: 'Fuel', name: 'Injectors and pump', mesh: 'fuelRail', options: [
    opt('stock', 'Factory', 200, 'Enough for the standard engine and little more.', { perL: 8.5e-3 }),
    opt('s1', '550 cc, 255 lph pump', 480, 'About 500 hp on gasoline.', { flow: 0.032 }),
    opt('s2', '1,000 cc, twin pumps', 1100, 'About 1,000 hp on gasoline.', { flow: 0.066 }),
    opt('s3', '2,200 cc, triple pumps', 2400, 'About 2,200 hp on gasoline.', { flow: 0.15 }),
    opt('mech', 'Mechanical race pump', 5200, 'As much as you want.', { flow: 0.42 })] },
  nitrous: { group: 'Fuel', name: 'Nitrous', mesh: 'nitrous', options: [
    opt('none', 'None', 0, '', { hp: 0 }),
    opt('n50', '50 hp shot', 480, 'Mild, and safe for most engines.', { hp: 50 }),
    opt('n100', '100 hp shot', 560, 'Check your pistons.', { hp: 100 }),
    opt('n200', '200 hp shot', 820, 'Forged parts only.', { hp: 200 }),
    opt('n400', '400 hp shot', 1500, 'Used low in the rev range, this bends rods.', { hp: 400 })] },

  // ---- exhaust
  headers: { group: 'Exhaust', name: 'Manifold', mesh: 'headers', options: [
    opt('log', 'Cast iron log', 180, 'Short, heavy and tough. Runners bump into each other.', { len: 0.26, spread: 0.5, dia: 0.90, tempC: 950, breath: 0.94 }),
    opt('stock', 'Factory tubular', 320, 'A fair compromise.', { len: 0.5, spread: 0.22, dia: 0.97, tempC: 900, breath: 1 }),
    opt('unequal', 'Unequal length', 520, 'One side runs much longer. That off-beat boxer rumble.', { len: 0.5, spread: 0.2, dia: 1, tempC: 900, uneven: 0.85, breath: 1 }),
    opt('equal', 'Equal length 4-1', 980, 'Every pulse arrives evenly spaced. Smooth, high scream.', { len: 0.62, spread: 0.01, dia: 1.06, tempC: 900, breath: 1.05 }),
    opt('inconel', 'Inconel, equal length', 5200, 'Glows happily all day. Built for anti-lag.', { len: 0.5, spread: 0.01, dia: 1.06, tempC: 1040, breath: 1.05 })] },
  exhaust: { group: 'Exhaust', name: 'Exhaust system', mesh: 'exhaust', options: [
    opt('stock', 'Factory, with catalyst', 300, 'Quiet and restrictive.', { back: 24e3, cat: 1, lvl: 0.6, steep: 0.7, noise: 0.7, bare: 0, air: 7000, pipes: [[1.2, 0.86, 6000, 0.95], [0.5, 2.2, 1500, 0.86], [0.9, 0.86, 5500, 0.95], [0.5, 2.6, 1500, 0.88], [0.4, 0.86, 6500, 0.96]] }),
    opt('sport', 'Sport, high-flow catalyst', 850, 'Freer and deeper.', { back: 13e3, cat: 0.4, lvl: 0.82, steep: 0.9, noise: 0.9, bare: 0, air: 10000, pipes: [[1.3, 1, 8000, 0.97], [0.9, 0.97, 7000, 0.97], [0.5, 2.15, 2600, 0.93], [0.7, 0.95, 7000, 0.97]] }),
    opt('chamber', 'Chambered mufflers', 640, 'Deep and loud, the classic V8 street sound.', { back: 12e3, cat: 0, lvl: 1, steep: 0.95, noise: 1, bare: 0.15, air: 10500, pipes: [[1.4, 1, 9000, 0.97], [0.35, 2.4, 3600, 0.94], [0.25, 1.9, 4200, 0.95], [0.8, 1, 8000, 0.97]] }),
    opt('straight', 'Straight-through', 760, 'One absorber, otherwise open.', { back: 6e3, cat: 0, lvl: 1.2, steep: 1.15, noise: 1.05, bare: 0.4, air: 12000, pipes: [[1.1, 1.05, 11000, 0.98], [0.32, 1.9, 5500, 0.95], [0.5, 1.03, 11000, 0.98]] }),
    opt('open', 'Open headers', 120, 'No exhaust at all. Wear ear plugs.', { back: 1.5e3, cat: 0, lvl: 1.9, steep: 1.35, noise: 1.3, bare: 1, air: 15000, pipes: [[0.4, 1.2, 15000, 0.99], [0.25, 1.22, 15000, 0.99]] })] },
  crossover: { group: 'Exhaust', name: 'Pipes', mesh: 'exhaust', options: [
    opt('single', 'All into one', 0, 'Every cylinder shares one pipe.', { split: 0, mix: 0 }),
    opt('dual', 'True duals', 260, 'Each bank keeps to itself.', { split: 1, mix: 0 }),
    opt('h', 'Duals with H-pipe', 340, 'A small bridge evens out the beat.', { split: 1, mix: 0.25 }),
    opt('x', 'Duals with X-pipe', 420, 'Banks cross over. Higher and smoother.', { split: 1, mix: 0.55 })] },

  // ---- cooling and drivetrain
  radiator: { group: 'Car', name: 'Radiator', mesh: 'radiator', options: [
    opt('stock', 'Factory', 180, 'Matched to the standard engine.', { k: 1 }),
    opt('alu', 'Aluminum, dual pass', 420, 'Half as much cooling again.', { k: 1.6 }),
    opt('race', 'Race, twin fans', 1100, 'For long, hot sessions.', { k: 2.6 })] },
  flywheel: { group: 'Car', name: 'Flywheel', mesh: 'flywheel', options: [
    opt('stock', 'Cast iron', 120, 'Smooth to drive.', { j: 1 }),
    opt('light', 'Lightened steel', 380, 'Revs climb and fall faster.', { j: 0.5 }),
    opt('ultra', 'Aluminum', 640, 'Snaps up and down. Easy to stall.', { j: 0.26 })] },
  clutch: { group: 'Car', name: 'Clutch', mesh: 'flywheel', options: [
    opt('stock', 'Factory', 220, 'Holds about a third more than the standard engine makes.', { perL: 135 }),
    opt('s1', 'Stage 1', 420, 'Holds 550 Nm.', { nm: 550 }),
    opt('s3', 'Stage 3 ceramic', 780, 'Holds 850 Nm.', { nm: 850 }),
    opt('twin', 'Twin disc', 1900, 'Holds 1,500 Nm.', { nm: 1500 }),
    opt('carbon', 'Triple carbon', 5200, 'Holds 3,000 Nm.', { nm: 3000 })] },
  gearbox: { group: 'Car', name: 'Gearbox', options: [
    opt('m5', '5-speed manual', 900, 'Takes 480 Nm.', { r: [3.55, 2.06, 1.4, 1.03, 0.82], time: 0.27, nm: 480 }),
    opt('m6', '6-speed manual', 1800, 'Takes 750 Nm.', { r: [3.36, 2.1, 1.49, 1.15, 0.93, 0.76], time: 0.2, nm: 750 }),
    opt('seq', '6-speed sequential', 9500, 'Straight-cut gears that whine. Shifts in a blink. Takes 1,300 Nm.', { r: [2.92, 2.05, 1.56, 1.24, 1.02, 0.86], time: 0.045, nm: 1300, whine: 0.9 }),
    opt('dct', '8-speed dual clutch', 8200, 'No gap between gears. Takes 1,000 Nm.', { r: [3.9, 2.5, 1.77, 1.35, 1.07, 0.87, 0.72, 0.6], time: 0.06, nm: 1000 }),
    opt('drag', '4-speed drag', 7800, 'Four big gears. Takes 3,000 Nm.', { r: [2.6, 1.75, 1.28, 1], time: 0.05, nm: 3000, whine: 0.5 })] },
  body: { group: 'Car', name: 'Car', options: [
    opt('hatch', 'Hot hatch', 9000, '1,070 kg without the engine, front drive.', { kg: 1070, cda: 0.68, drive: 0, r: 0.31, shape: 'hatch' }),
    opt('coupe', 'Sports coupe', 14000, '1,230 kg without the engine, rear drive.', { kg: 1230, cda: 0.62, drive: 1, r: 0.325, shape: 'coupe' }),
    opt('muscle', 'Muscle car', 15000, '1,430 kg without the engine, rear drive.', { kg: 1430, cda: 0.80, drive: 1, r: 0.345, shape: 'muscle' }),
    opt('rally', 'Rally sedan', 16000, '1,190 kg without the engine, all-wheel drive.', { kg: 1190, cda: 0.74, drive: 2, r: 0.32, shape: 'rally' }),
    opt('super', 'Supercar', 60000, '1,180 kg without the engine, all-wheel drive.', { kg: 1180, cda: 0.64, drive: 2, r: 0.35, shape: 'super' }),
    opt('track', 'Track car', 28000, '560 kg without the engine, rear drive.', { kg: 560, cda: 0.72, drive: 1, r: 0.31, shape: 'track' }),
    opt('streamliner', 'Salt-flat streamliner', 90000, 'Built only to go fast in a straight line.', { kg: 900, cda: 0.24, drive: 1, r: 0.36, shape: 'streamliner' })] },
  tyres: { group: 'Car', name: 'Tires', options: [
    opt('eco', 'Economy', 300, 'Smoke easily.', { mu: 0.82, squeal: 1.2 }),
    opt('sport', 'Sport', 800, 'Good road tires.', { mu: 1.02, squeal: 1 }),
    opt('semi', 'Semi-slick', 1300, 'Track-day rubber.', { mu: 1.22, squeal: 0.8 }),
    opt('slick', 'Slick', 2200, 'Dry race tires.', { mu: 1.5, squeal: 0.5 }),
    opt('drag', 'Drag slick', 1900, 'Sticky and soft. For launching hard.', { mu: 2.1, squeal: 0.35 })] },
};
export const GROUPS = ['Bottom end', 'Top end', 'Air', 'Fuel', 'Exhaust', 'Car'];

export const pick = (part, id) => PARTS[part].options.find((o) => o.id === id) ?? PARTS[part].options[0];
