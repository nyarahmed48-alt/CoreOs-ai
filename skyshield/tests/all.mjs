// Runs every suite, 3 at a time (each has its own port), reporting real exit codes. Build first: npm run build
import { spawn } from 'node:child_process';
const jobs = [['smoke.mjs', 'metro', 'LOW'], ['modes.mjs'], ['ux.mjs'], ['war.mjs'], ['missile.mjs'], ['glare.mjs'], ['glare.mjs', 'light', 'LOW', '5179'], ['collapse.mjs', 'LOW', '5178'], ['phone.mjs', 'phone-small-upright,phone-upright,phone-upright-large', '5177'], ['phone.mjs', 'phone-small-sideways,phone-sideways,phone-sideways-large', '5176'], ['phone.mjs', 'tablet-upright,tablet-sideways,tablet-mini-upright', '5175'], ['ops.mjs'], ['arsenal.mjs'], ['collapse.mjs'], ['pilot.mjs'], ['fire.mjs'],
  ['cities.mjs', 'HIGH', 'metro,desert,port', '5198'], ['cities.mjs', 'HIGH', 'industrial,european,suburb', '5182'], ['cities.mjs', 'LOW', 'metro,desert,port,industrial,european,suburb', '5183']];
let failed = 0; const queue = [...jobs];
const run = ([file, ...args]) => new Promise(done => {
  const port = /^51\d\d$/.test(args.at(-1) ?? '') ? args.at(-1) : undefined; const t = Date.now(); let out = '';
  const p = spawn(process.execPath, ['tests/' + file, ...(port ? args.slice(0, -1) : args)], { env: { ...process.env, ...(port ? { PORT: port } : {}) } });
  p.stdout.on('data', d => out += d); p.stderr.on('data', d => out += d);
  p.on('close', code => { if (code) failed++; console.log(`${code ? 'FAIL' : 'PASS'} ${file} ${args.join(' ')} (${Math.round((Date.now() - t) / 1000)} s)`); if (code) console.log(out.split('\n').filter(l => /✖|ERR|rror|ASSERT/.test(l)).slice(0, 12).join('\n')); done(); });
});
await Promise.all([1, 2, 3].map(async () => { while (queue.length) await run(queue.shift()); }));
console.log(failed ? `${failed} suite(s) FAILED` : 'ALL SUITES PASS'); process.exit(failed ? 1 : 0);
