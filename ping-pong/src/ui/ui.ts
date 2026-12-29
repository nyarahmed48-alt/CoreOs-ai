import { PERSONAS } from '../ai/personas';
import { LEVELS, LEVEL_ORDER, type LevelId } from '../ai/levels';
import { SKINS, type Progress, type Skin } from '../game/progress';
import type { MatchStats, SpinKind } from '../game/matchSim';
import type { Combo } from '../game/combo';
import type { ModeId, PracticeSetup } from '../game/modes';
import type { QualityChoice } from '../render/quality';
import { LEGAL_HTML } from './legal';

export interface UiActions {
  play(mode: ModeId, level?: LevelId): void;
  resume(): void; restart(): void; quit(): void; pause(): void;
  settingsChanged(): void; skinsChanged(): void; eraseData(): void;
  practice(s: PracticeSetup): void; assist(l: LevelId): void; skipTutorial(): void; click(): void;
}

const SPIN_NAME: Record<SpinKind, string> = { topspin: 'Topspin', backspin: 'Backspin', sidespin: 'Sidespin', flat: 'Drive' };
const SPIN_CSS: Record<SpinKind, string> = { topspin: 'var(--top)', backspin: 'var(--back)', sidespin: 'var(--side)', flat: '#fff' };
const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** All menus and on-screen graphics. Plain DOM: text stays sharp and screen readers can use it. */
export class Ui {
  private root: HTMLElement;
  private screen!: HTMLElement;
  private hud!: HTMLElement;
  private live!: HTMLElement;
  private el: Record<string, HTMLElement> = {};
  private callT = 0; private shotT = 0;
  private back: (() => void) | null = null;

  constructor(private p: Progress, private a: UiActions) {
    this.root = document.getElementById('ui')!;
    this.root.innerHTML = `
      <div class="hud" hidden>
        <div class="bug"></div>
        <div class="meter"><span data-k="rl"></span><b data-k="rv"></b><span data-k="cl"></span><b data-k="cv"></b><div class="bar"><u data-k="cb" style="width:0"></u></div><span class="foe-l" data-k="fl"></span><div class="bar foe-l"><u data-k="fb" style="width:0"></u></div></div>
        <div class="say" hidden></div><div class="intro" hidden></div>
        <div class="panel machine" hidden></div>
        <div class="shot"><b data-k="sv"></b><span data-k="sn"></span></div>
        <div class="call" hidden></div>
        <div class="hint" hidden></div>
        <div class="replay" hidden>Replay<small>Tap to skip</small></div>
        <button class="pausebtn" aria-label="Pause"></button>
        <div class="fps" hidden></div>
      </div>
      <div class="screen"></div><div class="sr" aria-live="polite"></div>`;
    this.hud = this.root.querySelector('.hud')!; this.screen = this.root.querySelector('.screen')!; this.live = this.root.querySelector('.sr')!;
    for (const k of ['bug', 'meter', 'machine', 'shot', 'call', 'hint', 'replay', 'fps', 'say', 'intro']) this.el[k] = this.root.querySelector(`.${k}`)!;
    this.root.querySelectorAll<HTMLElement>('[data-k]').forEach((e) => (this.el[e.dataset.k!] = e));
    this.root.querySelector('.pausebtn')!.addEventListener('click', () => this.a.pause());
    this.root.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('button')) this.a.click(); });
  }

  private show(html: string, on: Record<string, (b: HTMLElement) => void> = {}, back: (() => void) | null = null, focus = true): void {
    this.screen.innerHTML = html; this.back = back;
    this.screen.querySelectorAll<HTMLElement>('[data-a]').forEach((b) => b.addEventListener('click', () => on[b.dataset.a!]?.(b)));
    if (focus) this.screen.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
  }
  close(): void { this.screen.innerHTML = ''; this.back = null; }
  /** Escape key inside a menu. Returns false if there was nothing to close. */
  goBack(): boolean { if (!this.back) return false; this.back(); return true; }
  get open(): boolean { return this.screen.innerHTML !== ''; }

  menu(): void {
    this.hud.hidden = true;
    const b = this.p.data.bests, t = this.p.data.tournament;
    const row = (m: string, n: string, d: string, best = '') => `<button class="row" data-a="${m}"><b>${n}</b><small>${d}</small>${best ? `<span class="best">${best}</span>` : ''}</button>`;
    this.show(`<nav class="panel menu" aria-label="Main menu"><h1>Night<br> Rally</h1><div class="rows">
      ${row('arcade', 'Arcade', 'Fireballs, curves and ghost balls')}
      ${row('send', 'Full Send', 'No limits. Hit and curve as hard as you can')}
      ${row('quick', 'Quick match', 'One game to 11 against an opponent you pick')}
      ${row('tournament', 'Tournament', t ? `Round ${t.round + 1} of 4 is waiting` : 'Four opponents, each one tougher')}
      ${row('endless', 'Endless rally', 'Keep one rally alive as it speeds up', b.endless ? `Best ${b.endless}` : '')}
      ${row('target', 'Target practice', 'Hit the rings, 60 seconds', b.target ? `Best ${b.target}` : '')}
      ${row('practice', 'Practice', 'A ball machine set up your way, no score')}
      </div><div class="links"><button class="link" data-a="how">How to play</button><button class="link" data-a="skins">Colours</button><button class="link" data-a="settings">Settings</button><button class="link" data-a="legal">Privacy and terms</button></div></nav>`, {
      arcade: () => this.pick('arcade'), send: () => this.pick('send'), quick: () => this.pick('quick'), tournament: () => this.a.play('tournament'), endless: () => this.a.play('endless'), target: () => this.a.play('target'), practice: () => this.a.play('practice'),
      how: () => this.how(() => this.menu()), skins: () => this.skins(), settings: () => this.settings(() => this.menu()), legal: () => this.legal(),
    }, null, matchMedia('(pointer: fine)').matches && this.back !== null);
  }

  private pick(mode: ModeId): void {
    this.show(`<div class="scrim"></div><section class="panel center" role="dialog" aria-modal="true" aria-label="Choose an opponent"><h2>${mode === 'arcade' ? 'Arcade: pick an opponent' : mode === 'send' ? 'Full Send: pick an opponent' : 'Choose an opponent'}</h2><div class="foes">
      ${LEVEL_ORDER.map((id) => { const l = LEVELS[id]; return `<button class="foe" data-a="go" data-id="${id}"><b>${l.label}</b><span>${l.name}, ${l.style}</span><small>${l.blurb}</small></button>`; }).join('')}
      </div><div class="acts"><button class="btn line" data-a="back">Back</button></div></section>`,
    { go: (b) => this.a.play(mode, b.dataset.id as LevelId), back: () => this.menu() }, () => this.menu());
  }

  how(back: () => void): void {
    const touch = matchMedia('(pointer: coarse)').matches;
    this.show(`<div class="scrim"></div><section class="panel center" role="dialog" aria-modal="true" aria-label="How to play"><h2>How to play</h2>
      <p class="lead">${touch ? 'Slide your finger' : 'Move the mouse'} to put the paddle in the ball's path. That alone returns the ball. How your hand is moving at contact changes the shot.</p>
      <table><tbody>
      <tr><td>Flick up</td><td style="color:#ffb68c">Topspin: dips and kicks forward</td></tr><tr><td>Flick down</td><td style="color:#8fe0ff">Backspin: floats and slows</td></tr>
      <tr><td>Flick sideways</td><td style="color:#edb8ff">Sidespin: curves</td></tr><tr><td>Flick fast on a high ball</td><td>Smash</td></tr><tr><td>Power shot (Arcade)</td><td>Up burns, sideways curves, down vanishes</td></tr><tr><td>Full Send</td><td>Harder flick, harder hit. Flick diagonally for speed and curve</td></tr><tr><td>Serve</td><td>Hold to toss, flick to hit</td></tr></tbody></table>
      <p>${touch ? 'Meet the ball near the paddle edge to steer it left or right.' : 'Keyboard: arrows to move, Space for topspin and to serve, X to chop, Q and E to hook, Esc to pause.'}</p>
      <div class="acts"><button class="btn hot" data-a="try">Try it, 15 seconds</button><button class="btn line" data-a="back">Back</button></div></section>`,
    { try: () => this.a.play('tutorial'), back }, back);
  }

  settings(back: () => void): void {
    const s = this.p.data.settings;
    const seg = (k: string, opts: [string, string][], v: string) => `<div class="seg" role="group" aria-label="${k}">${opts.map(([id, n]) => `<button data-a="${k}" data-v="${id}" aria-pressed="${id === v}">${n}</button>`).join('')}</div>`;
    const touch = matchMedia('(pointer: coarse)').matches;
    const yn: [string, string][] = [['on', 'On'], ['off', 'Off']];
    const redraw = (f: (b: HTMLElement) => void) => (b: HTMLElement) => { f(b); this.p.save(); this.a.settingsChanged(); const key = b.dataset.a, v = b.dataset.v; this.settings(back); this.screen.querySelector<HTMLElement>(`[data-a="${key}"][data-v="${v}"]`)?.focus(); };
    this.show(`<div class="scrim"></div><section class="panel center" role="dialog" aria-modal="true" aria-label="Settings"><h2>Settings</h2><div class="set">
      <span class="lab">Picture quality</span>${seg('quality', [['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']], s.quality)}
      <label for="vol">Sound</label><input id="vol" type="range" min="0" max="100" value="${s.volume * 100}"><label for="crd">Crowd</label><input id="crd" type="range" min="0" max="100" value="${s.crowd * 100}">
      <label for="mus">Music</label><input id="mus" type="range" min="0" max="100" value="${s.music * 100}">
      <span class="lab">Closer matches</span>${seg('closer', yn, s.closer ? 'on' : 'off')}<span class="lab">Camera shake</span>${seg('shake', yn, s.shake ? 'on' : 'off')}<span class="lab">Replays</span>${seg('replays', yn, s.replays ? 'on' : 'off')}<span class="lab">Show frame rate</span>${seg('fps', yn, s.fps ? 'on' : 'off')}${touch && 'vibrate' in navigator ? `<span class="lab">Vibration</span>${seg('buzz', yn, s.buzz ? 'on' : 'off')}` : ''}${document.fullscreenEnabled ? `<span class="lab">Full screen</span>${seg('full', yn, document.fullscreenElement ? 'on' : 'off')}` : ''}
      </div><div class="acts"><button class="btn" data-a="back">Done</button></div></section>`, {
      quality: redraw((b) => (s.quality = b.dataset.v as QualityChoice)), closer: redraw((b) => (s.closer = b.dataset.v === 'on')), shake: redraw((b) => (s.shake = b.dataset.v === 'on')), replays: redraw((b) => (s.replays = b.dataset.v === 'on')), fps: redraw((b) => (s.fps = b.dataset.v === 'on')), buzz: redraw((b) => (s.buzz = b.dataset.v === 'on')),
      full: (b) => { const done = () => { this.settings(back); this.screen.querySelector<HTMLElement>(`[data-a="full"][data-v="${b.dataset.v}"]`)?.focus(); }; (b.dataset.v === 'on' ? document.documentElement.requestFullscreen({ navigationUI: 'hide' }) : document.fullscreenElement ? document.exitFullscreen() : Promise.resolve()).then(done, done); }, back,
    }, back);
    const bind = (id: string, f: (v: number) => void) => this.screen.querySelector<HTMLInputElement>(id)!.addEventListener('input', (e) => { f(Number((e.target as HTMLInputElement).value) / 100); this.p.save(); this.a.settingsChanged(); });
    bind('#vol', (v) => (s.volume = v)); bind('#mus', (v) => (s.music = v)); bind('#crd', (v) => (s.crowd = v));
  }

  private skins(): void {
    const d = this.p.data;
    const card = (s: Skin) => {
      const ok = this.p.unlocked(s), on = (s.kind === 'paddle' ? this.p.skin('paddle') : this.p.skin('table')).id === s.id, h = Math.min(s.have(d), s.at);
      return `<button class="skin ${s.kind}" data-a="use" data-id="${s.id}" aria-pressed="${on}" ${ok ? '' : 'disabled'}><i style="background-color:${s.color}"></i><b>${s.name}</b><small>${on ? 'In use' : ok ? 'Unlocked' : `${s.need} (${h}/${s.at})`}</small>${ok ? '' : `<div class="bar"><u style="width:${(100 * h) / s.at}%"></u></div>`}</button>`;
    };
    this.show(`<div class="scrim"></div><section class="panel center" role="dialog" aria-modal="true" aria-label="Colours"><h2>Colours</h2><p class="lead">Everything here is earned by playing.</p>
      <h3>Paddle rubber</h3><div class="skins">${SKINS.filter((s) => s.kind === 'paddle').map(card).join('')}</div><h3>Table</h3><div class="skins">${SKINS.filter((s) => s.kind === 'table').map(card).join('')}</div>
      <div class="acts"><button class="btn" data-a="back">Done</button></div></section>`, {
      use: (b) => { const s = SKINS.find((x) => x.id === b.dataset.id)!; if (s.kind === 'paddle') d.paddle = s.id; else d.table = s.id; this.p.save(); this.a.skinsChanged(); this.skins(); this.screen.querySelector<HTMLElement>(`[data-id="${s.id}"]`)?.focus(); }, back: () => this.menu(),
    }, () => this.menu(), true);
  }

  private legal(): void {
    this.show(`<div class="scrim"></div><section class="panel center" role="dialog" aria-modal="true" aria-label="Privacy and terms"><h2>Privacy and terms</h2><div class="legal">${LEGAL_HTML}</div>
      <div class="acts"><button class="btn line" data-a="erase">Delete my saved data</button><button class="btn" data-a="back">Done</button></div></section>`, {
      erase: (b) => { if (b.dataset.sure) { this.a.eraseData(); b.textContent = 'Saved data deleted'; (b as HTMLButtonElement).disabled = true; } else { b.dataset.sure = '1'; b.textContent = 'Tap again to delete scores, colours and settings'; } }, back: () => this.menu(),
    }, () => this.menu());
  }

  pause(canRestart = true): void {
    this.show(`<div class="scrim"></div><section class="panel center paused" role="dialog" aria-modal="true" aria-label="Paused" style="width:min(420px,calc(100vw - 24px))"><h2>Paused</h2>
      <button class="btn hot" data-a="r">Resume</button>${canRestart ? '<button class="btn line" data-a="n">Start again</button>' : ''}<button class="btn line" data-a="h">How to play</button><button class="btn line" data-a="s">Settings</button><button class="btn line" data-a="q">Quit to menu</button></section>`, {
      r: () => this.a.resume(), n: () => this.a.restart(), h: () => this.how(() => this.pause(canRestart)), s: () => this.settings(() => this.pause(canRestart)), q: () => this.a.quit(),
    }, () => this.a.resume());
  }

  bracket(round: number, scores: string[], go: () => void, fresh: () => void): void {
    this.hud.hidden = true;
    this.show(`<div class="scrim"></div><section class="panel center" role="dialog" aria-modal="true" aria-label="Tournament"><h2>Tournament</h2><p class="lead">Win four games in a row to take the cup. Lose one and you start over.</p><ol class="draw">
      ${LEVEL_ORDER.map((id, i) => { const l = LEVELS[id]; return `<li class="${i < round ? 'done' : i === round ? 'now' : 'todo'}"><span>${i + 1}</span><span><b>${l.name}</b><small>${l.label} ${l.style}</small></span><span>${i < round ? `Won ${esc(scores[i] ?? '')}` : i === round ? 'Next' : ''}</span></li>`; }).join('')}
      </ol><div class="acts"><button class="btn hot" data-a="go">Play round ${round + 1}</button>${round ? '<button class="btn line" data-a="new">Start over</button>' : ''}<button class="btn line" data-a="back">Menu</button></div></section>`,
    { go, new: fresh, back: () => this.a.quit() }, () => this.a.quit());
  }

  results(o: { title: string; big: string; small?: string; stats?: MatchStats; foe?: string; lines?: [string, string][]; note?: string; news: string[]; primary: string; onPrimary: () => void; secondary?: string; onSecondary?: () => void }): void {
    this.hud.hidden = true;
    const n = (x: number) => String(Math.round(x)); let body = '';
    if (o.stats) {
      const y = o.stats.you, t = o.stats.them, r = (l: string, a: string, b: string) => `<tr><td>${l}</td><td>${a}</td><td>${b}</td></tr>`;
      body = `<table><thead><tr><th><span class="sr">Statistic</span></th><th>You</th><th>${esc(o.foe ?? 'Opponent')}</th></tr></thead><tbody>
        ${r('Winning shots', n(y.winners), n(t.winners))}${r('Errors', n(y.errors), n(t.errors))}${r('Smashes', n(y.smashes), n(t.smashes))}${r('Fastest shot', `${n(y.fastest)}\u00a0km/h`, `${n(t.fastest)}\u00a0km/h`)}${y.bend ? r('Biggest curve', `${n(y.bend)}\u00a0cm`, `${n(t.bend)}\u00a0cm`) : ''}
        ${r('Topspin shots', n(y.topspin), n(t.topspin))}${r('Backspin shots', n(y.backspin), n(t.backspin))}${r('Sidespin shots', n(y.sidespin), n(t.sidespin))}${r('Points won on serve', n(y.servePoints), n(t.servePoints))}</tbody></table>`;
    }
    const ls = (o.lines ?? []).map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('');
    this.show(`<div class="scrim"></div><section class="panel center" role="dialog" aria-modal="true" aria-label="Result" data-result><h2>${esc(o.title)}</h2><div class="big">${o.big}${o.small ? `<span>${o.small}</span>` : ''}</div>
      ${o.news.length ? `<div class="news">${o.news.map((x) => `<div>${esc(x)}</div>`).join('')}</div>` : ''}${body}${o.note ? `<p>${esc(o.note)}</p>` : ''}${ls ? `<table><tbody>${ls}</tbody></table>` : ''}
      <div class="acts"><button class="btn hot" data-a="p">${o.primary}</button>${o.secondary ? `<button class="btn line" data-a="s">${o.secondary}</button>` : ''}<button class="btn line" data-a="q">Menu</button></div></section>`,
    { p: o.onPrimary, s: () => o.onSecondary?.(), q: () => this.a.quit() }, () => this.a.quit());
  }

  // ---- in play ----
  startHud(solo: boolean, meter = true): void {
    this.close(); (document.activeElement as HTMLElement | null)?.blur(); this.hud.hidden = false;
    this.hud.classList.toggle('solo', solo); this.hud.classList.remove('note-on');
    this.el.call.hidden = true; this.el.hint.hidden = true; this.el.replay.hidden = true; this.el.machine.hidden = true; this.el.bug.hidden = false; this.el.meter.hidden = !meter; this.el.shot.classList.remove('on'); this.hud.classList.remove('arcade', 'send'); this.el.say.hidden = true; this.intro(null);
  }
  score(you: number, them: number, foe: string, server: 1 | -1, note: string): void {
    this.el.bug.innerHTML = `<div class="nm ${server === 1 ? 'srv' : ''}">You</div><div class="pt">${you}</div><div class="nm ${server === -1 ? 'srv' : ''}">${esc(foe)}</div><div class="pt">${them}</div>${note ? `<div class="note">${note}</div>` : ''}`;
    this.hud.classList.toggle('note-on', !!note);
  }
  solo(label: string, value: string): void { this.el.bug.innerHTML = `<div class="nm">${label}</div><div class="pt">${value}</div>`; }
  meter(label: string, n: number, c: Combo): void {
    this.el.rl.textContent = label; this.el.rv.textContent = String(n); this.el.cl.textContent = 'Combo'; this.el.cv.textContent = `x${c.mult}`; this.el.cb.style.width = `${c.fill * 100}%`;
  }
  /** Arcade meters: yours, and a slimmer one so you can see theirs coming. */
  power(you: number, them: number, foe: string, rally: number): void {
    this.hud.classList.add('arcade'); this.el.rl.textContent = 'Rally'; this.el.rv.textContent = String(rally);
    this.el.cl.textContent = 'Power'; this.el.cv.textContent = you >= 1 ? 'Ready' : `${Math.floor(you * 100)}%`; this.el.cb.style.width = `${you * 100}%`; this.el.meter.classList.toggle('full', you >= 1);
    this.el.fl.textContent = `${foe.split(' ')[0]}'s power`; this.el.fb.style.width = `${them * 100}%`;
  }
  /** Full Send: the two numbers to beat. The bar is how much of a full swing your last hit was. */
  send(kmh: number, bend: number, push: number): void {
    this.hud.classList.add('send'); this.el.rl.textContent = 'Speed'; this.el.rv.textContent = `${Math.round(kmh)} km/h`; this.el.cl.textContent = 'Curve'; this.el.cv.textContent = `${Math.round(bend)} cm`;
    this.el.cb.style.width = `${push * 100}%`; this.el.meter.classList.toggle('full', push >= 0.85);
  }
  private sayT = 0;
  /** Speech bubble; `sayAt` keeps it beside the opponent's paddle. */
  say(text: string, ms = 1900): void {
    const s = this.el.say; s.textContent = text; s.hidden = false; s.classList.remove('in'); void s.offsetWidth; s.classList.add('in'); this.live.textContent = text;
    clearTimeout(this.sayT); this.sayT = window.setTimeout(() => (s.hidden = true), ms);
  }
  sayAt(x: number, y: number): void {
    const s = this.el.say; if (s.hidden) return;
    const w = s.offsetWidth, right = x + 26 + w < innerWidth - 10; s.classList.toggle('left', !right);
    s.style.translate = `${Math.round(right ? x + 26 : Math.max(10, x - 26 - w))}px ${Math.round(Math.max(8, y - s.offsetHeight / 2))}px`;
  }
  /** Walk-on card before a match. */
  intro(level: LevelId | null, tag = ''): void {
    const el = this.el.intro; el.hidden = !level; this.hud.classList.toggle('walk-on', !!level); if (!level) return;
    const l = LEVELS[level], p = PERSONAS[level];
    el.innerHTML = `<div class="who" style="--c:${p.color};--i:${p.ink}"><small>${esc(tag)}</small><b>${l.name}</b><span>${l.style[0].toUpperCase()}${l.style.slice(1)}</span></div><p>${esc(p.intro)}</p><small class="skip">Tap to start</small>`;
    this.live.textContent = `${l.name}, ${l.style}. ${p.intro}`;
  }
  shot(kmh: number, spin: SpinKind, smash: boolean, power = ''): void {
    this.el.sv.innerHTML = `${Math.round(kmh)} <small>km/h</small>`; this.el.sn.textContent = power || (smash ? 'Smash' : SPIN_NAME[spin]); this.el.sn.style.color = smash || power ? '#ffd23f' : SPIN_CSS[spin];
    this.el.shot.classList.add('on'); clearTimeout(this.shotT); this.shotT = window.setTimeout(() => this.el.shot.classList.remove('on'), 1300);
  }
  call(title: string, sub: string, them = false, ms = 1500): void {
    const c = this.el.call; c.innerHTML = `<b>${esc(title)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}`; c.classList.toggle('them', them); c.hidden = false;
    c.classList.remove('in'); void c.offsetWidth; c.classList.add('in'); this.live.textContent = `${title}. ${sub}`;
    clearTimeout(this.callT); this.callT = window.setTimeout(() => (c.hidden = true), ms);
  }
  hideCall(): void { this.el.call.hidden = true; }
  hint(text: string | null, sub = '', skip = false): void {
    const h = this.el.hint; const html = text ? `${text}${sub ? `<small>${sub}</small>` : ''}${skip ? '<button class="link">Skip the tutorial</button>' : ''}` : '';
    if (h.dataset.v === html && h.hidden === !text) return; h.dataset.v = html; h.hidden = !text; h.innerHTML = html;
    h.querySelector('button')?.addEventListener('click', () => this.a.skipTutorial());
  }
  replay(on: boolean): void { this.el.replay.hidden = !on; this.el.say.hidden = true; for (const k of ['bug', 'meter', 'shot']) this.el[k].style.visibility = on ? 'hidden' : ''; if (on) this.hideCall(); }
  fps(v: number | null, q = ''): void { this.el.fps.hidden = v === null; if (v !== null) this.el.fps.textContent = `${Math.round(v)} fps, ${q}`; }

  machine(s: PracticeSetup, assist: LevelId): void {
    const m = this.el.machine; m.hidden = false; this.el.bug.hidden = true; this.el.meter.hidden = true;
    const seg = (k: string, o: [string, string][], v: string) => `<div class="lab" id="m-${k}">${{ spin: 'Spin', speed: 'Speed', place: 'Placement', assist: 'Aim help' }[k]}</div><div class="seg ${o.length === 4 ? 'four' : ''}" role="group" aria-labelledby="m-${k}">${o.map(([i, n]) => `<button data-k="${k}" data-v="${i}" aria-pressed="${i === v}">${n}</button>`).join('')}</div>`;
    const stat = m.querySelector('.stat')?.innerHTML ?? 'Return a ball to see your shot here.';
    m.innerHTML = `<h2>Ball machine</h2><button class="fold">${m.classList.contains('open') ? 'Hide settings' : 'Change settings'}</button><div class="opts" style="display:${m.classList.contains('open') || innerWidth > 720 && innerHeight > 520 && innerWidth / innerHeight > 0.8 ? 'grid' : 'none'};gap:8px">
      ${seg('spin', [['none', 'None'], ['top', 'Top'], ['back', 'Back'], ['left', 'Left'], ['right', 'Right'], ['mix', 'Mix']], s.spin)}${seg('speed', [['slow', 'Slow'], ['medium', 'Medium'], ['fast', 'Fast']], s.speed)}
      ${seg('place', [['left', 'Left'], ['centre', 'Centre'], ['right', 'Right'], ['anywhere', 'Any']], s.place)}${seg('assist', [['easy', 'Full'], ['medium', 'Some'], ['hard', 'Little'], ['pro', 'Least']], assist)}</div><div class="stat">${stat}</div>`;
    m.querySelector('.fold')!.addEventListener('click', () => { m.classList.toggle('open'); this.machine(s, assist); });
    m.querySelectorAll<HTMLElement>('[data-k]').forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.k!, v = b.dataset.v!;
      if (k === 'assist') { this.a.assist(v as LevelId); this.machine(s, v as LevelId); } else { const n = { ...s, [k]: v } as PracticeSetup; this.a.practice(n); this.machine(n, assist); }
      if (document.activeElement === document.body) m.querySelector<HTMLElement>(`[data-k="${k}"][data-v="${v}"]`)?.focus();
    }));
  }
  practiceStat(html: string): void { const s = this.el.machine.querySelector('.stat'); if (s) s.innerHTML = html; }
  spinName(k: SpinKind): string { return SPIN_NAME[k]; }
}
