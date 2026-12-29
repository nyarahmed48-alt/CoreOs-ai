// What the place running the app allows. The installed app allows everything.
// A page inside another site (tools/artifact-entry.js) changes these before the app starts.
export const host = { print: true, share: true, offline: true, save: null, route: null };

// The current screen, as '#/name/id'. It lives in the address bar, or in memory where that is not allowed.
export const here = () => host.route ?? location.hash;
export function visit(hash) {
  if (host.route === null) { location.hash = hash; return; }
  if (host.route === hash) return;
  host.route = hash; dispatchEvent(new Event('hashchange'));
}
