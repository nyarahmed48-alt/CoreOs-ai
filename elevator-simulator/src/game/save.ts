import type { Simulation } from '../sim/simulation';

/** Copy plain data into an existing object graph, keeping identities and callbacks intact. */
export function restore(dst: any, src: any) {
  for (const k of Object.keys(src)) {
    const s = src[k], d = dst[k];
    if (typeof s === 'function') continue;
    if (Array.isArray(s)) { if (!Array.isArray(d) || (s.length && typeof s[0] === 'object' && d.length !== s.length)) dst[k] = s; else if (s.length && typeof s[0] === 'object') s.forEach((q, i) => restore(d[i], q)); else { d.length = 0; d.push(...s); } }
    else if (s && typeof s === 'object') { if (d && typeof d === 'object') restore(d, s); else dst[k] = s; }
    else dst[k] = s;
  }
}
export const serialize = (s: Simulation): unknown => JSON.parse(JSON.stringify(s, (_k, v) => (typeof v === 'number' && !Number.isFinite(v) ? null : v)));

const KEY = 'elevator-engineering-sim';
export interface SaveData { version: 1; when: number; mode: string; label: string; sim: unknown; career: unknown; hour: number }
/** Storage can be unavailable (private windows, sandboxed frames), so every call is guarded. */
export const Store = {
  get<T>(name: string): T | null { try { const v = localStorage.getItem(`${KEY}.${name}`); return v ? (JSON.parse(v) as T) : null; } catch { return null; } },
  set(name: string, v: unknown): boolean { try { localStorage.setItem(`${KEY}.${name}`, JSON.stringify(v)); return true; } catch { return false; } },
  remove(name: string) { try { localStorage.removeItem(`${KEY}.${name}`); } catch { /* nothing stored */ } },
  clear() { try { for (const k of Object.keys(localStorage)) if (k.startsWith(KEY)) localStorage.removeItem(k); } catch { /* nothing stored */ } },
};
