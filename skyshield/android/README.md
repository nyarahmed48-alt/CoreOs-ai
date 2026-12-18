# Android tablet packaging

The game is a static WebGL2 app, so it ships to Android two ways:

## 1. Installable PWA (no toolchain)
Serve `dist/` over HTTPS and open it in Chrome on the tablet → menu → **Install app**.
`manifest.webmanifest` requests fullscreen + landscape, and `sw.js` caches the build for offline play.

## 2. Native APK with Capacitor
Requires the Android SDK / Android Studio (not available in the environment this was built in, so the APK has not been built or tested yet).

```bash
npm i -D @capacitor/cli @capacitor/core @capacitor/android
npm run build
npx cap add android          # creates android/app (once)
npx cap sync android
npx cap open android         # build & run from Android Studio
```

Recommended edits in `android/app/src/main/AndroidManifest.xml` after `cap add`:
- `<activity android:screenOrientation="sensorLandscape" android:hardwareAccelerated="true" ...>`
- `<application android:largeHeap="true" ...>`

The WebView uses the device GPU (Adreno) through ANGLE/GLES, so the HIGH preset's dynamic-resolution
controller keeps the frame rate near 60 FPS by scaling the render resolution between 0.55× and 1.5×.
