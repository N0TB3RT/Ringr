# Ringr Android Companion — Phase 2 Spec

Goal: get as close to "set ringtone directly from the app" as Android allows.
A web page **cannot** set the system ringtone — the OS blocks it. A native app
gets much closer by writing to MediaStore and launching the system picker.

## Architecture

```
Ringr web app (export) --navigator.share--> Android share sheet
        |                                        |
        |                                 Ringr Companion (Kotlin)
        |                                        |
        +--- download fallback          MediaStore.Audio insert
                                       (Ringtones / Alarms / Notifications)
                                                |
                                       RingtoneManager.ACTION_RINGTONE_PICKER
                                       (pre-filled, user taps "OK")
```

## Components

### 1. Receive the audio
- `ACTION_SEND` intent filter for `audio/*` — the web app's "Share to phone"
  button targets this directly via the Android share sheet.
- Also support `ACTION_VIEW` / file picker for manual import.
- Read the shared `Uri` via `ContentResolver`, copy to cache.

### 2. Register in MediaStore (no permissions needed on Android 10+)
Insert into `MediaStore.Audio.Media` with:

```kotlin
val values = ContentValues().apply {
    put(MediaStore.Audio.Media.DISPLAY_NAME, fileName)
    put(MediaStore.Audio.Media.MIME_TYPE, "audio/mpeg")
    put(MediaStore.Audio.Media.RELATIVE_PATH, Environment.DIRECTORY_RINGTONES)
    // or DIRECTORY_ALARMS / DIRECTORY_NOTIFICATIONS
    put(MediaStore.Audio.Media.IS_RINGTONE, 1)   // or IS_ALARM / IS_NOTIFICATION
    put(MediaStore.Audio.Media.IS_MUSIC, 0)
    put(MediaStore.Audio.Media.IS_PODCAST, 0)
    put(MediaStore.Audio.Media.IS_NOTIFICATION, 0)
}
```

Scoped storage allows an app to contribute **new** media files without
`READ/WRITE_EXTERNAL_STORAGE` on API 29+. The `IS_*` flags place it in the
correct system collection so it appears in Settings.

### 3. Launch the system picker (user confirms — unavoidable)

```kotlin
val intent = Intent(RingtoneManager.ACTION_RINGTONE_PICKER).apply {
    putExtra(RingtoneManager.EXTRA_RINGTONE_TYPE,
        when (category) {
            "alarm" -> RingtoneManager.TYPE_ALARM
            "notification" -> RingtoneManager.TYPE_NOTIFICATION
            else -> RingtoneManager.TYPE_RINGTONE
        })
    putExtra(RingtoneManager.EXTRA_RINGTONE_TITLE, "Set as $category")
    putExtra(RingtoneManager.EXTRA_RINGTONE_EXISTING_URI, contentUri)
}
startActivityForResult(intent, REQ_PICK)
```

The user taps OK — this is the closest to automatic Android permits for
third-party apps (Play policy also restricts `setActualDefaultRingtoneUri`).

### 4. Optional extras
- In-app preview before sending to picker.
- Category selector (ringtone/alarm/notification) shown before insert.
- Rename before saving.

## iOS reality check
No app or web page can set an iPhone ringtone programmatically — Apple only
allows it via Finder/iTunes sync or the Shortcuts app (which itself can't set
ringtones). Document the manual `.m4r` flow; nothing more is possible.

## Build notes
- Kotlin, minSdk 26+, single-activity app.
- No backend needed — pure local file handling.
- Distribute via APK sideload or Play Internal Testing.
