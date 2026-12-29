// Renders the game's sound to a WAV and prints its levels. node tools/listen.mjs out.wav
import { createServer } from 'vite';
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
let pw; try { pw = createRequire(import.meta.url)('playwright'); } catch { pw = createRequire('/opt/node22/lib/node_modules/')('playwright'); }
const srv = await createServer({ server: { port: 0, hmr: false, watch: null }, logLevel: 'error' }); await srv.listen(); const b = await pw.chromium.launch(), p = await b.newPage(); await p.route('**/blank', (r) => r.fulfill({ contentType: 'text/html', body: '' })); const base = `http://localhost:${srv.httpServer.address().port}`; await p.goto(base + '/blank');
const r = await p.evaluate(async (base) => {
  const { FireAudio } = await import(base + '/src/audio/Audio.ts'), S = 22, rate = 44100, c = new OfflineAudioContext(2, S * rate, rate), a = new FireAudio(); a.start(c);
  // night air, strike at 2 s, throw at 4 s, landing at 4.8 s, the fire grows from 5 s, water at 19.5 s
  const once = [[2, () => a.strike()], [4, () => a.toss()], [4.8, () => a.tick(2)], [19.5, () => a.steam(12)]];
  for (let k = 1; k < S * 20; k++) { const t = k / 20; c.suspend(t).then(() => { while (once.length && t >= once[0][0]) once.shift()[1](); const g = t < 5 || t > 19.5 ? 0 : Math.min(1, (t - 5) / 9); a.update(0.05, { power: g ** 1.6 * 0.8, glow: g * 0.6, kind: 0, dist: 2.4, pan: 0, wind: 0.8 }); c.resume(); }); }
  const buf = await c.startRendering(), L = buf.getChannelData(0), R = buf.getChannelData(1), out = new Int16Array(L.length * 2); for (let i = 0; i < L.length; i++) { out[i * 2] = Math.max(-1, Math.min(1, L[i])) * 32767; out[i * 2 + 1] = Math.max(-1, Math.min(1, R[i])) * 32767; }
  const lev = (x, y) => { let s = 0, m = 0; for (let i = x * rate | 0; i < (y * rate | 0); i++) { s += L[i] ** 2; m = Math.max(m, Math.abs(L[i])); } return `${(10 * Math.log10(s / ((y - x) * rate) + 1e-12)).toFixed(1)} dB rms, peak ${m.toFixed(2)}`; };
  const u = new Uint8Array(out.buffer); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return { data: btoa(s), rate, lev: { night: lev(0.5, 2), strike: lev(2, 3), toss: lev(4, 4.4), small: lev(7, 9), full: lev(15, 19), water: lev(19.5, 20.2), after: lev(21, 22) } };
}, base);
const d = Buffer.from(r.data, 'base64'), h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + d.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22); h.writeUInt32LE(r.rate, 24); h.writeUInt32LE(r.rate * 4, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(d.length, 40); writeFileSync(process.argv[2] ?? 'burn.wav', Buffer.concat([h, d])); console.log(r.lev); await b.close(); process.exit(0);
