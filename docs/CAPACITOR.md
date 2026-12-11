# Ringr Android App (Capacitor)

Native Android wrapper around the Ringr web app, with a custom plugin that
registers exported sounds in Android's MediaStore and opens the system
ringtone/alarm/notification picker.

## Architecture

- `capacitor.config.ts` → `server.url = https://ringr.duckdns.org`
  The app is a native shell loading the live site — always in sync with web
  deploys, backend stays on the Oracle VM.
- `RingrTonesPlugin.java` (custom Capacitor plugin) → MediaStore insert +
  `ACTION_RINGTONE_PICKER`.

## User flow (native only)

Export → **"Set as Ringtone / Alarm / Notification"** → file written to app
cache → MediaStore registers it in the right collection → Android picker opens
pre-selected → user taps **OK**. That's the minimum taps Android allows.

Web/PWA users see the existing Download/Share flow unchanged.

## Prerequisites

- Android Studio + SDK (`%LOCALAPPDATA%\Android\Sdk`)
- JDK: use Android Studio's bundled **JBR 17** — system Java 27 is too new
  for the Android Gradle Plugin

## Build

```powershell
cd frontend
npm run build                 # rebuild web assets (optional — server.url mode)
npx cap sync android
cd android
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
.\gradlew assembleDebug
```

Output: `android/app/build/outputs/apk/debug/app-debug.apk` (~5MB)

`local.properties` must contain `sdk.dir=C:/Users/Marian/AppData/Local/Android/Sdk`
(auto-created on first Studio sync; gitignored).

## Install on a phone

**Option A — adb (USB debugging on):**
```powershell
& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" install android\app\build\outputs\apk\debug\app-debug.apk
```

**Option B — manual:** copy `app-debug.apk` to the phone (USB/Drive/Telegram),
tap it, allow "install unknown apps" for the file manager, install.

## Rebuild after frontend changes

The app loads the **live site**, so frontend changes deploy via git push →
server `npm run build` — no APK rebuild needed. Only rebuild the APK when
native code (plugin, manifest, icons) changes.

## Release APK (for sharing)

Debug APKs work for personal use but show "debug" branding. For distribution:

```powershell
cd android
keytool -genkey -v -keystore ..\ringr-release.keystore -alias ringr -keyalg RSA -keysize 2048 -validity 10000
```

Then create `android/keystore.properties` and wire `signingConfigs.release`
in `app/build.gradle` (standard Capacitor release docs). Host the signed APK
on GitHub Releases → set `VITE_APK_URL` → "Get APK" button appears.

## Updating the hosted APK

The site serves the APK at `https://ringr.duckdns.org/ringr.apk` (route in
`backend/main.py`, file at `backend/static/ringr.apk` — gitignored).

After rebuilding `app-debug.apk` (or a release APK):

```powershell
scp -i <key> frontend\android\app\build\outputs\apk\debug\app-debug.apk ubuntu@<ip>:/tmp/ringr.apk
ssh -i <key> ubuntu@<ip> "sudo mv /tmp/ringr.apk /opt/ringr/backend/static/ringr.apk"
```

No restart needed — the route reads the file per request. The header "Get APK"
button picks it up automatically (`VITE_APK_URL` can override the URL at build
time, e.g. for a GitHub Release instead).

## Troubleshooting

- **White screen / can't connect**: server must be reachable; check
  `https://ringr.duckdns.org/api/health` loads. Cleartext is disabled — the
  config uses `https` scheme so no `usesCleartextTraffic` needed.
- **"Set as" button missing**: it only renders inside the native app
  (`Capacitor.isNativePlatform()`), not in mobile browsers.
- **Sound not in picker**: some OEM skins (MIUI etc.) filter MediaStore
  entries — verify the file landed in `Internal Storage/Android/media/com.ringr.app/`
  or check Settings → Apps → Ringr → Permissions.
- **Gradle "SDK location not found"**: recreate `local.properties` with
  forward slashes.
- **AGP/JDK errors**: confirm `JAVA_HOME` points to Studio's `jbr`, not
  system Java.
