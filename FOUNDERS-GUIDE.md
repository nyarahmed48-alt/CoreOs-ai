# CoreOs Shell: founder's guide

A one-sheet guide to using CoreOs Shell and what to tell a shop. It is
split into **what works today** and **what is coming next** (CoreScript),
so you never promise a customer something that isn't built yet.

---

## 1. Opening it

| Where           | How                                                                 |
| --------------- | ------------------------------------------------------------------- |
| Any PC / laptop | Double-click **`CoreOs-Shell.html`**. It opens in the browser.      |
| No internet     | Works anyway. Everything it needs is inside that one file.          |
| Tablet          | Copy the file to the tablet and open it in Chrome.                  |
| Phone           | Hold it **sideways**. Upright, it asks you to turn it.              |

**Open it in a real browser tab** (Chrome, Safari, Edge), not a file
preview: previews may block typing or saving. If keys do nothing, tap or
click the screen once first.

Tip for a shop PC: put the file on the desktop, open it in the browser, and
press **F11** for full screen. It then looks like a dedicated machine.

---

## 2. Keys: the whole interface

| Key              | What it does                                      |
| ---------------- | ------------------------------------------------- |
| **↑ ↓**          | Move the blue bar                                 |
| **Enter**        | Choose the highlighted item                       |
| **Esc**          | Go back                                           |
| **1 – 9**        | Jump straight to an item (١ – ٩ work too)         |
| **F2**           | Change language: English → العربية → کوردی        |
| **Any key**      | On the boot and STOP screens: continue / restart  |
| **F9**           | (On About) show a sample STOP screen, for demos   |

**Touch:** tap a menu row to open it. Tap the keys printed in the bottom
bar (for example **Esc Back**) instead of pressing them.

The language you choose is remembered on that device.

---

## 3. The screens

1. **Boot.** The CoreOs logo, a memory count and four system checks. If
   offline storage shows **FAILED**, the browser is in private mode: data
   won't be saved. Press any key.
2. **Main menu.**
   `1 CoreCashier · 2 CoreSign · 3 CoreScript Editor · 4 Settings · 5 About · 6 Shut down`
   The gray box on the far side shows version, storage, language and whether
   the device is online.
3. **STOP screen (blue).** CoreOs's crash screen. It always reads:
   `STOP: CORE-0x0021 (PRINTER NOT FOUND) — Layer 1: HARDWARE`
   followed by **What to do** in the current language. Press any key to restart.

### STOP codes to know

| Code            | Meaning               | Layer        | What the shop does                            |
| --------------- | --------------------- | ------------ | --------------------------------------------- |
| CORE-0x0001     | Unexpected error      | 4 APP        | Restart; if it repeats, call CoreOs support   |
| CORE-0x0010     | Layer violation       | 4 APP        | A CoreScript program is wrong; fix the line   |
| CORE-0x0021     | Printer not found     | 1 HARDWARE   | Printer on? Paper? Cable plugged in?          |
| CORE-0x0022     | Scanner not found     | 1 HARDWARE   | Check the barcode scanner cable               |
| CORE-0x0031     | Storage unavailable   | 2 CORE       | Leave private browsing, or free disk space    |

The **layer** in the code tells support where to look before they even
visit: Layer 1 = a cable or device, Layer 2 = storage, Layer 4 = the program.

---

## 4. What works today, and what doesn't yet

| Item                | Status today                                    |
| ------------------- | ----------------------------------------------- |
| Boot, menu, STOP    | ✅ Working                                      |
| EN / AR / KU        | ✅ Working (F2)                                 |
| About + font credits| ✅ Working                                      |
| Shut down           | ✅ Working                                      |
| CoreCashier         | ⏳ Shows "not installed yet"                    |
| CoreSign            | ⏳ Shows "not installed yet"                    |
| CoreScript Editor   | ⏳ Shows "not installed yet"                    |
| Settings            | ⏳ Shows "not installed yet" (use F2 for language) |

---

## 5. CoreScript: the language (coming next, not built yet)

This is how CoreOs apps will be written. Learn it now so you can explain it.

### The idea in one line

A program is **four layers stacked top to bottom**. Each layer can only
talk to the layer **directly below** it. That rule is enforced: break it
and the program won't run. You get a STOP screen that names the line.

```
═══ LAYER 4: APP ═══         what the customer/cashier sees: menus
═══ LAYER 3: SERVICES ═══    the business jobs: CASHIER, SIGN, AI
═══ LAYER 2: CORE ═══        money, saving, syncing: MONEY, STORE, SYNC
═══ LAYER 1: HARDWARE ═══    the devices: PRINTER, SCREEN, SCANNER
```

Why it matters for selling: when something breaks, the layer number says
*who* fixes it (a cable, the data, or the program).

### The rules

- Files end in **`.core`**.
- **One command per line:** `KEYWORD arguments`.
- No braces `{ }`, no code blocks. The only indented lines are menu options.
- Commands work in **English, Arabic or Sorani**. Mix them if you like.

### The example every shop starts from

```
═══ LAYER 4: APP ═══
CHOOSE "Payment method"
  Cash
  Card
  Zain Cash
═══ LAYER 3: SERVICES ═══
CASHIER sell → receipt.print
═══ LAYER 2: CORE ═══
MONEY IQD round 250
STORE offline sync
═══ LAYER 1: HARDWARE ═══
PRINTER thermal 80mm
```

Read it top to bottom:

1. Show a menu titled "Payment method" with three choices.
   `CHOOSE` draws the black/white/blue menu automatically. No design work.
2. The cashier service sells, then prints a receipt.
3. Money is in Iraqi dinar, rounded to the nearest 250.
   Sales are stored on the device and sync when online.
4. The printer is an 80 mm thermal receipt printer.

### Command sheet (planned)

| Layer | Command     | What it does                                   | Example                      |
| ----- | ----------- | ---------------------------------------------- | ---------------------------- |
| 4     | `CHOOSE`    | Menu with the indented lines as options        | `CHOOSE "Payment method"`    |
| 3     | `CASHIER`   | Selling: `sell`, then what happens next        | `CASHIER sell → receipt.print` |
| 3     | `SIGN`      | Menu board pages for the shop screen           | `SIGN rotate 10s`            |
| 3     | `AI`        | Assistant tasks                                | `AI suggest`                 |
| 2     | `MONEY`     | Currency and rounding (whole dinars only)      | `MONEY IQD round 250`        |
| 2     | `STORE`     | Save on the device                             | `STORE offline sync`         |
| 2     | `SYNC`      | Send to CoreOs when online                     | `SYNC daily`                 |
| 1     | `PRINTER`   | Receipt printer type and width                 | `PRINTER thermal 80mm`       |
| 1     | `SCREEN`    | Display settings                               | `SCREEN 80x25`               |
| 1     | `SCANNER`   | Barcode scanner                                | `SCANNER usb`                |

Exact arguments for SIGN, AI, SYNC, SCREEN and SCANNER get fixed when the
language is built; the examples show the style.

### Same command, three languages

| English | العربية | کوردی   |
| ------- | ------- | ------- |
| SELL    | بيع     | فرۆشتن  |

The full table lives in one file (`keywords.ts`), so adding a language
later means adding one column.

### Money rules

- Prices are **whole dinars**. No decimals, ever, so totals never drift.
- `round 250` rounds to the nearest 250 IQD (e.g. 12,600 → 12,500; 12,700 → 12,750).
- Dollar prices convert using the **exchange rate set in Settings**.

---

## 6. For the team: running the code

```
cd shell
npm install
npm run dev            # live version at http://localhost:5173
npm test               # unit tests
npm run build:single   # rebuilds the one-file app (shell/dist-single/index.html)
```

**Font:** the real IBM VGA look needs `Px437_IBM_VGA_8x16.woff` in
`shell/public/fonts/` (free, from int10h.org, CC BY-SA 4.0). Without it the
shell uses a similar font, VT323.
