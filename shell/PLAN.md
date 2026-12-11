# CoreOs Shell: plan

A text-mode, OS-style shell for CoreOs shops that runs in the browser, plus
the CoreScript language that powers it. Vite + TypeScript, no UI framework,
offline-first.

## Build order

| Phase | What                                                                 | State      |
| ----- | -------------------------------------------------------------------- | ---------- |
| 1     | Visual shell: grid renderer, boot → menu → STOP, About, EN/AR/KU     | **done**, waiting for look approval |
| 2     | CoreScript: keyword table, lexer, parser, layer checker, interpreter | next       |
| 3     | Money (IQD integer, round 250, USD↔IQD), Settings screen             |            |
| 4     | Apps: CoreCashier, CoreScript Editor, CoreSign                       |            |
| 5     | Offline polish: store programs and sales in IndexedDB, cache assets  |            |

## File structure

```
shell/
  index.html
  vite.config.ts            base './' so it runs from any folder; Vitest config
  public/
    fonts/                  Px437_IBM_VGA_8x16.woff goes here (see README.md)
    sw.js                   offline cache (service worker)
  src/
    main.ts                 boot: fonts, IndexedDB, renderer, input wiring
    style.css               the only stylesheet: 4 colours, blinking cursor
    term/
      grid.ts               80x25 cell buffer (char, fg, bg, RTL segment)
      render.ts             grid → DOM rows; integer scaling; font metrics
      glyphs.ts             box-drawing/█ characters drawn as 8x16 pixel shapes
    ui/
      draw.ts               title bar, status bar (tappable keys), boxes, wrap
      choose.ts             the CHOOSE menu (blue bar); reused by CoreScript
    shell/
      app.ts                screen stack, keyboard/pointer input, STOP path
      stop.ts               STOP code table + "STOP: CORE-0x0021 (...)" format
      screens/
        boot.ts             block logo, memory count, checks, press any key
        menu.ts             main menu
        stop.ts             blue crash screen
        about.ts            version + font attributions (CC BY-SA 4.0)
        placeholder.ts      "not installed yet" for phase-4 apps
        shutdown.ts
    i18n/
      strings.ts            shell UI text in EN / AR / KU
    storage/
      kv.ts                 IndexedDB key-value store (memory fallback)
    lang/                   ── phase 2 ──
      keywords.ts           ONE table: keyword → EN / AR / KU spellings
      lexer.ts              lines → tokens (layer headers, keywords, strings, →)
      parser.ts             tokens → program: 4 layers of statements
      layers.ts             layer rule: a layer calls only the one below
      interpreter.ts        runs a program against shell services
      money.ts              IQD integer type, round to 250, USD↔IQD
    apps/                   ── phase 4 ──
      cashier.ts  sign.ts  editor.ts  settings.ts
  tests/
    grid.test.ts            buffer, clipping, RTL segments, runs
    shell.test.ts           STOP format, keys, scaling, strings
    (phase 2) lexer.test.ts parser.test.ts layers.test.ts interpreter.test.ts money.test.ts
```

## Key design decisions

- **Everything is a cell.** Screens only write into the `Grid`; the renderer
  gives every run of cells a fixed pixel width, so nothing can drift off the
  grid, whatever font loads.
- **Integer scaling in device pixels.** 640x400 base, multiplied by the
  largest whole number of *device* pixels that fits (so a 2x tablet can get
  3 device px per font px). Small phones fall back to a fractional fit.
- **Box drawing is drawn, not typed.** `─ │ ═ ║ ┌ ╔ █ ▀ ▄` are pixel shapes on
  the 8x16 cell (VGA positions). Borders and the logo are solid even before
  the VGA font loads.
- **Arabic / Sorani.** Any write containing Arabic script becomes one RTL
  segment, drawn as one shaped string in Noto Kufi Arabic 700 and shrunk
  (never stretched) to fit its cells. Screens mirror layout for AR/KU.
- **STOP is the single crash path.** Uncaught errors, failed draws and (in
  phase 2) CoreScript compile errors such as layer violations all end on the
  STOP screen with a code, layer and hint.
- **Keyboard first, touch equal.** Arrows, Enter, Esc, 1–9 (also Arabic-Indic
  digits ١–٩), F2 language. Every status-bar key is tappable; menu rows are
  tappable.

## CoreScript (phase 2) sketch

```
═══ LAYER 4: APP ═══        CHOOSE, SHOW
═══ LAYER 3: SERVICES ═══   CASHIER, SIGN, AI
═══ LAYER 2: CORE ═══       MONEY, STORE, SYNC
═══ LAYER 1: HARDWARE ═══   PRINTER, SCREEN, SCANNER
```

- Lexer: one statement per line, `KEYWORD args`; layer header lines; quoted
  strings; `→` (also `->`); indented lines after CHOOSE are its options
  (indentation marks options only, never blocks).
- Keywords resolved through `keywords.ts`, e.g. `SELL / بيع / فرۆشتن`.
  Adding a language = adding a column.
- Each keyword belongs to a layer. A statement under the wrong header, or a
  call that skips a layer (APP → CORE), is a compile error shown as
  `STOP: CORE-0x0010 (LAYER VIOLATION) — Layer 4: APP` with the line number.
- MONEY: amounts are integer IQD (no floats); `round 250` rounds to the
  nearest 250; USD↔IQD conversion uses the rate from Settings.
