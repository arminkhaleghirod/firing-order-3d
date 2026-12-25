// Compiles sim/ to web/sim.wasm. Needs Zig: `pip install ziglang`, or zig on the PATH.
import { spawnSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = ['c++', '--target=wasm32-wasi', '-mexec-model=reactor', '-O3', '-ffast-math', '-std=c++17', '-fno-exceptions',
  '-fno-rtti', '-Wall', '-Wextra', '-Wl,--strip-all', 'sim/api.cpp', '-o', 'web/sim.wasm'];
for (const [cmd, pre] of [['zig', []], ['python', ['-m', 'ziglang']], ['python3', ['-m', 'ziglang']]]) {
  const r = spawnSync(cmd, [...pre, ...args], { cwd: root, stdio: 'inherit' });
  if (r.error) continue;                       // not installed, try the next one
  if (r.status === 0) console.log(`web/sim.wasm, ${(statSync(root + 'web/sim.wasm').size / 1024).toFixed(0)} KB`);
  process.exit(r.status ?? 1);
}
console.error('Zig not found. Install it with: pip install ziglang');
process.exit(1);
