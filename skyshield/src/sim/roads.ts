import * as THREE from 'three';

export interface RNode { id: number; i: number; j: number; x: number; z: number; edges: number[]; signal: boolean; offmap: boolean; district: number; service?: boolean }
export interface REdge {
  id: number; a: number; b: number; len: number; highway: boolean; lanes: number; width: number; speed: number; bridge: boolean;
  closedDOT: boolean;   // closed by DOT barriers (civilians blocked; emergency may pass)
  blocked: number;      // debris / crater severity (blocks everyone until cleared)
  dotAssigned: boolean; name: string; service?: boolean;
}

/** Road network: grid of intersections plus highway spurs leading off-map. */
export class RoadGraph {
  nodes: RNode[] = []; edges: REdge[] = [];
  private grid = new Map<string, number>();
  version = 0; // bumps whenever closures change so route caches can invalidate

  addNode(i: number, j: number, x: number, z: number, offmap = false, district = 0): number {
    const id = this.nodes.length; this.nodes.push({ id, i, j, x, z, edges: [], signal: !offmap, offmap, district }); this.grid.set(i + ',' + j, id); return id;
  }
  node(i: number, j: number) { return this.grid.get(i + ',' + j); }
  addEdge(a: number, b: number, highway: boolean, lanes: number, width: number, name: string, bridge = false): number {
    const A = this.nodes[a], B = this.nodes[b];
    const id = this.edges.length;
    this.edges.push({ id, a, b, len: Math.hypot(A.x - B.x, A.z - B.z), highway, lanes, width, speed: highway ? 28 : 14, bridge, closedDOT: false, blocked: 0, dotAssigned: false, name });
    A.edges.push(id); B.edges.push(id); return id;
  }
  other(e: REdge, n: number) { return e.a === n ? e.b : e.a; }
  passable(e: REdge, emergency: boolean) { return e.blocked <= 0 && (emergency || !e.closedDOT); }

  nearestNode(x: number, z: number, onlyCity = true): number {
    let best = 0, bd = Infinity;
    for (const n of this.nodes) { if (onlyCity && (n.offmap || n.service)) continue; const d = (n.x - x) ** 2 + (n.z - z) ** 2; if (d < bd) { bd = d; best = n.id; } }
    return best;
  }
  nearestEdge(x: number, z: number): { edge: REdge; t: number; dist: number } {
    let best: REdge = this.edges[0], bt = 0, bd = Infinity;
    for (const e of this.edges) {
      const A = this.nodes[e.a], B = this.nodes[e.b];
      const dx = B.x - A.x, dz = B.z - A.z; const L2 = dx * dx + dz * dz;
      const t = Math.max(0, Math.min(1, ((x - A.x) * dx + (z - A.z) * dz) / L2));
      const px = A.x + dx * t, pz = A.z + dz * t; const d = Math.hypot(px - x, pz - z);
      if (d < bd) { bd = d; best = e; bt = t; }
    }
    return { edge: best, t: bt, dist: bd };
  }
  edgePoint(e: REdge, t: number, out = new THREE.Vector3()) {
    const A = this.nodes[e.a], B = this.nodes[e.b];
    return out.set(A.x + (B.x - A.x) * t, 0, A.z + (B.z - A.z) * t);
  }

  /** A* shortest path from node to node; returns list of node ids (inclusive) or null. */
  path(from: number, to: number, emergency: boolean): number[] | null {
    if (from === to) return [from];
    const N = this.nodes.length; const g = new Float64Array(N).fill(Infinity); const prev = new Int32Array(N).fill(-1); const closed = new Uint8Array(N);
    const T = this.nodes[to];
    const h = (n: number) => Math.hypot(this.nodes[n].x - T.x, this.nodes[n].z - T.z) / 28;
    const open: number[] = [from]; g[from] = 0; const f = new Float64Array(N).fill(Infinity); f[from] = h(from);
    while (open.length) {
      let bi = 0; for (let k = 1; k < open.length; k++) if (f[open[k]] < f[open[bi]]) bi = k;
      const cur = open[bi]; open[bi] = open[open.length - 1]; open.pop();
      if (cur === to) break;
      if (closed[cur]) continue; closed[cur] = 1;
      for (const eid of this.nodes[cur].edges) {
        const e = this.edges[eid]; if (!this.passable(e, emergency)) continue;
        const nb = this.other(e, cur); if (closed[nb]) continue;
        if (this.nodes[nb].offmap && nb !== to) continue;
        const cost = g[cur] + e.len / e.speed + (this.nodes[cur].signal ? 2 : 0);
        if (cost < g[nb]) { g[nb] = cost; prev[nb] = cur; f[nb] = cost + h(nb); open.push(nb); }
      }
    }
    if (prev[to] === -1) return null;
    const out: number[] = []; for (let c = to; c !== -1; c = prev[c]) out.push(c); return out.reverse();
  }
  edgeBetween(a: number, b: number): REdge | undefined {
    for (const eid of this.nodes[a].edges) { const e = this.edges[eid]; if (e.a === b || e.b === b) return e; } return undefined;
  }
}
