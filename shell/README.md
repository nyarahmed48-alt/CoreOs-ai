# CoreOs Shell

Text-mode, OS-style shell for CoreOs shops, running in the browser.
See [PLAN.md](PLAN.md) for the build plan and file structure.

```
cd shell
npm install
npm run dev        # http://localhost:5173
npm test           # Vitest unit tests
npm run build      # static files in dist/ (works offline after first load)
```

Keys: arrows move, Enter chooses, Esc goes back, 1–9 are shortcuts, F2
changes language (EN / AR / KU). On a tablet, tap menu rows and the keys in
the bottom bar. About → F9 shows a sample STOP screen.

**Font:** put `Px437_IBM_VGA_8x16.woff` in `public/fonts/` (see the README
there). Until then the shell uses VT323.
