type Fn = (...a: any[]) => void;
export class Events {
  private m = new Map<string, Fn[]>();
  on(ev: string, fn: Fn) { if (!this.m.has(ev)) this.m.set(ev, []); this.m.get(ev)!.push(fn); }
  emit(ev: string, ...a: any[]) { const l = this.m.get(ev); if (l) for (const f of l) f(...a); }
}
