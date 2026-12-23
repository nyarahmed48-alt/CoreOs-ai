import * as THREE from 'three';
/** Something the player can press, or only look at. */
export interface Act {
  label: string | (() => string);
  press?: (dir: 1 | -1, hit?: THREE.Intersection) => void; // dir −1 for reverse (right click, shift)
  release?: () => void; // for hold-to-run controls
  part?: string; // inspectable part id
  car?: number;
}
export class Registry {
  objects: THREE.Object3D[] = [];
  add(o: THREE.Object3D, act: Act) { o.userData.act = act; this.objects.push(o); return o; }
  static find(o: THREE.Object3D | null): { act: Act; obj: THREE.Object3D } | null { while (o) { if (o.userData.act) return { act: o.userData.act as Act, obj: o }; o = o.parent; } return null; }
}
/** What the world needs from the game: live state plus control callbacks. Implemented by Game. */
export interface ControlApi { get(id: string): number | boolean | string; press(id: string, dir?: 1 | -1): void; release(id: string): void; label(id: string): string; }
