# Tire and Battery Shop System (demo)

An offline shop system for a tire and battery shop: stock, sales, receipts, debts, warranty and backups. Arabic first, with Sorani and English. This version is a **demo**: it opens with made-up data in its own database (`tbshop-demo`), so it can never mix with a real shop's data.

| Demo login | PIN |
|---|---|
| Owner | 258036 |
| Worker | 147096 |

The demo backup password is `demo-2026`. Use "Reset the demo" under More to start again.

## Put it online

Installing needs HTTPS, so do not open `app/index.html` as a file.

- **By hand:** drag the `app` folder onto https://app.netlify.com/drop
- **From GitHub:** in Netlify, make a new site from this repository and set the base directory to `tire-shop`.

- **As one file:** `npm run single` packs the whole demo into `build/tire-shop-demo.html`. It opens straight from disk, which is handy for a quick look on a laptop. It cannot be installed, some phones and tablets open it without storage (it then says that changes are cleared on closing), and the real shop should use the installed app.

- **As a claude.ai page:** `npm run single` also writes `build/artifact/index.html`. Publish that file as an artifact and declare the `camera` and `downloads` capabilities. Printing, sharing, installing and offline use do not work there.

Keep the same web address. The data belongs to the address, so a new address opens empty until a backup is restored.

## Develop

```
npm install
npm start              # http://localhost:8080
npm test               # logic (Node test runner)
npm run single         # the one-file demo; run before test:screens
npm run test:screens   # screens (needs Playwright with Chromium)
```

The app itself has no build step. Netlify publishes only `app/`. After adding a file, add it to the list in `app/sw.js`; for every release, raise `VERSION` there.

- `app/js/storage/` is the only code that touches IndexedDB.
- `app/js/logic/` holds the rules and checks permissions for every action.
- `app/js/screens/` and `app/js/ui/` only show things and call the logic.
- `app/i18n/` holds all text.

## Limits, stated honestly

- The PIN stops workers from casually seeing or changing things. It cannot stop a technical person who has full access to the device. The tablet or laptop needs its own screen lock too.
- There is no cloud copy. Clearing the browser's site data, or losing the device, loses everything since the last backup file.
- A web app cannot back up while it is closed. A due backup is saved when someone logs in, or while the app is open.
- Scanning with the camera needs a browser with built-in barcode reading, such as Chrome on Android. Elsewhere, use a USB or Bluetooth scanner that types the code and presses Enter.
- Removing an item hides it and keeps its record, because old sales and warranties point to it.
- If the backup password is lost, nobody can open the file.

## Not in the demo yet

First-run setup, recovery code, view-only and moving devices, support mode, used tires, suppliers, USD rate, and automatic saving to a chosen folder on a laptop.

## Font licences

Barlow, Barlow Condensed, Noto Sans Arabic and Noto Kufi Arabic use the SIL Open Font License 1.1. The licence texts are in `app/fonts/`.
