import { readdirSync } from 'node:fs';
const APP = new URL('../app/', import.meta.url);
export const appFiles = () => ['./', ...readdirSync(APP, { recursive: true, withFileTypes: true }).filter((f) => f.isFile())
  .map((f) => `${f.parentPath}/${f.name}`.split('/app/')[1].replace(/^\//, '')).filter((f) => !/^(sw\.js|index\.html)$|LICENSE|_headers/.test(f)).sort()];
