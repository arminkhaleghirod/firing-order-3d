// Shows numbers the way people where you live say them.
const US = { power: ['hp', 1.34102], torque: ['lb-ft', 0.737562], speed: ['mph', 0.621371], boost: ['psi', 14.5038], temp: ['°F', 1.8, 32], mass: ['lb', 2.20462] };
const SI = { power: ['kW', 1], torque: ['Nm', 1], speed: ['km/h', 1], boost: ['bar', 1], temp: ['°C', 1], mass: ['kg', 1] };
let set = /^en-US/.test(navigator.language) ? US : SI;
try { const s = localStorage.getItem('fo3d.units'); if (s) set = s === 'us' ? US : SI; } catch { /* private window */ }
export const isUS = () => set === US;
export function setUnits(us) { set = us ? US : SI; try { localStorage.setItem('fo3d.units', us ? 'us' : 'si'); } catch { /* private window */ } }
export const conv = (kind, v) => v * set[kind][1] + (set[kind][2] ?? 0);
export const unit = (kind) => set[kind][0];
export const num = (v, d = 0) => (Object.is(+v.toFixed(d), -0) ? 0 : v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
export const show = (kind, v, d = kind === 'boost' && !isUS() ? 2 : 0) => `${num(conv(kind, v), d)} ${unit(kind)}`;
