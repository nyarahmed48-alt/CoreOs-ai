import type * as THREE from 'three';

export type KickKind = 'pass' | 'through' | 'lob' | 'cross' | 'shot' | 'chip' | 'clearance' | 'header' | 'throw' | 'punt' | 'skill';
export type TeamSide = 0 | 1;
export type OutType = 'throw' | 'corner' | 'goalkick';

export interface GameEvents {
  kick: { playerId: number; team: TeamSide; kind: KickKind; speed: number; spinRpm: number; isShot: boolean; xG: number };
  bounce: { speed: number };
  post: { speed: number };
  net: { speed: number };
  goalLine: { goalSide: 1 | -1; scoredBy: TeamSide; lastTouchId: number };
  ballOut: { type: OutType; awardedTo: TeamSide; pos: THREE.Vector3 };
  save: { gkId: number; team: TeamSide; caught: boolean; speed: number; spectacular: boolean };
  foul: { offenderId: number; victimId: number; pos: THREE.Vector3; severity: number };
  card: { playerId: number; color: 'yellow' | 'red' };
  whistle: { kind: 'short' | 'long' | 'triple' };
  possession: { playerId: number; team: TeamSide; previousTeam: TeamSide | -1 };
  tackle: { playerId: number; success: boolean; slide: boolean };
  skill: { playerId: number; name: string; success: boolean };
  toast: { text: string; tone: 'info' | 'good' | 'bad' | 'gold' };
}

type Handler<T> = (payload: T) => void;

export class Emitter<M extends { [K in keyof M]: unknown }> {
  private handlers: { [K in keyof M]?: Handler<M[K]>[] } = {};

  on<K extends keyof M>(type: K, fn: Handler<M[K]>): () => void {
    const list = (this.handlers[type] ??= []);
    list.push(fn);
    return () => this.off(type, fn);
  }

  off<K extends keyof M>(type: K, fn: Handler<M[K]>): void {
    const list = this.handlers[type];
    if (!list) return;
    const i = list.indexOf(fn);
    if (i >= 0) list.splice(i, 1);
  }

  emit<K extends keyof M>(type: K, payload: M[K]): void {
    const list = this.handlers[type];
    if (!list) return;
    for (const fn of [...list]) fn(payload);
  }

  clear(): void {
    this.handlers = {};
  }
}
