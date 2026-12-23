// Autosave to localStorage. If storage is blocked the game still runs, just without saving.
const KEY = 'torquelab.v1';
export const store = {
  ok: true, data: {}, erased: false,
  load() {
    try {
      const raw = localStorage.getItem(KEY);
      const d = raw ? JSON.parse(raw) : {};
      this.data = d && typeof d === 'object' && !Array.isArray(d) ? d : {};
      localStorage.setItem(KEY + '.probe', '1'); localStorage.removeItem(KEY + '.probe');
    } catch { this.ok = false; }
    return this.data;
  },
  save(data) {
    if (this.erased) return false;
    this.data = data;
    try { localStorage.setItem(KEY, JSON.stringify(data)); this.ok = true; } catch { this.ok = false; }
    return this.ok;
  },
  erase() {
    this.erased = true;
    try { localStorage.removeItem(KEY); } catch { /* nothing was stored */ }
  },
};
export const num = (v, lo, hi, d) => (typeof v === 'number' && isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
