import type { Fixture, Tournament } from '../modes/Tournament';
import { clear, h } from './dom';

type Tab = 'groups' | 'fixtures' | 'bracket';
let currentTab: Tab = 'groups';

function teamCell(t: { name: string; home: { shirt: string } }, me: boolean): HTMLElement {
  return h('span', { style: me ? 'font-weight:900;color:var(--accent)' : '' }, h('span', { class: 'swatch', style: `background:${t.home.shirt}` }), t.name);
}

function groupsView(t: Tournament): HTMLElement {
  return h('div', { class: 'groups' }, Object.keys(t.groups).map((g) => {
    const rows = t.sortedTable(g);
    return h('div', { class: 'panel' }, h('h4', { style: 'margin:0 0 8px;color:var(--accent2);letter-spacing:2px' }, `GROUP ${g}`),
      h('table', { class: 'tbl' },
        h('tr', {}, ['#', 'Team', 'P', 'W', 'D', 'L', 'GF', 'GA', 'GD', 'Pts', '🟨', '🟥'].map((x, i) => h('th', { class: i > 1 ? 'num' : '' }, x))),
        rows.map((r, i) => h('tr', { class: r.team.id === t.user.id ? 'me' : '' },
          h('td', {}, String(i + 1) + (i < 2 ? ' ✓' : '')), h('td', {}, teamCell(r.team, r.team.id === t.user.id)),
          ...[r.p, r.w, r.d, r.l, r.gf, r.ga, r.gf - r.ga, r.pts, r.y, r.r].map((v, k) => h('td', { class: 'num', style: k === 7 ? 'font-weight:900' : '' }, String(v))),
        ))));
  }));
}

function fixtureLine(f: Fixture, userId: string): HTMLElement {
  const me = f.home.id === userId || f.away.id === userId;
  const score = f.played && f.goals ? `${f.goals[0]} - ${f.goals[1]}${f.pens ? ` (${f.pens[0]}-${f.pens[1]} p)` : ''}` : 'vs';
  return h('div', { class: `tie${me ? ' me' : ''}` }, h('div', {},
    h('span', { class: f.winner?.id === f.home.id ? 'w' : '' }, f.home.name),
    h('b', {}, score),
    h('span', { class: f.winner?.id === f.away.id ? 'w' : '' }, f.away.name)));
}

function fixturesView(t: Tournament): HTMLElement {
  const wrap = h('div', { class: 'groups' });
  for (let md = 1; md <= 3; md++) {
    wrap.appendChild(h('div', {}, h('h4', { style: 'margin:0 0 8px;color:var(--accent2);letter-spacing:2px' }, `MATCHDAY ${md}`),
      t.fixtures.filter((f) => f.stage === 'group' && f.matchday === md).map((f) => fixtureLine(f, t.user.id))));
  }
  return wrap;
}

function bracketView(t: Tournament): HTMLElement {
  const col = (stage: 'QF' | 'SF' | 'F', label: string): HTMLElement => {
    const fx = t.fixtures.filter((f) => f.stage === stage);
    const n = stage === 'QF' ? 4 : stage === 'SF' ? 2 : 1;
    const items: HTMLElement[] = fx.map((f) => fixtureLine(f, t.user.id));
    for (let i = fx.length; i < n; i++) items.push(h('div', { class: 'tie' }, h('div', {}, h('span', {}, 'TBD'), h('b', {}, 'vs'), h('span', {}, 'TBD'))));
    return h('div', { class: 'round' }, h('h4', {}, label), items);
  };
  return h('div', { class: 'bracket' }, col('QF', 'Quarter-finals'), col('SF', 'Semi-finals'), col('F', 'Final'));
}

/** Championship hub overlay with tabs and the next action. */
export function showChampionshipHub(overlay: HTMLElement, t: Tournament, cb: { onPlay: () => void; onQuit: () => void; onTrophy: () => void }): void {
  clear(overlay);
  overlay.classList.remove('hidden');
  if (t.stage !== 'group' && currentTab === 'groups' && t.matchday > 3) currentTab = 'bracket';
  const body = h('div');
  const render = (): void => {
    clear(body);
    body.appendChild(currentTab === 'groups' ? groupsView(t) : currentTab === 'fixtures' ? fixturesView(t) : bracketView(t));
  };
  const tabs = h('div', { class: 'tabs' }, (['groups', 'fixtures', 'bracket'] as Tab[]).map((tab) =>
    h('div', { class: `chip${tab === currentTab ? ' sel' : ''}`, onclick: (e: Event) => {
      currentTab = tab;
      tabs.querySelectorAll('.chip').forEach((c) => c.classList.remove('sel'));
      (e.currentTarget as HTMLElement).classList.add('sel');
      render();
    } }, tab === 'groups' ? 'Group Tables' : tab === 'fixtures' ? 'Group Fixtures' : 'Knockout Bracket')));
  render();

  const next = t.nextUserFixture();
  const stageName: Record<string, string> = { group: `Group Stage · Matchday ${t.matchday}`, QF: 'Quarter-finals', SF: 'Semi-finals', F: 'The Final', champion: 'Champions!', eliminated: 'Eliminated' };
  let action: HTMLElement;
  if (t.stage === 'champion') action = h('button', { class: 'btn', onclick: cb.onTrophy }, '🏆 Lift the Trophy');
  else if (t.stage === 'eliminated') action = h('div', { class: 'row' }, h('div', { style: 'font-weight:900;color:var(--bad)' }, `Knocked out. Champion: ${t.champion?.name ?? 'TBD'}`));
  else if (next) action = h('button', { class: 'btn', onclick: cb.onPlay }, `▶ Play: ${next.home.short} vs ${next.away.short}`);
  else action = h('div', {}, '');
  const c = t.cards.get(t.user.id)!;
  overlay.appendChild(h('div', { class: 'box panel' },
    h('div', { class: 'row', style: 'justify-content:space-between;margin-bottom:10px' },
      h('div', {}, h('h2', { style: 'margin:0' }, 'Championship'), h('div', { style: 'color:var(--muted)' }, `${t.user.name} · ${stageName[t.stage] ?? ''} · Cards: ${c.y}🟨 ${c.r}🟥`)),
      h('div', { class: 'row' }, action, h('button', { class: 'btn ghost', onclick: cb.onQuit }, 'Quit'))),
    tabs, body));
}
